"""Read only public watched-list pages and look up exact IDs in the bundled catalog."""

import json
import re
import time
from collections import Counter
from datetime import datetime, timezone
from functools import lru_cache
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

REPORT_VERSION = 4
CATALOG = Path(__file__).resolve().parents[1] / "web/data/locations.json"
PAGE_SIZE = 15
PAGE_BYTES = 1_000_000
PAGE_INTERVAL = 1.5
_last_request = 0.0
UNREADABLE = "The public watch list is unavailable or has changed. Please try again later."


def normalize_douban_id(raw):
    value = raw.strip()
    if value.startswith(("https://", "http://")):
        url = urlsplit(value)
        path = url.path.strip("/").split("/")
        if (url.hostname in {"www.douban.com", "movie.douban.com", "douban.com"}
                and len(path) >= 2 and path[0] == "people"):
            value = path[1]
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", value):
        raise ValueError("Please enter a valid Douban ID or profile URL.")
    return value


class NoRedirect(HTTPRedirectHandler):
    # A redirect may lead to a login or challenge. Do not follow it.
    def redirect_request(self, *args):
        return None


def fetch_page(user_id, offset):
    global _last_request
    delay = PAGE_INTERVAL - (time.monotonic() - _last_request)
    if delay > 0:
        time.sleep(delay)
    url = f"https://movie.douban.com/people/{normalize_douban_id(user_id)}/collect"
    if offset:
        url += f"?start={offset}&sort=time&mode=grid&filter=all&type=all"
    request = Request(url, headers={
        "Accept": "text/html", "Accept-Language": "zh-CN", "User-Agent": "MovieGlobe/1.0",
    })
    _last_request = time.monotonic()
    try:
        with build_opener(NoRedirect()).open(request, timeout=15) as response:
            raw = response.read(PAGE_BYTES + 1)
            if len(raw) > PAGE_BYTES or response.status != 200:
                raise ValueError(UNREADABLE)
            return raw.decode("utf-8")
    except HTTPError as exc:
        if exc.code == 404:
            raise ValueError("Douban could not find that profile.") from exc
        if exc.code in (301, 302, 303, 307, 308, 403, 429):
            raise ValueError("Douban restricted this request. Import stopped. Please try later.") from exc
        raise ValueError(UNREADABLE) from exc
    except (URLError, OSError, UnicodeError) as exc:
        raise ValueError(UNREADABLE) from exc


class WatchList(HTMLParser):
    """Collect only the title, year, subject ID and poster from each public row."""

    def __init__(self):
        super().__init__()
        self.rows = []
        self.heading = ""
        self.capture = ""
        self.next_offset = None
        self.row = None

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        classes = (fields.get("class") or "").split()
        href = fields.get("href") or ""
        if tag == "h1":
            self.capture = "heading"
        elif tag == "link" and fields.get("rel") == "next":
            self.next_offset = parse_qs(urlsplit(href).query).get("start", [None])[0]
        elif tag == "div" and "comment-item" in classes:
            self.row = {"title": "", "year": "", "cover_url": ""}
            self.rows.append(self.row)
        elif self.row is not None:
            if tag == "a":
                match = re.match(r"https://movie\.douban\.com/subject/(\d+)/", href)
                if match:
                    self.row["douban_id"] = match[1]
            elif tag == "img":
                src = fields.get("src") or ""
                if re.fullmatch(r"https://img\d*\.doubanio\.com/view/[^?\s]{1,210}", src):
                    self.row["cover_url"] = src
            elif tag == "em" and not self.row["title"]:
                self.capture = "title"
            elif tag == "li" and "intro" in classes:
                self.capture = "year"

    def handle_data(self, text):
        if self.capture == "heading":
            self.heading += text
        elif self.row is not None and self.capture == "title":
            self.row["title"] += text
        elif self.row is not None and self.capture == "year":
            match = re.match(r"\s*((?:18|19|20)\d{2})\b", text)
            self.row["year"] = int(match[1]) if match else None

    def handle_endtag(self, tag):
        if tag == "li" and self.capture == "year":
            self.row = None  # Ignore the rest of the item, including private writing.
        if tag in ("li", "em", "h1"):
            self.capture = ""


def parse_page(html, offset):
    page = WatchList()
    page.feed(html)
    page.close()
    heading = re.search(r"看过的(?:影视|电影)\s*[(（](\d+)[)）]", page.heading)
    if not heading:
        raise ValueError(UNREADABLE)
    total = int(heading[1])
    if total > 100_000 or offset > total or len(page.rows) > min(total - offset, PAGE_SIZE):
        raise ValueError(UNREADABLE)
    if offset + PAGE_SIZE < total and page.next_offset != str(offset + PAGE_SIZE):
        raise ValueError(UNREADABLE)
    for row in page.rows:
        row["title"] = " ".join(row["title"].split()).split(" / ", 1)[0]
        if not row.get("douban_id") or not row["title"]:
            raise ValueError(UNREADABLE)
    return total, page.rows


@lru_cache(maxsize=1)
def location_index():
    return {row[0]: row for row in json.loads(CATALOG.read_text(encoding="utf-8")) if row[0]}


def run_pipeline(douban_id, progress_callback=None):
    user_id = normalize_douban_id(douban_id)
    progress = progress_callback or (lambda percent, message: None)
    progress(2, "Reading the public watched list.")
    index = location_index()
    seen = set()
    matched = []
    offset, expected = 0, None
    while True:
        total, rows = parse_page(fetch_page(user_id, offset), offset)
        if expected is not None and expected != total:
            raise ValueError("The list changed during import. Please start again.")
        expected = total
        for row in rows:
            subject = row["douban_id"]
            if subject in seen:
                raise ValueError("The list changed during import. Please start again.")
            seen.add(subject)
            entry = index.get(subject)
            if entry:
                matched.append({
                    **row, "id": subject, "year": row["year"] or entry[2],
                    "lat": entry[3], "lng": entry[4], "location_name": entry[5],
                    "wikidata_id": entry[6],
                })
        # Some positions may be hidden, so a short page does not end pagination.
        offset += PAGE_SIZE
        percent = min(97, 2 + int(95 * offset / max(1, total)))
        progress(percent, f"Read {len(seen)} public titles. Located {len(matched)}.")
        if offset >= total:
            break
    if not seen:
        raise ValueError("No public watched titles were found.")
    if not matched:
        raise ValueError("No watched title matched a filming location in this catalog.")

    places = Counter(row["location_name"] for row in matched)
    progress(100, "Report is ready.")
    return {
        "report_version": REPORT_VERSION,
        "douban_id": user_id,
        "title": f"Movie Globe for {user_id}",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "movie_count": len(seen),
        "point_count": len(matched),
        "location_count": len(places),
        "top_locations": [{"name": name, "count": count} for name, count in places.most_common(8)],
        "movies": matched,
    }
