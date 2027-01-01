#!/usr/bin/env python3
"""UC Smart Language Suggestion in real Chromium against the built files.

Usage: python3 tests/test_language_suggestion.py   (needs playwright + chromium)
"""
import functools, http.server, json, re, threading, unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CODES = ["es", "fr", "de", "pt", "it", "ar", "zh", "ja", "ko", "hi", "tr", "id", "so"]
PROMPT = "#ucLanguagePrompt"

# Expected wording (question, accept, decline), kept separate from app.js on purpose.
EXPECTED = {
    "es": ("¿Quieres usar Universal Converter en español?", "Cambiar a español", "Seguir en inglés"),
    "fr": ("Voulez-vous utiliser Universal Converter en français ?", "Passer au français", "Continuer en anglais"),
    "de": ("Möchten Sie Universal Converter auf Deutsch verwenden?", "Zu Deutsch wechseln", "Auf Englisch fortfahren"),
    "pt": ("Deseja usar o Universal Converter em português?", "Mudar para português", "Continuar em inglês"),
    "it": ("Vuoi usare Universal Converter in italiano?", "Passa all’italiano", "Continua in inglese"),
    "ar": ("هل تريد استخدام Universal Converter باللغة العربية؟", "التبديل إلى العربية", "المتابعة بالإنجليزية"),
    "zh": ("要使用中文版 Universal Converter 吗？", "切换到中文", "继续使用英文"),
    "ja": ("Universal Converter を日本語で使用しますか？", "日本語に切り替える", "英語のまま続ける"),
    "ko": ("Universal Converter를 한국어로 사용하시겠어요?", "한국어로 전환", "영어로 계속"),
    "hi": ("क्या आप Universal Converter को हिन्दी में इस्तेमाल करना चाहेंगे?", "हिन्दी में बदलें", "अंग्रेज़ी में जारी रखें"),
    "tr": ("Universal Converter’ı Türkçe kullanmak ister misiniz?", "Türkçeye geç", "İngilizce devam et"),
    "id": ("Ingin menggunakan Universal Converter dalam Bahasa Indonesia?", "Beralih ke Bahasa Indonesia", "Lanjutkan dalam bahasa Inggris"),
    "so": ("Ma doonaysaa inaad Universal Converter ku isticmaasho Af-Soomaali?", "U beddel Af-Soomaali", "Ku sii wad Ingiriisi"),
}
# Languages written in a non-Latin script must actually use it.
SCRIPTS = {"ar": "[\u0600-\u06ff]", "zh": "[\u4e00-\u9fff]", "ja": "[\u3040-\u30ff]",
           "ko": "[\uac00-\ud7a3]", "hi": "[\u0900-\u097f]"}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class LanguageSuggestion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d" % cls.server.server_port
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()

    def open(self, langs=("ar-EG", "en"), path="/about.html", seed=None, viewport=None):
        context = self.browser.new_context(service_workers="block", viewport=viewport or {"width": 1280, "height": 800})
        self.addCleanup(context.close)
        context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(self.base) else r.abort())
        storage = {"uc_consent_v2": "declined"} if seed is None else seed
        context.add_init_script("""(([langs, seed]) => {
          Object.defineProperty(navigator, 'languages', { get: () => langs });
          if (!sessionStorage.getItem('seeded')) for (const k in seed) localStorage.setItem(k, seed[k]);
          sessionStorage.setItem('seeded', '1');
        })(%s)""" % json.dumps([list(langs), storage]))
        page = context.new_page()
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.goto(self.base + path)
        page.wait_for_load_state("load")
        return page

    def get(self, page, key):
        return page.evaluate("k => localStorage.getItem(k)", key)

    def count(self, page):
        return page.locator(PROMPT).count()

    def test_every_language_is_readable_in_its_own_language(self):
        self.assertEqual(sorted(EXPECTED), sorted(CODES))
        for code in CODES:
            with self.subTest(code):
                page = self.open([code], viewport={"width": 320, "height": 640})
                question, accept, decline = EXPECTED[code]
                self.assertEqual(page.get_attribute(PROMPT, "lang"), code)
                self.assertEqual(page.get_attribute(PROMPT, "dir"), "rtl" if code == "ar" else "ltr")
                # visible to sighted users, and exposed as the dialog and button names
                self.assertEqual(page.inner_text(PROMPT + " p"), question)
                self.assertEqual(page.get_by_role("dialog", name=question, exact=True).count(), 1)
                for label in (accept, decline):
                    self.assertTrue(page.get_by_role("button", name=label, exact=True).is_visible())
                for label in (question, accept, decline):
                    if code in SCRIPTS:
                        self.assertRegex(label, SCRIPTS[code])
                # nothing clipped or pushed off a narrow screen
                self.assertTrue(page.evaluate("""sel => [...document.querySelectorAll(sel + ', ' + sel + ' *')]
                    .every(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
                           && el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth
                           && el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight)""", PROMPT))
                page.screenshot(path="/tmp/prompt-%s.png" % code)

    def focused(self, page):
        return page.evaluate("document.activeElement.dataset.action || document.activeElement.id")

    def assert_untouched(self, page):
        """The prompt is still open and nothing has been chosen."""
        self.assertEqual((self.count(page), self.focused(page)), (1, "ucLanguagePrompt"))
        self.assertEqual(self.get(page, "uc-language-prompt"), "shown")
        self.assertEqual(page.evaluate("document.documentElement.lang"), "en")

    def assert_dismissed(self, page):
        self.assertEqual((self.count(page), self.focused(page)), (0, "langDropdownToggle"))
        self.assertEqual(self.get(page, "uc-language-prompt"), "dismissed")
        self.assertEqual(page.evaluate("document.documentElement.lang"), "en")

    def test_container_gets_focus_and_enter_or_space_do_nothing_there(self):
        page = self.open()
        self.assertEqual(page.get_attribute(PROMPT, "tabindex"), "-1")
        self.assert_untouched(page)
        page.keyboard.press("Enter")
        page.keyboard.press("Space")
        self.assert_untouched(page)
        page.keyboard.press("Escape")
        self.assert_dismissed(page)

    def test_keyboard_consent_choice_focuses_prompt_without_switching(self):
        for button in ("#ucCookieDecline", "#ucCookieAccept"):
            for key in ("Enter", "Space"):
                with self.subTest(button=button, key=key):
                    page = self.open(seed={})
                    page.focus(button)
                    page.keyboard.press(key)
                    self.assert_untouched(page)
                    page.keyboard.press("Escape")
                    self.assert_dismissed(page)

    def test_buttons_act_only_after_deliberate_focus(self):
        for tabs, action in ((1, "accept"), (2, "decline")):
            for key in ("Enter", "Space"):
                with self.subTest(action=action, key=key):
                    page = self.open()
                    page.keyboard.press(key)
                    self.assert_untouched(page)
                    for _ in range(tabs):
                        page.keyboard.press("Tab")
                    self.assertEqual(self.focused(page), action)
                    page.keyboard.press(key)
                    if action == "accept":
                        page.wait_for_function("document.documentElement.lang === 'ar'")
                        self.assertEqual((self.count(page), self.focused(page)), (0, "langDropdownToggle"))
                        self.assertEqual(self.get(page, "uc-language-prompt"), "accepted")
                    else:
                        self.assert_dismissed(page)

    def test_escape_from_a_focused_button(self):
        page = self.open()
        page.keyboard.press("Tab")
        page.keyboard.press("Escape")
        self.assert_dismissed(page)

    def test_detection(self):
        for langs, expected in ((["en-US", "ar"], None), (["sw-KE", "ar"], "ar"), (["sw", "en"], None), (["in"], "id"),
                                (["zh-TW", "zh"], None), (["zh-Hant-HK"], None), (["zh-Hans-TW"], "zh"), ([], None)):
            with self.subTest(langs=langs):
                page = self.open(langs)
                actual = page.get_attribute(PROMPT, "lang") if self.count(page) else None
                self.assertEqual(actual, expected)

    def test_accept_switches_in_place_and_is_remembered(self):
        page = self.open()
        url, canonical = page.url, page.get_attribute("link[rel=canonical]", "href")
        page.click(PROMPT + " [data-action=accept]")
        page.wait_for_function("document.documentElement.lang === 'ar'")
        self.assertEqual((page.url, page.get_attribute("link[rel=canonical]", "href")), (url, canonical))
        self.assertEqual((self.get(page, "uc-language"), self.get(page, "uc-language-prompt")), ("ar", "accepted"))
        page.reload()
        self.assertEqual(self.count(page), 0)
        self.assertEqual(self.errors, [])

    def test_dismiss_escape_and_ignore_are_not_repeated(self):
        for how, status in (("click", "dismissed"), ("escape", "dismissed"), ("ignore", "shown")):
            with self.subTest(how):
                page = self.open()
                if how == "click":
                    page.click(PROMPT + " [data-action=decline]")
                elif how == "escape":
                    page.keyboard.press("Escape")
                self.assertEqual(self.get(page, "uc-language-prompt"), status)
                page.goto(self.base + "/about.html")
                self.assertEqual(self.count(page), 0)
                self.assertEqual(page.evaluate("document.documentElement.lang"), "en")

    def test_saved_language_or_record_suppresses(self):
        for extra in ({"uc-language": "fr"}, {"uc-language-prompt": "manual"}, {"uc-language-prompt": "dismissed"}):
            with self.subTest(extra=extra):
                self.assertEqual(self.count(self.open(seed={"uc_consent_v2": "declined", **extra})), 0)
        self.assertEqual(self.count(self.open(seed={"uc_consent_v2": "declined", "uc-language": "en"})), 1)

    def test_manual_dropdown_choice(self):
        page = self.open()
        page.click("#langDropdownToggle")
        page.click(".lang-option[data-lang-code=en]")
        self.assertEqual((self.count(page), self.get(page, "uc-language-prompt")), (0, "manual"))

    def test_waits_for_consent_and_hides_on_reopen(self):
        page = self.open(seed={})
        self.assertEqual(self.count(page), 0)
        self.assertIsNone(self.get(page, "uc-language-prompt"))
        page.click("#ucCookieDecline")
        self.assertEqual(self.count(page), 1)
        page.evaluate("UC_openCookiePreferences()")
        self.assertEqual(self.count(page), 0)
        page.click("#ucCookieDecline")
        self.assertEqual(self.count(page), 1)

    def test_conversion_page_where_app_loads_first(self):
        page = self.open(path="/acre-to-hectare/")
        self.assertEqual(self.count(page), 1)

    def test_embed_never_prompts(self):
        self.assertEqual(self.count(self.open(path="/widget/embed.html")), 0)

    def test_dropdown_still_switches_all_languages(self):
        page = self.open(["en"], path="/index.html")
        for code in CODES + ["en"]:
            page.click("#langDropdownToggle")
            page.click(".lang-option[data-lang-code=%s]" % code)
            page.wait_for_function("c => document.documentElement.lang === c", arg=code)
            self.assertEqual(self.get(page, "uc-language"), code)
        self.assertEqual(self.errors, [])

    def test_mobile_and_rtl_fit_the_screen(self):
        page = self.open(viewport={"width": 320, "height": 640})
        box = page.locator(PROMPT).bounding_box()
        self.assertGreaterEqual(box["x"], 0)
        self.assertLessEqual(box["x"] + box["width"], 320)
        self.assertLessEqual(box["y"] + box["height"], 640)
        for button in page.locator(PROMPT + " button").all():
            self.assertGreaterEqual(button.bounding_box()["height"], 44)
        page.screenshot(path="/tmp/prompt-ar-320.png")


if __name__ == "__main__":
    unittest.main()
