"""Tests for check.py's page helpers. Run: python3 -m unittest discover -s .agents/skills/site-quality/tests"""

import contextlib
import importlib.util
import io
import json
import os
import random
import re
import shutil
import subprocess
import tempfile
import types
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

_spec = importlib.util.spec_from_file_location("check", Path(__file__).resolve().parents[1] / "scripts/check.py")
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)


def site(files):
    """A throwaway public/ with the given {relative path: text} files."""
    tmp = tempfile.TemporaryDirectory()
    root = Path(tmp.name)
    for rel, text in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(text, encoding="utf-8")
    return tmp, root


def outcome(run, *args):
    """What a check reported as failed and as a warning, and what it handed back; its lines are not printed."""
    check.failures.clear()
    check.warnings.clear()
    with contextlib.redirect_stdout(io.StringIO()):
        value = run(*args)
    return list(check.failures), list(check.warnings), value


def page(body="", head=""):
    """A page that passes the accessibility and theme checks."""
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A page</title>
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">{head}
<style>:root {{ --bg: #000000; --surface: #000000; --text: #ffffff; --md-duration-short3: 150ms; }}
@media (prefers-color-scheme: light), print {{ :root {{ --bg: #ffffff; --surface: #ffffff; --text: #000000; }} }}
@media (prefers-reduced-motion: reduce) {{ :root {{ --md-duration-short3: 0ms; }} }}</style></head>
<body><a class="skip-link" href="#top">Skip</a>
<main id="top" tabindex="-1"><a href="/">Home</a>{body}</main></body></html>"""


NOINDEX = '<meta name="robots" content="noindex">'


def doc(published):
    return f'<meta property="article:published_time" content="{published}" />'


class PageKindAndCanonical(unittest.TestCase):
    def test_kinds(self):
        self.assertEqual(check.page_kind("index.html"), "home")
        self.assertEqual(check.page_kind("404.html"), "404")
        self.assertEqual(check.page_kind("research/index.html"), "docs-index")
        self.assertEqual(check.page_kind("research/shader-looks.html"), "doc")

    def test_canonical_urls_follow_clean_urls(self):
        self.assertEqual(check.canonical_for("index.html"), "https://csarko.sh/")
        self.assertEqual(check.canonical_for("research/index.html"), "https://csarko.sh/research")
        self.assertEqual(check.canonical_for("research/shader-looks.html"), "https://csarko.sh/research/shader-looks")


class ResolveInternal(unittest.TestCase):
    def setUp(self):
        self.tmp, self.public = site({"index.html": "", "research/index.html": "", "research/a.html": "", "favicon.svg": ""})

    def tearDown(self):
        self.tmp.cleanup()

    def resolve(self, href):
        return check.resolve_internal(href, self.public)

    def test_resolves_clean_urls(self):
        self.assertEqual(self.resolve("/"), (self.public / "index.html", None))
        self.assertEqual(self.resolve("/research"), (self.public / "research/index.html", None))
        self.assertEqual(self.resolve("/research/a#section"), (self.public / "research/a.html", None))
        self.assertEqual(self.resolve("/favicon.svg"), (self.public / "favicon.svg", None))

    def test_flags_redirects_and_missing_files(self):
        self.assertEqual(self.resolve("/research/"), (None, "has a trailing slash (Firebase redirects it)"))
        self.assertEqual(self.resolve("/research/a.html"), (None, "ends in .html (Firebase redirects it to the clean URL)"))
        self.assertEqual(self.resolve("/research/missing"), (None, "does not resolve to a file in public/"))


class BlankGenerated(unittest.TestCase):
    def test_empties_only_the_blocks_build_assets_fills(self):
        text = ('<!-- generated:head -->\n  <link rel="preload" />\n  <!-- /generated:head -->'
                '/* generated:fonts */@font-face { }/* /generated:fonts */'
                '<!-- generated:analytics --><script></script><!-- /generated:analytics -->'
                '<!-- generated:docs --><section></section><!-- /generated:docs -->')
        self.assertEqual(check.blank_generated(text),
                         '<!-- generated:head --><!-- /generated:head -->'
                         '/* generated:fonts *//* /generated:fonts */'
                         '<!-- generated:analytics --><!-- /generated:analytics -->'
                         '<!-- generated:docs --><section></section><!-- /generated:docs -->')


class Pages(unittest.TestCase):
    def test_newest_doc_is_latest_then_smallest_slug(self):
        tmp, public = site({"research/index.html": doc("2027-01-01"), "research/a.html": doc("2026-01-01"),
                            "research/d.html": doc("2026-03-01"), "research/b.html": doc("2026-03-01")})
        with tmp:
            self.assertEqual(check.newest_doc(public), "research/b.html")

    def test_newest_doc_without_docs(self):
        tmp, public = site({"index.html": ""})
        with tmp:
            self.assertIsNone(check.newest_doc(public))

    def test_indexable_pages(self):
        tmp, public = site({"index.html": "", "404.html": "", "research/index.html": "", "research/a.html": ""})
        with tmp:
            self.assertEqual(check.indexable_pages(public), ["index.html", "research/a.html", "research/index.html"])


def crumbs(*items):
    """A breadcrumb nav from (name, href) pairs; href None makes it the current-page crumb."""
    li = "".join(f'<li><span aria-current="page">{name}</span></li>' if href is None
                 else f'<li><a href="{href}">{name}</a></li>' for name, href in items)
    return f'<nav class="crumbs" aria-label="Breadcrumb"><div class="wrap"><ol>{li}</ol></div></nav>'


def crumb_graph(*items):
    """The BreadcrumbList the same trail should produce, from (name, absolute URL) pairs."""
    return [{"@type": "BreadcrumbList",
             "itemListElement": [{"name": n, "item": u} for n, u in items]}]


class Breadcrumbs(unittest.TestCase):
    """The visible trail and the BreadcrumbList are one array in docs_lib.mjs; this is the net
    for a later change that pulls them apart."""

    URL = "https://csarko.sh/research/a"
    SHOWN = (("Home", "/"), ("Research", "/research"), ("A doc", None))
    LISTED = (("Home", "https://csarko.sh/"), ("Research", "https://csarko.sh/research"), ("A doc", URL))

    def failures_for(self, html, listed=LISTED, kind="doc", canonical=URL):
        check.failures.clear()
        check.breadcrumb_checks(html, crumb_graph(*listed), kind, canonical)
        return check.failures

    def test_a_matching_trail_passes(self):
        self.assertEqual(self.failures_for(crumbs(*self.SHOWN)), [])

    def test_a_crumb_that_names_its_click_still_reads(self):
        # A doc page's Home crumb carries data-visits-event="crumb-home" (2026-11-13).
        named = crumbs(*self.SHOWN).replace('<a href="/">', '<a href="/" data-visits-event="crumb-home">')
        self.assertIn("crumb-home", named)
        self.assertEqual(self.failures_for(named), [])

    def test_renaming_a_section_in_only_one_place_fails(self):
        shown = (("Home", "/"), ("Docs", "/research"), ("A doc", None))
        self.assertRegex(self.failures_for(crumbs(*shown))[0], r"breadcrumb reads .* but its BreadcrumbList says")

    def test_a_last_crumb_that_links_to_itself_fails(self):
        shown = (("Home", "/"), ("Research", "/research"), ("A doc", "/research/a"))
        self.assertRegex(self.failures_for(crumbs(*shown))[0], r"must not link back to it")

    def test_a_crumb_pointing_nowhere_fails(self):
        shown = (("Home", "/"), ("Research", "/nowhere"), ("A doc", None))
        listed = (("Home", "https://csarko.sh/"), ("Research", "https://csarko.sh/nowhere"), ("A doc", self.URL))
        self.assertRegex(self.failures_for(crumbs(*shown), listed)[0], r"do not resolve in public/")

    def test_a_trail_ending_somewhere_other_than_this_page_fails(self):
        listed = (("Home", "https://csarko.sh/"), ("Research", "https://csarko.sh/research"), ("A doc", "https://csarko.sh/research/b"))
        self.assertRegex(self.failures_for(crumbs(*self.SHOWN), listed)[0], r"not this page's canonical")

    def test_a_missing_trail_fails_and_the_home_page_must_not_have_one(self):
        self.assertRegex(self.failures_for("<body></body>")[0], r"no <nav class=\"crumbs\"")
        self.assertEqual(self.failures_for("<body></body>", kind="home", canonical="https://csarko.sh/"), [])
        self.assertTrue(self.failures_for(crumbs(*self.SHOWN), kind="home", canonical="https://csarko.sh/"))


class Folder(unittest.TestCase):
    """A test that works on a throwaway folder of pages."""

    def folder(self, files):
        tmp, root = site(files)
        self.addCleanup(tmp.cleanup)
        return root.resolve()


class FolderPages(Folder):
    def test_every_page_below_the_folder_by_its_path_from_there(self):
        root = self.folder({"index.html": "", "404.html": "", "signin/index.html": "", "a/b/c.html": "", "a/b.js": ""})
        self.assertEqual(outcome(check.folder_pages, root)[2],
                         ["404.html", "a/b/c.html", "index.html", "signin/index.html"])

    def test_except_leaves_one_out(self):
        root = self.folder({"index.html": "", "try/index.html": ""})
        self.assertEqual(outcome(check.folder_pages, root, "try/index.html"), ([], [], ["index.html"]))

    def test_except_leaves_out_each_one_it_names(self):
        root = self.folder({"index.html": "", "stray.html": "", "try/index.html": ""})
        self.assertEqual(outcome(check.folder_pages, root, "try/index.html", "stray.html"), ([], [], ["index.html"]))

    def test_what_would_check_nothing_fails(self):
        root = self.folder({"index.html": "", "empty/a.txt": ""})
        for args, words in (((root / "nowhere",), "is not a folder"),
                            ((root / "index.html",), "is not a folder"),
                            ((root / "empty",), "no page"),
                            ((root, "try/index.html"), "--except try/index.html names no page"),
                            ((root, "index.html"), "no page"),
                            ((root, "index.html", "stray.html"), "--except stray.html names no page")):
            failed, _, pages = outcome(check.folder_pages, *args)
            self.assertEqual((len(failed), pages), (1, []), args)
            self.assertIn(words, failed[0])


class OldFrontPages(unittest.TestCase):
    """The old list pages of csarko.sh, and the hosts whose front page the store is, lead there."""

    MOVED = {"https://csarko.sh/games": "https://store.csarko.sh/#games", "https://csarko.sh/film": "https://store.csarko.sh/#films",
             "https://csarko.sh/projects": "https://store.csarko.sh/", "https://csarko.sh/apps": "https://store.csarko.sh/",
             "https://games.csarko.sh/": "https://store.csarko.sh/#games", "https://films.csarko.sh/": "https://store.csarko.sh/#films",
             "https://apps.csarko.sh/": "https://store.csarko.sh/"}

    def checked(self, moved, store=(200, {})):
        """What failed, what was warned of, and what was asked for."""
        asked = []

        def fetch(url):
            asked.append(url)
            if url == "https://store.csarko.sh/":
                return store[0], store[1], b""
            to = moved.get(url)
            return (301, {"location": to}, b"") if to else (200, {}, b"")

        with mock.patch.object(check, "fetch", fetch):
            failed, warned, _ = outcome(check.old_front_checks, "https://csarko.sh")
        return failed, warned, asked

    def test_every_old_address_leads_there_for_good_and_the_store_answers_itself(self):
        failed, warned, asked = self.checked(self.MOVED)
        self.assertEqual((failed, warned), ([], []))
        self.assertEqual(sorted(asked), sorted([*self.MOVED, "https://store.csarko.sh/"]))

    def test_an_old_address_of_this_site_that_answers_itself_or_leads_elsewhere_fails(self):
        for url in ("https://csarko.sh/games", "https://csarko.sh/film", "https://csarko.sh/projects", "https://csarko.sh/apps"):
            for to in (None, "https://games.csarko.sh/home/"):
                failed, warned, _ = self.checked({**self.MOVED, url: to})
                self.assertEqual((len(failed), warned), (1, []), (url, to))

    def test_another_host_that_does_not_lead_there_is_warned_of_since_its_own_deploy_publishes_it(self):
        for url in ("https://games.csarko.sh/", "https://films.csarko.sh/", "https://apps.csarko.sh/"):
            for to in (None, "https://csarko.sh/games"):
                failed, warned, _ = self.checked({**self.MOVED, url: to})
                self.assertEqual((failed, len(warned)), ([], 1), (url, to))

    def test_a_store_that_is_not_there_or_sends_on_fails(self):
        for store in ((404, {}), (301, {"location": "https://csarko.sh/"})):
            self.assertEqual(len(self.checked(self.MOVED, store)[0]), 1, store)


class Languages(Folder):
    """A folder whose pages also stand in other languages, under l/<code>/."""

    FILES = {"index.html": "English", "signin/index.html": "Sign in", "client/a.js": "", "l/de/index.html": "Deutsch",
             "l/de/v1/account.js": "de", "l/fr/index.html": "Francais"}

    def test_the_pages_of_a_language_are_not_pages_of_the_folder(self):
        root = self.folder(self.FILES)
        self.assertEqual(outcome(check.folder_pages, root)[2], ["index.html", "signin/index.html"])

    def test_the_folder_as_a_visitor_of_a_language_gets_it(self):
        root = self.folder({f"site/{name}": text for name, text in self.FILES.items()}) / "site"
        with check.language_copy(root, "de") as copy:
            read = lambda name: (copy / name).read_text()
            self.assertEqual([read(n) for n in ("index.html", "signin/index.html", "v1/account.js")], ["Deutsch", "Sign in", "de"])
            self.assertFalse((copy / "l").exists())
            # Beside the folder, so that what goes by where a folder lies holds for it too.
            self.assertEqual(copy.parent.parent, root.parent)
        self.assertEqual(sorted(p.name for p in root.parent.iterdir()), ["site"])
        self.assertEqual((root / "index.html").read_text(), "English")

    def test_a_language_the_folder_does_not_have_fails(self):
        root = self.folder(self.FILES)
        failed = outcome(check.pages_checks, ["--pages", str(root), "--language", "ja"])[0]
        self.assertEqual(len(failed), 1)
        self.assertIn("no pages of the language ja", failed[0])

    def test_a_translated_page_may_be_15_per_cent_over_the_budget_and_no_more(self):
        for more, language, fails in ((1.15, "de", False), (1.16, "de", True), (1.15, None, True), (1.15, "en", True)):
            words = page("x" * (int(check.BUDGET_HTML * more) - len(page())))
            root = self.folder({"index.html": words})
            failed = outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root, language)[0]
            self.assertEqual(any("HTML" in each for each in failed), fails, (more, language))


class PagesOptions(Folder):
    def test_the_values(self):
        argv = ["--pages", "a", "--except", "b.html", "--lighthouse", "http://127.0.0.1:1"]
        self.assertEqual(outcome(check.pages_options, argv),
                         ([], [], {"--pages": "a", "--except": ["b.html"], "--lighthouse": "http://127.0.0.1:1"}))

    def test_except_more_than_once_and_no_404_which_takes_no_value(self):
        argv = ["--pages", "a", "--except", "b.html", "--no-404", "--except", "c.html"]
        self.assertEqual(outcome(check.pages_options, argv),
                         ([], [], {"--pages": "a", "--except": ["b.html", "c.html"], "--no-404": True}))

    def test_an_option_without_its_value_and_one_it_does_not_take(self):
        for argv, words in ((["--pages"], "--pages needs a value"),
                            (["--pages", ""], "--pages needs a value"),
                            (["--pages", "a", "--except"], "--except needs a value"),
                            (["--pages", "a", "--lighthouse"], "--lighthouse needs a value"),
                            (["--pages", "--except", "b.html"], "--pages needs a value"),
                            (["--pages", "a", "--live", "x"], "not --live"),
                            (["--pages", "a", "--pages", "b"], "--pages is given twice"),
                            (["--pages", "a", "--no-404", "b.html"], "not b.html")):
            failed = outcome(check.pages_options, argv)[0]
            self.assertTrue(failed, argv)
            self.assertIn(words, failed[0])


class FolderAddresses(Folder):
    """Every address a folder's page names resolves in that folder, never in public/."""

    def test_a_link_to_what_only_public_has_is_reported(self):
        self.assertTrue((check.PUBLIC / "research/index.html").is_file())
        root = self.folder({"index.html": page('<a href="/research">Research</a>')})
        pages = {"index.html": check.parse(root / "index.html")}
        failed = outcome(check.internal_link_checks, pages, root)[0]
        self.assertEqual(len(failed), 1)
        self.assertIn(f"/research does not resolve to a file in {root}/", failed[0])

    def test_a_link_cannot_climb_out_of_the_folder(self):
        root = self.folder({"pages/index.html": "", "outside.txt": ""})
        self.assertIsNone(check.resolve_internal("/../outside.txt", root / "pages")[0])
        self.assertEqual(check.local_path("/../outside.txt", root / "pages"), root / "pages/outside.txt")

    def performance(self, files, name="index.html"):
        root = self.folder(files)
        return outcome(check.performance_checks, *check.parse(root / name), name, root)[0]

    def test_a_file_only_public_has_is_missing(self):
        self.assertTrue((check.PUBLIC / "favicon.svg").is_file())
        failed = self.performance({"index.html": page(head='<link rel="icon" href="/favicon.svg">')})
        self.assertEqual(failed, ["every referenced file exists ['/favicon.svg']"])

    def test_csarko_sh_is_another_host_to_a_folder(self):
        failed = self.performance({"index.html": page('<img src="https://csarko.sh/favicon.svg" alt="">')})
        self.assertEqual(failed, ["third-party resources beyond the allowlist: ['https://csarko.sh/favicon.svg']"])

    def test_a_relative_address_starts_from_the_address_the_page_is_served_at(self):
        # signin/index.html is served at /signin and a/b.html at /a/b, so their neighbours are
        # the root's and a/'s.
        image = page('<img src="x.png" alt="">')
        self.assertEqual(self.performance({"signin/index.html": image, "x.png": ""}, "signin/index.html"), [])
        self.assertEqual(self.performance({"a/b.html": image, "a/x.png": ""}, "a/b.html"), [])
        self.assertTrue(self.performance({"signin/index.html": image, "signin/x.png": ""}, "signin/index.html"))


class ModuleText(Folder):
    def scripts(self, main):
        root = self.folder({"index.html": page(head='<script type="module" src="/main.js"></script>'),
                            "main.js": main, "a.js": "", "lib/b.js": ""})
        return check.page_scripts(check.parse(root / "index.html")[0], root)

    def test_a_byte_order_mark_does_not_hide_the_first_import(self):
        self.assertEqual(self.scripts("\ufeffimport './a.js';\n"), ["/main.js", "/a.js"])

    def test_a_bare_name_is_for_an_import_map_and_names_no_file(self):
        self.assertEqual(self.scripts("import x from 'lib';\nimport('lib/b.js');\nimport './a.js';\n"
                                      "import '../lib/b.js';\nimport 'https://example.com/c.js';\n"),
                         ["/main.js", "/a.js", "/lib/b.js", "https://example.com/c.js"])


class PageScripts(Folder):
    FILES = {
        "index.html": page(head='<script type="module" src="/client/main.js"></script>'
                                '<script type="module">import "./inline.js";</script>'),
        "client/main.js": "import a from './a.js';\nimport {b} from \"/lib/b.js\"\n// import './not.js'\n"
                          "/* import './not.js' */\nconst url = 'https://example.com/*';\n",
        "client/a.js": "import './shared.js';\n",
        "lib/b.js": "export*from'../client/shared.js';export {x as y} from \"./x.js\";",
        "lib/x.js": "const later = () => import('./late.js');",
        "lib/late.js": "import * as one from './other.js'",
        "lib/other.js": "import {\n  late,\n} from './late.js';\n",
        "client/shared.js": "export const s = 1;",
        "inline.js": "",
    }

    def scripts(self, root):
        return check.page_scripts(check.parse(root / "index.html")[0], root)

    def test_everything_the_imports_load_each_once(self):
        root = self.folder(self.FILES)
        self.assertEqual(sorted(self.scripts(root)),
                         ["/client/a.js", "/client/main.js", "/client/shared.js", "/inline.js",
                          "/lib/b.js", "/lib/late.js", "/lib/other.js", "/lib/x.js"])

    def test_the_budget_counts_all_of_them(self):
        root = self.folder({**self.FILES, "client/shared.js": "//" + "s" * 9_000, "lib/other.js": "//" + "o" * 2_000})
        failed = outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]
        self.assertEqual(len(failed), 1)
        self.assertRegex(failed[0], r"^first-party JavaScript 11,\d{3} B \(budget 10,000")

    def test_the_dancer_who_comes_when_asked_has_a_budget_of_his_own_measured_as_sent(self):
        def failed(show):
            root = self.folder({**self.FILES, "client/a.js": "logo.onclick = () => import('../dance/show.js');",
                                "dance/show.js": "import './moves.js';\n" + show, "dance/moves.js": "//" + "m" * 50_000})
            return outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]
        # 50,000 bytes that compress to next to nothing count neither for the page nor against him.
        self.assertEqual(failed(""), [])
        noise = "//" + random.Random(1).randbytes(32_000).hex()
        self.assertEqual(len(failed(noise)), 1)
        self.assertRegex(failed(noise)[0], r"^JavaScript fetched only when asked for, dance/, \d{2},\d{3} B compressed "
                                           r"\(budget 24,000\)")

    def test_an_import_of_a_file_that_is_not_there_is_reported(self):
        root = self.folder({**self.FILES, "client/a.js": "import './gone.js';"})
        failed = outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]
        self.assertEqual(failed, ["every referenced file exists ['/client/gone.js']"])


class Budgets(Folder):
    def failed(self, root, name):
        return outcome(check.performance_checks, *check.parse(root / name), name, root)[0]

    def test_a_folder_below_accounts_has_room_for_the_shared_lists(self):
        self.assertEqual(check.script_budget(check.ROOT / "accounts/public/test"), 42_000)
        self.assertEqual(check.script_budget(check.ROOT / "accounts"), 10_000)
        self.assertEqual(check.script_budget(check.ROOT / "donate/public"), 10_000)
        self.assertEqual(check.script_budget(check.PUBLIC), 10_000)

    def test_a_folder_s_page_has_the_budget_of_an_ordinary_page_wherever_it_is(self):
        root = self.folder({"signin/index.html": page("x" * check.BUDGET_HTML)})
        failed = self.failed(root, "signin/index.html")
        self.assertEqual(len(failed), 1)
        self.assertIn("(budget 50,000)", failed[0])


class SceneScript(Folder):
    """A scene's script has a budget of its own, measured as sent, beside the page's own scripts."""

    def failed(self, files, *srcs):
        tags = "".join(f'<script type="module" src="/{src}"></script>' for src in srcs)
        root = self.folder({"index.html": page(head=tags), **files})
        return outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]

    def test_it_does_not_count_against_the_page_s_own_scripts(self):
        files = {"scene-a.js": "//" + "s" * 40_000, "own.js": "//" + "o" * 9_000}
        self.assertEqual(self.failed(files, "scene-a.js", "own.js"), [])

    def test_a_page_of_two_landscapes_has_a_script_for_each_and_each_its_budget(self):
        two = '<div data-scene data-place="a"></div><div data-scene data-place="b"></div>'
        tags = "".join(f'<script type="module" src="/scene-{place}.js"></script>' for place in "ab")
        noise = "//" + random.Random(1).randbytes(6_000).hex()

        def failed(files):
            root = self.folder({"index.html": page(two, head=tags), **files})
            return outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]
        # Together over one script's budget, each under it.
        self.assertEqual(failed({"scene-a.js": noise, "scene-b.js": noise}), [])
        over = failed({"scene-a.js": "", "scene-b.js": noise + noise[2:] + random.Random(2).randbytes(6_000).hex()})
        self.assertEqual(len(over), 1)
        self.assertRegex(over[0], r"^scene script \d{2},\d{3} B compressed \(budget 10,000\)")

    def test_it_has_a_budget_and_a_page_has_one(self):
        noise = "//" + random.Random(1).randbytes(12_000).hex()
        over = self.failed({"scene-a.js": noise}, "scene-a.js")
        self.assertEqual(len(over), 1)
        self.assertRegex(over[0], r"^scene script \d{2},\d{3} B compressed \(budget 10,000\)")
        self.assertEqual(self.failed({"scene-a.js": "", "scene-b.js": ""}, "scene-a.js", "scene-b.js"),
                         ["one scene script a page (2 found)"])


class AssetRules(Folder):
    def test_a_folder_s_home_page_needs_no_portrait(self):
        root = self.folder({"index.html": page()})
        failed = outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]
        self.assertEqual(failed, [])

    def test_names_match_their_content_and_an_unused_file_is_a_warning(self):
        used = f"assets/a.{check.hashlib.sha256(b'a').hexdigest()[:8]}.txt"
        unused = f"assets/deep/b.{check.hashlib.sha256(b'b').hexdigest()[:8]}.txt"
        root = self.folder({used: "a", unused: "b", "sub/index.html": f'<a href="/{used}">a</a>'})
        failed, warned, _ = outcome(check.asset_checks, root)
        self.assertEqual(failed, [])
        self.assertEqual(warned, [f"unreferenced files in {root}/assets/: ['{unused.rsplit('/', 1)[1]}']"])
        (root / used).write_text("changed")
        self.assertIn(f"{root}/assets/ names match content hashes", outcome(check.asset_checks, root)[0][0])

    def test_a_picture_that_only_the_store_shows_counts_as_used(self):
        failed, warned, _ = outcome(check.asset_checks, check.PUBLIC)
        self.assertEqual((failed, warned), ([], []))

    def test_every_folder_called_assets_is_looked_at(self):
        good = f"assets/a.{check.hashlib.sha256(b'a').hexdigest()[:8]}.txt"
        root = self.folder({good: "a", "home/assets/b.00000000.txt": "b",
                            "home/index.html": f'<a href="/{good}">a</a><a href="/home/assets/b.00000000.txt">b</a>'})
        failed, warned, _ = outcome(check.asset_checks, root)
        self.assertEqual(failed, [f"{root}/home/assets/ names match content hashes ['b.00000000.txt']"])
        self.assertEqual(warned, [])

    def test_nothing_is_said_about_a_folder_that_is_not_there(self):
        root = self.folder({"index.html": page()})
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            check.asset_checks(root)
        self.assertEqual(out.getvalue(), "")


