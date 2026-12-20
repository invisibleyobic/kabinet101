"""Public distribution rules. All unapproved items stay out of JSON and RSS."""
import json
import re
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from xml.etree import ElementTree as ET

MSK = timezone(timedelta(hours=3))
HOME = "https://asherbakov.ru/kabinet101/"
RULES = json.loads(Path(__file__).with_name("editorial.json").read_text())
NOTICE_IDS = {pid for card in RULES["notices"] for pid in card["posts"]}
RECRUIT = re.compile(r"open[ _-]*call|опен[ -]?колл|дедлайн|поиск новых|ищем (?:новых )?(?:дидже|артист|талант)|при[её]м заявок|кастинг")
COMMERCIAL = re.compile(r"аренд[аыу]|сда[её]м зал|промокод|розыгрыш|скидк|ваканси")
REPORT = re.compile(r"фотоотч[её]т|видеоотч[её]т|как это было|спасибо всем|вспоминаем")
CANCEL = re.compile(r"отмен[аея]|перенос(?:им|ится|\b)|перенес[её]н|набор закрыт|заявки больше не")
HIDE = re.compile(r"#(?:не_на_сайт|nosite)\b")


def route(post, program, parse_event, review_reason):
    """Decide before downloading media. Only explicit editorial rules bypass inference."""
    pid, body = post["id"], post["body"].lower()
    if pid in RULES["hide"] or program.get(pid) is False or HIDE.search(body):
        return "ignore", ""
    if pid in RULES["review"]:
        return "review", "Ручная проверка"
    if CANCEL.search(body):
        return "review", "Отмена, перенос или закрытие"
    if pid in NOTICE_IDS:
        return "notice", ""
    if pid in program:
        return "event", ""
    if pid in RULES["reports"]:
        return "clip", ""
    if RECRUIT.search(body) or COMMERCIAL.search(body) or "#насайт" in body:
        return "review", "Оформить объявление и проверить срок"
    if REPORT.search(body):
        return "review", "Проверить отчёт и дату съёмки"
    if re.search(r"таймтейбл|уже начали|напоминаем|осталось \d+ минут", body):
        return "ignore", ""
    if reason := review_reason(post):
        return "review", reason
    if detail := parse_event(post):
        if not detail["clock"]:
            return "review", "Нет времени начала"
        if not re.search(r"вход|билет|вечеринк|лайнап|line[ -]?up|doors|fc\s*[/|]\s*dc|афтерпат|танцпол|концерт|рейв|\b(?:sound|night|party)\b", body):
            return "review", "Дата и время без признаков события"
        return "event", ""
    if post["source"] == "Telegram" and post["kind"] in ("round", "video"):
        return "clip", ""
    if len(body.strip()) >= 100:
        return "review", "Неизвестный формат"
    return "ignore", ""


def notices(posts, now, routes):
    index = {p["id"]: p for p in posts}
    result = []
    for card in RULES["notices"]:
        end = datetime.fromisoformat(card["until"]).replace(tzinfo=MSK) + timedelta(days=1)
        if now >= end:
            continue
        parts = [index[i] for i in card["posts"] if i in index]
        if not parts or any(routes.get(p["url"]) != "notice" for p in parts):
            continue
        result.append({k: v for k, v in card.items() if k != "posts"} | {
            "date": min(p["date"] for p in parts), "end": end.isoformat(),
            "photo": next((p["photo"] for p in parts if p.get("photo")), ""),
            "sources": [{"source": p["source"], "url": p["url"]} for p in parts]})
    return result


def confirmed_clip(post, events):
    if post["id"] in RULES["reports"]:
        return True
    when = datetime.fromisoformat(post["date"]).astimezone(MSK)
    matches = []
    for e in events:
        if not e["clock"]:
            continue
        start = datetime.fromisoformat(e["day"]+"T"+e["clock"]).replace(tzinfo=MSK)
        if start <= when < datetime.fromisoformat(e["end"]):
            matches.append(e)
    artist = post["body"].strip().upper()
    return (len(matches) == 1 and bool(artist) and
            artist in matches[0]["artists"].upper().split(", "))


def rss(events, cards, now):
    """Short text only. Keep the same GUID for reposts and edits."""
    root = ET.Element("rss", version="2.0")
    channel = ET.SubElement(root, "channel")
    for key, value in [("title", "Кабинет 101"), ("link", HOME), ("language", "ru"),
                       ("description", "Афиша и объявления К101 в Нижнем Новгороде")]:
        ET.SubElement(channel, key).text = value
    items = []
    for e in events:
        if e["key"] not in RULES["noRss"] and datetime.fromisoformat(e["end"]) > now:
            items.append((e, "event", e["name"], " · ".join(filter(None, [e["label"], e["clock"], e["artists"]]))))
    for c in cards:
        if c["key"] not in RULES["noRss"] and datetime.fromisoformat(c["end"]) > now:
            items.append((c, c["type"], c["title"], c["summary"]+" До "+datetime.fromisoformat(c["until"]).strftime("%d.%m.%Y")+" включительно."))
    for entry, category, title, summary in sorted(items, key=lambda x:datetime.fromisoformat(x[0]["date"]), reverse=True):
        node = ET.SubElement(channel, "item")
        for field, value in [("title", title), ("description", summary), ("category", category),
                             ("link", entry["sources"][0]["url"]), ("pubDate", format_datetime(datetime.fromisoformat(entry["date"])))]:
            ET.SubElement(node, field).text = value
        ET.SubElement(node, "guid", isPermaLink="false").text = HOME+category+"/"+entry["key"]
    ET.indent(root)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)
