#!/usr/bin/env python3
"""
check.py — fail loudly if csarko.sh regresses on SEO, performance, accessibility,
security headers, or layout.

Usage:
  check.py                        static checks on every page in public/, the docs build, and firebase.json (offline, a few seconds)
  check.py --newest-doc           print research/<slug>.html of the newest doc (or an empty line) and exit
  check.py --live [URL]           + the deployed site: headers, caching, 404, robots, sitemap, www
  check.py --lighthouse [URL]     + Lighthouse, dark and light themes: SEO, Accessibility, Best Practices 100; Performance >= 95
  check.py --observatory [HOST]   + Mozilla HTTP Observatory: grade must be A+
  check.py --admin                instead of the site, the checks of the admin pages
  check.py --pages DIR [--except FILE]... [--no-404] [--language CODE] [--lighthouse URL]
                                  instead of the site, the checks any folder of pages takes: performance,
                                  accessibility, theme, internal links, 404, assets, layout, motion, and no
                                  script that ends in an error; --no-404 says the folder has no 404.html
                                  --language CODE checks the folder as a visitor of that language gets it

Exit status is non-zero if any check FAILs. WARNs are printed but don't fail.
The rules each check protects are explained in .agents/skills/site-quality/SKILL.md.
"""

import base64
import contextlib
import gzip
import hashlib
import html as htmllib
import http.server
import importlib.util
import json
import posixpath
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET  # parses only the repo's own sitemap.xml
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
PUBLIC = ROOT / "public"
SKILL = ROOT / ".agents/skills/site-quality"
SITE = "https://csarko.sh"
CANONICAL = SITE + "/"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# Third-party origins the pages may use, per CSP directive. None: lib-visits' beacon
# goes to this site's own /v, and every script is self-hosted. ANALYTICS mirrors
# build_assets.py's analytics(): {"endpoint": "/v"}, or None when analytics is off.
CONFIG = json.loads((SKILL / "site.json").read_text())
_analytics = CONFIG.get("analytics") or {}
ANALYTICS = {"endpoint": _analytics.get("endpoint", "/v")} if _analytics.get("provider") == "visits" else None
THIRD_PARTY = {"script-src": [], "connect-src": [], "img-src": []}
# The account script of the two accounts addresses (accounts/CONTRACT.md): a folder of pages may load
# it as a script, and nothing else of another host. csarko.sh's own pages may not.
ACCOUNT_SCRIPTS = ("https://accounts.csarko.sh/v1/account.js", "https://accounts-test.csarko.sh/v1/account.js")

# Performance budgets (bytes).
BUDGET_HTML = 50_000
# Other languages run longer than English and take more bytes a letter: how far a page of theirs may go over
# its budget, in per cent.
LANGUAGE_ALLOWANCE = 15
# Where a folder keeps its pages in other languages, one folder a code.
LANGUAGE_ROOT = "l"
BUDGET_FONTS = 100_000
BUDGET_PORTRAIT_AVIF_480 = 25_000
BUDGET_ANY_PORTRAIT = 90_000
BUDGET_SCRIPTS = 10_000  # all JavaScript the page loads, first- and third-party (third-party measured live)
# A place's scene (look/build.mjs), compressed as it is sent: a budget of its own beside the page's, one a landscape.
BUDGET_SCENE = 10_000
# What a single day brings to the scenes (look/days/), fetched by their script on that day only.
BUDGET_DAY = 3_000
# The pages with a scene, and whose.
SCENE_PAGES = {"index.html": "city"}
# The account pages' first page is a whole application (the account, its settings, later purchases and refunds),
# and the lists that the account service and its pages share are 7,200 bytes of it. Since 2026-12-30 each page
# also stands in the window over the store or a title, or hands over to it, and listens for a controller: 40,600 B
# for all that signing in loads, the cabin's scene included.
BUDGET_SCRIPTS_ACCOUNTS = 42_000
# What a page fetches only once somebody points at or presses the thing it is for, by the folder it is in:
# the dancer in the store's logo (fronts/dance). It does not weigh on the page's load, so it has a budget
# of its own, compressed as it is sent. That it never comes by itself is checked in the browser, at each page.
# So has what steers the account pages with a controller (accounts/script/pad.js), fetched once there is one.
SCRIPTS_ASKED_FOR = {"dance/": 24_000, "v1/pad.js": 5_000}
# The account pages' first page holds the profile with its purchases and the two screens of a refund (57,400 B).
# What draws the purchases, client/purchases.js and what it alone loads, comes only once there is something to
# list, so it has a budget of its own, compressed as it is sent.
BUDGET_HTML_ACCOUNT_HOME = 58_000
BUDGET_SCRIPTS_ACCOUNTS_ASKED = 4_500

BUDGET_HTML_DOCS_INDEX = 80_000  # the research index lists every doc with its card, about 1.7 KB each; 29 docs crossed BUDGET_HTML on 2026-10-14
BUDGET_HTML_DOC = 260_000  # a doc page is mostly prose, so long research docs get more room than BUDGET_HTML; the longest, with 146 sources, was 197 KB (55 KB gzipped) and is 210 KB since every doc page carries its contents list, Keep reading block and their rules (2026-10-23); the horror sound doc, 21,000 words and 191 sources, is 251 KB (70 KB gzipped) (2026-10-24)

BUILD_DOCS = SKILL / "scripts/build_docs.mjs"
# Where docs are built and served (DOCS_DIR in docs_lib.mjs), and where they used to be: firebase.json
# 301s /docs and /docs/<slug> to their /research URLs, and --live checks that it still does.
DOCS_DIR = "research"
# Where the list pages of games, apps and films stood (/games, /apps and /film until 2026-10-26, then /projects
# until 2026-12-30): a page left there is stale. public/projects/ keeps each project's stable picture, which share
# cards and READMEs use (build_assets.py).
PROJECTS_DIR = "projects"
# The finished pictures of the store's cards (build_assets.py).
STORE_PICTURES = ROOT / "fronts/pictures.json"
OLD_LIST_DIRS = (PROJECTS_DIR, "games", "apps", "film")
# The store is the one list of games and films: the old list pages of this site lead there for good, and so do the
# hosts whose front page it took, each published by a deploy of its own. A Day Hike release from before 2026-12-27
# would put its 301 from games.'s root to /games back over that: it would end at the store all the same, a step
# longer, and fronts/deploy.sh games puts the root right.
STORE = "https://store.csarko.sh/"
OLD_PAGES = (("projects", STORE), ("apps", STORE), ("games", f"{STORE}#games"), ("film", f"{STORE}#films"))
OLD_HOSTS = (("https://games.csarko.sh/", f"{STORE}#games"), ("https://films.csarko.sh/", f"{STORE}#films"),
             ("https://apps.csarko.sh/", STORE))
LEGACY_DOCS_DIR = "docs"

REQUIRED_HEADERS = {
    "Content-Security-Policy": lambda v: bool(v),
    "X-Content-Type-Options": lambda v: v == "nosniff",
    "X-Frame-Options": lambda v: v == "DENY",
    "Referrer-Policy": lambda v: v in ("strict-origin-when-cross-origin", "strict-origin", "same-origin", "no-referrer"),
    "Permissions-Policy": lambda v: all(f"{x}=()" in v for x in ("camera", "microphone", "geolocation")),
    "Cross-Origin-Opener-Policy": lambda v: v == "same-origin",
}

failures, warnings = [], []


def fail(msg):
    failures.append(msg)
    print(f"  FAIL  {msg}")


def warn(msg):
    warnings.append(msg)
    print(f"  WARN  {msg}")


def ok(msg):
    print(f"  ok    {msg}")


def check(cond, msg):
    (ok if cond else fail)(msg)


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta, self.links, self.imgs, self.sources, self.anchors = {}, [], [], [], []
        self.scripts, self.ids, self.headings, self.jsonld = [], {}, [], []
        self.title = self.lang = self.first_body_child = None
        self.pictures = 0
        self._in_body = self._in_title = self._in_script = False
        self._script_attrs, self._buf = None, ""

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            self.ids[a["id"]] = a
        if self._in_body and self.first_body_child is None:
            self.first_body_child = (tag, a)
        if tag == "body":
            self._in_body = True
        elif tag == "html":
            self.lang = a.get("lang")
        elif tag == "title":
            self._in_title, self._buf = True, ""
        elif tag == "meta":
            key = a.get("property") or a.get("name")
            if key:
                self.meta.setdefault(key, []).append(a.get("content", ""))
        elif tag == "link":
            self.links.append(a)
        elif tag == "img":
            self.imgs.append(a)
        elif tag == "source":
            self.sources.append(a)
        elif tag == "picture":
            self.pictures += 1
        elif tag == "a":
            self.anchors.append(a)
        elif re.fullmatch(r"h[1-6]", tag):
            self.headings.append(int(tag[1]))
        elif tag == "script":
            self._in_script, self._script_attrs, self._buf = True, a, ""

    def handle_endtag(self, tag):
        if tag == "title" and self._in_title:
            self.title, self._in_title = self._buf.strip(), False
        elif tag == "script" and self._in_script:
            if self._script_attrs.get("type") == "application/ld+json":
                self.jsonld.append(self._buf)
            else:
                self.scripts.append((self._script_attrs, self._buf))
            self._in_script = False

    def handle_data(self, data):
        if self._in_title or self._in_script:
            self._buf += data


def parse(path):
    page = Page()
    text = path.read_text(encoding="utf-8")
    page.feed(text)
    return page, text


def image_size(path):
    data = path.read_bytes()
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", data[16:24])
    if data[:2] == b"\xff\xd8":
        i = 2
        while i < len(data):
            marker, length = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack(">HH", data[i + 5:i + 9])
                return w, h
            i += 2 + length
    return None


def local_path(url, public=PUBLIC, address="/"):
    """Map a same-site URL to a file in `public`; None if third-party. A relative URL starts from
    `address`, the page or script that names it. csarko.sh is the same site only for public/."""
    if public == PUBLIC and url.startswith(SITE):
        url = url[len(SITE):]
    elif re.match(r"^(?:[a-z]+:|//)", url):
        return None
    url = url.split("#")[0].split("?")[0]
    rel = posixpath.normpath(posixpath.join(posixpath.dirname(address), url)).lstrip("/")
    return public / (rel or "index.html")


def shown(folder):
    """A folder as a check's message names it."""
    return f"{folder.relative_to(ROOT) if folder.is_relative_to(ROOT) else folder}/"


def origin(url):
    m = re.match(r"^(?:https?:)?//([^/]+)", url)
    return f"https://{m.group(1)}" if m else None


def srcset_urls(value):
    return [part.strip().split()[0] for part in (value or "").split(",") if part.strip()]


def css_of(html):
    return "\n".join(re.findall(r"<style>(.*?)</style>", html, re.S))


def one(page, key):
    vals = page.meta.get(key, [])
    if len(vals) != 1:
        fail(f"<meta {key}> should appear exactly once (found {len(vals)})")
        return None
    return vals[0]


def hosting_entry(cfg, public="public"):
    """firebase.json's hosting entry for one site. The file became a list when
    admin.csarko.sh joined (a second site, `admin/public`); the public site is
    the entry whose `public` folder is `public`."""
    hosting = cfg["hosting"]
    if isinstance(hosting, list):
        return next(h for h in hosting if h.get("public") == public)
    return hosting


def csp_from_config():
    cfg = json.load(open(ROOT / "firebase.json"))
    blocks = hosting_entry(cfg).get("headers", [])
    catch_all = {h["key"]: h["value"] for b in blocks if b.get("source") == "**" for h in b["headers"]}
    return blocks, catch_all


def parse_csp(value):
    return {d.split()[0]: d.split()[1:] for d in (x.strip() for x in (value or "").split(";")) if d}


# ------------------------------------------------------------------------ pages
# Firebase serves public/ with cleanUrls: true and trailingSlash: false, so
# research/x.html is https://csarko.sh/research/x and research/index.html is /research.

def page_kind(rel):
    return {"index.html": "home", "404.html": "404", f"{DOCS_DIR}/index.html": "docs-index"}.get(rel, "doc")


def canonical_for(rel):
    path = rel[:-len(".html")]
    if path == "index":
        return CANONICAL
    if path.endswith("/index"):
        path = path[:-len("/index")]
    return f"{SITE}/{path}"


def served_address(rel):
    """The path Firebase serves a page at."""
    return canonical_for(rel)[len(SITE):]


def resolve_internal(href, public=PUBLIC, where="public/"):
    """(file, None) for a root-relative link Firebase serves directly, or (None, problem)."""
    path = href.split("#")[0].split("?")[0]
    if path == "/":
        return public / "index.html", None
    if path.endswith("/"):
        return None, "has a trailing slash (Firebase redirects it)"
    if path.endswith(".html"):
        return None, "ends in .html (Firebase redirects it to the clean URL)"
    rel = posixpath.normpath("/" + path).lstrip("/")
    for candidate in (public / rel, public / f"{rel}.html", public / rel / "index.html"):
        if candidate.is_file():
            return candidate, None
    return None, f"does not resolve to a file in {where}"


_FILLED_BLOCKS = re.compile(
    r"(<!-- generated:(head|analytics|scene|figure:[a-z0-9-]+/[a-z0-9-]+) -->).*?(<!-- /generated:\2 -->)"
    r"|(/\* generated:fonts \*/).*?(/\* /generated:fonts \*/)", re.S)


def blank_generated(text):
    """Empty the blocks build_assets.py fills, so docs output compares equal before and after it runs."""
    return _FILLED_BLOCKS.sub(lambda m: m.group(1) + m.group(3) if m.group(1) else m.group(4) + m.group(5), text)


def newest_doc(public=PUBLIC):
    """research/<slug>.html of the newest doc (latest published, then smallest slug), or None."""
    found = []
    for p in (public / DOCS_DIR).glob("*.html"):
        if p.name == "index.html":
            continue
        m = re.search(r'<meta property="article:published_time" content="([^"]+)"', p.read_text(encoding="utf-8"))
        if m:
            found.append((m.group(1), p.stem))
    if not found:
        return None
    latest = max(date for date, _ in found)
    return f"{DOCS_DIR}/{min(slug for date, slug in found if date == latest)}.html"


def indexable_pages(public=PUBLIC):
    return (["index.html"]
            + sorted(f"{DOCS_DIR}/{p.name}" for p in (public / DOCS_DIR).glob("*.html")))


# --------------------------------------------------------------------------- SEO

def seo_checks(page, html, rel):
    kind, canonical = page_kind(rel), canonical_for(rel)
    print(f"SEO ({rel})")
    if not page.title:
        fail("missing <title>")
    else:
        (ok if 30 <= len(page.title) <= 65 else warn)(f"title is {len(page.title)} chars (30–65 shows in full)")
    desc = one(page, "description")
    if desc is not None:
        (ok if 70 <= len(desc) <= 160 else warn)(f"meta description is {len(desc)} chars (70–160)")
    check(page.lang, f'html lang="{page.lang}"')

    canon = [l.get("href") for l in page.links if l.get("rel") == "canonical"]
    check(canon == [canonical], f"canonical {canon}")

    for key in ("og:title", "og:description", "og:site_name", "og:image:alt",
                "twitter:title", "twitter:description", "twitter:image:alt"):
        one(page, key)
    want_type = "article" if kind == "doc" else "website"
    if one(page, "og:type") not in (None, want_type):
        fail(f"og:type should be {want_type}")
    if one(page, "og:url") not in (None, canonical):
        fail(f"og:url must equal the canonical URL {canonical}")
    if one(page, "twitter:card") not in (None, "summary_large_image"):
        warn("twitter:card is not summary_large_image")
    og_image = one(page, "og:image")
    if og_image:
        path = local_path(og_image)
        if not og_image.startswith("https://") or not path or not path.exists():
            fail(f"og:image {og_image} must be an absolute https URL to a file in public/")
        else:
            size = image_size(path)
            declared = (page.meta.get("og:image:width", ["?"])[0], page.meta.get("og:image:height", ["?"])[0])
            if size and declared != (str(size[0]), str(size[1])):
                fail(f"og:image is {size[0]}×{size[1]} but og:image:width/height say {declared[0]}×{declared[1]}")
            elif size and (size[0] < 1200 or abs(size[0] / size[1] - 1.91) > 0.05):
                warn(f"og:image is {size[0]}×{size[1]}; link previews want 1200×630")
            else:
                ok(f"og:image {size[0]}×{size[1]}")
        if page.meta.get("twitter:image", [None])[0] != og_image:
            fail("twitter:image should match og:image")

    graph = jsonld_checks(page, kind, canonical)
    if graph is not None:
        breadcrumb_checks(html, graph, kind, canonical)

    icons = [l for l in page.links if l.get("rel") in ("icon", "apple-touch-icon")]
    bad = [l.get("href") for l in icons
           if l.get("href", "").startswith("data:") or not (local_path(l.get("href", "")) or Path("/nope")).exists()]
    check(icons and not bad, f"favicons are files in public/ {bad or ''}")

    if page.headings.count(1) != 1:
        fail(f"expected exactly one <h1>, found {page.headings.count(1)}")
    elif any(cur > prev + 1 for prev, cur in zip(page.headings, page.headings[1:])):
        fail("heading levels skip (e.g. h2 → h4)")
    else:
        ok(f"one h1, {len(page.headings)} headings, no skipped levels")


def jsonld_checks(page, kind, canonical):
    """Check the page's structured data and hand the graph back, or None if there isn't one."""
    if len(page.jsonld) != 1:
        fail(f"expected one application/ld+json block, found {len(page.jsonld)}")
        return None
    try:
        data = json.loads(page.jsonld[0])
    except json.JSONDecodeError as e:
        fail(f"JSON-LD does not parse: {e}")
        return None
    graph = data.get("@graph", [data])
    node = lambda t: next((n for n in graph if n.get("@type") == t), None)

    if kind == "home":
        person = node("Person")
        if not person:
            fail("JSON-LD has no Person")
            return graph
        missing = [f for f in ("name", "url", "image", "jobTitle", "sameAs") if not person.get(f)]
        img = local_path(person.get("image", ""))
        if missing:
            fail(f"JSON-LD Person is missing {missing}")
        elif person.get("url") != CANONICAL:
            fail("JSON-LD Person.url must equal the canonical URL")
        elif img and not img.exists():
            fail(f"JSON-LD Person.image {person.get('image')} does not exist in public/")
        else:
            ok(f"JSON-LD Person ({len(person['sameAs'])} sameAs profiles)")
        return graph

    items = (node("BreadcrumbList") or {}).get("itemListElement", [])
    check(items and items[0].get("item") == CANONICAL and items[-1].get("item") == canonical,
          f"JSON-LD BreadcrumbList runs from {CANONICAL} to {canonical}")
    if kind == "docs-index":
        collection = node("CollectionPage") or {}
        listed = collection.get("mainEntity", {}).get("itemListElement", [])
        check(collection.get("url") == canonical and listed, f"JSON-LD CollectionPage lists {len(listed)} doc(s)")
        return graph
    article = node("TechArticle")
    missing = [f for f in ("headline", "description", "datePublished", "dateModified", "url", "author") if not (article or {}).get(f)]
    if not article or missing:
        fail(f"JSON-LD TechArticle is missing {missing or 'entirely'}")
    elif article["url"] != canonical:
        fail("JSON-LD TechArticle.url must equal the canonical URL")
    elif article["author"].get("@id") != f"{CANONICAL}#person":
        fail(f'JSON-LD TechArticle.author must be {{"@id": "{CANONICAL}#person", "name": "…", …}}')
    elif not article["author"].get("name"):
        fail("JSON-LD TechArticle.author must have a name (Google reads structured data per page and "
             "won't follow @id to the home page's Person)")
    else:
        ok(f"JSON-LD TechArticle by #person, published {article['datePublished']}")
    return graph