class AccountScript(Folder):
    """A folder's pages may load the account script of the two accounts addresses, and nothing else of another host."""

    def failed(self, js, public=None, head='<script type="module" src="/front.js"></script>'):
        root = self.folder({"index.html": page(head=head), "front.js": js})
        where = public or root
        return outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", where)[0]

    def test_a_module_may_import_account_js(self):
        for host in ("https://accounts.csarko.sh", "https://accounts-test.csarko.sh"):
            self.assertEqual(self.failed(f"import('{host}/v1/account.js').catch(() => null);\n"), [], host)

    def test_no_other_address_of_another_host(self):
        for url in ("https://accounts.csarko.sh/v1/other.js", "https://accounts.csarko.sh/v1/account.js?x=1",
                    "https://accounts.csarko.sh.example.com/v1/account.js", "http://accounts.csarko.sh/v1/account.js",
                    "https://games.csarko.sh/v1/account.js"):
            failed = self.failed(f"import('{url}');\n")
            self.assertEqual(failed, [f"third-party resources beyond the allowlist: ['{url}']"], url)

    def test_it_is_allowed_as_a_script_alone(self):
        url = "https://accounts.csarko.sh/v1/account.js"
        failed = self.failed("", head=f'<link rel="preload" href="{url}">')
        self.assertEqual(failed, [f"third-party resources beyond the allowlist: ['{url}']"])

    def test_the_site_s_own_pages_may_not(self):
        root = self.folder({"x.html": page(head="<script type=\"module\">import('https://accounts.csarko.sh/v1/account.js')</script>")})
        failed = outcome(check.performance_checks, *check.parse(root / "x.html"), "research/x.html", check.PUBLIC)[0]
        self.assertIn("third-party resources beyond the allowlist: ['https://accounts.csarko.sh/v1/account.js']", failed)


