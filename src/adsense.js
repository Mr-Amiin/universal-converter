/* Consent manager + AdSense loader. Everything optional is OFF until proven otherwise. */
(function () {
"use strict";
var config = window.UC_ADSENSE || {};
var publisherId = config.publisherId || "";
var slots = config.slots || {};
// verified stays false until a real CMP has been tested on the live site.
var cmp = window.UC_CMP || { verified: false, src: "" };
var KEY = "uc_consent_v2"; // old "uc_cookie_consent" values came from an implied-consent banner and are ignored
var sessionChoice = null;
var adsLoaded = false;
var tcfListening = false;

function storedValue() {
  try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
}

function read() {
  if (sessionChoice) return sessionChoice;
  try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
}
window.UC_hasConsent = function () { return read() === "accepted"; };

function save(value) {
  sessionChoice = value;
  try {
    window.localStorage.setItem(KEY, value);
    return true;
  } catch (e) {
    try { window.localStorage.removeItem(KEY); } catch (e2) {}
    return false;
  }
}

// TCF v2: only a successful, complete response with the needed signals counts.
function tcfAllows(data, success) {
  if (success !== true || !data || data.cmpStatus === "error") return false;
  if (data.eventStatus !== "tcloaded" && data.eventStatus !== "useractioncomplete") return false;
  if (data.gdprApplies === false) return true;
  if (data.gdprApplies !== true || typeof data.tcString !== "string" || !data.tcString) return false;
  var consents = (data.purpose && data.purpose.consents) || {};
  var interests = (data.purpose && data.purpose.legitimateInterests) || {};
  var vendors = (data.vendor && data.vendor.consents) || {};
  return vendors[755] === true && // 755 = Google
    [1, 3, 4].every(function (p) { return consents[p] === true; }) &&
    [2, 7, 9, 10].every(function (p) { return consents[p] === true || interests[p] === true; });
}

function loadAds() {
  if (adsLoaded || !config.enabled || !publisherId || !window.UC_hasConsent()) return;
  adsLoaded = true;
  var script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(publisherId);
  document.head.appendChild(script);
  document.querySelectorAll("[data-ad-placement]").forEach(function (slot) {
    var id = slots[slot.getAttribute("data-ad-placement")];
    if (!id || id === "REPLACE_WITH_SLOT_ID") return;
    var ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "block";
    ins.setAttribute("data-ad-client", publisherId);
    ins.setAttribute("data-ad-slot", id);
    ins.setAttribute("data-ad-format", "auto");
    ins.setAttribute("data-full-width-responsive", "true");
    slot.setAttribute("data-ad-status", "live");
    slot.innerHTML = "";
    slot.appendChild(ins);
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  });
}

function listenTcf() {
  if (tcfListening || cmp.verified !== true || typeof window.__tcfapi !== "function") return;
  tcfListening = true;
  window.__tcfapi("addEventListener", 2, function (data, success) {
    if (success === true && data && data.eventStatus === "cmpuishown") return;
    if (tcfAllows(data, success)) loadAds();
    else if (adsLoaded) window.location.reload(); // withdrawn: a loaded ad script cannot be unloaded
  });
}

function startCmp() {
  if (!cmp.src) { listenTcf(); return; }
  if (document.getElementById("ucCmpScript")) { listenTcf(); return; }
  var script = document.createElement("script");
  script.id = "ucCmpScript";
  script.async = true;
  script.src = cmp.src;
  script.onload = listenTcf;
  document.head.appendChild(script);
}

function grant() {
  startCmp();
  if (typeof window.UC_activateAnalytics === "function") window.UC_activateAnalytics();
}

function clearOptionalCookies() {
  var host = window.location.hostname;
  var domains = ["", host, "." + host.replace(/^www\./, "")];
  document.cookie.split(";").forEach(function (pair) {
    var name = pair.split("=")[0].trim();
    if (!/^(_ga|_gid|_gcl|__gads|__gpi|__eoi|_clck|_clsk)/.test(name)) return;
    domains.forEach(function (d) {
      document.cookie = name + "=; Max-Age=0; path=/" + (d ? "; domain=" + d : "");
    });
  });
}

// UI readiness only; never carries the consent value.
function signalConsentUi(state) {
  window.UC_consentUiState = state;
  document.dispatchEvent(new CustomEvent("uc:consent-ui", { detail: state }));
}

function storageReadable() {
  try { window.localStorage.getItem(KEY); return true; } catch (e) { return false; }
}

function showSaveError(oldAcceptGone) {
  var banner = document.getElementById("ucCookieConsent");
  if (!banner) return;
  var error = document.getElementById("ucCookieError");
  if (!error) {
    error = document.createElement("p");
    error.id = "ucCookieError";
    error.setAttribute("role", "alert");
    error.style.cssText = "flex-basis:100%;margin:0;font-weight:600";
    banner.appendChild(error);
  }
  error.textContent = oldAcceptGone
    ? "Your choice could not be saved. Optional cookies remain off. Check your browser's storage settings and try again."
    : "Your choice could not be saved, and an earlier acceptance may still be stored. Clear this site's data in your browser before continuing.";
}

function choose(value) {
  var wasAccepted = window.UC_hasConsent();
  var running = adsLoaded || window.UC_GA_READY === true;
  var persisted = save(value) && storedValue() === value;

  if (persisted) {
    closeBanner();
    if (value === "accepted") {
      grant();
    } else {
      if (window.UC_disableAnalytics) window.UC_disableAnalytics();
      clearOptionalCookies();
      if (wasAccepted || running) { window.location.reload(); return; }
    }
    signalConsentUi("answered");
    return;
  }

  // Not saved: fail closed, whichever button was pressed.
  sessionChoice = "declined";
  try { window.localStorage.removeItem(KEY); } catch (e) {}
  var oldAcceptGone = false; // true only after a successful read
  try { oldAcceptGone = window.localStorage.getItem(KEY) !== "accepted"; } catch (e) {}
  if (window.UC_disableAnalytics) window.UC_disableAnalytics();
  try { clearOptionalCookies(); } catch (e) {}
  // Unload running scripts, but only if a reload cannot switch them back on.
  if (running && oldAcceptGone) { window.location.reload(); return; }
  showSaveError(oldAcceptGone);
}

function closeBanner() {
  var banner = document.getElementById("ucCookieConsent");
  if (banner) banner.parentNode.removeChild(banner);
}

function privacyHref() {
  var depth = (window.location.pathname.match(/\//g) || []).length - 1;
  return new Array(Math.max(depth, 0) + 1).join("../") + "privacy.html";
}

function buildBanner() {
  signalConsentUi(null);
  closeBanner();
  var current = read();
  var banner = document.createElement("div");
  banner.id = "ucCookieConsent";
  banner.className = "uc-cookie-banner";
  banner.setAttribute("role", "dialog");
  banner.setAttribute("aria-label", "Privacy settings");
  banner.innerHTML =
    '<p class="uc-cookie-banner-text">Optional cookies support Google Analytics and Google AdSense. They stay off unless you accept. ' +
    (current ? "Your current choice: " + (current === "accepted" ? "accepted" : "declined") + ". " : "") +
    '<a href="' + privacyHref() + '" data-i18n="cookieBanner.privacyPolicyLink">Privacy Policy</a></p>' +
    '<div class="uc-cookie-banner-actions">' +
    '<button type="button" class="uc-cookie-decline" id="ucCookieDecline" data-i18n="cookieBanner.decline">Decline</button>' +
    '<button type="button" class="uc-cookie-accept" id="ucCookieAccept" data-i18n="cookieBanner.accept">Accept</button></div>';
  document.body.appendChild(banner);
  document.getElementById("ucCookieAccept").addEventListener("click", function () { choose("accepted"); });
  document.getElementById("ucCookieDecline").addEventListener("click", function () { choose("declined"); });
  if (window.googlefc && typeof window.googlefc.showRevocationMessage === "function") {
    var ads = document.createElement("button");
    ads.type = "button";
    ads.className = "uc-cookie-decline";
    ads.textContent = "Advertising choices";
    ads.addEventListener("click", function () { window.googlefc.showRevocationMessage(); });
    banner.lastChild.appendChild(ads);
  }
  if (storageReadable()) signalConsentUi("pending");
}

window.UC_openCookiePreferences = buildBanner;
document.addEventListener("click", function (event) {
  var link = event.target && event.target.closest
    ? event.target.closest("[data-uc-open-privacy-settings]")
    : null;
  if (!link) return;
  event.preventDefault();
  buildBanner();
});
document.querySelectorAll("[data-ad-placement]").forEach(function (slot) {
  slot.classList.add("adsense-placeholder");
});
window.addEventListener("storage", function (event) {
  if (event.key === KEY && event.newValue !== "accepted" && sessionChoice === "accepted") sessionChoice = null;
  if (event.key === KEY && event.newValue !== "accepted" && (adsLoaded || window.UC_GA_READY)) window.location.reload();
});

function init() {
  var choice = read();
  if (choice === "accepted") grant();
  else if (choice !== "declined") buildBanner();
  if (window.location.hash === "#privacy-settings") buildBanner();
  else if (choice === "accepted" || choice === "declined") signalConsentUi("answered");
}
if (document.body) init();
else document.addEventListener("DOMContentLoaded", init);
})();