CRUMB_NAV = re.compile(r'<nav class="crumbs" aria-label="Breadcrumb">(.*?)</nav>', re.S)
# A crumb link may carry more than its href: a doc page names its Home crumb's click (crumb-home).
CRUMB_ITEM = re.compile(r'<(?:a href="([^"]*)"[^>]*|span aria-current="page")>(.*?)<')


def breadcrumb_checks(html, graph, kind, canonical):
    """The trail a reader sees and the BreadcrumbList Google may render must say the same thing.

    They are built from one array in docs_lib.mjs, so this guards against a later change that
    pulls them apart: a renamed section in one place, a crumb linking somewhere that 404s, or a
    last crumb that links back to the page you are already on.
    """
    listed = [(i.get("name"), i.get("item"))
              for i in (next((n for n in graph if n.get("@type") == "BreadcrumbList"), {})).get("itemListElement", [])]
    block = CRUMB_NAV.search(html)
    if kind == "home":
        check(not block, "the home page shows no breadcrumb (it is the root)")
        return
    if not block:
        fail('no <nav class="crumbs" aria-label="Breadcrumb"> on this page')
        return
    shown = [(htmllib.unescape(name), href) for href, name in CRUMB_ITEM.findall(block.group(1))]
    names = [name for name, _ in shown]
    if names != [name for name, _ in listed]:
        fail(f"breadcrumb reads {names} but its BreadcrumbList says {[n for n, _ in listed]}")
        return
    if shown[-1][1]:
        fail("the last crumb is this page, so it must not link back to it")
        return
    if listed[-1][1] != canonical:
        fail(f"BreadcrumbList ends at {listed[-1][1]}, not this page's canonical {canonical}")
        return
    bad = [href for (_, href), (_, item) in zip(shown[:-1], listed[:-1])
           if not href or resolve_internal(href)[1] or (CANONICAL if href == "/" else SITE + href) != item]
    check(not bad, f"breadcrumb {' › '.join(names)} matches its BreadcrumbList" if not bad
          else f"breadcrumb links {bad} do not resolve in public/, or disagree with the BreadcrumbList")


def sitemap_checks(pages):
    print("robots.txt and sitemap.xml")
    robots = PUBLIC / "robots.txt"
    text = robots.read_text() if robots.exists() else ""
    check(text and not re.search(r"^Disallow:\s*/\s*$", text, re.M) and f"Sitemap: {SITE}/sitemap.xml" in text,
          "robots.txt allows crawling and names the sitemap")
    try:
        locs = [e.text for e in ET.parse(PUBLIC / "sitemap.xml").getroot().iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    except (OSError, ET.ParseError) as e:
        fail(f"sitemap.xml missing or invalid: {e}")
        return
    want = sorted(canonical_for(rel) for rel in pages if rel != "404.html")
    diff = sorted(set(locs) ^ set(want))
    check(sorted(locs) == want, f"sitemap.xml lists exactly the indexable pages {diff or f'({len(locs)} URLs)'}")


# ------------------------------------------------------------------- performance

def resource_refs(page, html):
    """(kind, url) for everything the page makes the browser load."""
    refs = []
    for l in page.links:
        if l.get("rel") in ("stylesheet", "preload", "modulepreload", "icon", "apple-touch-icon", "manifest"):
            refs.append(("link", l.get("href", "")))
    for i in page.imgs:
        refs += [("img", i.get("src", ""))] + [("img", u) for u in srcset_urls(i.get("srcset"))]
    for s in page.sources:
        refs += [("img", u) for u in srcset_urls(s.get("srcset"))]
    for attrs, _ in page.scripts:
        if attrs.get("src"):
            refs.append(("script", attrs["src"]))
    refs += [("font", u) for u in re.findall(r'url\("([^"]+)"\)', css_of(html))]
    return [(k, u) for k, u in refs if u and not u.startswith(("data:", "#"))]


# A comment, or a string, which is kept: it may hold what only looks like the start of a comment.
_JS_TEXT = re.compile(r"""("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|//[^\n]*|/\*.*?\*/""", re.S)
# What a script loads by name: `import` and `export ... from` where a statement starts, and `import()`.
_JS_IMPORT = re.compile(
    r"""(?:^|[;}])[ \t]*(?:import\b(?:[\w$*{}\s,]+?\bfrom\b)?|export\b[\w$*{}\s,]+?\bfrom\b)\s*["']([^"'\n]+)["']"""
    r"""|(?<![\w$.])import\s*\(\s*["'`]([^"'`$\n]+)["'`]""", re.M)


# An import that names a file starts like a path or has a scheme; a bare name is for an import map.
_JS_PATH = re.compile(r"[./]|[a-z][a-z0-9+.-]*:")


def page_scripts(page, public=PUBLIC, address="/", asked=True):
    """The address of every script the page loads: those its tags name and all that their imports
    load, followed all the way down, each file once. A file's address comes back from the root. Without
    `asked`, only what comes by itself: nothing that an `import()` fetches."""
    named = [(a["src"], address) for a, _ in page.scripts if a.get("src")]
    texts = [(body, address) for a, body in page.scripts if not a.get("src")]
    found = {}
    while named or texts:
        if texts:
            js, base = texts.pop()
            code = _JS_TEXT.sub(lambda m: m[1] or " ", js)
            named += [(u, base) for m in _JS_IMPORT.finditer(code)
                      if (asked or m[1]) and _JS_PATH.match(u := m[1] or m[2])]
            continue
        url, base = named.pop(0)
        path = local_path(url, public, base)
        if path is None:
            found[url] = url
        elif path not in found:
            found[path] = "/" + path.relative_to(public).as_posix()
            if path.is_file():
                texts.append((path.read_text(encoding="utf-8-sig"), found[path]))
    return list(found.values())


def of_accounts(public):
    return ROOT / "accounts" in public.resolve().parents


def in_window(name, public):
    return of_accounts(public) and name.startswith("w/")


def script_budget(public):
    return BUDGET_SCRIPTS_ACCOUNTS if of_accounts(public) else BUDGET_SCRIPTS


def scene_tags(page):
    return [a for a, _ in page.scripts if a.get("src", "").rsplit("/", 1)[-1].startswith("scene-")]


def scene_checks(pages):
    """A scene's script is on the pages that have the scene, built from look/ as it stands, and on no other."""
    print("scenes")
    built = {}
    for place in sorted(set(SCENE_PAGES.values())):
        r = subprocess.run(["node", str(ROOT / "look/build.mjs"), place], capture_output=True, timeout=60)
        if r.returncode != 0:
            fail(f"look/build.mjs {place} failed: {r.stderr.decode(errors='replace').strip()}")
            return
        built[place] = f"scene-{place}.{hashlib.sha256(r.stdout).hexdigest()[:8]}.js"
    for name, (page, _) in pages.items():
        tags = scene_tags(page)
        want = built.get(SCENE_PAGES.get(name))
        if want:
            check(len(tags) == 1 and tags[0]["src"].endswith(f"assets/{want}") and tags[0].get("type") == "module",
                  f"{name}: one scene module script ({want}; else a stale build, run generate-assets.sh)")
        elif tags:
            fail(f"{name}: this page has no scene, so no scene script {[a['src'] for a in tags]}")


def performance_checks(page, html, name, public=PUBLIC, language=None):
    print(f"performance ({name})")
    address = served_address(name)
    size = len(html.encode())
    # The bigger budgets are for csarko.sh's research, not for another folder's pages.
    kind = page_kind(name) if public == PUBLIC else None
    budget = {"doc": BUDGET_HTML_DOC, "docs-index": BUDGET_HTML_DOCS_INDEX}.get(kind, BUDGET_HTML)
    if of_accounts(public) and name in ("index.html", "w/index.html"):
        budget = BUDGET_HTML_ACCOUNT_HOME
    if language not in (None, "en"):
        budget = budget * (100 + LANGUAGE_ALLOWANCE) // 100
    check(size <= budget, f"HTML {size:,} B (budget {budget:,})")

    scripts = page_scripts(page, public, address)
    refs = [r for r in resource_refs(page, html) if r[0] != "script"] + [("script", u) for u in scripts]
    missing = [u for _, u in refs if (p := local_path(u, public, address)) is not None and not p.exists()]
    check(not missing, f"every referenced file exists {missing or ''}")
    allowed = {o for origins in THIRD_PARTY.values() for o in origins}
    third_party = sorted({u for kind, u in refs if local_path(u, public, address) is None
                          and not (public != PUBLIC and kind == "script" and u in ACCOUNT_SCRIPTS)})
    stray = [u for u in third_party if origin(u) not in allowed]
    check(not stray, f"third-party resources beyond the allowlist: {stray or 'none'}")

    css = css_of(html)
    font_files = {p for u in re.findall(r'url\("([^"]+\.woff2)"\)', css) if (p := local_path(u, public, address))}
    font_bytes = sum(p.stat().st_size for p in font_files if p.exists())
    check(font_bytes <= BUDGET_FONTS, f"fonts {font_bytes:,} B (budget {BUDGET_FONTS:,})")
    web_families = re.findall(r'@font-face\s*\{[^}]*font-family:\s*"([^"]+)"[^}]*url\(', css)
    if len(web_families) != css.count("font-display: swap"):
        fail("every web @font-face needs font-display: swap")
    # Layout shift guard: each web font needs a metric-matched fallback face,
    # listed right after it in the font stack, or the swap re-wraps text.
    for fam in dict.fromkeys(web_families):
        fb = re.search(r'@font-face\s*\{[^}]*font-family:\s*"' + re.escape(fam) + r' Fallback"[^}]*size-adjust', css)
        stack = re.search(r'"' + re.escape(fam) + r'",\s*"' + re.escape(fam) + r' Fallback"', css)
        check(fb and stack, f'"{fam}" has a metric-matched "{fam} Fallback" next in its font stack (prevents font-swap layout shift)')
    for src in sorted((SKILL / "assets/fonts").glob("*.woff2")):
        expected = f"{src.stem}.{hashlib.sha256(src.read_bytes()).hexdigest()[:8]}.woff2"
        # Only a page that loads this font can load an old build of it.
        if any(p.name.startswith(f"{src.stem}.") and p.name != expected for p in font_files):
            fail(f"{name} references a stale build of {src.name} — run generate-assets.sh")

    asked = {folder: [u for u in scripts if f"/{folder}" in u] for folder in SCRIPTS_ASKED_FOR}
    for folder, urls in asked.items():
        sent = sum(len(gzip.compress(p.read_bytes())) for u in urls if (p := local_path(u, public)) and p.is_file())
        if urls:
            check(sent <= SCRIPTS_ASKED_FOR[folder], f"JavaScript fetched only when asked for, {folder}, {sent:,} B "
                                                     f"compressed (budget {SCRIPTS_ASKED_FOR[folder]:,})")
    loaded = [u for u in scripts if not any(u in urls for urls in asked.values())]
    if of_accounts(public):
        own = page_scripts(page, public, address, asked=False)
        later = [u for u in loaded if u not in own]
        loaded = own
        if later:
            sent = sum(len(gzip.compress(p.read_bytes())) for u in later if (p := local_path(u, public)) and p.is_file())
            check(sent <= BUDGET_SCRIPTS_ACCOUNTS_ASKED, f"JavaScript fetched only when asked for, {sent:,} B "
                                                         f"compressed (budget {BUDGET_SCRIPTS_ACCOUNTS_ASKED:,})")
    scenes = [u for u in loaded if u.rsplit("/", 1)[-1].startswith("scene-")]
    if scenes:
        # A page of two landscapes, as the store's is, has one for each.
        places = max(1, len(re.findall(r"<div[^>]*\sdata-scene[\s=>]", html)))
        check(len(scenes) <= places, f"one scene script a page ({len(scenes)} found)" if places == 1
              else f"no more scene scripts than landscapes ({len(scenes)} scripts, {places} landscapes)")
        for u in scenes:
            if (p := local_path(u, public)) and p.is_file():
                sent = len(gzip.compress(p.read_bytes()))
                check(sent <= BUDGET_SCENE, f"scene script {sent:,} B compressed (budget {BUDGET_SCENE:,})")
        loaded = [u for u in loaded if u not in scenes]
    js = sum(p.stat().st_size for u in loaded if (p := local_path(u, public)) and p.is_file())
    for attrs, body in page.scripts:
        if attrs.get("src"):
            if not ({"async", "defer"} & set(attrs)) and attrs.get("type") != "module":
                fail(f"<script src={attrs['src']}> blocks rendering — add defer or async")
        else:
            js += len(body.encode())
    budget = script_budget(public)
    check(js <= budget, f"first-party JavaScript {js:,} B (budget {budget:,}; third-party is measured with --live)")

    # The rest is about csarko.sh's home page; another folder's assets are checked once for all its pages.
    if name != "index.html" or public != PUBLIC:
        return

    # The hero portrait is the Largest Contentful Paint element.
    img = next((i for i in page.imgs if "/portrait-" in (i.get("src") or "")), None)
    if page.pictures < 1 or img is None:
        fail("the hero portrait must be a <picture> — run generate-assets.sh")
        return
    types = {s.get("type") for s in page.sources}
    check({"image/avif", "image/webp"} <= types, f"portrait offers AVIF and WebP ({sorted(t for t in types if t)})")
    lacking = [a for a in ("srcset", "sizes", "width", "height") if not img.get(a)]
    check(not lacking, f"portrait <img> has srcset, sizes, width, height {lacking or ''}")
    check(img.get("fetchpriority") == "high" and img.get("loading") != "lazy",
          'portrait is fetchpriority="high" and not lazy-loaded')
    variants = [p for _, u in refs if (p := local_path(u)) and p.name.startswith("portrait-") and p.exists()]
    too_big = [p.name for p in variants if p.stat().st_size > BUDGET_ANY_PORTRAIT]
    check(not too_big, f"every portrait variant ≤ {BUDGET_ANY_PORTRAIT:,} B {too_big or ''}")
    avif480 = [p for p in variants if re.fullmatch(r"portrait-480\.[0-9a-f]{8}\.avif", p.name)]
    if avif480:
        s = avif480[0].stat().st_size
        check(s <= BUDGET_PORTRAIT_AVIF_480, f"480w AVIF portrait {s:,} B (budget {BUDGET_PORTRAIT_AVIF_480:,})")
    else:
        fail("no 480w AVIF portrait (desktop 2x) — run generate-assets.sh")
    check(not re.search(r"\.(?:hero|hero-text|portrait)\b[^{]*\{[^}]*animation", css), "no animation above the fold")
    asset_checks()


def asset_checks(public=PUBLIC):
    """Hashed assets: immutable caching is only safe if every name matches its content. Every folder
    called assets is looked at: a page may keep its files under a path of its own."""
    folders = sorted(d for d in public.rglob("assets") if d.is_dir())
    if not folders:
        return
    # The covers and posters among the site's assets are the store's, and only fronts/pictures.json names them.
    pages = [*public.rglob("*.html"), *([STORE_PICTURES] if public == PUBLIC else [])]
    referenced = set()
    for other in pages:
        text = other.read_text(encoding="utf-8")
        referenced |= set(re.findall(r"assets/(?:[A-Za-z0-9._-]+/)*([A-Za-z0-9._-]+)", text))
    for folder in folders:
        files = sorted(f for f in folder.rglob("*") if f.is_file())
        # The days' scripts share one hash, of all of them, so they are held to what look/ makes.
        days = [f for f in files if f.name.startswith("day-")]
        if days:
            made = json.loads(subprocess.run(["node", str(ROOT / "look/build.mjs"), "days"], capture_output=True, check=True, timeout=60).stdout)
            check({f.name: f.read_text(encoding="utf-8") for f in days} == made, f"{shown(folder)} has the days' scripts of look/ as they stand ({len(made)})")
            heavy = [name for name, code in made.items() if len(gzip.compress(code.encode())) > BUDGET_DAY]
            check(not heavy, f"each day's script is within {BUDGET_DAY:,} B compressed {heavy or ''}")
            files = [f for f in files if f not in days]
        bad = [f.name for f in files
               if not (m := re.fullmatch(r"(.+)\.([0-9a-f]{8})\.([a-z0-9]+)", f.name))
               or hashlib.sha256(f.read_bytes()).hexdigest()[:8] != m.group(2)]
        check(not bad, f"{shown(folder)} names match content hashes {bad or ''}")
        unused = sorted(f.name for f in files if f.name not in referenced)
        (warn if unused else ok)(f"unreferenced files in {shown(folder)}: {unused or 'none'}")


# ----------------------------------------------------------------- accessibility

def accessibility_checks(page, name, public=PUBLIC):
    print(f"accessibility ({name})")
    no_alt = [i.get("src") for i in page.imgs if i.get("alt") is None]
    check(not no_alt, f"every image has alt {no_alt or ''}")
    broken = [a.get("href") for a in page.anchors if a.get("href", "").startswith("#") and a["href"][1:] and a["href"][1:] not in page.ids]
    check(not broken, f"in-page links resolve {broken or ''}")
    unsafe = [a.get("href") for a in page.anchors if a.get("target") == "_blank" and "noopener" not in (a.get("rel") or "")]
    check(not unsafe, f'new-tab links have rel="noopener" {unsafe or ""}')
    # The account pages under w/ stand in the window's frame: no bar comes before their words, so nothing is skipped.
    if name == "404.html" or in_window(name, public):
        return
    tag, attrs = page.first_body_child or (None, {})
    if tag != "a" or "skip-link" not in attrs.get("class", ""):
        fail("the first element in <body> must be the skip link (a.skip-link)")
    else:
        target = attrs.get("href", "")[1:]
        if target not in page.ids:
            fail(f"skip link points at #{target}, which doesn't exist")
        else:
            check(page.ids[target].get("tabindex") == "-1", f'skip link → #{target} (tabindex="-1" so focus moves)')


# ------------------------------------------------------------------------- theme

THEME_TEXT = ("--text", "--prose", "--muted", "--faint", "--accent")
THEME_SURFACES = ("--bg", "--surface", "--surface-2")
COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(")


def luminance(hex_color):
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    chans = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in chans]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def motion_literals(css):
    """The transition and animation declarations in `css` that name an easing or a duration
    themselves rather than through a motion token. The skeleton pulse is the one literal: a 2s
    ease-in-out loop, delayed .5s."""
    motion = re.sub(r"animation:\s*skel-pulse 2s ease-in-out \.5s infinite", "", css)
    return sorted({m.strip() for m in re.findall(r"(?:transition|animation)\s*:([^;}]*)", motion)
                   if re.search(r"(?<![\w-])(?:ease|ease-in|ease-out|ease-in-out|linear)(?![\w-])|(?<![\w.-])\d*\.?\d+m?s\b", re.sub(r"var\([^)]*\)", "", m))})


def theme_checks(html, name):
    """The page follows the system theme: dark tokens on :root, light overrides in
    @media (prefers-color-scheme: light), print, so paper gets the light ones. Every color must be a token, so neither
    theme can miss one, and each theme's text must clear WCAG AA on its surfaces.
    Lighthouse only sees one theme per run; this covers both on every check."""
    print(f"theme ({name})")
    css = re.sub(r"/\*.*?\*/", "", css_of(html), flags=re.S)
    light_m = re.search(r"@media\s*\(prefers-color-scheme:\s*light\),\s*print\s*\{\s*:root\s*\{(.*?)\}\s*\}", css, re.S)
    dark_m = re.search(r"(?<![\w-]):root\s*\{(.*?)\}", css, re.S)
    if not (dark_m and light_m):
        fail("expected dark tokens on :root and light overrides in @media (prefers-color-scheme: light), print { :root { … } }")
        return
    tokens = lambda block: dict(re.findall(r"(--[\w-]+)\s*:\s*([^;]+);", block))
    dark, light = tokens(dark_m.group(1)), tokens(light_m.group(1))
    dark_colors = {k for k, v in dark.items() if COLOR_LITERAL.search(v)}
    missing = sorted(dark_colors - set(light))
    check(not missing, f"light theme overrides every color token {missing or ''}")
    rest = css.replace(dark_m.group(0), "").replace(light_m.group(0), "")
    stray = sorted(set(COLOR_LITERAL.findall(rest)))
    check(not stray, f"no hardcoded colors outside the theme tokens {stray or ''}")
    for theme, t in (("dark", dark), ("light", {**dark, **light})):
        hexes = {k: v.strip() for k, v in t.items() if re.fullmatch(r"#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}", v.strip())}
        pairs = [(fg, bg) for fg in THEME_TEXT for bg in THEME_SURFACES if fg in hexes and bg in hexes]
        pairs += [("--on-accent", bg) for bg in ("--accent", "--accent-hover") if "--on-accent" in hexes and bg in hexes]
        low = [f"{fg} on {bg} {contrast(hexes[fg], hexes[bg]):.2f}" for fg, bg in pairs if contrast(hexes[fg], hexes[bg]) < 4.5]
        worst = min((contrast(hexes[fg], hexes[bg]), f"{fg} on {bg}") for fg, bg in pairs) if pairs else (0, "no pairs")
        check(pairs and not low, f"{theme}: text tokens ≥ 4.5:1 on every surface "
                                 f"({'; '.join(low) if low else f'lowest {worst[0]:.2f}, {worst[1]}'})")
    reduced_m = re.search(r"@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*:root\s*\{(.*?)\}\s*\}", css, re.S)
    durations = sorted(k for k in dark if k.startswith("--md-duration-"))
    zeroed = reduced_m and all(re.search(rf"{k}\s*:\s*0ms\b", reduced_m.group(1)) for k in durations)
    check(durations and zeroed, "reduced motion zeroes every --md-duration-* token")
    bad = motion_literals(css)
    check(not bad, f"transitions and animations use motion tokens, no bare easing or duration {bad or ''}")
    schemes = set(re.findall(r'<meta name="theme-color"[^>]*media="\(prefers-color-scheme: (dark|light)\)"', html))
    check(schemes == {"dark", "light"}, f"theme-color meta for both schemes (found {sorted(schemes)})")
    check(re.search(r'<meta name="color-scheme" content="dark light"', html), '<meta name="color-scheme" content="dark light">')


# ---------------------------------------------------------------------- security

def security_checks(pages):
    print("security headers (firebase.json)")
    blocks, catch_all = csp_from_config()
    for key, good in REQUIRED_HEADERS.items():
        check(key in catch_all and good(catch_all[key]), f"{key}: {catch_all.get(key, 'missing')[:90]}")
    csp = parse_csp(catch_all.get("Content-Security-Policy"))
    for directive, want in (("default-src", "'none'"), ("frame-ancestors", "'none'"), ("base-uri", "'none'"), ("form-action", "'none'")):
        check(want in csp.get(directive, []), f"CSP {directive} {want}")
    if any("'unsafe-eval'" in v for v in csp.values()):
        fail("CSP must not allow 'unsafe-eval'")
    # Lighthouse's robots.txt audit fetches /robots.txt from inside the page;
    # without connect-src 'self' the CSP blocks it and SEO drops to 92.
    check("'self'" in csp.get("connect-src", []), "CSP connect-src 'self' (Lighthouse's robots.txt audit needs it)")
    if "'unsafe-inline'" in csp.get("script-src", []):
        fail("CSP script-src must not allow 'unsafe-inline'")
    for directive, origins in THIRD_PARTY.items():
        for o in origins:
            check(o in csp.get(directive, []), f"CSP {directive} allows allowlisted {o}")
    for name, (page, html) in pages.items():
        for attrs, body in page.scripts:
            if attrs.get("src"):
                o = origin(attrs["src"])
                if o and o not in csp.get("script-src", []):
                    fail(f"{name}: {attrs['src']} is blocked by CSP script-src")
                if o and "'self'" in csp.get("script-src", []) and local_path(attrs["src"]) is not None:
                    pass
            elif body.strip():
                h = "'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'"
                check(h in csp.get("script-src", []), f"{name}: inline <script> allowed by CSP hash {h}")
        if page.imgs and "'self'" not in csp.get("img-src", []):
            fail("CSP img-src must allow 'self'")
    immutable = [b for b in blocks if b.get("source") == "/assets/**"]
    check(immutable and "immutable" in json.dumps(immutable), "/assets/** is cached immutably (names are content hashes)")


def not_found_checks(public=PUBLIC):
    path = public / "404.html"
    print("404 page")
    if not path.exists():
        fail(f"{shown(public)}404.html is missing (Firebase would serve its own off-brand page)")
        return None
    page, html = parse(path)
    check("noindex" in " ".join(page.meta.get("robots", [])), '404.html has <meta name="robots" content="noindex">')
    check(not any(l.get("rel") == "canonical" for l in page.links), "404.html has no canonical")
    relative = [u for _, u in resource_refs(page, html) if not re.match(r"^(?:/|[a-z]+:)", u)]
    check(not relative, f"404.html uses root-relative paths only (served at any depth) {relative or ''}")
    check(any(a.get("href") == "/" for a in page.anchors), "404.html links home")
    return page, html


def internal_link_checks(pages, public=PUBLIC):
    print("internal links")
    bad = []
    for rel, (page, _) in pages.items():
        for a in page.anchors:
            href = a.get("href", "")
            if href.startswith("/") and not href.startswith("//"):
                _, problem = resolve_internal(href, public, shown(public))
                if problem:
                    bad.append(f"{rel}: {href} {problem}")
    check(not bad, f"root-relative links resolve without a redirect {bad or ''}")


def docs_build_checks():
    """Build the docs twice into temp dirs. The builds must match each other (deterministic)
    and the committed files (fresh), ignoring the blocks build_assets.py fills afterwards."""
    print("docs build (docs/published + docs/games + docs/apps + docs/films → public/)")
    if not shutil.which("node"):
        fail("node not found: install Node 18+ (build_docs.mjs builds the docs pages)")
        return
    builds = []
    for _ in range(2):
        with tempfile.TemporaryDirectory() as out:
            r = subprocess.run(["node", str(BUILD_DOCS), "--out", out], capture_output=True, text=True, timeout=60)
            if r.returncode != 0:
                fail(f"build_docs.mjs failed: {(r.stderr or r.stdout).strip()}")
                return
            builds.append({p.relative_to(out).as_posix(): p.read_text(encoding="utf-8")
                           for p in Path(out).rglob("*") if p.is_file()})
    check(builds[0] == builds[1], "docs build is deterministic (two builds are byte-identical)")
    committed = {rel: (PUBLIC / rel).read_text(encoding="utf-8") for rel in ("sitemap.xml", f"{DOCS_DIR}/feed.xml", "logo.svg") if (PUBLIC / rel).exists()}
    for d in (DOCS_DIR, *OLD_LIST_DIRS):
        committed |= {f"{d}/{p.name}": p.read_text(encoding="utf-8") for p in (PUBLIC / d).glob("*.html")}
    stale = sorted(rel for rel in set(builds[0]) | set(committed)
                   if blank_generated(builds[0].get(rel, "")) != blank_generated(committed.get(rel, "")))
    check(not stale, f"public/ matches docs/published/, docs/games/, docs/apps/ and docs/films/ {stale or ''}"
          + (" — run generate-assets.sh" if stale else ""))


# ------------------------------------------------------------------------ layout

LAYOUT_WIDTHS = (320, 360, 390, 768, 1440)


def layout_verdicts(frames, data, public=PUBLIC):
    """Judge each frame's measurements. A frame of another folder than public/ without them fails."""
    for frame in frames:
        r = data.get(frame["key"])
        if r is None:
            (warn if public == PUBLIC else fail)(f"{frame['key']}: no layout result")
            continue
        problems = []
        if r["hidden"]:
            problems.append(f"nav links hidden or cut off: {r['hidden']}")
        if not r["navOneLine"]:
            problems.append("nav wraps onto two lines")
        if r["gap"] is not None and r["gap"] < 8:
            problems.append(f"nav is only {r['gap']}px from the logo")
        if r["overflowX"]:
            problems.append("page scrolls horizontally")
        if r["buttonsOverflow"]:
            problems.append("a button runs off the screen")
        if not r["skipLinkHidden"]:
            problems.append("skip link is visible without keyboard focus")
        verdict = "; ".join(problems) or "all nav links visible on one line, no overflow"
        check(not problems, f"{frame['key']}: {verdict}")


def served_dom(public, harness):
    """The harness's DOM after headless Chrome has run it beside `public`'s pages, served over HTTP
    at their clean URLs: modules and addresses from the root don't load from file://."""
    class Handler(serve.Handler):
        def do_GET(self):
            if self.path != "/__layout":
                return super().do_GET()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(harness.encode())

        def log_message(self, *args):
            pass
    Handler.public = public
    server = QuietServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        return subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--virtual-time-budget=30000", "--dump-dom",
                               f"http://127.0.0.1:{server.server_address[1]}/__layout"],
                              capture_output=True, text=True, timeout=180).stdout
    finally:
        server.shutdown()
        server.server_close()


