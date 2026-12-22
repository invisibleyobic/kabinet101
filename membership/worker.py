"""One private worker per bot, no webhook or incoming public port."""
import http.client
import json
import os
import sqlite3
import time
from pathlib import Path

from . import alerts


class BotFailure(Exception):
    def __init__(self, status, wait=0):
        self.status, self.wait = status, wait


def request_json(host, path, body=None):
    connection = http.client.HTTPSConnection(host, timeout=25)
    try:
        if body is None:
            connection.request("GET", path)
        else:
            connection.request("POST", path, json.dumps(body).encode(),
                               {"Content-Type": "application/json"})
        response = connection.getresponse()
        raw = response.read(4_000_001)
        if len(raw)>4_000_000 or 300 <= response.status < 400:
            raise ValueError("Unexpected response")
        data = json.loads(raw)
        if response.status != 200:
            raise BotFailure(response.status, data.get("parameters",{}).get("retry_after",0))
        return data
    finally:
        connection.close()


class Telegram:
    def __init__(self, token):
        self.token = token
        self.global_next = 0
        self.chat_next = {}

    def call(self, method, **args):
        data = request_json("api.telegram.org", f"/bot{self.token}/{method}", args)
        if not data.get("ok"):
            raise BotFailure(data.get("error_code",0))
        return data["result"]

    def send(self, chat, text):
        now = time.monotonic()
        self.chat_next = {cid:t for cid,t in self.chat_next.items() if t>now}
        time.sleep(max(0, self.global_next-now, self.chat_next.get(chat,0)-now))
        self.global_next = time.monotonic()+.06
        self.chat_next[chat] = time.monotonic()+1.1
        self.call("sendMessage", chat_id=chat, text=text,
                  link_preview_options={"is_disabled":True})


def poll(conn, bot):
    state = conn.execute("SELECT offset FROM bot_state").fetchone()
    offset = state[0] if state else 0
    updates = bot.call("getUpdates", offset=offset, allowed_updates=["message"], timeout=8)
    for update in updates:
        msg = update.get("message",{})
        reply = alerts.handle_private(conn,msg)
        with conn:
            conn.execute("INSERT OR REPLACE INTO bot_state VALUES (1,?)",(update["update_id"]+1,))
        if reply:
            bot.send(msg["chat"]["id"],reply)


def deliver(conn, bot, limit=30):
    sent = 0
    for owner,chat,ref,body in alerts.matches(conn,int(time.time())):
        # Reserve before contacting Telegram. An ambiguous timeout should not create a duplicate.
        with conn:
            claimed = conn.execute("""INSERT OR IGNORE INTO notified
                SELECT owner,?,? FROM subscription WHERE owner=? AND chat=?""",
                (ref,int(time.time()),owner,chat)).rowcount
        if not claimed:
            continue
        try:
            bot.send(chat,body)
        except BotFailure as error:
            if error.status == 403:
                alerts.unsubscribe(conn,owner)
                continue
            if error.status == 429:
                with conn:
                    conn.execute("DELETE FROM notified WHERE owner=? AND ref=?",(owner,ref))
            raise
        sent += 1
        if sent>=limit:
            break
    return sent


def run():
    path = Path(os.environ["K101_DB"]).resolve(strict=True)
    conn = sqlite3.connect(path,timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    bot = Telegram(os.environ["K101_BOT_TOKEN"])
    if bot.call("getMe")["username"].lower() != os.environ["K101_BOT_NAME"].lower():
        raise ValueError("Wrong bot identity")
    refresh_at = 0
    valid = False
    while True:
        try:
            if time.monotonic() >= refresh_at:
                refresh_at = time.monotonic()+180
                valid = False
                feed = request_json("asherbakov.ru","/kabinet101/feed.json")
                alerts.sync_programme(conn,feed["events"])
                with conn:
                    conn.execute("DELETE FROM pairing WHERE expires<=?",(time.time(),))
                    conn.execute("DELETE FROM session WHERE expires<=?",(time.time(),))
                valid = not feed.get("unavailable")
            poll(conn,bot)
            if valid:
                deliver(conn,bot)
        except BotFailure as error:
            print("Remote status",error.status,flush=True)
            time.sleep(max(10,error.wait))
        except (OSError,http.client.HTTPException,ValueError,TypeError,KeyError,sqlite3.Error) as error:
            # URLs, full errors, response bodies and user identifiers must not enter logs.
            print("Worker error",type(error).__name__,flush=True)
            time.sleep(10)


if __name__=="__main__":
    run()