class LighthouseRuns(Folder):
    def test_every_page_but_404_and_no_seo_score_for_a_noindex_one(self):
        hidden = page(head=NOINDEX)
        root = self.folder({"index.html": page(), "404.html": hidden, "signin/index.html": hidden})
        runs = check.lighthouse_runs(root, ["404.html", "index.html", "signin/index.html"], "http://127.0.0.1:1/")
        self.assertEqual(runs, [("http://127.0.0.1:1/", "seo,accessibility,performance,best-practices"),
                                ("http://127.0.0.1:1/signin", "accessibility,performance,best-practices")])


class LayoutResults(unittest.TestCase):
    FRAMES = [{"key": "index.html 320px"}, {"key": "index.html 1440px"}]
    FINE = {"hidden": [], "navOneLine": True, "gap": None, "overflowX": False, "buttonsOverflow": False,
            "skipLinkHidden": True}

    def test_a_folder_s_page_without_a_result_fails_and_the_site_s_is_a_warning(self):
        data = {"index.html 320px": self.FINE}
        failed, warned, _ = outcome(check.layout_verdicts, self.FRAMES, data, Path("/somewhere"))
        self.assertEqual((failed, warned), (["index.html 1440px: no layout result"], []))
        failed, warned, _ = outcome(check.layout_verdicts, self.FRAMES, data)
        self.assertEqual((failed, warned), ([], ["index.html 1440px: no layout result"]))

    def test_what_is_wrong_is_said(self):
        for change, words in (({"hidden": ["Terms"]}, "nav links hidden or cut off: ['Terms']"),
                              ({"navOneLine": False}, "nav wraps onto two lines"),
                              ({"gap": 2}, "nav is only 2px from the logo"),
                              ({"overflowX": True}, "page scrolls horizontally"),
                              ({"buttonsOverflow": True}, "a button runs off the screen"),
                              ({"skipLinkHidden": False}, "skip link is visible without keyboard focus")):
            failed = outcome(check.layout_verdicts, self.FRAMES[:1], {"index.html 320px": {**self.FINE, **change}},
                             Path("/somewhere"))[0]
            self.assertEqual(failed, [f"index.html 320px: {words}"])

    def test_without_chrome_a_folder_has_no_result_and_that_fails(self):
        self.addCleanup(setattr, check, "CHROME", check.CHROME)
        check.CHROME = "/no/chrome"
        failed = outcome(check.layout_checks, Path("/somewhere"), ["index.html"])[0]
        self.assertEqual(len(failed), 1)
        self.assertIn("no page has a layout result", failed[0])