def layout_checks(public=PUBLIC, pages=None):
    """Measure pages at each of LAYOUT_WIDTHS: the site's home page, /research and its newest
    doc, or every one of `pages` of another folder."""
    print("layout (headless Chrome)")
    site = public == PUBLIC
    if not Path(CHROME).exists():
        if site:
            warn("Google Chrome not found — layout checks skipped")
        else:
            fail("Google Chrome not found, so no page has a layout result")
        return
    if site:
        pages = ["index.html"] + [rel for rel in (f"{DOCS_DIR}/index.html", newest_doc())
                                  if rel and (PUBLIC / rel).exists()]
    frames = [{"key": f"{rel} {w}px", "width": w, "src": (PUBLIC / rel).as_uri() if site else served_address(rel)}
              for rel in pages for w in LAYOUT_WIDTHS]
    harness = """<!doctype html><html><body><pre id="result">pending</pre><script>
const frames = %s, out = {};
for (const {key, width: w, src} of frames) {
  const f = document.createElement('iframe');
  f.style.cssText = `width:${w}px;height:800px;border:0`;
  f.src = src;
  f.onload = () => { const d = f.contentDocument;
    // A frame that left its page, by its load event or after it, has another page to show: no result.
    // The navigation's address is asked, because a page may rewrite location without loading another.
    const at = d?.defaultView.performance.getEntriesByType('navigation')[0]?.name;
    if (!at || new URL(at).pathname !== new URL(src, location.href).pathname) return;
    setTimeout(() => {
    if (f.contentDocument !== d) return;
    const links = [...d.querySelectorAll('.nav ul a')];
    const wm = d.querySelector('.nav .wordmark, .nav .logo'), skip = d.querySelector('.skip-link');
    // A link marked data-collapsible may fold away on a narrow screen (the home page's section
    // jumps do, so its bar matches the docs pages); every other link has to stay visible. The
    // one-line and gap measurements only make sense for the links actually on screen.
    const shown = links.filter(a => a.getBoundingClientRect().width > 0);
    const first = shown[0] && shown[0].getBoundingClientRect();
    out[key] = {
      hidden: links.filter(a => { const r = a.getBoundingClientRect(); return (r.width === 0 && !a.dataset.collapsible) || r.right > w; }).map(a => a.getAttribute('aria-label') || a.textContent),
      navOneLine: !links.length || new Set(shown.map(a => Math.round(a.getBoundingClientRect().top))).size === 1,
      gap: first && wm ? Math.round(first.left - wm.getBoundingClientRect().right) : null,
      overflowX: d.documentElement.scrollWidth > d.documentElement.clientWidth,
      buttonsOverflow: [...d.querySelectorAll('.btn')].some(b => b.getBoundingClientRect().right > w),
      skipLinkHidden: !skip || skip.getBoundingClientRect().bottom <= 0,
    };
    document.getElementById('result').textContent = JSON.stringify(out);
  }, 300); };
  document.body.appendChild(f);
}
</script></body></html>""" % json.dumps(frames)
    if site:
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "layout.html"
            file.write_text(harness)
            dom = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                                  "--virtual-time-budget=15000", "--dump-dom", file.as_uri()],
                                 capture_output=True, text=True, timeout=180).stdout
    else:
        dom = served_dom(public, harness)
    m = re.search(r'<pre id="result">(.*?)</pre>', dom, re.S)
    try:
        data = json.loads(htmllib.unescape(m.group(1)))
    except (AttributeError, json.JSONDecodeError):
        if site:
            warn("layout harness produced no result — checks skipped")
            return
        data = {}
    layout_verdicts(frames, data, public)


PILL_WIDTH = 320


def pill_checks():
    """Every doc's pill under its title stays on one line on the narrowest phone (Cyrus, 2026-11-15:
    "The pill link only looks good for single line text. Multi line looks ugly"). A pill that wraps
    at 320px fails, naming its words, so the doc's pill: is shortened."""
    print(f"pills (headless Chrome, {PILL_WIDTH}px)")
    if not Path(CHROME).exists():
        warn("Google Chrome not found — pill checks skipped")
        return
    pages = sorted(rel.relative_to(PUBLIC).as_posix() for rel in (PUBLIC / DOCS_DIR).glob("*.html")
                   if 'class="watch-line"' in rel.read_text())
    if not pages:
        return
    # Served over HTTP, not file://, so the pages' root-relative fonts load: the pill is measured
    # in the site's own face, as a phone draws it, and not in the fallback.
    import functools, http.server, threading
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    handler = functools.partial(Quiet, directory=str(PUBLIC))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_address[1]}"
    frames = [{"key": rel, "src": f"/{rel}"} for rel in pages]
    if True:
        harness = PUBLIC / "__pills.html"
        harness.write_text("""<!doctype html><html><body><pre id="result">pending</pre><script>
const frames = %s, out = {}; let pending = frames.length;
for (const {key, src} of frames) {
  const f = document.createElement('iframe');
  f.style.cssText = 'width:%dpx;height:600px;border:0';
  f.src = src;
  f.onload = () => f.contentDocument.fonts.ready.then(() => setTimeout(() => {
    const a = f.contentDocument.querySelector('.watch-line .play');
    const lines = a ? a.getClientRects().length && Math.round((a.getBoundingClientRect().height - parseFloat(getComputedStyle(a).paddingTop) - parseFloat(getComputedStyle(a).paddingBottom)) / parseFloat(getComputedStyle(a).lineHeight)) : 0;
    out[key] = { words: a ? a.textContent.trim() : null, lines, right: a ? Math.ceil(a.getBoundingClientRect().right) : 0 };
    if (--pending === 0) document.getElementById('result').textContent = JSON.stringify(out);
  }, 300));
  document.body.appendChild(f);
}
</script></body></html>""" % (json.dumps(frames), PILL_WIDTH))
        try:
            dom = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--virtual-time-budget=30000",
                                  "--dump-dom", f"{origin}/__pills.html"], capture_output=True, text=True, timeout=300).stdout
        finally:
            harness.unlink(missing_ok=True)
            server.shutdown()
    m = re.search(r'<pre id="result">(.*?)</pre>', dom, re.S)
    try:
        data = json.loads(htmllib.unescape(m.group(1)))
    except (AttributeError, json.JSONDecodeError):
        warn("pill harness produced no result — checks skipped")
        return
    wrapped = [f"{rel} ({r['words']!r})" for rel, r in sorted(data.items()) if r["lines"] != 1 or r["right"] > PILL_WIDTH]
    check(not wrapped, f"every doc's pill is one line at {PILL_WIDTH}px ({len(data)} pills)"
          + (f"; shorten the pill: of {', '.join(wrapped)}" if wrapped else ""))

# ------------------------------------------------------------------------ motion

_serve_spec = importlib.util.spec_from_file_location("serve", ROOT / ".agents/skills/preview/scripts/serve.py")
serve = importlib.util.module_from_spec(_serve_spec)
_serve_spec.loader.exec_module(serve)


