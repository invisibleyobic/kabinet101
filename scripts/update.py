"""Build a static snapshot from public club channels. All dates are Moscow time."""
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import sys
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import editorial
import requests
from bs4 import BeautifulSoup
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "docs"
CACHE = ROOT / ".feed-cache"
PROGRAM = json.loads((ROOT / "scripts/program.json").read_text())
MSK = timezone(timedelta(hours=3))
MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()
SHORT = "ЯНВ ФЕВ МАР АПР МАЙ ИЮН ИЮЛ АВГ СЕН ОКТ НОЯ ДЕК".split()
TG = "https://t.me/s/KABINETlOl"
IG = "https://www.instagram.com/kabinetlol/embed/"
RELAY = "https://kabinet101.invisibleyo.chatgpt.site"


def download(url, limit=6_000_000):
    host = urlsplit(url).hostname or ""
    if not url.startswith("https://") or not (host in ("t.me", "www.instagram.com", urlsplit(RELAY).hostname) or
            host.endswith((".telesco.pe", ".telegram-cdn.org", ".cdninstagram.com", ".fbcdn.net"))):
        raise ValueError("Unknown source")
    with requests.get(url, timeout=(5, 16), stream=True, allow_redirects=False) as res:
        res.raise_for_status()
        if res.status_code != 200:
            raise ValueError("Expected public media")
        buf = bytearray()
        for block in res.iter_content(65536):
            buf.extend(block)
            if len(buf) > limit:
                raise ValueError("Media too large")
        return bytes(buf)


def telegram(raw):
    for block in BeautifulSoup(raw, "html.parser").select(".tgme_widget_message[data-post]"):
        pid = block["data-post"].split("/")[-1]
        if not pid.isdigit():
            continue
        body = block.select_one(".tgme_widget_message_text")
        if body:
            for br in body.select("br"):
                br.replace_with("\n")
        photo = block.select_one(".tgme_widget_message_photo_wrap,.tgme_widget_message_video_thumb,.tgme_widget_message_roundvideo_thumb")
        img = re.search(r"""url\(['"]?(https://[^'")]+)""", photo.get("style", "")) if photo else None
        video = block.select_one("video[src]")
        kind = "round" if block.select_one(".tgme_widget_message_roundvideo_player") else (
            "video" if block.select_one(".tgme_widget_message_video_player") else "photo" if img else "note")
        yield dict(id=pid, source="Telegram", url=f"https://t.me/KABINETlOl/{pid}",
                   date=block.select_one("time[datetime]")["datetime"], body=body.get_text().strip() if body else "",
                   thumb=img[1] if img else "", clip=video["src"] if video else "", kind=kind)


def instagram(raw):
    marker = r'graphql_media\":'
    pos = raw.index(marker) + len(marker)
    clean = json.loads('"' + raw[pos:raw.index('}"', pos)+1] + '"')
    for item in json.JSONDecoder().raw_decode(clean)[0]:
        node = item["shortcode_media"]
        pid = node["shortcode"]
        if not re.fullmatch(r"[\w-]+", pid):
            continue
        caption = node["edge_media_to_caption"]["edges"]
        yield dict(id=pid, source="Instagram", url=f"https://www.instagram.com/p/{pid}/",
                   date=datetime.fromtimestamp(node["taken_at_timestamp"], MSK).isoformat(),
                   body=caption[0]["node"]["text"] if caption else "", thumb=node["display_url"],
                   kind="photo", clip="")


def via_club_site(raw):
    data = json.loads(raw)
    if data.get("demo", True) or "Instagram" in data.get("unavailable", []):
        raise ValueError("Club relay unavailable")
    for post in data["announcements"]:
        m = re.fullmatch(r"https://(?:www\.)?instagram\.com/(?:p|reel)/([A-Za-z0-9_-]+)/?", post["url"])
        if not m or post["source"] != "Instagram":
            continue
        photo = post.get("photo", "")
        if photo.startswith("/media/"):
            photo = RELAY+photo
        yield dict(id=m[1], source="Instagram", url=f"https://www.instagram.com/p/{m[1]}/",
                   date=post["date"], body=post["body"], thumb=photo, kind="photo", clip="")


