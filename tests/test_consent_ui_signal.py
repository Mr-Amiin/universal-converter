#!/usr/bin/env python3
"""Consent readiness signal and fail-closed persistence, in real Chromium against the built files.

Usage: python3 tests/test_consent_ui_signal.py   (needs playwright + chromium)
"""
import functools, http.server, threading, unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
KEY = "uc_consent_v2"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


# Storage failures are injected per test; `seed` is written once, not on every reload.
INIT = """([seed, mode]) => {
  if (seed !== null && !sessionStorage.getItem('seeded')) localStorage.setItem('%s', seed);
  sessionStorage.setItem('seeded', '1');
  const p = Storage.prototype, get = p.getItem, set = p.setItem, del = p.removeItem;
  window.__fail = Object.assign({}, mode);
  p.getItem = function (k) { if (k === '%s' && window.__fail.read) throw new Error('read'); return get.call(this, k); };
  p.setItem = function (k, v) { if (k === '%s' && window.__fail.write) throw new Error('write');
    if (k === '%s' && window.__fail.silent) return; return set.call(this, k, v); };
  p.removeItem = function (k) { if (k === '%s' && window.__fail.remove) throw new Error('remove'); return del.call(this, k); };
}""" % ((KEY,) * 5)


class ConsentSignal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(Quiet, directory=str(ROOT))
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d" % cls.server.server_port
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()

    def open(self, seed=None, path="/about.html", **mode):
        context = self.browser.new_context(service_workers="block")
        self.addCleanup(context.close)
        self.external = []

        def route(r):
            if r.request.url.startswith(self.base):
                return r.continue_()
            self.external.append(r.request.url)
            return r.abort()
        context.route("**/*", route)
        import json
        context.add_init_script("(%s)(%s)" % (INIT, json.dumps([seed, mode])))
        page = context.new_page()
        page.goto(self.base + path)
        page.wait_for_load_state("load")
        return page

    def state(self, page):
        return page.evaluate("window.UC_consentUiState === undefined ? null : window.UC_consentUiState")

    def stored(self, page):
        return page.evaluate("localStorage.getItem('%s')" % KEY)

    def banners(self, page):
        return page.locator("#ucCookieConsent").count()

    def assert_blocked(self, page):
        self.assertNotEqual(self.state(page), "answered")
        self.assertFalse(page.evaluate("window.UC_hasConsent()"))

    def test_saved_choices_are_answered(self):
        for seed in ("accepted", "declined"):
            page = self.open(seed)
            self.assertEqual((self.state(page), self.banners(page)), ("answered", 0))

    def test_first_visit_and_invalid_value_are_pending(self):
        for seed in (None, "yes"):
            page = self.open(seed)
            self.assertEqual((self.state(page), self.banners(page)), ("pending", 1))

    def test_accept_and_decline_persist_then_answer(self):
        for button, value in (("#ucCookieAccept", "accepted"), ("#ucCookieDecline", "declined")):
            page = self.open()
            page.click(button)
            self.assertEqual((self.state(page), self.stored(page), self.banners(page)), ("answered", value, 0))

    def test_unreadable_storage_gives_no_signal(self):
        page = self.open(read=True)
        self.assertIsNone(self.state(page))
        page.click("#ucCookieAccept")
        self.assert_blocked(page)
        self.assertEqual(self.banners(page), 1)

    def test_failed_and_silent_writes_keep_banner_and_retry_works(self):
        for mode in ("write", "silent"):
            page = self.open(**{mode: True})
            page.click("#ucCookieAccept")
            page.click("#ucCookieAccept")
            self.assertEqual(self.banners(page), 1)
            self.assertEqual(page.locator("#ucCookieError[role=alert]").count(), 1)
            self.assert_blocked(page)
            page.evaluate("window.__fail = {}")
            page.click("#ucCookieAccept")
            self.assertEqual((self.state(page), self.stored(page), self.banners(page)), ("answered", "accepted", 0))

    def test_reopen_is_pending_and_never_duplicates(self):
        page = self.open("declined")
        page.evaluate("UC_openCookiePreferences(); UC_openCookiePreferences()")
        self.assertEqual((self.state(page), self.banners(page)), ("pending", 1))
        page = self.open("declined", path="/about.html#privacy-settings")
        self.assertEqual((self.state(page), self.banners(page)), ("pending", 1))

    def test_failed_withdrawal_removes_old_accept(self):
        page = self.open("accepted")
        page.evaluate("UC_openCookiePreferences(); window.__fail = {write: true}")
        page.click("#ucCookieDecline")
        self.assertIsNone(self.stored(page))
        self.assert_blocked(page)
        self.assertEqual(self.banners(page), 1)

    def test_stuck_storage_disables_current_page_and_does_not_reload(self):
        page = self.open("accepted", path="/index.html")
        page.evaluate("window.__marker = 1; UC_openCookiePreferences(); window.__fail = {write: true, remove: true}")
        page.click("#ucCookieDecline")
        page.wait_for_timeout(500)
        self.assertEqual(page.evaluate("window.__marker"), 1)
        self.assertEqual(self.stored(page), "accepted")  # documented limitation
        self.assert_blocked(page)
        self.assertFalse(page.evaluate("window.UC_GA_READY"))
        self.assertIn("may still be stored", page.inner_text("#ucCookieError"))

    def test_failed_withdrawal_with_running_analytics_reloads_once(self):
        page = self.open("accepted", path="/index.html")
        self.assertTrue(page.evaluate("window.UC_GA_READY"))
        page.evaluate("window.__marker = 1; UC_openCookiePreferences(); window.__fail = {write: true}")
        with page.expect_navigation():
            page.click("#ucCookieDecline")
        page.wait_for_load_state("load")
        page.evaluate("window.__marker = 2")
        page.wait_for_timeout(500)
        self.assertEqual(page.evaluate("window.__marker"), 2)  # no loop
        self.assertEqual((self.state(page), self.banners(page), self.stored(page)), ("pending", 1, None))
        page.click("#ucCookieDecline")
        self.assertEqual((self.state(page), self.stored(page)), ("answered", "declined"))

    def test_no_ad_requests_without_consent_on_flow_rate_page(self):
        self.open(path="/flow-rate-converter/acre-feet-per-day-to-cubic-meters-per-second/")
        self.assertEqual([u for u in self.external if "pagead2" in u or "googletagmanager" in u], [])


if __name__ == "__main__":
    unittest.main()