class QuietServer(http.server.ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        # An iframe removed mid-load, or Chrome leaving, drops its connection; that is not a failure.
        if not isinstance(sys.exc_info()[1], ConnectionError):
            super().handle_error(request, client_address)

# The harness: each case opens its page in a fresh same-origin iframe at its width, awaits the
# iframe's load, runs its steps and reports the problems they found. Chrome runs it twice, the
# second time with reduced motion forced; each run takes the cases whose `reduced` matches it.
# Time is real: --virtual-time-budget never advances the animation timeline, so animations would
# stay at their first frame. Instead the hidden /__motion/hold frame keeps the harness's load event
# (and so --dump-dom) waiting until the results have been POSTed to /__motion/result. The results
# are POSTed after every case, so a run that dies part way keeps what it found; the last POST says
# `done`, and so does one from the error handler when the cases do not even parse. Each case gets
# CASE_MS before it counts as hung.
MOTION_HARNESS = """<!doctype html><html><body><iframe src="/__motion/hold" hidden></iframe><script>
const post = (out) => fetch('/__motion/result', { method: 'POST', body: JSON.stringify(out) });
addEventListener('error', (e) => post({ __error: `${e.message} (line ${e.lineno})`, done: true }));
</script><script>
const CASES = [/*CASES*/];
const CASE_MS = 30000;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t = {
  sleep,
  // Polls `test` every 10 ms until it holds or `ceiling` ms have passed; true if it held.
  async until(test, ceiling = 3000) {
    for (const end = performance.now() + ceiling; performance.now() < end; await sleep(10)) if (test()) return true;
    return !!test();
  },
  // Nothing finite left animating in `d` (an infinite loop such as a skeleton's pulse is not
  // motion that ends), within `ceiling` ms. Waiting on the animations rather than a fixed time
  // keeps a loaded machine from failing a glide that is merely late. An animation reads as
  // finished as soon as its time is up, but its `finished` callbacks (which may hide a menu or
  // start the next motion) run in the page's next animation frame, so that frame is waited for.
  async settled(d, ceiling = 3000) {
    const end = performance.now() + ceiling;
    const frame = () => new Promise((resolve) => { d.defaultView.requestAnimationFrame(() => resolve()); });
    for (;;) {
      if (!await t.until(() => !t.busy(d).length, Math.max(0, end - performance.now()))) return false;
      await frame();
      await frame();
      if (!t.busy(d).length) return true;
    }
  },
  // What is still animating in `d`, finite animations only, as "<element> <property or name>".
  busy: (d) => d.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)
    .map((a) => `${a.effect.target?.id || a.effect.target?.className || a.effect.target?.localName} ${a.transitionProperty || a.animationName || Object.keys(a.effect.getKeyframes()[0] ?? {}).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join('+')}`),
  // The admin pages' cards have all answered (no body is still busy).
  loaded: (d, ceiling = 8000) => t.until(() => d.querySelector('.card') && !d.querySelector('.card .body[aria-busy="true"]'), ceiling),
  // Height animations on `node` itself that are running.
  heightEases: (node) => node.getAnimations().filter((a) => a.playState === 'running' && a.effect.getKeyframes().some((k) => 'height' in k)),
  // Running animations on `node` and everything in it.
  running: (node) => node.getAnimations({ subtree: true }).filter((a) => a.playState === 'running'),
  // What a finished motion must not leave on `node` (named `what`): an inline height or overflow,
  // a closing mark, anything still animating in it.
  clean(node, what) {
    const p = [];
    if (node.style.height) p.push(`${what} keeps an inline height ${node.style.height}`);
    if (node.style.overflow) p.push(`${what} keeps an inline overflow ${node.style.overflow}`);
    if (node.hasAttribute('data-closing')) p.push(`${what} is still marked closing`);
    const n = t.running(node).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).length;
    if (n) p.push(`${what} has ${n} animation(s) still running`);
    return p;
  },
  // Clicks with click(), first noting where each card that the click will hide is drawn and how
  // opaque it is; ghostsAt(d) then compares each ghost (in the same order) with that. The ghost's
  // first opacity is checked at once, its rect when ghostsAt runs.
  ghostsStay(d, list, click) {
    const ul = d.querySelector(list), w = d.defaultView;
    const shown = [...ul.querySelectorAll(':scope > li:not([data-ghost])')].filter(t.visible);
    const was = new Map(shown.map((li) => [li, { r: li.getBoundingClientRect(), o: +w.getComputedStyle(li).opacity }]));
    click();
    const leaving = shown.filter((li) => !t.visible(li)), ghosts = [...ul.querySelectorAll(':scope > [data-ghost]')], p = [];
    if (ghosts.length !== leaving.length) return [`${ghosts.length} ghost(s) for ${leaving.length} leaving card(s)`];
    ghosts.forEach((g, i) => {
      const a = g.getAnimations()[0], o0 = a ? +a.effect.getKeyframes()[0].opacity : 1, o = was.get(leaving[i]).o;
      if (Math.abs(o0 - o) > 0.05) p.push(`${leaving[i].id}'s ghost starts at opacity ${o0.toFixed(2)}, the card was at ${o.toFixed(2)}`);
    });
    t._ghosts = ghosts.map((g, i) => [g, leaving[i], was.get(leaving[i]).r]);
    return p;
  },
  ghostsAt(d) {
    return (t._ghosts || []).flatMap(([g, li, r]) => {
      const n = g.getBoundingClientRect(), off = Math.max(...['left', 'top', 'width', 'height'].map((k) => Math.abs(n[k] - r[k])));
      return off > 2 ? [`${li.id}'s ghost is drawn ${Math.round(off)} px from where the card was (${Math.round(n.left)}, ${Math.round(n.top)} vs ${Math.round(r.left)}, ${Math.round(r.top)})`] : [];
    });
  },
  // A fresh iframe at `width`, resolved once it has loaded; `during(doc)` is called on the page's
  // own document every millisecond or so until then, for what happens while it loads.
  open(url, width = 1280, during) {
    const f = document.createElement('iframe');
    f.style.cssText = `width:${width}px;height:900px;border:0`;
    return new Promise((resolve, reject) => {
      let done = false;
      f.onload = () => { done = true; resolve(f); };
      f.onerror = reject;
      f.src = url;
      document.body.appendChild(f);
      if (during) (async () => {
        while (!done) {
          const d = f.contentDocument;
          if (d && d.URL !== 'about:blank') during(d);
          await sleep(1);
        }
      })();
    });
  },
  visible: (el) => el.getClientRects().length > 0,
  // Every filtered item shows exactly when want(item) says, and the glide has left nothing
  // behind: no ghost, no inline height on the list, nothing still animating in it.
  only(d, list, want) {
    const ul = d.querySelector(list), p = [];
    if (!ul) return [`no ${list}`];
    const items = [...ul.querySelectorAll(':scope > li:not([data-ghost])')];
    const wrong = items.filter((li) => t.visible(li) !== want(li)).map((li) => li.id || li.querySelector('a').textContent.trim());
    if (wrong.length) p.push(`shown or hidden wrongly: ${wrong.join(', ')}`);
    const ghosts = d.querySelectorAll('[data-ghost]').length;
    if (ghosts) p.push(`${ghosts} ghost(s) left`);
    if (ul.style.height) p.push(`inline height ${ul.style.height} left on the list`);
    const running = ul.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length;
    if (running) p.push(`${running} animation(s) still running`);
    return p;
  },
};
(async () => {
  const out = { reduced: REDUCED };
  for (const [name, c] of CASES) {
    if (!!c.reduced !== REDUCED) continue;
    let timer;
    const hung = new Promise((resolve) => { timer = setTimeout(() => resolve([`steps did not finish in ${CASE_MS / 1000} s`]), CASE_MS); });
    try {
      out[name] = await Promise.race([(async () => c.run(c.url ? await t.open(c.url, c.width) : null, t))(), hung]);
    } catch (e) {
      out[name] = [`steps threw: ${e}`];
    }
    clearTimeout(timer);
    document.querySelectorAll('iframe:not([hidden])').forEach((f) => f.remove());
    await post(out);
  }
  await post({ ...out, done: true });
})();
</script></body></html>"""


# Put ahead of everything in each page that motion_checks serves with `note_errors`: what goes wrong in
# the page's scripts is taken down for the case that asks. A script that did not load says so at its element
# and no further up, which only a capturing listener hears. Another host's script is left out: it comes from a
# service that may not be there.
NOTE_ERRORS = """<script>window.__errors = [];
addEventListener('error', (e) => {
  if (e instanceof ErrorEvent) __errors.push(e.message);
  else if (e.target.tagName === 'SCRIPT' && (!e.target.src || new URL(e.target.src).origin === location.origin)) {
    const which = e.target.src ? `the script ${new URL(e.target.src).pathname}` : 'a script written in the page';
    __errors.push(`${which}, or one that it imports, did not load`);
  }
}, true);
addEventListener('unhandledrejection', (e) => __errors.push(`unhandled rejection: ${e.reason}`));</script>"""


def motion_checks(public_root: Path, pages: list[tuple[str, str]], redirects=None, note_errors=False) -> None:
    """Drive the given pages' motion in headless Chrome and fail on anything their steps report.

    `public_root` is served on a free localhost port with Firebase's clean URLs (serve.py's
    route(); `redirects` defaults to firebase.json's public ones for public/, none otherwise),
    because root-relative scripts do not load from file://. Each entry of `pages` is one case,
    `(name, steps)`: the name, unique among the cases, is what the check reports; the steps are a
    JavaScript object literal {url, width (default 1280), reduced (true: run under
    prefers-reduced-motion), run: async (iframe, t) => [problem, ...]}, `t` being the harness's
    helpers (sleep, until, settled, loaded, heightEases, visible, open, only, ghostsStay,
    ghostsAt). Without a url, run gets no iframe and opens its own with t.open. An empty list
    from run is a pass; a case that throws or runs past CASE_MS (30 s) fails on its own.
    With `note_errors` each page is served with NOTE_ERRORS in it."""
    root = public_root.resolve()
    print(f"motion (headless Chrome, {root.relative_to(ROOT) if root.is_relative_to(ROOT) else root}/)")
    if not Path(CHROME).exists():
        warn("Google Chrome not found — motion checks skipped")
        return
    names = [name for name, _ in pages]
    repeated = sorted({n for n in names if names.count(n) > 1})
    if repeated:
        fail(f"motion case names are not unique: {repeated}")
        return
    cases = ",\n".join(f"[{json.dumps(name)}, {steps}]" for name, steps in pages)
    harness = MOTION_HARNESS.replace("/*CASES*/", cases).encode()
    # Every case could run to its 30 s ceiling; a hang past that is Chrome's, not a case's.
    budget = 20 + 35 * len(pages)
    posted, box = threading.Event(), {}

    class Handler(serve.Handler):
        public = public_root

        def reply(self, body=b"", ctype="text/html; charset=utf-8"):
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/__motion":
                return self.reply(harness)
            if self.path == "/__motion/hold":
                posted.wait(budget)
                return self.reply()
            if note_errors:
                status, target = serve.route(self.public, self.path, self.redirects)
                if status == 200 and target.suffix == ".html":
                    html = target.read_bytes()
                    # After the doctype, without which a page is drawn by other rules.
                    doctype = re.search(rb"<!doctype[^>]*>", html, re.I)
                    at = doctype.end() if doctype else 0
                    return self.reply(html[:at] + NOTE_ERRORS.encode() + html[at:])
            super().do_GET()

        def do_POST(self):
            if self.path != "/__motion/result":
                return self.send_error(404)
            box["data"] = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            try:
                if json.loads(box["data"]).get("done"):
                    posted.set()
            except json.JSONDecodeError:
                pass
            self.reply()

        def log_message(self, *args):
            pass
    Handler.redirects = (serve.load_redirects() if public_root.resolve() == PUBLIC.resolve() else ()) if redirects is None else redirects

    server = QuietServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/__motion"
    results = {}
    try:
        for reduced in (False, True):
            run = "reduced-motion run" if reduced else "motion run"
            posted.clear()
            box.clear()
            flags = ["--force-prefers-reduced-motion"] if reduced else []
            try:
                subprocess.run([CHROME, "--headless=new", "--disable-gpu", *flags, "--dump-dom", url],
                               capture_output=True, timeout=budget + 30)
            except subprocess.TimeoutExpired:
                fail(f"motion harness ({run}): Chrome did not exit within {budget + 30} s")
            try:
                data = json.loads(box["data"])
            except (KeyError, json.JSONDecodeError):
                fail(f"motion harness ({run}) produced no result")
                continue
            if "__error" in data:
                fail(f"motion harness ({run}) failed to run: {data['__error']}")
                continue
            check(data.pop("reduced") == reduced, f"the {run} sees prefers-reduced-motion: {'reduce' if reduced else 'no-preference'}")
            if not data.pop("done", False):
                fail(f"motion harness ({run}) stopped part way; the cases after the last result did not run")
            results.update(data)
    finally:
        server.shutdown()
        server.server_close()
    for name in names:
        problems = results.get(name)
        check(problems == [], f"{name}: {'; '.join(problems) if problems else 'no result' if problems is None else 'as designed'}")


def public_motion_pages(public=PUBLIC):
    """The public site's motion cases: the research index's filter glide (SKILL.md, filters.js) and
    a doc's word definitions."""
    pages = [
        # Review Focus 3: a link's ?filter= applies at load without a glide.
        # Watched from its first frame: a 150 ms chip fade would be over by the load event. First,
        # so the page loads cold, as from a link: the chips may be styled before filters.js runs.
        # A link naming several categories opens on the first (radios).
        ("/research?filter=rendering,ai opens on Rendering alone, with nothing animating", """{ run: async (_, t) => {
          const seen = new Set();
          const f = await t.open('/research?filter=rendering,ai', 1280, (d) => d.getAnimations().forEach((a) => seen.add(`${a.effect.target.className || a.effect.target.tagName} ${a.transitionProperty || 'animation'}`)));
          const d = f.contentDocument, p = [];
          if (seen.size) p.push(`animated while loading: ${[...seen].join(', ')}`);
          if (!d.getElementById('cat-rendering').checked) p.push('Rendering is not checked');
          if (d.getElementById('cat-ai').checked) p.push('AI is checked too');
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="rendering"]')));
        } }"""),
        # A chip click glides at once and settles on the filtered list alone.
        ("/research: an AI click glides, then only the AI docs show", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          d.getElementById('cat-ai').click();
          await t.sleep(30);
          // The list's own animations: the chip's colour transition does not count.
          if (!d.querySelector('.all-docs').getAnimations({ subtree: true }).length) p.push('nothing in the list animates 30 ms after the click');
          if (!d.querySelector('.all-docs > [data-ghost]')) p.push('no leaving card fades out where it was');
          // While the list's height eases, its cards keep their own height (a grid would stretch them).
          const shown = [...d.querySelectorAll('.all-docs > li:not([data-ghost])')].filter(t.visible);
          const mid = shown.map((li) => li.offsetHeight);
          await t.settled(d);
          shown.forEach((li, i) => { if (Math.abs(li.offsetHeight - mid[i]) > 1) p.push(`card ${i} is ${mid[i]} px tall mid-glide, ${li.offsetHeight} px after`); });
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="ai"]')));
        } }"""),
        # The chips are radios (single select): AI then Rendering within 100 ms ends on Rendering alone.
        # Review Focus 1: a click during a glide cancels it and ends on the last click's state.
        # A card leaving mid-glide fades out where it is on screen, at the opacity it has: its ghost
        # starts on the card's drawn rect (place plus the move or rise in flight), not its layout place.
        ("/research: AI then Rendering within 100 ms ends on the rendering docs alone", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument;
          d.getElementById('cat-ai').click();
          await t.sleep(50);
          const p = t.ghostsStay(d, '.all-docs', () => d.getElementById('cat-rendering').click());
          await t.sleep(20);
          p.push(...t.ghostsAt(d));
          await t.settled(d);
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="rendering"]')));
        } }"""),
        ("/research: docs leaving mid-arrival fade from where and how they were", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument;
          d.getElementById('cat-rendering').click();
          await t.settled(d);
          d.getElementById('cat-ai').click();
          await t.sleep(200);
          const p = t.ghostsStay(d, '.all-docs', () => d.getElementById('cat-rendering').click());
          await t.sleep(20);
          p.push(...t.ghostsAt(d));
          await t.settled(d);
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="rendering"]')));
        } }"""),
        # A second click on a checked radio keeps it checked: nothing clears it, the list stays filtered.
        ("/research: AI twice keeps AI checked and only the AI docs shown", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          d.getElementById('cat-ai').click();
          await t.sleep(50);
          d.getElementById('cat-ai').click();
          await t.settled(d);
          if (!d.getElementById('cat-ai').checked) p.push('a second click cleared the AI radio');
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="ai"]')));
        } }"""),
        # All is the form's reset: its glide starts from the places before the reset.
        ("/research: All after AI glides back to every doc", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          d.getElementById('cat-ai').click();
          await t.settled(d);
          d.querySelector('.filters .all').click();
          await t.sleep(30);
          if (!d.querySelector('.all-docs').getAnimations({ subtree: true }).length) p.push('nothing in the list animates 30 ms after All');
          await t.settled(d);
          return p.concat(t.only(d, '.all-docs', () => true));
        } }"""),
        # All is done by hand, at once: the glide starts in the click's own task, so no frame can
        # paint the unfiltered list before it, and the address loses its filter.
        ("/research: All after a link's AI glides in the same task and clears the address", """{ url: '/research?filter=ai', run: async (f, t) => {
          const d = f.contentDocument, w = f.contentWindow, p = [];
          await t.settled(d);
          d.querySelector('.filters .all').click();
          if (!d.querySelector('.all-docs').getAnimations({ subtree: true }).length) p.push("nothing in the list animates in the click's own task, so a frame could paint the unfiltered list first");
          if (d.getElementById('cat-ai').checked) p.push('AI is still checked');
          if (/filter=/.test(w.location.search)) p.push(`the address still names a filter (${w.location.search})`);
          await t.settled(d);
          return p.concat(t.only(d, '.all-docs', () => true));
        } }"""),
        # A card that is arriving and then stays moves on from how it is drawn: it keeps the opacity
        # and the scale it has reached, rather than jumping to opacity 1 and full size in one frame.
        ("/research: Film, All, then Rendering mid-arrival: the cards keep their opacity and scale", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument, w = f.contentWindow, p = [];
          d.getElementById('cat-film').click();
          await t.settled(d);
          d.querySelector('.filters .all').click();
          await t.sleep(150);
          const coming = [...d.querySelectorAll('.all-docs > li[data-categories~="rendering"]:not([data-categories~="film"])')];
          const look = (li) => { const cs = w.getComputedStyle(li), m = new DOMMatrix(cs.transform); return [+cs.opacity, Math.hypot(m.a, m.b)]; };
          const before = coming.map(look);
          if (!before.some(([o]) => o < 0.9)) p.push(`no rendering doc is mid-arrival 150 ms after All (opacity ${before.map(([o]) => o.toFixed(2)).join(', ')})`);
          d.getElementById('cat-rendering').click();
          coming.forEach((li, i) => {
            const [o0, s0] = before[i], [o1, s1] = look(li);
            if (Math.abs(o1 - o0) > 0.05) p.push(`card ${i} jumps from opacity ${o0.toFixed(2)} to ${o1.toFixed(2)}`);
            if (Math.abs(s1 - s0) > 0.005) p.push(`card ${i} jumps from scale ${s0.toFixed(3)} to ${s1.toFixed(3)}`);
          });
          await t.settled(d);
          coming.forEach((li, i) => { const o = +w.getComputedStyle(li).opacity; if (o !== 1) p.push(`card ${i} ends at opacity ${o}`); });
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="rendering"]')));
        } }"""),
        # Review Focus 2: reduced motion filters in the same frame, with no animation at all.
        ("/research under reduced motion: an AI click is final at once", """{ url: '/research', reduced: true, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          d.getElementById('cat-ai').click();
          await t.sleep(20);
          const n = d.getAnimations().filter((a) => a.playState === 'running').length;
          if (n) p.push(`${n} animation(s) running 20 ms after the click`);
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="ai"]')));
        } }"""),
        ("/research under reduced motion: All after AI is final at once", """{ url: '/research?filter=ai', reduced: true, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          d.querySelector('.filters .all').click();
          const n = d.getAnimations().filter((a) => a.playState === 'running').length;
          if (n) p.push(`${n} animation(s) running in the click's own task`);
          return p.concat(t.only(d, '.all-docs', () => true));
        } }"""),
        # Review Focus 4: after a resize, a glide starts from where the cards are now, not from
        # where they were at the old width.
        ("/research at 1280 then 390 px: an AI click moves each card from its 390 px place", """{ url: '/research', run: async (f, t) => {
          const d = f.contentDocument, ul = d.querySelector('.all-docs'), p = [];
          await t.sleep(100);
          f.style.width = '390px';
          // Long enough for the narrower cards to settle.
          await t.sleep(500);
          const at = (li) => { const r = li.getBoundingClientRect(), l = ul.getBoundingClientRect(); return [r.left - l.left, r.top - l.top]; };
          const staying = [...ul.querySelectorAll(':scope > li[data-categories~="ai"]')];
          const before = new Map(staying.map((li) => [li, at(li)]));
          d.getElementById('cat-ai').click();
          await t.sleep(30);
          const first = new Map(staying.map((li) => {
            const a = li.getAnimations().find((a) => a.effect.getKeyframes()[0].transform);
            return [li, a ? new DOMMatrix(a.effect.getKeyframes()[0].transform) : new DOMMatrix()];
          }));
          await t.settled(d);
          staying.forEach((li, i) => {
            const [x0, y0] = before.get(li), [x1, y1] = at(li), m = first.get(li);
            if (Math.abs(m.e - (x0 - x1)) > 1.5 || Math.abs(m.f - (y0 - y1)) > 1.5)
              p.push(`card ${i} starts at (${m.e}, ${m.f}), not at its offset (${x0 - x1}, ${y0 - y1})`);
          });
          return p.concat(t.only(d, '.all-docs', (li) => li.matches('[data-categories~="ai"]')));
        } }"""),
    ]
    docs = sorted(((re.search(r'<meta property="article:published_time" content="([^"]+)"', p.read_text(encoding="utf-8")) or [None, ""])[1], p.stem)
                  for p in (public / DOCS_DIR).glob("*.html") if 'class="term-def"' in p.read_text(encoding="utf-8"))
    if docs:
        slug = docs[-1][1]
        pages.append((f"/research/{slug}: a word definition fades in and out", """{ url: '/research/%s', run: async (f, t) => {
          const el = f.contentDocument.querySelector('.term-def'), p = [];
          el.showPopover();
          if (!el.getAnimations().length) p.push('nothing animates as it opens');
          await t.sleep(400);
          el.hidePopover();
          if (!el.getAnimations().length) p.push('nothing animates as it closes');
          return p;
        } }""" % slug))
    return pages