class MotionCases(unittest.TestCase):
    def test_three_cases_for_every_page_at_the_address_it_is_served_at(self):
        cases = check.folder_motion_pages(["index.html", "signin/index.html"])
        self.assertEqual([name for name, _ in cases], [
            "index.html at 390 px: what begins by itself comes to an end",
            "index.html under reduced motion: nothing runs",
            "index.html: its scripts run without an error",
            "signin/index.html at 390 px: what begins by itself comes to an end",
            "signin/index.html under reduced motion: nothing runs",
            "signin/index.html: its scripts run without an error"])
        self.assertIn('url: "/signin", width: 390', cases[3][1])
        self.assertIn('t.open("/signin", 390', cases[4][1])
        self.assertIn('url: "/signin", width: 390', cases[5][1])
        self.assertEqual(["reduced: true" in steps for _, steps in cases], [False, True, False, False, True, False])


def in_node(script):
    """What a script printed as JSON, run by node."""
    done = subprocess.run(["node", "-"], input=script, capture_output=True, text=True, timeout=30)
    if done.returncode:
        raise AssertionError(done.stderr)
    return json.loads(done.stdout)


# A document as far as the harnesses read one: the address it was loaded from, the address its
# script says it has now, and no element.
FAKE_DOCUMENT = """
const ORIGIN = 'http://127.0.0.1:1';
const fake = (loaded, now = loaded) => ({
  querySelector: () => null, querySelectorAll: () => [], getAnimations: () => [],
  documentElement: { scrollWidth: 1, clientWidth: 1 }, location: { pathname: now },
  defaultView: { requestAnimationFrame: (done) => done(),
    performance: { getEntriesByType: () => [{ name: ORIGIN + loaded }] } },
});
// A document that has been left has no window.
const leave = (d) => { d.defaultView = null; };
globalThis.location = { href: ORIGIN + '/__layout' };
// The harnesses wait for a page to move; here no time needs to pass.
const soon = setTimeout;
globalThis.setTimeout = (done) => soon(done, 0);
let now = 0;
globalThis.performance = { now: () => (now += 50) };
"""


