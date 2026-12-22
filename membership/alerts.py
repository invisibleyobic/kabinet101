"""Private subscriptions. A public event reference never identifies a member."""
import hashlib
import hmac
import json
import re
import secrets
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

MOSCOW = timezone(timedelta(hours=3))
HOME = "https://asherbakov.ru/kabinet101/"
PAIR_TTL = 600


def install(conn):
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS programme(
      ref TEXT PRIMARY KEY, title TEXT NOT NULL, artists TEXT NOT NULL,
      starts INTEGER NOT NULL, ends INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS favourite(
      owner TEXT REFERENCES member(id) ON DELETE CASCADE,
      ref TEXT NOT NULL, title TEXT NOT NULL, artists TEXT NOT NULL, ends INTEGER NOT NULL,
      PRIMARY KEY(owner,ref)
    );
    CREATE TABLE IF NOT EXISTS pairing(
      session_hash TEXT PRIMARY KEY REFERENCES session(token) ON DELETE CASCADE,
      challenge_hash TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL,
      chat INTEGER, pin_hash TEXT, attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS subscription(
      owner TEXT PRIMARY KEY REFERENCES member(id) ON DELETE CASCADE,
      chat INTEGER UNIQUE NOT NULL, consent_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notified(
      owner TEXT REFERENCES member(id) ON DELETE CASCADE,
      ref TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY(owner,ref)
    );
    CREATE TABLE IF NOT EXISTS bot_state(
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), offset INTEGER NOT NULL
    );
    """)


def clean(text):
    return " ".join(unicodedata.normalize("NFKC", text).split())


def sync_programme(conn, events):
    rows = []
    for event in events:
        if not (event.get("clock") and event.get("artists")):
            continue
        if not re.fullmatch(r"[a-zA-Z0-9._-]{1,100}", event["key"]):
            continue
        start = datetime.fromisoformat(event["day"]+"T"+event["clock"]+":00+03:00")
        end = datetime.fromisoformat(event["end"])
        if not end.tzinfo or end <= start:
            continue
        names = list(dict.fromkeys(clean(x) for x in event["artists"].split(",") if x.strip()))
        rows.append((event["key"], clean(event["name"])[:180], json.dumps(names),
                     int(start.timestamp()), int(end.timestamp())))
    with conn:
        conn.execute("DELETE FROM programme")
        conn.executemany("INSERT INTO programme VALUES (?,?,?,?,?)", rows)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def begin_pair(conn, session_hash):
    challenge = secrets.token_urlsafe(32)
    now = int(time.time())
    with conn:
        conn.execute("DELETE FROM pairing WHERE session_hash=? OR expires<=?", (session_hash, now))
        conn.execute("INSERT INTO pairing(session_hash,challenge_hash,expires) VALUES (?,?,?)",
                     (session_hash, digest(challenge), now+PAIR_TTL))
    return challenge


def handle_private(conn, message):
    """Only invoked by getUpdates over TLS. No publicly callable webhook."""
    chat = message.get("chat", {})
    sender = message.get("from", {})
    cid = chat.get("id")
    if (chat.get("type") != "private" or not cid or sender.get("id") != cid
            or sender.get("is_bot") or not isinstance(cid, int)):
        return None
    text = message.get("text", "").strip()
    if text == "/stop":
        with conn:
            conn.execute("DELETE FROM subscription WHERE chat=?", (cid,))
            conn.execute("DELETE FROM pairing WHERE chat=?", (cid,))
        return "Уведомления К101 отключены. Для подключения снова зайди в карту клуба."
    match = re.fullmatch(r"/start ([A-Za-z0-9_-]{43})", text)
    if not match:
        return "Подключи уведомления в личном кабинете К101. Отключить — /stop." if text=="/start" else None
    key = digest(match[1])
    pin = f"{secrets.randbelow(100_000_000):08d}"
    now = int(time.time())
    with conn:
        updated = conn.execute("""UPDATE pairing SET chat=?,pin_hash=?
            WHERE challenge_hash=? AND chat IS NULL AND expires>?
            AND session_hash IN (SELECT token FROM session WHERE expires>?)
            AND NOT EXISTS (SELECT 1 FROM subscription WHERE chat=?)""",
            (cid, digest(key+pin), key, now, now, cid)).rowcount
    if not updated:
        return "Ссылка недоступна или чат уже подключён. Проверь карту клуба. Отключить — /stop."
    return (f"Код К101 — {pin}. Введи его только в том браузере, где начал подключение. "
            "Никому не пересылай код. Если это не ты, нажми /stop.")


def confirm(conn, session_hash, code):
    now = int(time.time())
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("""SELECT p.*,s.member_id FROM pairing p JOIN session s
            ON p.session_hash=s.token WHERE session_hash=? AND p.expires>? AND s.expires>?
            AND p.chat IS NOT NULL""", (session_hash, now, now)).fetchone()
        if not row:
            return False
        if not hmac.compare_digest(digest(row["challenge_hash"]+code), row["pin_hash"]):
            conn.execute("UPDATE pairing SET attempts=attempts+1 WHERE session_hash=?", (session_hash,))
            conn.execute("DELETE FROM pairing WHERE attempts>=5")
            return False
        linked = conn.execute("INSERT OR IGNORE INTO subscription VALUES (?,?,?)",
                              (row["member_id"],row["chat"],now)).rowcount
        conn.execute("""DELETE FROM pairing WHERE chat=? OR session_hash IN
                     (SELECT token FROM session WHERE member_id=?)""",(row["chat"],row["member_id"]))
        return bool(linked)


def unsubscribe(conn, owner):
    with conn:
        conn.execute("""DELETE FROM pairing WHERE session_hash IN
                     (SELECT token FROM session WHERE member_id=?)""",(owner,))
        conn.execute("DELETE FROM subscription WHERE owner=?", (owner,))


def matches(conn, now):
    """One combined alert per account and future bill, even for multiple matches."""
    for event in conn.execute("SELECT * FROM programme WHERE starts>? ORDER BY starts", (now,)).fetchall():
        names = {name.casefold(): name for name in json.loads(event["artists"])}
        grouped = {}
        for fav in conn.execute("""SELECT f.*,s.chat FROM favourite f JOIN subscription s
            ON s.owner=f.owner LEFT JOIN notified n ON n.owner=f.owner AND n.ref=?
            WHERE n.owner IS NULL AND f.ref<>? AND f.ends<=? ORDER BY f.ends DESC""",
            (event["ref"],event["ref"],event["starts"])):
            common = [names[n.casefold()] for n in json.loads(fav["artists"]) if n.casefold() in names]
            if common:
                group = grouped.setdefault((fav["owner"],fav["chat"]), ([],{}))
                group[0].append(fav["title"])
                group[1].update(dict.fromkeys(common))
        for (owner,chat),(shows,artists) in grouped.items():
            date = datetime.fromtimestamp(event["starts"],MOSCOW).strftime("%d.%m.%Y в %H:%M")
            old = " и ещё "+str(len(shows)-1) if len(shows)>1 else ""
            message = (f"Привет! В твоей карте К101 есть «{shows[0]}»{old}.\n"
                       f"Снова за пультом — {', '.join(artists)[:800]}.\n"
                       f"{event['title']} · {date} МСК\n"
                       f"{HOME}#event/{quote(event['ref'])}\n\nОтключить — /stop")
            yield owner,chat,event["ref"],message