def fetch_posts(url, parser):
    items = list(parser(download(url).decode()))
    if not items:
        raise ValueError("No posts")
    return items


def parse_date(text, published):
    # Prefer an explicit month name over a conflicting numeric footer.
    word = re.search(r"\b([0-3]?\d)\s+(" + "|".join(MONTHS) + r")\b(?:\s+(20\d\d))?", text)
    number = re.search(r"(?<![\d.:/])([0-3]?\d)[./](0?[1-9]|1[0-2])(?:[./](20\d\d))?(?!\d|:\d)", text)
    match = word or number
    if match:
        month = MONTHS.index(match[2])+1 if word else int(match[2])
        year = int(match[3] or (published.year + (published.month == 12 and month <= 2)))
        try:
            return datetime(year, month, int(match[1]), tzinfo=MSK)
        except ValueError:
            return None
    if re.search(r"\b(сегодня|завтра)\b", text):
        return published.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=int("завтра" in text))


def review_reason(post):
    if post["id"] in PROGRAM:
        return ""
    text = post["body"].lower()
    if re.search(r"фотоотч[её]т|видеоотч[её]т|как это было|спасибо всем|вспоминаем", text):
        return ""
    if re.search(r"отмен[ае]|переносим|перенес[её]н", text):
        return "Проверить отмену или перенос"
    dates = {(int(d), int(m)) for d,m in re.findall(
        r"(?<![\d.:/])([0-3]?\d)[./](0?[1-9]|1[0-2])(?!\d|:\d)", text)}
    dates.update((int(d), MONTHS.index(m)+1) for d,m in re.findall(
        r"\b([0-3]?\d)\s+("+"|".join(MONTHS)+r")\b",text))
    if len(dates)>1:
        return "Несколько дат в подписи"
    if not event(post) and (re.search(r"вход|билет|вечеринк|лайнап|старт|концерт|афтерпат|fc\s*[/|]\s*dc",text)
                            or (dates and re.search(r"\d:\d\d", text))):
        return "Проверить дату и время"
    return ""


def lineup(body):
    # Only take an explicitly labelled, comma-separated lineup. Never
    # infer residency or affiliations from an announcement.
    match = re.search(r"^(?:лайн[ -]?ап|line[ -]?up|артисты)\s*[:—]\s*([^\n]+)$", body, re.I | re.M)
    if not match:
        return ""
    names = [name.strip().upper() for name in re.split(r"[,|]|\s+/\s+", match[1])]
    if any(not (1 < len(n) < 48) or "HTTP" in n or ":" in n for n in names):
        return ""
    return ", ".join(dict.fromkeys(names))


def event(post):
    pid = post["id"]
    key = PROGRAM.get(pid, pid) if isinstance(PROGRAM.get(pid), str) else pid
    if key in PROGRAM:
        name, day, clock, end, label, artists = PROGRAM[key]
        return dict(name=name, day=day, clock=clock, end=end+"+03:00", label=label, artists=artists, key=key)
    text = post["body"].lower()
    if re.search(r"фотоотч[её]т|видеоотч[её]т|как это было|спасибо всем|вспоминаем|отмен[ае]", text):
        return None
    published = datetime.fromisoformat(post["date"]).astimezone(MSK)
    day = parse_date(text, published)
    time = re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", text)
    info = re.search(r"вход|билет|начало|старт|вечеринк|линейк|лайнап|line.up|doors|fc\s*[/|]\s*dc|афтерпат|танцпол", text)
    if not day or not (time or info) or day.date() < published.date()-timedelta(days=1):
        return None
    lines = [s.strip() for s in post["body"].splitlines() if s.strip()]
    title = next((line for line in lines if 2 < len(line) < 46 and not re.search(
        r"\d[.:/]\d|вход|почаинск|билет|https|18\+|старт", line, re.I)), "Кабинет 101")
    clock = f"{int(time[1]):02}:{time[2]}" if time else ""
    end = day + timedelta(days=1, hours=9)
    hours = re.search(r"(\d?\d:\d\d)\s*[-–—]\s*([01]?\d|2[0-3]):([0-5]\d)", text)
    if hours:
        end = day.replace(hour=int(hours[2]), minute=int(hours[3]))
        if end.strftime("%H:%M") <= clock:
            end += timedelta(days=1)
    return dict(name=title, day=day.date().isoformat(), clock=clock, end=end.isoformat(),
                label=f"{day.day:02} {SHORT[day.month-1]}", artists=lineup(post["body"]), key=pid)


