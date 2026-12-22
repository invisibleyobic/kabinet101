import os
import re
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch

from . import alerts, worker
from .app import create_app
from .test_service import BASE, FORM

PAST = dict(key="past",name="Rave",artists="Neriya, Aki",day="2025-01-02",clock="21:00",end="2025-01-03T08:00+03:00")
NEXT = dict(key="next",name="Future",artists="NERIYA, AKI, NEXT",day="2090-10-10",clock="23:00",end="2090-10-11T08:00+03:00")


def msg(command,chat=23):
    return {"text":command,"chat":{"type":"private","id":chat},"from":{"id":chat}}


class Alerts(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        env = patch.dict(os.environ,K101_DB=d.name+"/test.sqlite",K101_BOT_NAME="K101testbot",
                         K101_ORIGIN=BASE,K101_ONE_PROXY="0")
        env.start()
        self.addCleanup(env.stop)
        self.app = create_app()
        self.app.testing = True
        self.web = self.app.test_client()
        self.b = self.app.test_client()
        self.db = sqlite3.connect(os.environ["K101_DB"])
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        alerts.sync_programme(self.db,[PAST,NEXT])
        self.assertEqual(self.post("/join?show=past",FORM).location,"/?show=past")
        self.post("/join",dict(FORM,login="other"),self.b)

    def post(self,path,data=None,user=None):
        return (user or self.web).post(path,base_url=BASE,headers={"Origin":BASE},data=data or {})

    def start(self):
        html = self.post("/telegram/begin").text
        return "/start "+re.search(r"start=([A-Za-z0-9_-]{43})",html)[1]

    def pair(self):
        challenge = self.start()
        reply = alerts.handle_private(self.db,msg(challenge))
        return challenge,dict(code=re.search(r"\d{8}",reply)[0],consent="yes")

    def test_account_scope_and_opt_in(self):
        owner = self.db.execute("SELECT id FROM member WHERE login=?",(FORM["login"],)).fetchone()[0]
        self.post("/favourite",dict(show="past",owner="other"))
        self.post("/favourite",dict(show="not-in-programme"))
        self.post("/favourite",dict(show="past",owner=owner,action="remove"),self.b)
        self.assertEqual([x[0] for x in self.db.execute("SELECT owner FROM favourite")],[owner])
        self.assertNotIn(owner,self.b.get("/?id="+owner,base_url=BASE).text)
        self.assertFalse(list(alerts.matches(self.db,0)))
        command,form = self.pair()
        self.assertEqual(self.post("/telegram/confirm",form,self.b).status_code,400)
        self.assertEqual(self.post("/telegram/confirm",dict(code=form["code"])).status_code,400)
        self.assertEqual(self.post("/telegram/confirm",form).status_code,303)
        self.assertEqual(self.post("/telegram/confirm",form).status_code,400)
        self.assertNotIn(form["code"],alerts.handle_private(self.db,msg(command)))
        self.assertEqual(self.db.execute("SELECT owner FROM subscription").fetchone()[0],owner)
        self.post("/telegram/stop")
        self.assertFalse(self.db.execute("SELECT 1 FROM subscription").fetchone())

    def test_pairing_expires_and_is_session_bound(self):
        challenge=self.start()
        self.assertIsNone(alerts.handle_private(self.db,dict(msg(challenge),chat=dict(type="group",id=23))))
        self.assertIsNone(alerts.handle_private(self.db,dict(msg(challenge),**{"from":{"id":24}})))
        command,form=self.pair()
        with patch("time.time",return_value=__import__("time").time()+605):
            self.assertEqual(self.post("/telegram/confirm",form).status_code,400)
        command,form=self.pair()
        for _ in range(5):
            self.post("/telegram/confirm",dict(code="invalid",consent="yes"))
        self.assertEqual(self.post("/telegram/confirm",form).status_code,400)
        _,form=self.pair()
        self.post("/logout")
        self.assertEqual(self.post("/telegram/confirm",form).status_code,401)
        self.post("/login",FORM)
        self.assertEqual(self.post("/telegram/confirm",form).status_code,400)

    def test_notifications(self):
        extra=dict(PAST,key="past2",name="Friday")
        unrelated=dict(NEXT,key="other",artists="AKIRA")
        alerts.sync_programme(self.db,[PAST,extra,NEXT,unrelated])
        self.post("/favourite",dict(show="past"))
        self.post("/favourite",dict(show="past2"))
        _,form=self.pair()
        self.post("/telegram/confirm",form)
        bot=Mock()
        self.assertEqual(worker.deliver(self.db,bot),1)
        cid,text=bot.send.call_args.args
        self.assertEqual(cid,23)
        self.assertIn("NERIYA, AKI",text)
        self.assertIn("10.10.2090 в 23:00",text)
        self.assertNotIn("AKIRA",text)
        self.assertEqual(worker.deliver(self.db,bot),0)
        bot.call.return_value=[dict(update_id=120,message=msg("/stop"))]
        worker.poll(self.db,bot)
        self.assertEqual(self.db.execute("SELECT offset FROM bot_state").fetchone()[0],121)
        alerts.sync_programme(self.db,[dict(NEXT,key="another")])
        self.assertEqual(worker.deliver(self.db,bot),0)

    def test_retry_limit_and_block(self):
        self.post("/favourite",dict(show="past"))
        _,form=self.pair()
        self.post("/telegram/confirm",form)
        bot=Mock()
        bot.send.side_effect=worker.BotFailure(429,15)
        with self.assertRaises(worker.BotFailure):
            worker.deliver(self.db,bot)
        bot.send.side_effect=worker.BotFailure(403)
        self.assertEqual(worker.deliver(self.db,bot),0)
        self.assertFalse(self.db.execute("SELECT 1 FROM subscription").fetchone())
