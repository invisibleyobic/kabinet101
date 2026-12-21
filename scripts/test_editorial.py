from datetime import datetime
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET

import editorial
import update
from test_update import post


class EditorialTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.fromisoformat("2026-12-20T15:00:00+03:00")
        self.posts = json.loads(Path(__file__).with_name("seed.json").read_text())
        self.routes = {}
        self.events, self.clips = update.organize(self.posts, routes=self.routes)
        self.cards = editorial.notices(self.posts, self.now, self.routes)

    def test_deadline_is_not_a_party(self):
        self.assertEqual(len(self.cards), 1)
        self.assertEqual(self.cards[0]["title"], "NEW FACES")
        self.assertEqual(len(self.cards[0]["sources"]), 2)
        self.assertNotIn("2026-12-25", {e["day"] for e in self.events})
        self.assertEqual(len(self.events), 10)
        self.assertEqual(len({e["key"] for e in self.events}), 10)
        self.assertEqual(len(self.clips), 6)

    def test_feed_boundary_and_expiry(self):
        xml = editorial.rss(self.events, self.cards, self.now)
        items = ET.fromstring(xml).findall("./channel/item")
        self.assertEqual([x.findtext("title") for x in items], ["NEW FACES"])
        self.assertNotIn(b".mp4", xml)
        midnight = datetime.fromisoformat("2026-12-25T21:00:00Z")
        self.assertFalse(editorial.notices(self.posts, midnight, self.routes))
        self.assertFalse(ET.fromstring(editorial.rss([], self.cards, midnight)).findall("./channel/item"))

    def test_repost_one_rss_guid(self):
        a = post("post1","A & B\nВечеринка 23.12 22:00")
        b = dict(post("post2",a["body"]), source="Instagram")
        events, _ = update.organize([a,b])
        self.assertEqual(len(events),1)
        item = ET.fromstring(editorial.rss(events, [], self.now)).find("./channel/item")
        self.assertEqual(item.findtext("title"),"A & B")
        self.assertNotIn("Вечеринка",item.findtext("description"))
        self.assertEqual(item.findtext("category"),"event")

    def test_keep_on_site_only(self):
        with patch.dict(editorial.RULES, noRss=["new-faces-2026"]):
            cards = editorial.notices(self.posts, self.now, self.routes)
            self.assertTrue(cards)
            self.assertFalse(ET.fromstring(editorial.rss([],cards,self.now)).findall("./channel/item"))

    def test_fail_closed(self):
        for text in ["Дедлайн подачи на вечеринку 24.12 19:00", "Аренда зала 25.12 15:00",
                     "Open Call 18.12 19:00", "Концерт 20.12", "Отмена вечеринки 25.12 20:00",
                     "Видеоотчёт 19.12 23:00", "Встреча редакции 24.12 18:00"]:
            with self.subTest(text=text):
                self.assertEqual(update.classify(post("unknown",text))[0],"review")
        for text in ["NERIYA","10 минут дайте нам","начинаем в 4","Таймтейбл на сегодня",
                     "#nosite Вечеринка 22.12 23:00"]:
            self.assertEqual(update.classify(post("unknown",text))[0],"ignore")

    def test_clip_needs_manual_approval_even_with_artist_and_time(self):
        clip = dict(post("1159","RODJET"), kind="video", video="media/new.mp4",
                    date="2026-12-19T23:15:00+03:00")
        event = next(p for p in self.posts if p["id"]=="DhBPclyBjG_")
        review = {}
        self.assertFalse(update.organize([event,clip],review)[1])
        self.assertIn(clip["url"],review)
        with patch.dict(editorial.RULES, reports=["1159"]):
            self.assertEqual(len(update.organize([event,clip])[1]),1)
            self.assertFalse(update.organize([event,clip | dict(video="")])[1])
            self.assertFalse(update.organize([event,clip | dict(source="Instagram")])[1])
        self.assertEqual({p["id"] for p in self.clips},set(editorial.RULES["reports"]))

    def test_manual_hide_and_closed_call(self):
        self.assertEqual(update.classify(post("1129","Вечеринка 24.12 23:00"))[0],"ignore")
        src = next(p for p in self.posts if p["id"]=="1124")
        src["body"] = "Набор закрыт"
        routes = {}
        update.organize(self.posts, routes=routes)
        self.assertFalse(editorial.notices(self.posts,self.now,routes))

    def test_only_requested_archive_id_recovered(self):
        clip = dict(post("1200",""), kind="video", clip="https://example.org/a", thumb="")
        other = dict(post("1199",""), kind="video")
        with patch.dict(editorial.RULES, reports=["1200"]), patch.object(
                update,"fetch_posts",return_value=[other,clip]) as fetch:
            incoming, posts = {}, {}
            update.approved_archive(posts,incoming)
            fetch.assert_called_once_with(update.TG+"?before=1201",update.telegram)
            self.assertEqual(list(incoming.values()),[clip])
            self.assertNotIn("clip",next(iter(posts.values())))
            update.approved_archive(posts,incoming)
            fetch.assert_called_once()