def tokens(text):
    return set(re.findall(r"[a-zа-яёø0-9]{3,}", text.lower())) - {
        "кабинет", "101", "почаинская", "вход", "всем", "билеты", "старт", "к101", "k101", "свободный", *MONTHS}


def same(a, b):
    if a["key"] == b["key"]:
        return True
    if a["day"] != b["day"]:
        return False
    if a["clock"] and b["clock"] and a["clock"] != b["clock"]:
        return False
    names = [tokens(x["name"]) for x in (a, b)]
    bodies = [tokens(x["body"]) for x in (a, b)]
    overlap = bodies[0] & bodies[1]
    return bool((names[0] and names[0] == names[1]) or
                (len(overlap) >= 2 and len(overlap) >= .45*min(map(len, bodies))) or
                SequenceMatcher(None, a["body"].lower(), b["body"].lower(), autojunk=False).ratio() > .78)


def classify(post):
    return editorial.route(post, PROGRAM, event, review_reason)


def organize(posts, review=None, routes=None):
    if review is None:
        review = {}
    if routes is None:
        routes = {}
    events, clips, feed = [], [], []
    for post in sorted(posts, key=lambda p: (p["source"] != "Instagram", isinstance(PROGRAM.get(p["id"]), str))):
        route, problem = classify(post)
        routes[post["url"]] = route
        if problem:
            review[post["url"]] = problem
        if route == "clip":
            clips.append(post)
        if route != "event":
            continue
        detail = event(post)
        item = {**post, **detail, "sources": [{"source": post["source"], "url": post["url"]}]}
        if item["key"] == "DgXGY0KoW_F":
            # Correct the inconsistent month in the original caption against
            # the poster and the explicit "5 декабря" announcement.
            item["body"] = item["body"].replace("5.11 | 23:59", "5.12 | 23:59")
        existing = next((x for x in events if same(x, item)), None)
        if not existing and post["id"] not in PROGRAM:
            # Different copy and no corroborating evidence. Keep one listing
            # until a human confirms that the second slot is distinct.
            clashes = [x for x in events if x["day"] == item["day"] and
                       (x["clock"] == item["clock"] or not x["clock"] or not item["clock"])]
            if clashes:
                review[post["url"]] = "Проверить вторую публикацию на эту дату"
                continue
        if existing:
            existing["sources"].extend(item["sources"])
            for key in ("photo", "clock"):
                if not existing.get(key):
                    existing[key] = item.get(key, "")
        else:
            events.append(item)
    for post in clips:
        if not editorial.confirmed_clip(post):
            review[post["url"]] = "Проверить видео и связь с событием"
        elif not post.get("video"):
            review[post["url"]] = "Нет доступного видео"
        else:
            clip = {k:post[k] for k in ("id", "url", "date", "kind", "photo", "video") if k in post}
            # Never ship unstructured chat captions to the public API.
            clip["body"] = next((name for e in events for name in e["artists"].split(", ")
                                 if name and name.upper() == post["body"].strip().upper()), "")
            feed.append(clip)
    return (sorted(events, key=lambda e:(e["day"], e["clock"]), reverse=True),
            sorted(feed, key=lambda p:datetime.fromisoformat(p["date"]), reverse=True))