# -------------------------------------------------------------------------- live

def fetch(url):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    req = urllib.request.Request(url, headers={"User-Agent": "csarko-sh-site-check", "Accept-Encoding": "identity"})
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=15) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()
    except (urllib.error.URLError, OSError) as e:
        return 0, {"location": f"unreachable: {getattr(e, 'reason', e)}"}, b""


def old_front_checks(base):
    """The store is the one list of games and films: the old list addresses lead there for good, and it answers
    for itself. The other hosts are published by their own deploys (fronts/deploy.sh, apps/deploy.sh), after the
    site on the store's first publishing, so one that does not lead there yet is a warning."""
    pages = [(f"{base}/{d}", target, fail) for d, target in OLD_PAGES]
    for url, target, report in pages + [(host, target, warn) for host, target in OLD_HOSTS]:
        s, h, _ = fetch(url)
        (ok if s == 301 and h.get("location") == target else report)(f"{url} -> {s} {h.get('location', '')}")
    s, h, _ = fetch(STORE)
    check(s == 200 and "location" not in h, f"{STORE} -> {s} {h.get('location', '')}")


def live_checks(base):
    base = base.rstrip("/")
    print(f"live: {base}")
    _, catch_all = csp_from_config()
    status, headers, body = fetch(base + "/")
    check(status == 200, f"/ -> {status}")
    for key, good in REQUIRED_HEADERS.items():
        v = headers.get(key.lower())
        check(v and good(v), f"header {key}: {(v or 'missing')[:70]}")
    check(headers.get("content-security-policy") == catch_all.get("Content-Security-Policy"), "live CSP matches firebase.json")
    check("max-age" in headers.get("strict-transport-security", ""), "Strict-Transport-Security present")
    if body != (PUBLIC / "index.html").read_bytes():
        warn("live index.html differs from public/index.html (not deployed yet?)")

    live_page = Page()
    live_page.feed(body.decode("utf-8", "replace"))
    third_js = 0
    for attrs, _ in live_page.scripts:
        if attrs.get("src") and local_path(attrs["src"]) is None:
            s, _, js = fetch(attrs["src"] if attrs["src"].startswith("http") else "https:" + attrs["src"])
            third_js += len(js)
    check(third_js <= BUDGET_SCRIPTS, f"third-party JavaScript {third_js:,} B (budget {BUDGET_SCRIPTS:,})")

    for path, want in (("/robots.txt", "text/plain"), ("/sitemap.xml", "xml"), ("/og-image.jpg", "image/jpeg"),
                       ("/portrait.jpg", "image/jpeg"), ("/favicon.ico", "image"), ("/apple-touch-icon.png", "image/png")):
        s, h, _ = fetch(base + path)
        check(s == 200 and want in h.get("content-type", ""), f"{path} -> {s} {h.get('content-type', '')}")
    asset = next(iter(sorted((PUBLIC / "assets").glob("*.avif"))), None)
    if asset:
        s, h, _ = fetch(f"{base}/assets/{asset.name}")
        check(s == 200 and "immutable" in h.get("cache-control", ""), f"/assets/{asset.name} -> {s}, {h.get('cache-control')}")

    built = [rel for rel in indexable_pages() if rel.startswith(f"{DOCS_DIR}/")]
    for rel in built:
        path = canonical_for(rel)[len(SITE):]
        s, h, _ = fetch(base + path)
        same_csp = h.get("content-security-policy") == catch_all.get("Content-Security-Policy")
        check(s == 200 and same_csp, f"{path} -> {s}, CSP {'matches' if same_csp else 'differs from'} firebase.json")
    # cleanUrls redirects the trailing slash of the one folder with an index page.
    if built:
        s, h, _ = fetch(f"{base}/{DOCS_DIR}/")
        check(s in (301, 308) and h.get("location", "").endswith(f"/{DOCS_DIR}"),
              f"/{DOCS_DIR}/ -> {s} {h.get('location', '')}")
    newest = newest_doc()
    if newest:
        clean = canonical_for(newest)[len(SITE):]
        s, h, _ = fetch(base + clean + ".html")
        check(s in (301, 308) and h.get("location", "").endswith(clean), f"{clean}.html -> {s} {h.get('location', '')}")
    old_front_checks(base)
    # Any page under /apps leads to the store too, and the stable pictures, which share cards and READMEs use,
    # keep answering where they were.
    s, h, _ = fetch(f"{base}/apps/some-app")
    check(s == 301 and h.get("location") == STORE, f"/apps/some-app -> {s} {h.get('location', '')}")
    for picture in sorted((PUBLIC / PROJECTS_DIR).glob("*.jpg")):
        s, h, _ = fetch(f"{base}/{PROJECTS_DIR}/{picture.name}")
        check(s == 200 and "image/jpeg" in h.get("content-type", ""), f"/{PROJECTS_DIR}/{picture.name} -> {s} {h.get('content-type', '')}")
    # The old site's /contact page (still in Google's results, 2026-11-12) is the home page's Contact section.
    s, h, _ = fetch(f"{base}/contact")
    check(s == 301 and h.get("location", "").endswith("/#contact"), f"/contact -> {s} {h.get('location', '')}")
    # The docs moved from /docs to /research; links and search results still point at the old URLs.
    if any(rel.startswith(f"{DOCS_DIR}/") for rel in built):
        old = [f"/{LEGACY_DOCS_DIR}"] + ([f"/{LEGACY_DOCS_DIR}/{Path(newest).stem}"] if newest else [])
        for path in old:
            want = f"/{DOCS_DIR}{path[len(LEGACY_DOCS_DIR) + 1:]}"
            s, h, _ = fetch(base + path)
            check(s == 301 and h.get("location", "").split("?")[0].endswith(want), f"{path} -> {s} {h.get('location', '')}")
    # A regex, not an XML parser: this is network input, and <loc> is all we need from it.
    _, _, body = fetch(base + "/sitemap.xml")
    locs = [loc for loc in re.findall(r"<loc>([^<]+)</loc>", body.decode("utf-8", "replace")) if loc.startswith(SITE)]
    dead = [loc for loc in locs if fetch(base + loc[len(SITE):])[0] != 200]
    check(locs and not dead, f"every live sitemap URL returns 200 {dead or f'({len(locs)} URLs)'}")

    s, h, body = fetch(base + "/some/missing/page")
    check(s == 404 and b"Page not found" in body and b"noindex" in body, f"missing page -> {s} with the custom 404 page")
    s, h, _ = fetch("http://" + base.split("://", 1)[1] + "/")
    check(s in (301, 308) and h.get("location", "").startswith("https://"), f"http:// -> {s} {h.get('location', '')}")
    s, h, _ = fetch("https://www." + base.split("://", 1)[1] + "/some/path?x=1")
    if s in (301, 308) and h.get("location") == base + "/some/path?x=1":
        ok(f"www -> {s} {h['location']}")
    else:
        warn(f"www does not redirect correctly ({s} {h.get('location', '')})")


def lighthouse(base):
    # Audit the home page and the newest doc, each once per theme (0 = dark, 1 = light).
    base = base.rstrip("/")
    newest = newest_doc()
    urls = [base + "/"] + ([base + canonical_for(newest)[len(SITE):]] if newest else [])
    for url in urls:
        for theme, scheme in (("dark", 0), ("light", 1)):
            lighthouse_run(url, theme, scheme)


LIGHTHOUSE_CATEGORIES = "seo,accessibility,performance,best-practices"