@unittest.skipUnless(shutil.which("node"), "needs node to run the harness's script")
class MovedPages(unittest.TestCase):
    """A page whose script loads another page has no result of its own."""

    def measured(self, scenario):
        seen = []
        for name in ("CHROME", "served_dom"):
            self.addCleanup(setattr, check, name, getattr(check, name))
        check.CHROME = __file__
        check.served_dom = lambda public, harness: seen.append(harness) or ""
        outcome(check.layout_checks, Path("/somewhere"), ["index.html"])
        script = seen[0].split("<script>")[1].split("</script>")[0]
        return in_node(FAKE_DOCUMENT + """
const result = { textContent: 'pending' }, made = [];
globalThis.document = { createElement: () => ({ style: {} }), getElementById: () => result,
  body: { appendChild: (f) => made.push(f) } };
""" + script + """
for (const f of made) { %s }
setTimeout(() => console.log(JSON.stringify(
  result.textContent === 'pending' ? [] : Object.keys(JSON.parse(result.textContent)))), 1);
""" % scenario)

    def test_layout_measures_the_page_it_asked_for_and_no_other(self):
        all_widths = [f"index.html {w}px" for w in check.LAYOUT_WIDTHS]
        for scenario, keys in (
                ("f.contentDocument = fake('/'); f.onload();", all_widths),
                # An address the page rewrote itself, without loading another.
                ("f.contentDocument = fake('/', '/home'); f.onload();", all_widths),
                # Left before its load event: the one load is the other page's.
                ("f.contentDocument = fake('/other'); f.onload();", []),
                # Left just after it: a second load.
                ("const d = f.contentDocument = fake('/'); f.onload(); leave(d);"
                 " f.contentDocument = fake('/other'); f.onload();", []),
                ("f.contentDocument = null; f.onload();", [])):
            self.assertEqual(sorted(self.measured(scenario)), sorted(keys), scenario)

    def motion(self, case, before, later=None, window="{ __errors: [] }"):
        """A case's problems when the frame holds `before` once loaded, and `later` after a wait."""
        steps = check.folder_motion_pages(["index.html"])[case][1]
        return in_node(FAKE_DOCUMENT + """
const f = { contentDocument: %s, contentWindow: %s }, later = %s;
const t = {
  sleep: () => new Promise((done) => setTimeout(() => {
    if (later && f.contentDocument !== later) { leave(f.contentDocument); f.contentDocument = later; }
    done();
  }, 1)),
  settled: async (d) => { await new Promise((done) => d.defaultView.requestAnimationFrame(done)); return true; },
  open: async (url, width, during) => { if (during && f.contentDocument) during(f.contentDocument); return f; },
};
(%s).run(f, t).then((problems) => console.log(JSON.stringify(problems)));
""" % (before, window, later or "null", steps))

    def test_motion_says_where_the_page_moved_to(self):
        for case in (0, 1, 2):
            self.assertEqual(self.motion(case, "fake('/')"), [], case)
            self.assertEqual(self.motion(case, "fake('/', '/home')"), [], case)
            self.assertEqual(self.motion(case, "fake('/other')"), ["the page moved to /other"], case)
            self.assertEqual(self.motion(case, "fake('/')", "fake('/other')"), ["the page moved to /other"], case)
            self.assertEqual(self.motion(case, "null"), ["the page moved to another site"], case)

    def test_a_page_s_errors_are_its_problems(self):
        window = "{ __errors: ['Uncaught Error: no', 'unhandled rejection: Error: nor this'] }"
        self.assertEqual(self.motion(2, "fake('/')", window=window),
                         ["Uncaught Error: no", "unhandled rejection: Error: nor this"])
        # What has a budget of its own for coming only when asked must not come by itself.
        window = """{ __errors: [], performance: { getEntriesByType: () => [
            { name: 'http://127.0.0.1:1/front.js' }, { name: 'http://127.0.0.1:1/home/dance/show.js' }] } }"""
        self.assertEqual(self.motion(2, "fake('/')", window=window),
                         ["/home/dance/show.js was fetched before anybody asked for it"])
        # A page that nobody listened to has not passed.
        self.assertEqual(self.motion(2, "fake('/')", window="{}"), ["the page's errors were not listened for"])