def approved_archive(posts, incoming):
    """Recover approved videos after they have left the public channel's first page."""
    for pid in dict.fromkeys(editorial.RULES["reports"]):
        if not pid.isdecimal():
            continue
        key = f"https://t.me/KABINETlOl/{pid}"
        if key in incoming or pid in editorial.RULES["hide"] or pid in editorial.RULES["review"]:
            continue
        if key in posts and posts[key].get("video") and any(
                (base / posts[key]["video"]).is_file() for base in (SITE, CACHE)):
            continue
        try:
            page = fetch_posts(f"{TG}?before={int(pid)+1}", telegram)
            match = next(p for p in page if p["id"] == pid)
        except (ValueError, StopIteration, requests.RequestException) as error:
            print("::warning::Проверить видео", key, type(error).__name__)
            continue
        incoming[key] = match
        posts[key] = {k:v for k,v in match.items() if k not in ("thumb","clip")}


def cache_media(post):
    thumb, clip = post.pop("thumb"), post.pop("clip")
    for key, src, suffix in (("photo", thumb, "webp"), ("video", clip, "mp4")):
        if not src:
            continue
        rel = f'media/{post["id"]}.{suffix}'
        file = CACHE / rel
        if (SITE/rel).exists():
            shutil.copyfile(SITE/rel, file)
        try:
            if not file.exists():
                data = download(src, 18_000_000 if key=="video" else 9_000_000)
                if key == "photo":
                    with Image.open(BytesIO(data)) as im:
                        im = ImageOps.exif_transpose(im).convert("RGB")
                        im.thumbnail((950, 1200))
                        im.save(file, quality=87)
                elif data[4:8] == b"ftyp" and post["source"] == "Telegram":
                    file.write_bytes(data)
            if file.exists():
                post[key] = rel
        except Exception as err:
            print("Media unavailable", post["id"], key, type(err).__name__)
    return post


def group_nights(feed, events):
    """Group viewable clips by local club night, with a noon cut-off."""
    groups = {}
    for post in reversed(feed):
        if post["kind"] not in ("video", "round") or not post.get("video"):
            continue
        day = (datetime.fromisoformat(post["date"]).astimezone(MSK)-timedelta(hours=12)).date().isoformat()
        candidates = [e for e in events if e["day"] == day]
        # Overtime was announced as one two-night bill.
        if day == "2026-12-11":
            candidates = [e for e in events if e["key"] == "DgrtW-zqbZF"]
        night = groups.setdefault(day, {"day":day, "event":candidates[0]["key"] if len(candidates)==1 else None, "clips":[]})
        night["clips"].append(post["id"])
    return sorted(groups.values(),key=lambda g:g["day"],reverse=True)