def lighthouse_run(url, theme, scheme, categories=LIGHTHOUSE_CATEGORIES):
    print(f"lighthouse ({theme} theme): {url}")
    name = re.sub(r"[^a-z0-9]+", "-", url.split("://", 1)[-1].lower()).strip("-")
    out = f"/tmp/csarko-sh-lighthouse-{name}-{theme}.json"
    # Lighthouse's emulated phone carries a stock user agent, which the visits collector would
    # count as a visitor; naming Lighthouse in it makes the collector flag the run as a bot.
    ua = "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse"
    # An earlier run's report must not stand in for a run that writes none.
    Path(out).unlink(missing_ok=True)
    subprocess.run(["npx", "-y", "lighthouse@12", url, "--quiet", f"--emulated-user-agent={ua}",
                    f"--chrome-flags=--headless=new --blink-settings=preferredColorScheme={scheme}",
                    f"--only-categories={categories}",
                    "--output=json", f"--output-path={out}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        report = json.load(open(out))
    except (OSError, json.JSONDecodeError):
        fail("Lighthouse did not produce a report")
        return
    if "runtimeError" in report:
        fail(f"Lighthouse could not judge the page: {report['runtimeError']['message']}")
        return
    for key, cat in report["categories"].items():
        score, floor = round(cat["score"] * 100), (95 if key == "performance" else 100)
        check(score >= floor, f"{cat['title']} {score} (must be ≥ {floor})")
        if score < floor:
            for ref in cat["auditRefs"]:
                au = report["audits"][ref["id"]]
                if au.get("score") is not None and au["score"] < 1 and ref.get("weight", 0) > 0:
                    print(f"          ↳ {au['title']} {au.get('displayValue', '')}")
    a = report["audits"]
    cls = a["cumulative-layout-shift"].get("numericValue", 0)
    check(cls <= 0.05, f"Cumulative Layout Shift {cls:.3f} (must be ≤ 0.05)")
    print(f"        LCP {a['largest-contentful-paint'].get('displayValue')} · CLS {a['cumulative-layout-shift'].get('displayValue')} · TBT {a['total-blocking-time'].get('displayValue')}")


def observatory(host):
    print(f"mozilla observatory: {host}")
    req = urllib.request.Request(f"https://observatory-api.mdn.mozilla.net/api/v2/scan?host={host}", method="POST",
                                 headers={"User-Agent": "csarko-sh-site-check"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            result = json.load(r)
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as e:
        fail(f"Observatory scan failed: {e}")
        return
    check(result.get("grade") == "A+", f"grade {result.get('grade')} (score {result.get('score')}) {result.get('details_url', '')}")


def strip_comments(js: bytes) -> bytes:
    """What build_assets.py ships of our own scripts: the code without its whole-line // comments
    (the same rule as its strip_comments, so the hash below can be verified; a drift fails loudly)."""
    return b"".join(line for line in js.splitlines(keepends=True) if not line.lstrip().startswith(b"//"))


def analytics_checks(pages):
    """Every page carries the two lib-visits tags, with the vendored files' hashes, and nothing else."""
    print("analytics")
    if not ANALYTICS:
        for name, (page, html) in pages.items():
            check("data-visits" not in html, f"{name}: analytics is off and no visits tag is present")
        return

    def want(stem):
        data = strip_comments((SKILL / f"assets/vendor/{stem}.min.js").read_bytes())
        return f"{stem}.{hashlib.sha256(data).hexdigest()[:8]}.js"
    want_core, want_vitals = want("visits"), want("vitals")
    # Every page's own script (assets/display.js: who recolours the page), hashed the same way.
    display_data = strip_comments((SKILL / "assets/display.js").read_bytes())
    want_display = f"display.{hashlib.sha256(display_data).hexdigest()[:8]}.js"
    # A doc page's own script (assets/reading.js), hashed the same way, on doc pages only.
    reading_data = strip_comments((SKILL / "assets/reading.js").read_bytes())
    want_reading = f"reading.{hashlib.sha256(reading_data).hexdigest()[:8]}.js"
    # /research's own script (assets/filters.js: a link's ?filter= checks the chips).
    filters_data = strip_comments((SKILL / "assets/filters.js").read_bytes())
    want_filters = f"filters.{hashlib.sha256(filters_data).hexdigest()[:8]}.js"
    for name, (page, html) in pages.items():
        scripts = [a for a, _ in page.scripts]
        core = [a for a in scripts if "data-visits" in a]
        check(len(core) == 1, f"{name}: one visits tag ({len(core)} found; if not, run generate-assets.sh)")
        if core:
            c = core[0]
            check(c.get("data-visits") == ANALYTICS["endpoint"], f"{name}: the visits tag's endpoint is {ANALYTICS['endpoint']} (found {c.get('data-visits')})")
            check(local_path(c.get("src", "")) is not None and c.get("src", "").endswith(f"assets/{want_core}"),
                  f"{name}: the visits tag loads the vendored file ({want_core}); a mismatch is a stale build")
            check("defer" in c, f"{name}: the visits tag is deferred")
        vitals = [a for a in scripts if a.get("src", "").endswith(f"assets/{want_vitals}")]
        check(len(vitals) == 1, f"{name}: one vitals tag ({want_vitals}; {len(vitals)} found, else a stale build)")
        if vitals:
            check("defer" in vitals[0], f"{name}: the vitals tag is deferred")
        display = [a for a in scripts if a.get("src", "").endswith(f"assets/{want_display}")]
        check(len(display) == 1 and "defer" in display[0], f"{name}: one deferred display tag ({want_display}; else a stale build)")
        reading = [a for a in scripts if a.get("src", "").endswith(f"assets/{want_reading}")]
        if page_kind(name) == "doc":
            check(len(reading) == 1 and "defer" in reading[0], f"{name}: one deferred reading tag ({want_reading}; else a stale build)")
        else:
            check(not reading, f"{name}: reading.js is for doc pages only")
        filters = [a for a in scripts if a.get("src", "").endswith(f"assets/{want_filters}")]
        if page_kind(name) == "docs-index":
            check(len(filters) == 1 and "defer" in filters[0], f"{name}: one deferred filters tag ({want_filters}; else a stale build)")
            check('<form class="filters"' in html, f"{name}: the filter chips the filters tag reads")
        else:
            check(not filters, f"{name}: filters.js is for /research only")
        # scene_checks holds the scene's tag to its pages.
        scene = scene_tags(page) if name in SCENE_PAGES else []
        others = [a.get("src") or "(inline)" for a in scripts if a not in core and a not in vitals and a not in display and a not in reading and a not in filters
                  and a not in scene]
        check(not others, f"{name}: no scripts besides the two visits tags, display.js, a doc's reading.js and the research index's filters.js {others or ''}")
        if page_kind(name) == "doc":
            check(html.count(" data-read-end") == 1, f"{name}: one data-read-end marker")
    _, catch_all = csp_from_config()
    csp = parse_csp(catch_all.get("Content-Security-Policy"))
    check(csp.get("script-src") == ["'self'"], "CSP script-src is exactly 'self'")
    check(csp.get("connect-src") == ["'self'"], "CSP connect-src is exactly 'self'")
    check(csp.get("img-src") == ["'self'"], "CSP img-src is exactly 'self'")


# ---- admin.csarko.sh: a csarko.sh page in everything but indexing (AGENTS.md "Admin pages")

ADMIN = ROOT / "admin" / "public"


def admin_motion_pages():
    """The admin pages' motion cases (AGENTS.md "Admin pages", the motion rule), on the sample data
    (`?preview`): the folds' accordion, the eased card heights and the heights they remember, the
    account menu, the glide of a chip-filtered list and the paths' cross-fade, the Billing page's
    folds and range change, the Games page's lines, filters, mark and range, the same under
    reduced motion, and a warm reload that moves nothing."""
    pages = [
        ("/csarko.sh/: a fold opens as an accordion", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const fold = d.querySelector('#card-visitors details.folded');
          if (!fold) return ['no fold in the Visitors card'];
          fold.querySelector('summary').click();
          await t.sleep(30);
          if (!t.running(fold).length) p.push('nothing in the fold animates 30 ms after the click');
          if (!t.heightEases(fold).length) p.push('its height does not ease');
          await t.settled(d);
          if (!fold.open) p.push('it is not open once it settles');
          return p.concat(t.clean(fold, 'the fold'));
        } }"""),
        # Review Focus 1: a second click while it opens is the last word.
        ("/csarko.sh/: a fold clicked twice within 50 ms ends closed", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const fold = d.querySelector('#card-visitors details.folded'), summary = fold.querySelector('summary');
          summary.click();
          await t.sleep(50);
          summary.click();
          await t.settled(d);
          if (fold.open) p.push('it is open after the second click');
          return p.concat(t.clean(fold, 'the fold'));
        } }"""),
        # Review Focus 5. Enter or Space on a focused summary is the browser's click on it (detail 0);
        # a page cannot send a trusted key, so the steps send that click and check nothing eats the key.
        ("/csarko.sh/: Enter on a focused summary opens it like a click", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const fold = d.querySelector('#card-visitors details.folded'), summary = fold.querySelector('summary');
          summary.focus();
          if (d.activeElement !== summary) p.push('the summary does not take focus');
          const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
          summary.dispatchEvent(key);
          if (key.defaultPrevented) p.push('a script swallows Enter on the summary');
          summary.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
          await t.sleep(30);
          if (!t.heightEases(fold).length) p.push('its height does not ease');
          await t.settled(d);
          if (!fold.open) p.push('it is not open');
          if (d.activeElement !== summary) p.push('the summary lost focus');
          return p.concat(t.clean(fold, 'the fold'));
        } }"""),
        # Review Focus 5: opened or closed by something else (find-in-page, a script), it just changes,
        # and the next click still animates.
        ("/csarko.sh/: a fold toggled by script just changes, and the next click still animates", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const fold = d.querySelector('#card-pages details.folded'), summary = fold.querySelector('summary');
          fold.open = true;
          await t.sleep(30);
          // Its arrow turns (CSS); the accordion itself does nothing: no ease, no fade.
          if (t.heightEases(fold).length || [...fold.children].some((c) => c.localName !== 'summary' && t.running(c).length)) p.push('opened by script, the accordion animates it');
          summary.click();
          await t.sleep(30);
          if (!t.heightEases(fold).length) p.push('the click after does not ease it shut');
          await t.settled(d);
          if (fold.open) p.push('the click after does not close it');
          summary.click();
          await t.sleep(50);
          fold.open = false;
          await t.settled(d);
          if (fold.open) p.push('closed by script mid-open, it ends open');
          p.push(...t.clean(fold, 'the fold'));
          summary.click();
          await t.sleep(30);
          if (!t.heightEases(fold).length) p.push('the click after that does not ease it open');
          await t.settled(d);
          if (!fold.open) p.push('the click after that does not open it');
          return p.concat(t.clean(fold, 'the fold'));
        } }"""),
        # A card whose height changes eases to it, and what it remembers is its final height.
        ("/csarko.sh/: a range change eases a card's height and remembers final heights", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, w = d.defaultView, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          // charts.js holdKey(): page, card, the query sorted, the width to 40 px.
          const view = (search) => [...new URLSearchParams(search)].sort().map(([k, v]) => `${k}=${v}`).join('&');
          const width = Math.round(w.innerWidth / 40);
          const prefix = `admin:hold:${w.location.pathname}|`;
          // A height for the 30-day view that the card does not have, so the change must move it.
          const card = d.getElementById('card-visitors');
          const next = new URL(w.location.href);
          next.searchParams.set('range', '30');
          w.localStorage.setItem(`${prefix}visitors|${view(next.search)}|${width}`, String(card.getBoundingClientRect().height + 120));
          [...d.querySelectorAll('#range button')].find((b) => b.textContent === '30 days').click();
          await t.sleep(30);
          if (!t.heightEases(card).length) p.push('the Visitors card does not ease to the height remembered for the range');
          await t.sleep(1000);
          if (!await t.loaded(d) || !await t.settled(d)) p.push('the cards did not settle');
          const suffix = `|${view(w.location.search)}|${width}`;
          let n = 0;
          for (let i = 0; i < w.localStorage.length; i += 1) {
            const k = w.localStorage.key(i);
            if (!k.startsWith(prefix) || !k.endsWith(suffix)) continue;
            const id = k.slice(prefix.length, k.length - suffix.length), el = d.getElementById(`card-${id}`);
            if (!el) continue;
            n += 1;
            const have = el.getBoundingClientRect().height, kept = Number(w.localStorage.getItem(k));
            if (Math.abs(have - kept) > 1) p.push(`${id} is ${have.toFixed(1)} px tall, remembered as ${kept}`);
            p.push(...t.clean(el, id));
          }
          const cards = d.querySelectorAll('.card').length;
          if (n !== cards) p.push(`${n} of ${cards} cards remember a height for the 30-day view`);
          return p;
        } }"""),
        ("/csarko.sh/: the account menu grows in and fades out", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.until(() => d.querySelector('#account .avatar'))) return ['no account button'];
          const button = d.querySelector('#account .avatar'), menu = d.getElementById('account-menu');
          button.click();
          await t.sleep(30);
          if (menu.hidden) p.push('the menu is not shown');
          if (!menu.getAnimations().length) p.push('nothing animates as it opens');
          await t.settled(d);
          d.body.click();
          await t.sleep(30);
          if (!menu.getAnimations().length) p.push('nothing animates as it closes');
          if (!menu.inert) p.push('it can be clicked and focused while it fades out');
          if (button.getAttribute('aria-expanded') !== 'false') p.push('the button still says expanded');
          if (!await t.settled(d)) p.push(`still animating after 3 s: ${t.busy(d).join(', ')}`);
          if (!menu.hidden) p.push('it is not hidden once it has faded');
          if (menu.inert) p.push('it is left inert');
          // Review Focus 1: open and closed again within 50 ms ends closed.
          button.click();
          await t.sleep(50);
          button.click();
          await t.settled(d);
          if (!menu.hidden) p.push('opened and closed within 50 ms, it ends shown');
          return p;
        } }"""),
        # Day Hike's page loads this theme.css, and its live bundle shows a bare .tooltip with an
        # inline display: block alone (its new one brings its own .tooltip.on rules), so the host's
        # fade is scoped to the host's own tooltips (charts.js tooltip(): .tooltip.fades).
        ("/csarko.sh/: a bare .tooltip shows on display: block; the host's own fades in", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, w = d.defaultView, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const hit = d.querySelector('.chart .hit');
          if (!hit) return ['no chart mark to hover'];
          const host = hit.closest('svg').parentElement;
          const bare = d.createElement('div');
          bare.className = 'tooltip';
          bare.style.display = 'block';
          bare.textContent = 'Day Hike';
          host.append(bare);
          const cs = w.getComputedStyle(bare);
          if (+cs.opacity !== 1) p.push(`a bare .tooltip shown with display: block is at opacity ${cs.opacity}`);
          if (cs.translate !== 'none') p.push(`a bare .tooltip shown with display: block is moved by ${cs.translate}`);
          bare.remove();
          hit.dispatchEvent(new PointerEvent('pointerenter'));
          const tip = host.querySelector('.tooltip.on');
          if (!tip) return p.concat(['hovering a mark shows no tooltip']);
          await t.sleep(30);
          if (!tip.getAnimations().length) p.push('the host tooltip does not fade in');
          await t.settled(d);
          const o = +w.getComputedStyle(tip).opacity;
          if (o !== 1) p.push(`the host tooltip ends at opacity ${o}`);
          hit.dispatchEvent(new PointerEvent('pointerleave'));
          return p;
        } }"""),
        ("/csarko.sh/: Hide suspect glides the journeys and leaves no ghost","""{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const card = d.getElementById('card-journeys'), list = card.querySelector('.j-list');
          const button = [...card.querySelectorAll('.j-filters button')].find((b) => b.textContent === 'Hide suspect');
          const suspect = () => !!card.querySelector('li.journey.suspect:not([data-ghost])');
          button.click();
          await t.sleep(30);
          if (!t.running(list).length) p.push('nothing in the list moves 30 ms after the click');
          await t.sleep(600);
          const ghosts = card.querySelectorAll('[data-ghost]').length;
          if (ghosts) p.push(`${ghosts} ghost(s) left 600 ms after the click`);
          await t.settled(d);
          if (!suspect()) p.push('the suspect journey does not show');
          // Review Focus 1: twice within 50 ms ends where it began.
          button.click();
          await t.sleep(50);
          button.click();
          await t.settled(d);
          if (!suspect()) p.push('clicked twice more, the suspect journey is hidden');
          if (card.querySelectorAll('[data-ghost]').length) p.push('ghosts left after two clicks');
          return p.concat(t.clean(list, 'the list'), t.clean(card, 'the card'));
        } }"""),
        # Review Focus 1: the More fold comes and goes again within 300 ms. The space under the list
        # eases to where it ends, with the leaving fold left out, and never snaps when the ease ends.
        ("/csarko.sh/: the More fold appears and leaves within 300 ms, and the space under the list never snaps", """{ url: '/csarko.sh/?preview', run: async (f, t) => {
          const d = f.contentDocument, w = d.defaultView, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const card = d.getElementById('card-journeys'), tail = card.querySelector('.j-tail');
          const button = [...card.querySelectorAll('.j-filters button')].find((b) => b.textContent === 'Hide suspect');
          // 10 journeys, 8 shown: showing the suspect one brings the fold, hiding it again takes it away.
          button.click();
          await t.sleep(100);
          const said = card.querySelector('.j-tail details summary').textContent;
          button.click();
          // The leaving fold keeps the words it had while it fades out: it never says "· 0".
          const says = card.querySelector('.j-tail details summary').textContent;
          if (says !== said) p.push(`the leaving fold's summary changes from "${said}" to "${says}"`);
          const ease = t.heightEases(tail)[0];
          const target = ease ? parseFloat(ease.effect.getKeyframes().at(-1).height) : null;
          const heights = [];
          const frame = () => new Promise((resolve) => { w.requestAnimationFrame(() => resolve()); });
          for (const end = performance.now() + 700; performance.now() < end; await frame()) heights.push(tail.getBoundingClientRect().height);
          await t.settled(d);
          const final = tail.getBoundingClientRect().height;
          if (target !== null && Math.abs(target - final) > 1) p.push(`the space eases to ${target} px but ends at ${final.toFixed(1)} px`);
          const step = Math.max(0, ...heights.slice(1).map((h, i) => Math.abs(h - heights[i])));
          if (step > 20) p.push(`the space under the list steps ${step.toFixed(1)} px in one frame`);
          if (!card.querySelector('.j-tail details').hidden) p.push('the fold is still shown');
          return p.concat(t.clean(tail, 'the space under the list'));
        } }"""),
        ("/ide-arkos/: a session filter glides; First sessions only cross-fades the paths", """{ url: '/ide-arkos/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const sessions = d.getElementById('card-sessions'), list = sessions.querySelector('.j-list');
          [...sessions.querySelectorAll('.j-filters button')].find((b) => b.textContent === 'Only first sessions').click();
          await t.sleep(30);
          if (!t.running(list).length) p.push('nothing in the sessions moves 30 ms after the click');
          await t.settled(d);
          if (sessions.querySelectorAll('[data-ghost]').length) p.push('ghosts left in the sessions');
          const shown = [...list.querySelectorAll('li.journey')];
          if (!shown.length || shown.some((li) => !li.textContent.includes('first session'))) p.push('the sessions shown are not all first sessions');
          const paths = d.getElementById('card-paths');
          [...paths.querySelectorAll('.j-filters button')].find((b) => b.textContent === 'First sessions only').click();
          await t.sleep(30);
          if (!t.running(paths).some((a) => a.effect.getKeyframes().some((k) => 'opacity' in k))) p.push('the paths do not cross-fade');
          await t.settled(d);
          return p.concat(t.clean(list, 'the sessions'), t.clean(sessions, 'the sessions card'), t.clean(paths, 'the paths card'));
        } }"""),
        # Review Focus 1: a range changed twice quickly ends on the second, every card drawn.
        ("/ide-arkos/: two range changes within 50 ms end on the second, every card drawn", """{ url: '/ide-arkos/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const range = (label) => [...d.querySelectorAll('#range button')].find((b) => b.textContent === label);
          range('30 days').click();
          await t.sleep(50);
          range('90 days').click();
          await t.sleep(100);
          if (!await t.loaded(d) || !await t.settled(d, 4000)) p.push('the cards did not settle');
          if (range('90 days').getAttribute('aria-pressed') !== 'true') p.push('90 days is not the range');
          for (const card of d.querySelectorAll('.card')) {
            const body = card.querySelector('.body');
            if (body.querySelector('.skeleton')) p.push(`${card.id} still shows its skeleton`);
            if (Number(getComputedStyle(body).opacity) !== 1) p.push(`${card.id}'s content is drawn at opacity ${getComputedStyle(body).opacity}`);
            p.push(...t.clean(card, card.id));
          }
          return p;
        } }"""),
        # Review Focus 2: under reduced motion every change is final at once, and the same as with motion.
        ("/csarko.sh/ under reduced motion: folds, the menu and the journeys are final at once", """{ url: '/csarko.sh/?preview', reduced: true, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const running = (what) => { const n = t.running(d.documentElement).length; if (n) p.push(`${n} animation(s) running 20 ms after ${what}`); };
          const fold = d.querySelector('#card-visitors details.folded'), summary = fold.querySelector('summary');
          summary.click();
          await t.sleep(20);
          running('a fold click');
          if (!fold.open) p.push('the fold is not open 20 ms after the click');
          summary.click();
          await t.sleep(20);
          if (fold.open) p.push('the fold is not closed 20 ms after a second click');
          p.push(...t.clean(fold, 'the fold'));
          const button = d.querySelector('#account .avatar'), menu = d.getElementById('account-menu');
          button.click();
          await t.sleep(20);
          running('opening the menu');
          if (menu.hidden) p.push('the menu is not shown 20 ms after the click');
          d.body.click();
          await t.sleep(20);
          if (!menu.hidden) p.push('the menu is not hidden 20 ms after a click outside');
          const card = d.getElementById('card-journeys');
          [...card.querySelectorAll('.j-filters button')].find((b) => b.textContent === 'Hide suspect').click();
          await t.sleep(20);
          running('a journeys filter click');
          if (!card.querySelector('li.journey.suspect')) p.push('the suspect journey does not show 20 ms after the click');
          if (card.querySelector('[data-ghost]')) p.push('a ghost is left');
          [...d.querySelectorAll('#range button')].find((b) => b.textContent === '30 days').click();
          await t.loaded(d);
          await t.sleep(20);
          running('the range change answered');
          for (const c of d.querySelectorAll('.card')) p.push(...t.clean(c, c.id));
          return p;
        } }"""),
        # The Billing page (finance/page.js, 2026-10-30): its folds are charts.js folded(), and its
        # range row reloads the cards the way the other pages' does.
        ("/finance/: a fold opens as an accordion", """{ url: '/finance/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const fold = d.querySelector('#card-categories details.folded');
          if (!fold) return ['no fold in the By category card'];
          fold.querySelector('summary').click();
          await t.sleep(30);
          if (!t.running(fold).length) p.push('nothing in the fold animates 30 ms after the click');
          if (!t.heightEases(fold).length) p.push('its height does not ease');
          await t.settled(d);
          if (!fold.open) p.push('it is not open once it settles');
          return p.concat(t.clean(fold, 'the fold'));
        } }"""),
        ("/finance/: a range change fades each card to its skeleton, eases its height and remembers final heights", """{ url: '/finance/?preview', run: async (f, t) => {
          const d = f.contentDocument, w = d.defaultView, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const view = (search) => [...new URLSearchParams(search)].sort().map(([k, v]) => `${k}=${v}`).join('&');
          const width = Math.round(w.innerWidth / 40);
          const prefix = `admin:hold:${w.location.pathname}|`;
          const card = d.getElementById('card-summary'), body = card.querySelector('.body');
          const next = new URL(w.location.href);
          next.searchParams.set('range', 'last');
          w.localStorage.setItem(`${prefix}summary|${view(next.search)}|${width}`, String(card.getBoundingClientRect().height + 120));
          [...d.querySelectorAll('#range button')].find((b) => b.textContent === 'Last month').click();
          await t.sleep(30);
          if (!body.getAnimations().some((a) => a.playState === 'running' && a.effect.getKeyframes().some((k) => 'opacity' in k))) p.push("the This month card's content does not fade out for its skeleton");
          if (!t.heightEases(card).length) p.push('the This month card does not ease to the height remembered for the range');
          await t.sleep(1000);
          if (!await t.loaded(d) || !await t.settled(d)) p.push('the cards did not settle');
          const suffix = `|${view(w.location.search)}|${width}`;
          let n = 0;
          for (let i = 0; i < w.localStorage.length; i += 1) {
            const k = w.localStorage.key(i);
            if (!k.startsWith(prefix) || !k.endsWith(suffix)) continue;
            const id = k.slice(prefix.length, k.length - suffix.length), el = d.getElementById(`card-${id}`);
            if (!el) continue;
            n += 1;
            const have = el.getBoundingClientRect().height, kept = Number(w.localStorage.getItem(k));
            if (Math.abs(have - kept) > 1) p.push(`${id} is ${have.toFixed(1)} px tall, remembered as ${kept}`);
            p.push(...t.clean(el, id));
          }
          const cards = d.querySelectorAll('.card').length;
          if (n !== cards) p.push(`${n} of ${cards} cards remember a height for Last month`);
          for (const c of d.querySelectorAll('.card')) {
            const b = c.querySelector('.body');
            if (b.querySelector('.skeleton')) p.push(`${c.id} still shows its skeleton`);
            if (Number(getComputedStyle(b).opacity) !== 1) p.push(`${c.id}'s content is drawn at opacity ${getComputedStyle(b).opacity}`);
          }
          return p;
        } }"""),
        ("/finance/ under reduced motion: a fold, the menu and a range change are final at once", """{ url: '/finance/?preview', reduced: true, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const running = (what) => { const n = t.running(d.documentElement).length; if (n) p.push(`${n} animation(s) running 20 ms after ${what}`); };
          const fold = d.querySelector('#card-categories details.folded'), summary = fold.querySelector('summary');
          summary.click();
          await t.sleep(20);
          running('a fold click');
          if (!fold.open) p.push('the fold is not open 20 ms after the click');
          summary.click();
          await t.sleep(20);
          if (fold.open) p.push('the fold is not closed 20 ms after a second click');
          p.push(...t.clean(fold, 'the fold'));
          const button = d.querySelector('#account .avatar'), menu = d.getElementById('account-menu');
          button.click();
          await t.sleep(20);
          running('opening the menu');
          if (menu.hidden) p.push('the menu is not shown 20 ms after the click');
          d.body.click();
          await t.sleep(20);
          if (!menu.hidden) p.push('the menu is not hidden 20 ms after a click outside');
          [...d.querySelectorAll('#range button')].find((b) => b.textContent === 'Last month').click();
          await t.loaded(d);
          await t.sleep(20);
          running('the range change answered');
          for (const c of d.querySelectorAll('.card')) p.push(...t.clean(c, c.id));
          return p;
        } }"""),
        # The Games page (games/page.js, 2026-12-30): a line a person that opens, a row a game that
        # filters, "Show all", "That's me" and the range.
        ("/games/: the cards load and leave nothing moving", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          if (!await t.settled(d)) p.push('the page did not settle: ' + t.busy(d).join(', '));
          for (const card of d.querySelectorAll('.card')) {
            if (card.querySelector('.skeleton')) p.push(`${card.id} still shows its skeleton`);
            if (card.querySelector('.error')) p.push(`${card.id} shows an error: ${card.querySelector('.error').textContent}`);
            p.push(...t.clean(card, card.id));
          }
          if (d.querySelectorAll('.card').length !== 4) p.push('the page does not have its four cards');
          if (!d.querySelector('.gm-pt')) p.push('the map has no dots');
          const day = d.defaultView.getComputedStyle(d.querySelector('h3.gm-day'));
          if (day.fontSize !== '13px' || day.fontWeight !== '700') p.push(`a day heading is ${day.fontSize} at weight ${day.fontWeight}`);
          if (d.documentElement.scrollWidth > d.documentElement.clientWidth) p.push('the page scrolls sideways');
          return p;
        } }"""),
        ("/games/: it holds at 320 px with a line open", """{ url: '/games/?preview', width: 320, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          d.querySelector('#card-people details.gm-person > summary').click();
          await t.settled(d);
          const wide = d.documentElement.clientWidth;
          if (d.documentElement.scrollWidth > wide) p.push(`the page is ${d.documentElement.scrollWidth} px wide in ${wide} px`);
          const out = [...d.querySelectorAll('.card *')].filter((n) => t.visible(n) && n.closest('svg') === null && n.getBoundingClientRect().right > n.closest('.card').getBoundingClientRect().right + 1);
          if (out.length) p.push(`${out.length} element(s) stick out of their card, the first ${out[0].className || out[0].localName}`);
          return p;
        } }"""),
        *[(f"/games/: the sentence with a game's long name under You wraps at {width} px", """{ url: '/games/?preview&who=you&game=downbelow', width: %d, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          if (!d.querySelector('.gm-say').textContent.includes("There's Something Down Below")) p.push('the sentence does not name the game, so this checks nothing');
          const wide = d.documentElement.clientWidth;
          if (d.documentElement.scrollWidth > wide) p.push(`the page is ${d.documentElement.scrollWidth} px wide in ${wide} px`);
          return p;
        } }""" % width) for width in (320, 360, 390)],
        ("/games/: a person's line opens as an accordion", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const line = d.querySelector('#card-people details.gm-person'), summary = line.querySelector('summary');
          summary.focus();
          if (d.activeElement !== summary) p.push('the line does not take focus');
          summary.click();
          await t.sleep(30);
          if (!t.heightEases(line).length) p.push('its height does not ease');
          await t.settled(d);
          if (!line.open) p.push('it is not open once it settles');
          if (!line.querySelector('.gm-det li')) p.push('it lists no visit');
          p.push(...t.clean(line, 'the line'));
          summary.click();
          await t.settled(d);
          if (line.open) p.push('it is not closed by a second click');
          return p.concat(t.clean(line, 'the line'));
        } }"""),
        ("/games/: pressing a game's row filters the people, pressing it again shows all", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const card = d.getElementById('card-people'), list = card.querySelector('.gm-people');
          const lines = () => [...list.querySelectorAll(':scope > details:not([data-ghost])')];
          const all = lines().map((n) => n.dataset.key).join();
          const row = d.querySelector('button.gm-gr[data-game="redhunt"]');
          row.focus();
          row.click();
          await t.sleep(30);
          if (!t.running(list).length) p.push('nothing in the people moves 30 ms after the press');
          await t.settled(d);
          if (row.getAttribute('aria-pressed') !== 'true') p.push('the row is not pressed');
          if (d.activeElement !== row) p.push('the row lost the focus');
          if (!lines().length || lines().some((n) => !n.dataset.key.startsWith('redhunt:'))) p.push('the people are not all of that game');
          if (!f.contentWindow.location.search.includes('game=redhunt')) p.push('the address does not name the game');
          row.click();
          await t.settled(d);
          if (lines().map((n) => n.dataset.key).join() !== all) p.push('pressed again, not everybody is back');
          if (card.querySelector('[data-ghost]')) p.push('a ghost is left');
          return p.concat(t.clean(list, 'the people'), t.clean(card, 'the People card'));
        } }"""),
        ("/games/: Show all eases the list, Show fewer brings it back", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const list = d.querySelector('#card-people .gm-people'), more = list.querySelector('.gm-more');
          const count = () => list.querySelectorAll(':scope > details:not([data-ghost])').length;
          if (count() !== 12) p.push(`${count()} lines at first`);
          more.focus();
          more.click();
          await t.sleep(30);
          if (!t.heightEases(list).length) p.push('the list does not ease its height');
          await t.settled(d);
          if (count() <= 12) p.push('no more lines');
          if (more.textContent !== 'Show fewer') p.push(`the button says ${more.textContent}`);
          if (d.activeElement !== more) p.push('the button lost the focus');
          more.click();
          await t.settled(d);
          if (count() !== 12) p.push(`${count()} lines after Show fewer`);
          return p.concat(t.clean(list, 'the list'), t.clean(d.getElementById('card-people'), 'the People card'));
        } }"""),
        ("/games/: That's me moves the person to You at once", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const list = d.querySelector('#card-people .gm-people');
          const line = list.querySelector('details.gm-person'), key = line.dataset.key;
          const here = () => list.querySelector(`:scope > details[data-key="${key}"]:not([data-ghost])`);
          line.querySelector('summary').click();
          await t.settled(d);
          [...line.querySelectorAll('button')].find((b) => b.textContent === "That's me").click();
          await t.sleep(30);
          if (!t.running(list).length) p.push('the list does not glide');
          if (here()) p.push('the person is still with the players');
          await t.settled(d);
          if (!d.getElementById('said').textContent.includes('under You')) p.push('the move is not said');
          [...d.querySelectorAll('#who button')].find((b) => b.textContent === 'You').click();
          await t.settled(d);
          list.querySelector('.gm-more')?.click();
          await t.settled(d);
          if (!here()) p.push('the person is not under You');
          else if (!here().textContent.includes('You marked it') || !here().textContent.includes('Not me')) p.push('the line does not say why, or cannot be taken back');
          return p.concat(t.clean(list, 'the list'));
        } }"""),
        ("/games/: marking the last line shown leaves the focus on the line in its place", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const list = d.querySelector('#card-people .gm-people');
          const lines = () => [...list.querySelectorAll(':scope > details:not([data-ghost])')];
          const markLast = async (what) => {
            const at = lines().length - 1, line = lines()[at];
            line.querySelector('summary').click();
            await t.settled(d);
            [...line.querySelectorAll('button')].find((b) => b.textContent === "That's me").click();
            await t.settled(d);
            const heir = lines()[Math.min(at, lines().length - 1)].querySelector('summary');
            if (d.activeElement !== heir) p.push(`${what}: the focus is on ${d.activeElement.id || d.activeElement.localName}, not the line in its place`);
          };
          await markLast('the 12th of 12');
          list.querySelector('.gm-more').click();
          await t.settled(d);
          await markLast('the last of all');
          return p;
        } }"""),
        ("/games/: an empty bar list holds list items only", """{ url: '/games/?preview&who=you&game=ascentfromdarkness', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          if (!d.querySelector('.gm-bars .empty')) p.push('no list is empty, so this checks nothing');
          const bare = [...d.querySelectorAll('.gm-bars > *')].filter((n) => n.getAttribute('role') !== 'listitem');
          if (bare.length) p.push(`${bare.length} child(ren) of a list are no list item`);
          return p;
        } }"""),
        ("/games/: a range change fades each card to its skeleton and every card is drawn again", """{ url: '/games/?preview', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const card = d.getElementById('card-summary'), body = card.querySelector('.body');
          const seven = [...d.querySelectorAll('#range button')].find((b) => b.textContent === '7 days');
          seven.click();
          await t.sleep(30);
          if (!body.getAnimations().some((a) => a.playState === 'running' && a.effect.getKeyframes().some((k) => 'opacity' in k))) p.push('the first card does not fade out for its skeleton');
          await t.sleep(800);
          if (!await t.loaded(d) || !await t.settled(d, 4000)) p.push('the cards did not settle');
          if (seven.getAttribute('aria-pressed') !== 'true') p.push('7 days is not the range');
          if (!card.textContent.includes('in the last 7 days')) p.push('the sentence is not of 7 days');
          for (const c of d.querySelectorAll('.card')) {
            const b = c.querySelector('.body');
            if (b.querySelector('.skeleton')) p.push(`${c.id} still shows its skeleton`);
            if (Number(getComputedStyle(b).opacity) !== 1) p.push(`${c.id}'s content is drawn at opacity ${getComputedStyle(b).opacity}`);
            p.push(...t.clean(c, c.id));
          }
          return p;
        } }"""),
        ("/games/ under reduced motion: a line, a game's press, Show all and a range change are final at once", """{ url: '/games/?preview', reduced: true, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          const running = (what) => { const n = t.running(d.documentElement).length; if (n) p.push(`${n} animation(s) running 20 ms after ${what}`); };
          const line = d.querySelector('#card-people details.gm-person');
          line.querySelector('summary').click();
          await t.sleep(20);
          running('a line click');
          if (!line.open) p.push('the line is not open 20 ms after the click');
          d.querySelector('#card-people .gm-more').click();
          await t.sleep(20);
          running('Show all');
          d.querySelector('button.gm-gr[data-game="redhunt"]').click();
          await t.sleep(20);
          running("a game's press");
          if (d.querySelector('[data-ghost]')) p.push('a ghost is left');
          [...d.querySelectorAll('#range button')].find((b) => b.textContent === '7 days').click();
          await t.loaded(d);
          await t.sleep(20);
          running('the range change answered');
          for (const c of d.querySelectorAll('.card')) p.push(...t.clean(c, c.id));
          return p;
        } }"""),
    ]
    # A view seen before loads with nothing moving (Cyrus, 2026-10-29: "Never jumps"); the content
    # fades in where it will stay.
    for url in ("/?preview", "/csarko.sh/?preview", "/film/?preview", "/games/?preview", "/ide-arkos/?preview", "/finance/?preview"):
        pages.append((f"{url}: a warm reload moves no card, and the content fades in", """{ run: async (_, t) => {
          // The first visit remembers each card's height once its settling window (1.5 s) is over.
          let f = await t.open('%s');
          if (!await t.loaded(f.contentDocument)) return ['the cards did not load'];
          await t.sleep(1800);
          f.remove();
          const seen = new Map();
          let faded = false;
          const look = (d) => d.querySelectorAll('.card').forEach((card, i) => {
            const r = card.getBoundingClientRect(), s = seen.get(i) ?? { top: [r.top, r.top], height: [r.height, r.height] };
            s.top = [Math.min(s.top[0], r.top), Math.max(s.top[1], r.top)];
            s.height = [Math.min(s.height[0], r.height), Math.max(s.height[1], r.height)];
            seen.set(i, s);
            if (card.querySelector('.body').getAnimations().some((a) => a.effect.getKeyframes().some((k) => 'opacity' in k))) faded = true;
          });
          f = await t.open('%s', 1280, look);
          const d = f.contentDocument;
          for (const end = performance.now() + 1500; performance.now() < end; await t.sleep(1)) look(d);
          const p = [];
          if (!seen.size) p.push('no card was drawn');
          for (const [i, s] of seen) {
            const moved = Math.max(s.top[1] - s.top[0], s.height[1] - s.height[0]);
            if (moved > 0.5) p.push(`card ${i + 1} moved or resized by ${moved.toFixed(1)} px`);
          }
          if (!faded) p.push('the content does not fade in');
          return p;
        } }""" % (url, url)))
    return pages


# What the Games page's sample cannot show: a saved answer that differs from a late live one
# (`?stale`), a mark that fails (`?unsaved`) and a game named by one long word (`?long`). A copy of
# the admin pages gets this in place of data.js's source().
GAMES_STAND_IN = """
export function source() {
  const real = realSource(), asked = new URLSearchParams(location.search);
  const late = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const changed = async (app, name, days, change) => {
    const answer = structuredClone(await real.query(app, name, days));
    change(answer.people.find((p) => (p.own !== null) === (asked.get('who') === 'you')), answer);
    return answer;
  };
  let marked = null, failed = false;
  return {
    ...real,
    kind: asked.has('alike') ? 'live' : real.kind,
    saved: async (app, name, days) => (asked.has('stale') ? { at: new Date().toISOString(), answer: await changed(app, name, days, (p) => { p.headline = 'As saved'; }) } : null),
    query: async (app, name, days) => {
      if (asked.has('stale')) await late(2500);
      // The service reads again and takes the next player for the owner's too.
      if (asked.has('alike') && marked) {
        const answer = structuredClone(await real.query(app, name, days));
        answer.people.find((p) => p.id === marked).own = 'marked';
        answer.people.find((p) => p.own === null).own = 'like';
        return answer;
      }
      if (!asked.has('long')) return real.query(app, name, days);
      return changed(app, name, days, (p, answer) => {
        p.game = 'x'.repeat(60);
        answer.games.push({ id: p.game, name: p.game, short: p.game, ending: true, page: null });
      });
    },
    manual: async (...args) => {
      if (asked.has('alike')) { marked = args[2].id; await late(600); return { ok: true }; }
      // `?unsaved=once`: only the first mark fails.
      if (!asked.has('unsaved') || (failed && asked.get('unsaved') === 'once')) return real.manual(...args);
      failed = true;
      await late(600);
      throw new Error('made-up failure');
    },
  };
}
"""


def games_stand_in_pages():
    """The Games page's cases on GAMES_STAND_IN."""
    return [
        ("/games/: a live answer over a saved one keeps an open line and the focus", """{ url: '/games/?preview&stale', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          const saved = () => d.querySelector('#card-people details.gm-person')?.textContent.includes('As saved');
          if (!await t.until(saved, 8000)) return ['the saved answer was not drawn'];
          const line = d.querySelector('#card-people details.gm-person'), summary = line.querySelector('summary');
          summary.focus();
          summary.click();
          if (!await t.until(() => !saved(), 8000)) return ['the live answer was not drawn'];
          await t.loaded(d);
          await t.settled(d);
          if (!line.isConnected) p.push('the line was made anew');
          if (!line.open) p.push('the line closed');
          if (d.activeElement !== summary) p.push(`the focus went to ${d.activeElement.localName}`);
          return p;
        } }"""),
        ("/games/: a mark that fails after the view changed says so above the list", """{ url: '/games/?preview&unsaved', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const card = d.getElementById('card-people');
          const line = card.querySelector('details.gm-person');
          const press = (row, label) => [...d.querySelectorAll(`#${row} button`)].find((b) => b.textContent === label).click();
          line.querySelector('summary').click();
          await t.settled(d);
          [...line.querySelectorAll('button')].find((b) => b.textContent === "That's me").click();
          press('who', 'You');
          const errors = () => [...card.querySelectorAll('.error')].filter((n) => !n.closest('[data-ghost]'));
          if (!await t.until(() => errors().length)) return ['no error is on the page'];
          if (errors().some((n) => n.closest('details'))) p.push('the error is inside a line');
          if (!errors()[0].textContent.includes('could not be saved')) p.push(`it says ${errors()[0].textContent}`);
          press('who', 'Players');
          await t.settled(d);
          if (errors().length) p.push('the error stays after the next choice');
          return p;
        } }"""),
        ("/games/: a later mark that succeeds takes the error away", """{ url: '/games/?preview&unsaved=once', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const card = d.getElementById('card-people');
          const errors = () => [...card.querySelectorAll('.error')].filter((n) => !n.closest('[data-ghost]'));
          const mark = async (line) => {
            line.open = true;
            [...line.querySelectorAll('button')].find((b) => b.textContent === "That's me").click();
          };
          const [first, second] = card.querySelectorAll('details.gm-person');
          await mark(first);
          if (!await t.until(() => errors().length)) return ['no error is on the page'];
          if (!errors()[0].closest('details')) p.push('the error is not in its line');
          await t.settled(d);
          await mark(second);
          await t.settled(d);
          if (errors().length) p.push('the error stays after a mark that succeeded');
          return p;
        } }"""),
        ("/games/: a re-read that takes the focused line away leaves the focus on the line in its place", """{ url: '/games/?preview&alike', run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const list = d.querySelector('#card-people .gm-people');
          const lines = () => [...list.querySelectorAll(':scope > details:not([data-ghost])')];
          const [first, second, third] = lines();
          first.querySelector('summary').click();
          await t.settled(d);
          [...first.querySelectorAll('button')].find((b) => b.textContent === "That's me").click();
          if (!await t.until(() => !lines().includes(second))) return ['the re-read took no line away'];
          await t.settled(d);
          if (d.activeElement !== third.querySelector('summary')) p.push(`the focus is on ${d.activeElement.id || d.activeElement.localName}, not the line in its place`);
          return p;
        } }"""),
        *[(f"/games/: a game named by one long word wraps at 320 px under {label}", """{ url: '/games/?preview&long%s', width: 320, run: async (f, t) => {
          const d = f.contentDocument, p = [];
          if (!await t.loaded(d)) return ['the cards did not load'];
          await t.settled(d);
          const row = d.querySelector('button.gm-gr[data-game^="xxxx"]');
          if (!row) return ['the long game has no row'];
          const wide = d.documentElement.clientWidth;
          const fits = (what) => { if (d.documentElement.scrollWidth > wide) p.push(`${what}: the page is ${d.documentElement.scrollWidth} px wide in ${wide} px`); };
          fits('all games');
          row.click();
          await t.settled(d);
          if (!d.querySelector('.gm-say').textContent.includes('xxxx')) p.push('the sentence does not name the game');
          fits('the game chosen');
          return p;
        } }""" % query) for label, query in (("Players", ""), ("You", "&who=you"))],
    ]