@unittest.skipUnless(shutil.which("node"), "needs node to run the listener")
class ErrorNotes(unittest.TestCase):
    """What the listener that a folder's page is served with takes down."""

    def noted(self, events):
        script = check.NOTE_ERRORS.removeprefix("<script>").removesuffix("</script>")
        return in_node("""
class ErrorEvent { constructor(message) { this.message = message; } }
const heard = {};
globalThis.window = globalThis;
globalThis.location = { origin: 'http://127.0.0.1:1' };
globalThis.addEventListener = (type, listener, capture) => { heard[type] = { listener, capture }; };
""" + script + """
// What a page fails to load says so at the element and goes no further up: only a capturing listener hears it.
if (heard.error.capture !== true) throw new Error('the listener does not capture');
for (const [type, event] of %s) heard[type].listener(event);
console.log(JSON.stringify(window.__errors));
""" % events)

    def test_errors_rejections_and_scripts_that_did_not_load(self):
        self.assertEqual(self.noted("""[
            ['error', new ErrorEvent('Uncaught SyntaxError: no such export')],
            ['unhandledrejection', { reason: new TypeError('Failed to fetch') }],
            ['error', { target: { tagName: 'SCRIPT', src: 'http://127.0.0.1:1/client/home.js' } }],
            ['error', { target: { tagName: 'SCRIPT', src: '' } }]]"""), [
                "Uncaught SyntaxError: no such export",
                "unhandled rejection: TypeError: Failed to fetch",
                "the script /client/home.js, or one that it imports, did not load",
                "a script written in the page, or one that it imports, did not load"])

    def test_a_script_of_another_host_that_did_not_load_is_not_the_page_s(self):
        self.assertEqual(self.noted("""[
            ['error', { target: { tagName: 'SCRIPT', src: 'http://127.0.0.1:9/sdk.js' } }],
            ['error', { target: { tagName: 'SCRIPT', src: 'https://sdk.example.com/client/home.js' } }]]"""), [])

    def test_what_else_does_not_load_is_not_a_script_s_error(self):
        self.assertEqual(self.noted("""[['error', { target: { tagName: 'IMG', src: 'http://127.0.0.1:1/x.png' } }],
            ['error', { target: { tagName: 'LINK' } }]]"""), [])