def main():
    (CACHE/"media").mkdir(parents=True, exist_ok=True)
    snapshot = SITE/"feed.json"
    state = CACHE/"posts.json"

    if state.exists():
        saved = json.loads(state.read_text())
    else:
        saved = {"posts": [], "updated": {}}
    posts = {p["url"]: p for p in saved["posts"]}
    for filename in ("seed.json", "history.json"):
        for original in json.loads((ROOT / "scripts" / filename).read_text()):
            posts[original["url"]] = {**original, **posts.get(original["url"], {})}
    incoming = {}
    # Restore local clips even if the previous cache predates inline playback.
    for p in posts.values():
        if p["source"] == "Telegram" and p["kind"] in ("round", "video"):
            path = "media/" + p["id"] + ".mp4"
            if (SITE / path).is_file():
                p["video"] = path
    updated = saved["updated"]
    failed, relayed = [], []
    for url, parser, source in [(TG, telegram, "Telegram"), (IG, instagram, "Instagram")]:
        try:
            try:
                items = fetch_posts(url, parser)
            except Exception:
                if source != "Instagram":
                    raise
                items = fetch_posts(RELAY+"/api/feed", via_club_site)
                relayed.append(source)
                print("Using public Instagram feed from the existing club site")
            for post in items:
                key = post["url"]
                incoming[key] = post
                posts[key] = {**posts.get(key, {}), **{k:v for k,v in post.items() if k not in ("thumb","clip")}}
            updated[source] = datetime.now(MSK).isoformat(timespec="minutes")
            print(source, len(items))
        except Exception as err:
            print("::warning::", source, type(err).__name__, "using saved posts", file=sys.stderr)
            failed.append(source)
    approved_archive(posts, incoming)
    if not posts:
        raise RuntimeError("Empty snapshot")
    # Filter both sources together before downloading large files. A text-only
    # reminder or an unrelated clip must not consume the 30 published slots.
    now = datetime.now(MSK)
    downloads = []
    for item in incoming.values():
        route, _ = classify(item)
        if route in ("event", "notice") or (route == "clip" and editorial.confirmed_clip(item)):
            if route != "clip":
                item = dict(item, clip="")
            downloads.append(item)
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for post in pool.map(cache_media, downloads):
            posts[post["url"]].update(post)

    review, routes = {}, {}
    events, clips = organize(posts.values(), review, routes)
    events = events[:90]
    feed, seen = [], set()
    for clip in clips:
        path = SITE/clip["video"]
        if not path.exists():
            path = CACHE/clip["video"]
        if not path.is_file():
            review[clip["url"]] = "Файл видео отсутствует"
            continue
        checksum = hashlib.sha256(path.read_bytes()).digest()
        if checksum not in seen:
            feed.append(clip)
            seen.add(checksum)
        if len(feed)==30:
            break
    cards = editorial.notices(posts.values(), now, routes)
    xml = editorial.rss(events, cards, now)
    (SITE/"rss.xml").write_bytes(xml)
    nights = group_nights(feed, events)
    summary = os.getenv("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as report:
            print("## К101 · отбор публикаций", file=report)
            print(f"Афиша — {len(events)} · Объявления — {len(cards)} · Видео — {len(feed)} · Проверить — {len(review)}", file=report)
            print("Пропущено по фильтру —", list(routes.values()).count("ignore"), file=report)

            if review:
                print("[Изменить отбор видео и объявлений](https://github.com/invisibleyobic/kabinet101/edit/main/scripts/editorial.json)", file=report)
                print("Для видео добавьте номер публикации в reports или скройте его через hide.", file=report)
                print("## Проверить вручную", file=report)
                for url, reason in review.items():
                    print(f"- {reason} — {url}", file=report)
    for url, reason in review.items():
        print(f"Review: {reason} — {url}")
    keep = set(review) | {s["url"] for e in events for s in e["sources"]} | {p["url"] for p in feed}
    keep.update(url for url, route in routes.items() if route == "notice")
    saved = {"posts": [posts[k] for k in sorted(keep)], "updated": updated}
    public = {entry.get(key) for entry in events + cards + feed for key in ("photo", "video")}
    for item in saved["posts"]:
        for prop in ("photo", "video"):
            rel = item.get(prop)
            if rel and rel in public and (CACHE/rel).is_file() and not (SITE/rel).exists():
                shutil.copyfile(CACHE/rel, SITE/rel)
    # Only retain the media used in the next snapshot. Avoid accumulating
    # old clips in the Actions cache at every scheduled run.
    media = {p.get(key) for p in saved["posts"] for key in ("photo", "video")}
    for file in (CACHE/"media").iterdir():
        if file.is_file() and "media/"+file.name not in media:
            file.unlink()
    # The Actions cache is saved only after a successful job. An unchanged
    # scheduled run can therefore skip deployment without losing retries.
    fingerprint = hashlib.sha256(json.dumps([events, feed, cards, nights, failed, relayed], sort_keys=True).encode()+xml).hexdigest()
    saved["fingerprint"] = fingerprint
    if os.getenv("GITHUB_EVENT_NAME") == "schedule" and state.exists() and os.getenv("GITHUB_OUTPUT"):
        old = json.loads(state.read_text())
        if old.get("fingerprint") == fingerprint:
            with open(os.environ["GITHUB_OUTPUT"],"a") as output:
                print("publish=false", file=output)
            print("Unchanged schedule and feed, skipping redeploy")
    state.write_text(json.dumps(saved, ensure_ascii=False))
    data = dict(events=events, feed=feed, nights=nights, notices=cards, updated=updated, unavailable=failed, relayed=relayed)
    snapshot.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    print(len(events), "events,", len(feed), "reports")


if __name__ == "__main__":
    main()