def games_stand_in_checks():
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "public"
        shutil.copytree(ADMIN, copy)
        data = (copy / "data.js").read_text()
        real = "export function source() {"
        if data.count(real) != 1:
            fail("admin/public/data.js has one source(), which the Games stand-in replaces")
            return
        (copy / "data.js").write_text(data.replace(real, "function realSource() {") + GAMES_STAND_IN)
        motion_checks(copy, games_stand_in_pages())


def admin_checks():
    """The admin pages inherit the site's look and bar, not its SEO. The tokens
    must be the home page's own (copied, never retyped), no colour may live
    outside them, no script or font may come from elsewhere, nothing may invite
    a crawler, and the CSP must name every app API the pages talk to."""
    print("admin pages")
    index_css = css_of(parse(PUBLIC / "index.html")[1])
    theme = (ADMIN / "theme.css").read_text()
    gen = re.search(r"/\* generated:theme \*/(.*?)/\* /generated:theme \*/", theme, re.S)
    check(gen is not None, "theme.css carries the generated:theme block")
    if gen:
        squash = lambda t: re.sub(r"\s+", " ", t)
        for block in re.findall(r"(?<![\w-]):root\s*\{.*?\}", gen.group(1), re.S):
            check(squash(block) in squash(index_css), f"theme.css token block is the home page's own, re-indented only ({block[:24]!r}…)")
        # The chart series' own token pair (admin:palette, the finance page's categorical
        # palette, 2026-10-29): the one block beside the site's that may hold a colour, read
        # as a token block too. Every slot must be in both themes and, as a mark, 3:1 and up
        # on --surface; text never takes a series colour, so 4.5:1 is not asked of it.
        pal = re.search(r"/\* admin:palette \*/(.*?)/\* /admin:palette \*/", theme, re.S)
        rest = re.sub(r"/\*.*?\*/", "", theme.replace(gen.group(0), "").replace(pal.group(0) if pal else "", ""), flags=re.S)
        stray = sorted(set(COLOR_LITERAL.findall(rest)))
        check(not stray, f"theme.css: no colours outside the token blocks {stray or ''}")
        bad = motion_literals(rest)
        check(not bad, f"theme.css: transitions and animations use motion tokens, no bare easing or duration {bad or ''}")
        if pal:
            blocks = re.findall(r"(?<![\w-]):root\s*\{(.*?)\}", pal.group(1), re.S)
            check(len(blocks) == 2, "theme.css admin:palette holds one dark and one light block")
            site = re.findall(r"(?<![\w-]):root\s*\{(.*?)\}", gen.group(1), re.S)
            for name, block, tokens in zip(("dark", "light"), blocks, site):
                slots = dict(re.findall(r"(--[\w-]+)\s*:\s*([^;]+);", block))
                surface = dict(re.findall(r"(--[\w-]+)\s*:\s*([^;]+);", tokens)).get("--surface", "").strip()
                check(bool(re.fullmatch(r"#[0-9a-fA-F]{6}", surface)), f"theme.css {name}: --surface is a hex the palette can be checked against ({surface!r})")
                low = [f"{k} {contrast(v.strip(), surface):.2f}" for k, v in slots.items() if re.fullmatch(r"#[0-9a-fA-F]{6}", v.strip()) and re.fullmatch(r"#[0-9a-fA-F]{6}", surface) and contrast(v.strip(), surface) < 3]
                check(not low, f"theme.css {name}: every palette slot ≥ 3:1 on --surface {low or ''}")
            names = [set(re.findall(r"(--[\w-]+)\s*:", b)) for b in blocks]
            if len(names) == 2:
                check(names[0] == names[1], f"theme.css admin:palette names the same slots in both themes {sorted(names[0] ^ names[1]) or ''}")
    for ref in re.findall(r"url\(([^)]+)\)", theme):
        ref = ref.strip("'\"")
        check(ref.startswith("/") and (ADMIN / ref.lstrip("/")).exists(), f"theme.css asset is self-hosted and present: {ref}")

    apps = json.loads((ADMIN / "apps.json").read_text())
    cfg = json.load(open(ROOT / "firebase.json"))
    admin_cfg = hosting_entry(cfg, "admin/public")
    headers = {h["key"]: h["value"] for b in admin_cfg.get("headers", []) if b.get("source") == "**" for h in b["headers"]}
    csp = parse_csp(headers.get("Content-Security-Policy", ""))
    # The sign-in is the one third-party exception (AGENTS.md "Admin pages"): Firebase
    # Auth's popup flow loads Google's gapi loader and talks to Identity Toolkit.
    SIGN_IN_SCRIPTS = ["'self'", "https://apis.google.com"]
    SIGN_IN_CONNECT = ["https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com"]
    check(sorted(csp.get("script-src", [])) == sorted(SIGN_IN_SCRIPTS), f"admin CSP script-src is 'self' plus Google's sign-in loader only ({csp.get('script-src')})")
    for host in SIGN_IN_CONNECT:
        check(host in csp.get("connect-src", []), f"admin CSP connect-src names {host} (sign-in)")
    check(csp.get("frame-src") == ["'self'"], f"admin CSP frame-src 'self' (the same-origin auth iframe; {csp.get('frame-src')})")
    for app in apps:
        check(origin(app["api"]) in csp.get("connect-src", []), f"admin CSP connect-src names {app['name']}'s API")
        # The Billing page's precomputed views and the dashboards' saved answers are read from
        # Firestore (2026-11-11): an app's `views` and `saved` are the only other origin it may name,
        # and only Firestore's, on the admin project.
        for field in ("views", "saved"):
            if field in app:
                check(app[field].startswith("https://firestore.googleapis.com/v1/projects/csarko-sh/databases/(default)/documents/"), f"{app['name']}'s {field} are a csarko-sh Firestore collection ({app[field]})")
                check(origin(app[field]) in csp.get("connect-src", []), f"admin CSP connect-src names {app['name']}'s {field}")
    check("'none'" in csp.get("frame-ancestors", []), "admin CSP frame-ancestors 'none'")
    check(headers.get("X-Robots-Tag", "").startswith("noindex"), "admin site sends X-Robots-Tag: noindex")
    robots = (ADMIN / "robots.txt").read_text()
    check(re.search(r"^Disallow:\s*/\s*$", robots, re.M) is not None, "admin robots.txt disallows everything")
    auth_cfg = json.loads((ADMIN / "auth-config.json").read_text())
    check(isinstance(auth_cfg.get("apiKey"), str) and auth_cfg["apiKey"].startswith("AIza"), "auth-config.json carries the Firebase web API key (build with ADMIN_FIREBASE_API_KEY)")
    check(auth_cfg.get("authDomain") == "admin.csarko.sh" and auth_cfg.get("projectId") == "csarko-sh", "auth-config.json names admin.csarko.sh on project csarko-sh")
    vendor = sorted((ADMIN / "vendor").glob("firebase-auth.*.js"))
    check(len(vendor) == 1, f"one self-hosted Firebase Auth bundle ({[v.name for v in vendor]})")

    is_game = lambda p: any(part.startswith("game-") for part in p.relative_to(ADMIN).parts)
    pages = sorted(p for p in ADMIN.rglob("*.html") if not is_game(p)) + sorted(ADMIN.glob("game-*/index.html"))
    for path in pages:
        rel = str(path.relative_to(ADMIN))
        html = path.read_text()
        check(re.search(r'<meta name="robots" content="noindex', html), f"{rel}: noindex")
        for tag in ("canonical", 'property="og:', "application/ld+json"):
            check(tag not in html, f"{rel}: no {tag} (not for crawlers)")
        check(not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html), f"{rel}: no inline script")
        check(not re.search(r"\son[a-z]+=", html), f"{rel}: no inline event handler")
        for src in re.findall(r'<(?:script|link)[^>]+(?:src|href)="([^"]+)"', html):
            check(not src.startswith(("http:", "https:", "//")), f"{rel}: no third-party script, style or font ({src})")
        check("—" not in html, f"{rel}: no em-dash")
        check(not re.search(r"[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}", html, re.I), f"{rel}: no email address")
        if not rel.startswith("game-"):
            for src in re.findall(r'<(?:script|link)[^>]+(?:src|href)="(/[^"]+)"', html):
                check((ADMIN / src.lstrip("/")).exists(), f"{rel}: {src} exists")
    motion_checks(ADMIN, admin_motion_pages())
    games_stand_in_checks()