class ServedForMotion(Folder):
    """motion_checks with a stand-in for Chrome, which fetches a page and reports what the cases found."""

    PAGE = page(head='<script type="module" src="/main.js"></script>')

    def run_motion(self, found, **options):
        """(the page as served, the lines that say FAIL)"""
        for name in ("CHROME", "subprocess"):
            self.addCleanup(setattr, check, name, getattr(check, name))
        check.CHROME = __file__
        root = self.folder({"index.html": self.PAGE})
        served = []

        def chrome(command, **_):
            origin = command[-1].removesuffix("/__motion")
            served.append(urllib.request.urlopen(origin + "/", timeout=10).read().decode())
            reduced = "--force-prefers-reduced-motion" in command
            out = {"reduced": reduced, "done": True, **({} if reduced else found)}
            urllib.request.urlopen(origin + "/__motion/result", json.dumps(out).encode(), timeout=10)

        check.subprocess = types.SimpleNamespace(run=chrome, TimeoutExpired=subprocess.TimeoutExpired)
        out = io.StringIO()
        check.failures.clear()
        with contextlib.redirect_stdout(out):
            check.motion_checks(root, [("index.html: its scripts run without an error", "{}")], **options)
        return served[0], [line.strip() for line in out.getvalue().splitlines() if "FAIL" in line]

    def test_the_listener_comes_before_anything_of_the_page(self):
        found = {"index.html: its scripts run without an error": []}
        served, failed = self.run_motion(found, note_errors=True)
        self.assertEqual(served, self.PAGE.replace("<!doctype html>", "<!doctype html>" + check.NOTE_ERRORS))
        self.assertEqual(failed, [])

    def test_without_it_a_page_is_served_as_it_is(self):
        self.assertEqual(self.run_motion({})[0], self.PAGE)

    def test_the_line_says_which_page_and_why(self):
        found = {"index.html: its scripts run without an error": ["Uncaught SyntaxError: no such export"]}
        self.assertEqual(self.run_motion(found, note_errors=True)[1], [
            "FAIL  index.html: its scripts run without an error: Uncaught SyntaxError: no such export"])


class Lighthouse(unittest.TestCase):
    def setUp(self):
        url = f"http://127.0.0.1:1/test-check-{os.getpid()}"
        self.url = url
        self.report = Path(f"/tmp/csarko-sh-lighthouse-127-0-0-1-1-test-check-{os.getpid()}-dark.json")
        self.addCleanup(self.report.unlink, missing_ok=True)
        self.addCleanup(setattr, check.subprocess, "run", check.subprocess.run)
        self.commands = []
        check.subprocess.run = lambda command, **_: self.commands.append(command)

    def test_a_run_that_writes_no_report_fails_though_an_earlier_one_is_there(self):
        audit = {"numericValue": 0, "displayValue": "0"}
        self.report.write_text(json.dumps({"categories": {}, "audits": {
            "cumulative-layout-shift": audit, "largest-contentful-paint": audit, "total-blocking-time": audit}}))
        failed = outcome(check.lighthouse_run, self.url, "dark", 0)[0]
        self.assertEqual(failed, ["Lighthouse did not produce a report"])

    def test_a_page_it_cannot_load_fails_with_the_reason(self):
        report = {"runtimeError": {"code": "NO_FCP", "message": "The page did not paint."},
                  "categories": {"performance": {"title": "Performance", "score": None, "auditRefs": []}},
                  "audits": {"cumulative-layout-shift": {"score": None}}}
        check.subprocess.run = lambda *_, **__: self.report.write_text(json.dumps(report))
        failed = outcome(check.lighthouse_run, self.url, "dark", 0)[0]
        self.assertEqual(failed, ["Lighthouse could not judge the page: The page did not paint."])

    def test_it_is_asked_for_the_categories_it_is_given(self):
        outcome(check.lighthouse_run, self.url, "dark", 0, "accessibility,performance")
        self.assertIn("--only-categories=accessibility,performance", self.commands[0])


class Fonts(Folder):
    """A page's copy of one of the site's fonts has to be the current build."""

    CURRENT = {src.stem: f"{src.stem}.{check.hashlib.sha256(src.read_bytes()).hexdigest()[:8]}.woff2"
               for src in (check.SKILL / "assets/fonts").glob("*.woff2")}

    def stale(self, *names):
        style = "".join(f'<style>@font-face {{ font-family: "F{i}"; src: url("/{n}"); }}</style>'
                        for i, n in enumerate(names))
        root = self.folder({"index.html": page(head=style), **{n: "" for n in names}})
        failed = outcome(check.performance_checks, *check.parse(root / "index.html"), "index.html", root)[0]
        return [f for f in failed if "stale build" in f]

    def test_one_of_the_two_or_a_font_of_its_own_is_not_stale(self):
        self.assertEqual(self.stale(self.CURRENT["alegreya-sans-latin-500"]), [])
        self.assertEqual(self.stale("own.woff2"), [])

    def test_another_build_of_one_is(self):
        for name in ("alegreya-sans-latin-500.00000000.woff2", "alegreya-sans-latin-500.woff2"):
            self.assertEqual(self.stale(name), [
                "index.html references a stale build of alegreya-sans-latin-500.woff2 — run generate-assets.sh"], name)


