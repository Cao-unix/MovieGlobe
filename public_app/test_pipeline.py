"""Public-list importer tests. Run from the root with python -m unittest public_app.test_pipeline."""

import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from . import pipeline


def page(subject, total=1, link=""):
    return f"""
    <h1>Example看过的影视({total})</h1>
    <div class="item comment-item">
      <a href="https://movie.douban.com/subject/{subject}/">
        <img src="https://img1.doubanio.com/view/photo/test.jpg">
      </a>
      <li class="title"><em>测试 &amp; 标题 / Test</em></li>
      <li class="intro">2021-10-10</li>
      <span class="comment">do not retain</span>
    </div>{link}
    """


class ImportTests(unittest.TestCase):
    def test_profile(self):
        self.assertEqual(pipeline.normalize_douban_id("https://www.douban.com/people/a-1/"), "a-1")
        for value in ("", "../path", "https://other.example/people/user/", "user?next=test"):
            with self.assertRaises(ValueError):
                pipeline.normalize_douban_id(value)

    def test_short_page_and_exact_id(self):
        # Both rows have the same title. Only the second ID belongs to the catalog.
        html = [page("10", 16, '<link rel="next" href="?start=15&amp;sort=time">'), page("11", 16)]
        catalog = {"11": ["11", "Test", 2021, 10.5, 30.5, "Place", "Q1", ""]}
        with patch.object(pipeline, "location_index", return_value=catalog), \
                patch.object(pipeline, "fetch_page", side_effect=html) as read:
            result = pipeline.run_pipeline("demo")
        self.assertEqual(read.call_args.args, ("demo", 15))
        self.assertEqual((result["movie_count"], result["point_count"]), (2, 1))
        self.assertEqual(result["movies"][0]["title"], "测试 & 标题")
        self.assertEqual(result["movies"][0]["douban_id"], "11")
        self.assertEqual(result["movies"][0]["lat"], 10.5)
        self.assertNotIn("do not retain", str(result))

    def test_incomplete_or_restricted_pages(self):
        for html in ("<h1>Sign in</h1>", page("10", 17), page("10", 17, '<link rel="next" href="?start=7">')):
            with self.assertRaises(ValueError):
                pipeline.parse_page(html, 0)

    def test_rate_limit_stops_the_import(self):
        with patch.object(pipeline, "location_index", return_value={}), \
                patch.object(pipeline, "build_opener") as opener, \
                patch.object(pipeline, "_last_request", 0):
            request = opener.return_value.open
            request.side_effect = HTTPError("https://movie.douban.com", 429, "slow down", {}, None)
            with self.assertRaisesRegex(ValueError, "restricted"):
                pipeline.run_pipeline("demo")
            request.assert_called_once()


if __name__ == "__main__":
    unittest.main()
