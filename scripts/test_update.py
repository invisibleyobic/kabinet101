import unittest
import json
from update import organize, event, review_reason, telegram, via_club_site, group_nights


def post(pid, text):
    return dict(id=pid, body=text, source="Telegram" if pid.isdigit() else "Instagram",
                url="https://example.org/"+pid, date="2026-12-15T08:00:00+03:00", kind="photo")


class ProgramTests(unittest.TestCase):
    def test_channels(self):
        events, feed = organize([post("1260","SOUND\n17 декабря 23:00\nВход 500"),
                                 post("A","SOUND\n17.12/23:00\nВход 500"),
                                 post("1261","SOUND\n18.12/23:00"),
                                 post("1262","SOUND\n17.12/21:00")])
        self.assertEqual([len(e["sources"]) for e in events], [1,2,1])
        self.assertFalse(feed)

    def test_archive(self):
        events, feed = organize([post(i,"") for i in ("1108","DgXGY0KoW_F","DgaS1d1Ao08")])
        self.assertEqual(len(events),1)
        self.assertEqual(events[0]["day"],"2026-12-05")
        self.assertEqual(len(events[0]["sources"]),3)

    def test_conflict(self):
        for text in ("Рейв 19 декабря, вход 300, 19.11 | 22:00","Старт 31.02 22:00", "Вход 500, старт 23:00", "Вечеринка 18/12 | 19/12 23:00"):
            p = post("12",text)
            self.assertTrue(review_reason(p))
            self.assertEqual(organize([p]), ([],[]))

    def test_unconfirmed_same_slot(self):
        review = {}
        events, feed = organize([post("42","NIGHT 19.12 23:00"), post("B","SOUND 19.12 23:00")],review)
        self.assertEqual(len(events),1)
        self.assertIn("https://example.org/42", review)
        self.assertFalse(feed)

    def test_reports(self):
        note=post("21","Фотоотчёт 15.12 21:30")
        review = {}
        self.assertEqual(organize([note], review),([], []))
        self.assertIn(note["url"], review)
        self.assertEqual(organize([post("22","NERIYA")])[0],[])

    def test_timezone(self):
        self.assertEqual(event(post("31","Старт завтра 00:30"))["day"],"2026-12-16")
        self.assertEqual(event(post("32","New Year 01/01 01:30"))["day"],"2027-01-01")
        e=event(post("33","Вход 18.12 23:00–08:00"))
        self.assertEqual(e["end"],"2026-12-19T08:00:00+03:00")

    def test_backup(self):
        data = {"demo":False, "unavailable":[], "announcements":[
            {**post("abc","Night"),"url":"https://www.instagram.com/p/abc/","photo":"/media/abc.webp"},
            {**post("bad","False"),"url":"https://example.com/p/bad/"}]}
        result = list(via_club_site(json.dumps(data)))
        self.assertEqual([p["id"] for p in result],["abc"])
        self.assertTrue(result[0]["thumb"].endswith("/media/abc.webp"))
        data["unavailable"] = ["Instagram"]
        with self.assertRaises(ValueError):
            list(via_club_site(json.dumps(data)))

    def test_lineup(self):
        p = post("18","SHIFT\nЛайнап: Neriya / Freaknofreak / NERIYA\n19.12 23:00")
        self.assertEqual(event(p)["artists"],"NERIYA, FREAKNOFREAK")
        self.assertFalse(event(post("19","SHIFT\n19.12 23:00"))["artists"])

    def test_round(self):
        raw='<div class="tgme_widget_message" data-post="club/13"><div class="tgme_widget_message_roundvideo_player"><video src="clip"></video></div><time datetime="2026-12-12T13:00:00Z"></time></div>'
        self.assertEqual(next(telegram(raw))["kind"],"round")

    def test_night_rollover(self):
        clips = [dict(id=str(i),date="2026-12-05T"+time+"+00:00",kind="video",video="file.mp4")
                 for i,time in enumerate(["10:10", "02:30", "00:10"])]
        groups = group_nights(clips + [dict(kind="note"),dict(kind="video")],
                              [dict(key="night",day="2026-12-04")])
        self.assertEqual(groups[1],dict(day="2026-12-04",event="night",clips=["2","1"]))
        self.assertIsNone(groups[0]["event"])