# ---- --pages: the checks any folder of pages takes, on a folder of its own

PAGES_OPTIONS = ("--pages", "--except", "--no-404", "--language", "--lighthouse")


def pages_options(argv):
    """The value of each option of a --pages call: --except's is a list, since it may be given more
    than once, and --no-404 takes none. Anything else in the call is a failure, so that a check
    somebody asked for is not left out without a word."""
    values, rest = {}, iter(argv)
    for flag in rest:
        if flag not in PAGES_OPTIONS:
            fail(f"--pages takes --except, --no-404, --language and --lighthouse, not {flag}")
            continue
        if flag == "--no-404":
            values[flag] = True
            continue
        value = next(rest, "")
        if not value or value.startswith("--"):
            fail(f"{flag} needs a value")
        elif flag == "--except":
            values.setdefault(flag, []).append(value)
        elif flag in values:
            fail(f"{flag} is given twice")
        else:
            values[flag] = value
    return values


def folder_pages(public, *excluded):
    """Every *.html below `public` by its path from there, without those `excluded` and those of the other
    languages: their links and budgets are those of the site with them laid over it (--language). Finding
    nothing to check is a failure."""
    if not public.is_dir():
        fail(f"{public} is not a folder")
        return []
    pages = sorted(p.relative_to(public).as_posix() for p in public.rglob("*.html") if p.is_file())
    pages = [rel for rel in pages if not rel.startswith(f"{LANGUAGE_ROOT}/")]
    absent = [rel for rel in excluded if rel not in pages]
    for rel in absent:
        fail(f"--except {rel} names no page of {shown(public)}")
    if absent:
        return []
    pages = [rel for rel in pages if rel not in excluded]
    if not pages:
        fail(f"no page to check in {shown(public)}")
    return pages


@contextlib.contextmanager
def language_copy(public, code):
    """A copy of `public` as a visitor of the language `code` gets it, its files laid over the ordinary ones.
    It is made beside the folder, so that what goes by where a folder lies holds for it too."""
    others = (public / LANGUAGE_ROOT).resolve()
    with tempfile.TemporaryDirectory(dir=public.parent, prefix=f".{public.name}-{code}-") as tmp:
        copy = Path(tmp).resolve() / public.name
        shutil.copytree(public, copy, ignore=lambda folder, names: [
            name for name in names if (Path(folder) / name).resolve() == others])
        if (public / LANGUAGE_ROOT / code).is_dir():
            shutil.copytree(public / LANGUAGE_ROOT / code, copy, dirs_exist_ok=True)
        yield copy


def _moved_js(url):
    """A case's `moved()`: empty while the frame `f` holds the page at `url`, else where it went."""
    return """const moved = () => {
            const at = f.contentDocument?.defaultView?.performance.getEntriesByType('navigation')[0]?.name;
            const path = at && new URL(at).pathname;
            return path === new URL(%s, location.href).pathname ? '' : `the page moved to ${path || 'another site'}`;
          };""" % url


def folder_motion_pages(pages):
    """Three motion cases for each page: at a phone's width, what begins by itself comes to an end;
    under reduced motion nothing runs; and no script ends in an error, as NOTE_ERRORS took them down."""
    named = ("`${a.effect.target?.id || a.effect.target?.className || a.effect.target?.localName}"
             " ${a.transitionProperty || a.animationName || 'animation'}`")
    cases = []
    for rel in pages:
        url = json.dumps(served_address(rel))
        cases.append((f"{rel} at 390 px: what begins by itself comes to an end", """
        { url: %s, width: 390, run: async (f, t) => {
          %s
          await t.sleep(300);
          if (!moved()) await t.settled(f.contentDocument, 5000).catch((e) => { if (!moved()) throw e; });
          if (moved()) return [moved()];
          return f.contentDocument.getAnimations().filter((a) => a.playState === 'running')
            .map((a) => %s + ' does not come to an end');
        } }""" % (url, _moved_js(url), named)))
        # Watched from the first frame: a short animation is over soon after the load.
        cases.append((f"{rel} under reduced motion: nothing runs", """{ reduced: true, run: async (_, t) => {
          const seen = new Set();
          const note = (d) => d.getAnimations().forEach((a) => {
            if (a.playState !== 'paused' && a.effect?.getComputedTiming().activeDuration > 0) seen.add(%s + ' runs');
          });
          const f = await t.open(%s, 390, note);
          %s
          for (const end = performance.now() + 500; performance.now() < end; await t.sleep(10)) {
            if (f.contentDocument) note(f.contentDocument);
          }
          return moved() ? [moved()] : [...seen];
        } }""" % (named, url, _moved_js(url))))
        # The wait is for what a script goes on to do after the page's load.
        cases.append((f"{rel}: its scripts run without an error", """
        { url: %s, width: 390, run: async (f, t) => {
          %s
          await t.sleep(500);
          if (moved()) return [moved()];
          const early = (f.contentWindow.performance?.getEntriesByType('resource') ?? [])
            .map(({ name }) => new URL(name).pathname).filter((path) => %s.some((folder) => path.includes(`/${folder}`)))
            .map((path) => `${path} was fetched before anybody asked for it`);
          return f.contentWindow.__errors?.concat(early) ?? ["the page's errors were not listened for"];
        } }""" % (url, _moved_js(url), json.dumps(list(SCRIPTS_ASKED_FOR)))))
    return cases


def lighthouse_runs(public, pages, base):
    """(url, categories) for each page Lighthouse judges. It marks a noindex page down on SEO for
    just that, so such a page has no SEO score."""
    runs = []
    for rel in pages:
        if rel == "404.html":
            continue
        noindex = "noindex" in " ".join(parse(public / rel)[0].meta.get("robots", []))
        categories = LIGHTHOUSE_CATEGORIES.removeprefix("seo,") if noindex else LIGHTHOUSE_CATEGORIES
        runs.append((base.rstrip("/") + served_address(rel), categories))
    return runs


def pages_checks(argv):
    options = pages_options(argv)
    if failures:
        return
    public, excluded = Path(options["--pages"]).resolve(), options.get("--except", [])
    if public == PUBLIC:
        fail("public/ is the site itself: run check.py without --pages")
        return
    language = options.get("--language")
    if language is None:
        folder_checks(public, excluded, options)
    elif not (public / LANGUAGE_ROOT / language).is_dir():
        fail(f"{shown(public)} has no pages of the language {language}")
    else:
        with language_copy(public, language) as copy:
            folder_checks(copy, excluded, options, language)


def folder_checks(public, excluded, options, language=None):
    """The checks of --pages on the folder `public`."""
    names = folder_pages(public, *excluded)
    if not names:
        return
    pages = {rel: parse(public / rel) for rel in names}
    for rel, (page, html) in pages.items():
        performance_checks(page, html, rel, public, language)
        accessibility_checks(page, rel, public)
        theme_checks(html, rel)
    # A folder without a 404 page says so, so that a forgotten one still fails.
    if "--no-404" in options:
        if (public / "404.html").exists():
            fail(f"--no-404, but {shown(public)}404.html is there")
    elif "404.html" not in excluded:
        not_found_checks(public)
    internal_link_checks(pages, public)
    asset_checks(public)
    layout_checks(public, names)
    motion_checks(public, folder_motion_pages(names), note_errors=True)
    if "--lighthouse" in options:
        for url, categories in lighthouse_runs(public, names, options["--lighthouse"]):
            for theme, scheme in (("dark", 0), ("light", 1)):
                lighthouse_run(url, theme, scheme, categories)


# Every option in the usage above.
OPTIONS = ("--newest-doc", "--live", "--lighthouse", "--observatory", "--admin", "--pages", "--except", "--no-404", "--language")


def main(argv):
    # A mistyped option would otherwise run the site's checks in the place of the ones asked for, and pass.
    unknown = [a for a in argv if a.startswith("--") and a not in OPTIONS]
    for a in unknown:
        fail(f"check.py has no option {a}")
    if unknown:
        return 1

    if "--pages" in argv:
        pages_checks(argv)
        print()
        if failures:
            print(f"✗ {len(failures)} page check(s) failed, {len(warnings)} warning(s)")
            return 1
        print(f"✓ page checks passed ({len(warnings)} warning(s))")
        return 0

    if "--newest-doc" in argv:
        print(newest_doc() or "")
        return 0

    if "--admin" in argv:
        admin_checks()
        print()
        if failures:
            print(f"✗ {len(failures)} admin check(s) failed")
            return 1
        print("✓ admin checks passed")
        return 0

    pages = {rel: parse(PUBLIC / rel) for rel in indexable_pages()}
    for rel, (page, html) in pages.items():
        seo_checks(page, html, rel)
        performance_checks(page, html, rel)
        accessibility_checks(page, rel)
        theme_checks(html, rel)
    sitemap_checks(pages)
    nf = not_found_checks()
    if nf:
        pages["404.html"] = nf
        performance_checks(*nf, "404.html")
        accessibility_checks(nf[0], "404.html")
        theme_checks(nf[1], "404.html")
    internal_link_checks(pages)
    security_checks(pages)
    analytics_checks(pages)
    scene_checks(pages)
    docs_build_checks()
    layout_checks()
    pill_checks()
    motion_checks(PUBLIC, public_motion_pages())

    def arg(flag, default):
        i = argv.index(flag)
        return argv[i + 1] if len(argv) > i + 1 and not argv[i + 1].startswith("--") else default

    if "--live" in argv:
        live_checks(arg("--live", SITE))
    if "--lighthouse" in argv:
        lighthouse(arg("--lighthouse", SITE))
    if "--observatory" in argv:
        observatory(arg("--observatory", SITE.split("://", 1)[1]))
    print()
    if failures:
        print(f"✗ {len(failures)} check(s) failed, {len(warnings)} warning(s)")
        return 1
    print(f"✓ site checks passed ({len(warnings)} warning(s))")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
