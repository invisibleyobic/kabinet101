"""Private membership service on a dedicated HTTPS origin. Never publish under docs/."""
import hashlib
import os
import re
import secrets
import sqlite3
import time
from pathlib import Path
from urllib.parse import urlsplit

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from flask import Flask, abort, g, redirect, render_template, request, send_file, url_for
from werkzeug.middleware.proxy_fix import ProxyFix

from . import alerts
from .wallet import make_pass, wallet_available

COOKIE = "__Host-k101"
TTL = 7 * 86400
ph = PasswordHasher()
DUMMY = ph.hash(secrets.token_hex(32))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def db():
    if "db" not in g:
        g.db = sqlite3.connect(g.path, timeout=5)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db


def create_app():
    app = Flask(__name__)
    bot = os.getenv("K101_BOT_NAME","")
    if bot and not re.fullmatch(r"[A-Za-z0-9_]{2,29}bot",bot,re.I):
        raise ValueError("Invalid public bot username")
    origin = os.environ["K101_ORIGIN"]
    if not re.fullmatch(r"https://[a-z0-9.-]+(:[0-9]+)?", origin):
        raise ValueError("Set the exact HTTPS origin without a trailing slash")
    path = Path(os.environ["K101_DB"]).resolve()
    if Path(__file__).resolve().parents[1] in path.parents:
        raise ValueError("Keep the database outside this checkout")
    app.config.update(MAX_CONTENT_LENGTH=4096, TRUSTED_HOSTS=[urlsplit(origin).hostname])
    if os.getenv("K101_ONE_PROXY") == "1":
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)

    @app.teardown_appcontext
    def close_db(_error):
        if "db" in g:
            g.db.close()

    with app.app_context():
        g.path = path
        db().executescript("""
        CREATE TABLE IF NOT EXISTS member(
          id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
          points INTEGER CHECK(points>=0), updated_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS session(
          token TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
          expires INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS throttle(
          key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
        );
        """)
        alerts.install(db())

    @app.before_request
    def protect():
        g.path = path
        if not request.is_secure or request.host_url.rstrip("/") != origin:
            abort(400)
        if request.method == "POST" and request.headers.get("Origin") != origin:
            abort(403)

    @app.after_request
    def headers(response):
        response.headers.update({
            "Cache-Control": "private, no-store",
            "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; "
                                       "base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin",
            "X-Frame-Options": "DENY",
            "Strict-Transport-Security": "max-age=31536000",
        })
        return response

    def token():
        return digest(request.cookies.get(COOKIE, ""))

    def member():
        return db().execute("""
            SELECT id, login, points, datetime(updated_at,'unixepoch','+3 hours') as updated
            FROM member JOIN session ON member.id=session.member_id
            WHERE token=? AND expires>?
        """, (token(), time.time())).fetchone()

    def selected():
        ref = request.args.get("show","")
        return ref if re.fullmatch(r"[A-Za-z0-9._-]{1,100}",ref) else None

    def screen(user=None, register=False, error=None, challenge=None):
        info = {}
        if user:
            owner = user["id"]
            info["linked"] = db().execute("SELECT 1 FROM subscription WHERE owner=?",(owner,)).fetchone()
            info["pending"] = db().execute("SELECT 1 FROM pairing WHERE session_hash=? AND expires>?",
                                           (token(),time.time())).fetchone()
            info["saved"] = db().execute("SELECT * FROM favourite WHERE owner=? ORDER BY ends DESC",
                                         (owner,)).fetchall()
            info["choices"] = db().execute("""SELECT * FROM programme WHERE ref NOT IN
                (SELECT ref FROM favourite WHERE owner=?) ORDER BY (ref=?) DESC, starts DESC""",
                (owner,selected())).fetchall()
        return render_template("card.html", user=user, register=register, bot=bot, challenge=challenge,
                               wallet=wallet_available(), error=error, chosen=selected(), **info)

    @app.post("/favourite")
    def favourite():
        user = member()
        if not user:
            abort(401)
        ref = request.form.get("show","")
        with db() as conn:
            if request.form.get("action") == "remove":
                conn.execute("DELETE FROM favourite WHERE owner=? AND ref=?", (user["id"],ref))
            else:
                conn.execute("""INSERT OR IGNORE INTO favourite(owner,ref,title,artists,ends)
                    SELECT ?,ref,title,artists,ends FROM programme WHERE ref=?""", (user["id"],ref))
        return redirect("/", code=303)

    @app.post("/telegram/<any(begin,confirm,stop):action>")
    def telegram(action):
        user = member()
        if not user:
            abort(401)
        if action == "stop":
            alerts.unsubscribe(db(),user["id"])
        elif not bot:
            abort(404)
        elif action == "begin":
            return screen(user,challenge=alerts.begin_pair(db(),token()))
        elif request.form.get("consent") != "yes" or not alerts.confirm(db(),token(),request.form.get("code","")):
            return screen(user,error="Проверь код и согласие. Если код устарел, запроси новую ссылку."),400
        return redirect("/",code=303)

    @app.get("/")
    def home():
        return screen(member(), request.args.get("mode") == "join")

    @app.post("/<any(login,join):action>")
    def auth(action):
        join = action == "join"
        login = request.form.get("login", "").strip().lower()
        password = request.form.get("password", "")
        now = int(time.time())
        conn = db()
        # Persist throttling across workers. The proxy must overwrite forwarded IPs.
        with conn:
            conn.execute("DELETE FROM throttle WHERE expires<=?", (now,))
            for scope, limit in [("ip:"+request.remote_addr, 24), ("name:"+login, 8)]:
                hits = conn.execute("""INSERT INTO throttle VALUES (?,1,?)
                    ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits""",
                    (digest(scope), now+900)).fetchone()[0]
                if hits > limit:
                    return screen(register=join, error="Слишком много попыток. Повторите через 15 минут."), 429
        if not re.fullmatch(r"[a-z0-9_]{3,30}", login) or not 15 <= len(password) <= 128:
            return screen(register=join, error="Проверьте длину пароля и формат логина."), 400
        if join:
            number = secrets.token_hex(12).upper()
            try:
                with conn:
                    conn.execute("INSERT INTO member(id,login,password_hash) VALUES(?,?,?)",
                                 (number, login, ph.hash(password)))
            except sqlite3.IntegrityError:
                return screen(register=True, error="Не удалось оформить карту. Попробуйте другой логин."), 409
        else:
            row = conn.execute("SELECT id,password_hash FROM member WHERE login=?", (login,)).fetchone()
            try:
                ph.verify(row["password_hash"] if row else DUMMY, password)
            except VerifyMismatchError:
                return screen(error="Неверный логин или пароль."), 401
            if row is None:
                abort(401)
            number = row["id"]
        raw = secrets.token_urlsafe(32)
        with conn:
            conn.execute("DELETE FROM session WHERE expires<=? OR token=?", (now, token()))
            conn.execute("INSERT INTO session VALUES(?,?,?)", (digest(raw), number, now+TTL))
        response = redirect(url_for("home",show=selected()), code=303)
        response.set_cookie(COOKIE, raw, max_age=TTL, secure=True, httponly=True, samesite="Lax")
        return response

    @app.post("/logout")
    def logout():
        with db() as conn:
            conn.execute("DELETE FROM session WHERE token=?", (token(),))
        response = redirect("/", code=303)
        response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="Lax")
        return response

    @app.get("/card.pkpass")
    def wallet():
        user = member()
        if user is None:
            abort(401)
        if not wallet_available():
            abort(404)
        return send_file(make_pass(user["id"], origin), mimetype="application/vnd.apple.pkpass",
                         download_name="K101.pkpass", as_attachment=True)

    return app
