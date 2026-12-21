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
from flask import Flask, abort, g, redirect, render_template, request, send_file
from werkzeug.middleware.proxy_fix import ProxyFix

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

    def screen(user=None, register=False, error=None):
        return render_template("card.html", user=user, register=register,
                               wallet=wallet_available(), error=error)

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
        response = redirect("/", code=303)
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