class PagesRun(Folder):
    """main --pages, with the two checks that need Chrome stood in for."""

    def setUp(self):
        self.asked = []
        for name in ("layout_checks", "motion_checks"):
            self.addCleanup(setattr, check, name, getattr(check, name))
            setattr(check, name, lambda public, pages, name=name, **options:
                    self.asked.append((name, public, len(pages), options)))

    def run_main(self, *argv):
        check.failures.clear()
        check.warnings.clear()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            status = check.main(list(argv))
        return status, out.getvalue().strip().splitlines()

    def test_a_good_folder_passes_and_only_its_own_checks_run(self):
        root = self.folder({"index.html": page(), "404.html": page(head=NOINDEX), "try/index.html": "no"})
        status, lines = self.run_main("--pages", str(root), "--except", "try/index.html")
        self.assertEqual((status, lines[-1]), (0, "✓ page checks passed (0 warning(s))"))
        self.assertEqual(self.asked, [("layout_checks", root, 2, {}),
                                      ("motion_checks", root, 6, {"note_errors": True})])
        self.assertNotIn("SEO", "\n".join(lines))
        for heading in ("performance (404.html)", "accessibility (index.html)", "theme (index.html)",
                        "404 page", "internal links"):
            self.assertIn(heading, lines)

    def test_a_failed_check_and_a_missing_404_page_make_it_1(self):
        root = self.folder({"index.html": page('<a href="/nope">Nope</a>')})
        status, lines = self.run_main("--pages", str(root))
        self.assertEqual((status, lines[-1]), (1, "✗ 2 page check(s) failed, 0 warning(s)"))
        self.assertIn(f"{root}/404.html is missing", "\n".join(lines))

    def test_links_and_assets_are_the_folder_s_own(self):
        root = self.folder({"index.html": page('<a href="/research">Research</a>'), "404.html": page(head=NOINDEX),
                            "assets/a.00000000.txt": "a"})
        status, lines = self.run_main("--pages", str(root))
        failed = "\n".join(line for line in lines if "FAIL" in line)
        self.assertEqual((status, len(check.failures)), (1, 2), failed)
        self.assertIn("/research does not resolve", "\n".join(check.failures))
        self.assertIn(f"{root}/assets/ names match content hashes", "\n".join(check.failures))

    def test_a_folder_that_says_it_has_no_404_page_passes_without_one(self):
        root = self.folder({"home/index.html": page(), "stray.html": "no"})
        status, lines = self.run_main("--pages", str(root), "--except", "stray.html", "--no-404")
        self.assertEqual((status, "404 page" in lines), (0, False), lines)
        # Without the words a forgotten one still fails.
        status, lines = self.run_main("--pages", str(root), "--except", "stray.html")
        self.assertEqual(status, 1, lines)
        self.assertIn(f"{root}/404.html is missing", "\n".join(check.failures))

    def test_no_404_of_a_folder_that_has_one_fails(self):
        root = self.folder({"index.html": page(), "404.html": page(head=NOINDEX)})
        status, lines = self.run_main("--pages", str(root), "--no-404")
        self.assertEqual(status, 1, lines)
        self.assertEqual(check.failures, [f"--no-404, but {root}/404.html is there"])

    def test_except_404_leaves_out_its_rules(self):
        root = self.folder({"index.html": page(), "404.html": "no"})
        status, lines = self.run_main("--pages", str(root), "--except", "404.html")
        self.assertEqual((status, "404 page" in lines), (0, False), lines)

    def test_the_folder_decides_the_budget_for_scripts(self):
        self.addCleanup(setattr, check, "script_budget", check.script_budget)
        asked = []
        check.script_budget = lambda public: asked.append(public) or 0
        root = self.folder({"index.html": page(head="<script>1</script>"), "404.html": page(head=NOINDEX)})
        self.run_main("--pages", str(root))
        self.assertEqual(asked, [root, root])
        self.assertEqual(check.failures, ["first-party JavaScript 1 B (budget 0; third-party is measured with --live)"])

    def test_lighthouse_runs_in_both_themes_with_each_page_s_categories(self):
        self.addCleanup(setattr, check, "lighthouse_run", check.lighthouse_run)
        runs = []
        check.lighthouse_run = lambda *args: runs.append(args)
        root = self.folder({"index.html": page(), "404.html": page(head=NOINDEX)})
        (root / "signin").mkdir()
        (root / "signin/index.html").write_text(page(head=NOINDEX), encoding="utf-8")
        self.run_main("--pages", str(root), "--lighthouse", "http://127.0.0.1:1")
        every, unlisted = "seo,accessibility,performance,best-practices", "accessibility,performance,best-practices"
        self.assertEqual(runs, [("http://127.0.0.1:1/", "dark", 0, every), ("http://127.0.0.1:1/", "light", 1, every),
                                ("http://127.0.0.1:1/signin", "dark", 0, unlisted),
                                ("http://127.0.0.1:1/signin", "light", 1, unlisted)])

    def test_a_bad_call_checks_nothing_else(self):
        # public/ is the site itself, which has rules of its own.
        for argv in (["--pages"], ["--pages", "/no/such/folder"], ["--pages", str(check.PUBLIC)]):
            status, lines = self.run_main(*argv)
            self.assertEqual((status, len(lines), self.asked), (1, 3, []), lines)


class Options(unittest.TestCase):
    """main with every check stood in for: what matters is whether one of them begins."""

    def setUp(self):
        self.begun = []
        for name in ("pages_checks", "admin_checks", "newest_doc", "indexable_pages"):
            self.addCleanup(setattr, check, name, getattr(check, name))
            setattr(check, name, lambda *_, name=name: self.begin(name))

    def begin(self, name):
        self.begun.append(name)
        # The site's own checks take a minute and start Chrome.
        if name == "indexable_pages":
            raise AssertionError("the checks of the site began")

    def run_main(self, *argv):
        check.failures.clear()
        check.warnings.clear()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            status = check.main(list(argv))
        return status, out.getvalue()

    def test_an_option_it_does_not_know_fails_and_nothing_runs(self):
        for argv, name in ((["--pages=accounts/public/live"], "--pages=accounts/public/live"),
                           (["--page", "x"], "--page"),
                           (["--admin", "--lighthous"], "--lighthous"),
                           (["--pages", "a", "--excpet", "b.html"], "--excpet"),
                           (["--newest-doc", "--"], "--")):
            status, said = self.run_main(*argv)
            self.assertEqual((status, self.begun), (1, []), argv)
            self.assertEqual(said, f"  FAIL  check.py has no option {name}\n", argv)

    def test_the_options_it_knows_are_those_of_its_usage(self):
        self.assertEqual(sorted(check.OPTIONS), sorted(set(re.findall(r"--[a-z0-9-]+", check.__doc__))))
        for argv, begun in ((["--newest-doc"], "newest_doc"), (["--admin"], "admin_checks"),
                            (["--pages", "a", "--except", "b.html", "--lighthouse", "u"], "pages_checks")):
            self.begun.clear()
            self.assertEqual((self.run_main(*argv)[0], self.begun), (0, [begun]), argv)


if __name__ == "__main__":
    unittest.main()
