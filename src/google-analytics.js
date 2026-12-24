(function () {
"use strict";
var config = window.UC_GOOGLE_ANALYTICS || {};
var id = config.measurementId || "";
var usable = Boolean(config.enabled && id && id !== "GA_MEASUREMENT_ID");
var loaded = false;
window.UC_GA_READY = false;

function load() {
  if (!usable || !window.UC_hasConsent || window.UC_hasConsent() !== true) return;
  window["ga-disable-" + id] = false;
  if (loaded) { window.UC_GA_READY = true; return; }
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  var script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
  document.head.appendChild(script);
  window.gtag("js", new Date());
  // Report addresses without query string or fragment: they can carry converter values.
  var page = window.location.origin + window.location.pathname;
  var referrer = (document.referrer || "").split(/[?#]/)[0];
  window.gtag("set", { page_location: page, page_referrer: referrer });
  window.gtag("config", id, { anonymize_ip: config.anonymizeIp !== false, page_location: page, page_referrer: referrer });
  window.UC_GA_READY = true;
}

window.UC_activateAnalytics = load;
window.UC_disableAnalytics = function () {
  if (id) window["ga-disable-" + id] = true;
  window.UC_GA_READY = false;
};
load();
})();
