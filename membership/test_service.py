import io
import json
import os
import sqlite3
import subprocess
import tempfile
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from .app import create_app
from .balance import sync

BASE = "https://cards.example.org"
FORM = dict(login="guest_101", password="Example password for testing only")


class Membership(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        env = patch.dict(os.environ, K101_ORIGIN=BASE, K101_DB=str(self.root/"test.sqlite"),
                         K101_PASS_TYPE="", K101_ONE_PROXY="0")
        env.start()
        self.addCleanup(env.stop)
        self.app = create_app()
        self.app.testing = True
        self.client = self.app.test_client()

    def post(self, url, data=FORM, origin=BASE):
        return self.client.post(url, base_url=BASE, data=data, headers={"Origin": origin})

    def get(self, url="/"):
        return self.client.get(url, base_url=BASE)

    def test_auth(self):
        self.assertEqual(self.get("/card.pkpass").status_code, 401)
        self.assertEqual(self.post("/join", origin="https://elsewhere.org").status_code, 403)
        self.assertEqual(self.post("/join", dict(FORM,password="short")).status_code, 400)
        response = self.post("/join", dict(FORM,points="1000000"))
        self.assertEqual(response.status_code, 303)
        for flag in ["HttpOnly", "Secure", "SameSite=Lax", "__Host-k101"]:
            self.assertIn(flag, response.headers["Set-Cookie"])
        home = self.get()
        self.assertIn("no-store", home.headers["Cache-Control"])
        self.assertNotIn("Баланс", home.text)
        self.assertEqual(self.get("/card.pkpass").status_code, 404)
        con = sqlite3.connect(os.environ["K101_DB"])
        number, stored = con.execute("SELECT id,password_hash FROM member").fetchone()
        con.close()
        self.assertTrue(stored.startswith("$argon2id$"))
        self.assertIn(number, home.text)
        self.assertTrue(sync(number, 152, 100000))
        self.assertFalse(sync(number, 0, 100000))
        self.assertFalse(sync(number, 300, 50000))
        self.assertIn("<strong>152</strong>", self.get().text)
        self.assertEqual(self.post("/logout", origin="null").status_code, 403)
        self.assertEqual(self.post("/logout").status_code, 303)
        self.assertNotIn(number, self.get().text)
        self.assertEqual(self.post("/login", dict(FORM,password="An incorrect password")).status_code, 401)
        self.assertEqual(self.post("/login").status_code, 303)
        self.assertIn(number, self.get().text)
        self.client = self.app.test_client()
        self.assertEqual(self.post("/join",dict(FORM,login="other")).status_code,303)
        self.assertNotIn(number,self.get().text)
        self.assertNotIn("Баланс",self.get().text)

    def test_limits(self):
        for _ in range(8):
            self.assertEqual(self.post("/login",dict(FORM,password="a")).status_code,400)
        self.assertEqual(self.post("/login").status_code,429)

    def test_pkpass(self):
        # Ephemeral test chain only. The production signer needs Apple-issued certificates.
        now = datetime.now(timezone.utc)
        ca_name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"Test CA")])
        ca = rsa.generate_private_key(65537,2048)
        key = rsa.generate_private_key(65537,2048)
        subject = x509.Name([x509.NameAttribute(NameOID.USER_ID,"pass.org.example"),
                             x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME,"TESTTEAM")])
        def cert(name, signer):
            return (x509.CertificateBuilder().subject_name(name).issuer_name(ca_name)
                .public_key(signer.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now-timedelta(days=1)).not_valid_after(now+timedelta(days=1))
                .add_extension(x509.BasicConstraints(ca=name==ca_name,path_length=None),critical=True)
                .sign(ca,hashes.SHA256()).public_bytes(serialization.Encoding.PEM))
        for name, value in [("WWDR",cert(ca_name,ca)),("CERT",cert(subject,key)),
                            ("KEY",key.private_bytes(serialization.Encoding.PEM,
                             serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))]:
            (self.root/name).write_bytes(value)
            os.environ["K101_"+name]=str(self.root/name)
        os.environ.update(K101_PASS_TYPE="pass.org.example",K101_TEAM="TESTTEAM",K101_KEY_PASSWORD="")
        self.post("/join")
        response=self.get("/card.pkpass")
        self.assertEqual(response.status_code,200)
        with zipfile.ZipFile(io.BytesIO(response.data)) as archive:
            info=json.loads(archive.read("pass.json"))
            self.assertIn(info["serialNumber"], self.get().text)
            self.assertNotIn("password",str(info))
            for name in ["signature","manifest.json"]:
                (self.root/name).write_bytes(archive.read(name))
            self.assertIn("icon@2x.png", json.loads(archive.read("manifest.json")))
        subprocess.run(["openssl","cms","-verify","-binary","-inform","DER","-in","signature",
                        "-content","manifest.json","-CAfile","WWDR","-purpose","any"],
                       cwd=self.root, capture_output=True, check=True)
