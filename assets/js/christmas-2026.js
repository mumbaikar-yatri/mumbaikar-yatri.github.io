/* Mumbaikar Yatri - festive Christmas 2026 overlay, auto-expiring.
   Self-contained: touches nothing outside body.my-christmas-theme and its own
   injected elements. Delete this file and its <script> tag in index.html
   (and christmas-2026.css + its <link>) any time to remove the season fully. */
(function () {
  "use strict";

  var CUTOFF_IST = "2026-12-26T23:59:59"; // inclusive - theme is off from Dec 27, 00:00:00 IST

  function istNowString() {
    try {
      var parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
      }).formatToParts(new Date());
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day + "T" + o.hour + ":" + o.minute + ":" + o.second;
    } catch (e) {
      // Intl/timezone data unavailable: fail closed (no seasonal theme) rather than guess.
      return "9999-12-31T23:59:59";
    }
  }

  function readOverride() {
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return null; }
    var flag = params.get("xmas");
    if (flag === null) return null;
    try {
      if (flag === "1") localStorage.setItem("xmas2026_force", "1");
      else if (flag === "0") localStorage.setItem("xmas2026_force", "0");
      else localStorage.removeItem("xmas2026_force");
    } catch (e) {}
    params.delete("xmas");
    var qs = params.toString();
    try {
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
    } catch (e) {}
    return flag;
  }

  function forcedState() {
    try {
      var f = localStorage.getItem("xmas2026_force");
      if (f === "1") return true;
      if (f === "0") return false;
    } catch (e) {}
    return null;
  }

  readOverride();
  var forced = forcedState();
  var active = forced !== null ? forced : (istNowString() <= CUTOFF_IST);

  if (!active) return; // Dec 27+ IST (and no ?xmas=1 override): inject nothing at all.

  function dismissed() {
    try { return localStorage.getItem("xmas2026_banner_dismissed") === "1"; } catch (e) { return false; }
  }

  function addBanner() {
    if (dismissed() || document.querySelector(".xmas-banner")) return;
    var banner = document.createElement("div");
    banner.className = "xmas-banner";
    banner.innerHTML =
      '<span>\uD83C\uDF84 Season\u2019s Greetings, Mumbaikars! Wishing you smooth journeys &amp; Merry Christmas from Mumbaikar Yatri.</span>' +
      '<button type="button" class="xmas-banner-close" aria-label="Dismiss">&times;</button>';
    document.body.insertBefore(banner, document.body.firstChild);
    banner.querySelector(".xmas-banner-close").addEventListener("click", function () {
      banner.remove();
      try { localStorage.setItem("xmas2026_banner_dismissed", "1"); } catch (e) {}
    });
  }

  function gifDismissed() {
    try { return localStorage.getItem("xmas2026_gifbanner_dismissed") === "1"; } catch (e) { return false; }
  }

  function addGifBanner() {
    if (gifDismissed() || document.querySelector(".xmas-gif-banner")) return;
    var wrap = document.createElement("div");
    wrap.className = "xmas-gif-banner";
    wrap.innerHTML =
      '<img src="assets/img/xmas-banner.gif" alt="Season\u2019s Greetings from Mumbaikar Yatri" />' +
      '<button type="button" class="xmas-gif-banner-close" aria-label="Dismiss">&times;</button>';
    var textBanner = document.querySelector(".xmas-banner");
    if (textBanner && textBanner.parentNode) {
      textBanner.parentNode.insertBefore(wrap, textBanner.nextSibling);
    } else {
      document.body.insertBefore(wrap, document.body.firstChild);
    }
    wrap.querySelector(".xmas-gif-banner-close").addEventListener("click", function () {
      wrap.remove();
      try { localStorage.setItem("xmas2026_gifbanner_dismissed", "1"); } catch (e) {}
    });
  }

  function reducedMotion() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }

  function placeSnow() {
    if (reducedMotion()) return true; // nothing to (re)inject, and nothing to keep retrying for
    var hero = document.querySelector(".home-hero");
    if (!hero) return false;
    if (hero.querySelector(".xmas-snow")) return true;
    var snow = document.createElement("div");
    snow.className = "xmas-snow";
    snow.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 14; i++) {
      var flake = document.createElement("span");
      flake.className = "xmas-flake";
      flake.style.left = (Math.random() * 100).toFixed(1) + "%";
      flake.style.animationDelay = (Math.random() * 8).toFixed(2) + "s";
      flake.style.animationDuration = (6 + Math.random() * 5).toFixed(2) + "s";
      flake.style.opacity = (0.4 + Math.random() * 0.5).toFixed(2);
      snow.appendChild(flake);
    }
    hero.insertBefore(snow, hero.firstChild);
    return true;
  }

  function init() {
    document.body.classList.add("my-christmas-theme");
    addBanner();
    addGifBanner();
    placeSnow();

    // The SPA re-renders the home hero on navigation; re-place the snow layer
    // whenever it reappears instead of hooking into app.js's own render calls.
    var appRoot = document.getElementById("app");
    if (appRoot && window.MutationObserver) {
      var mo = new MutationObserver(function () { placeSnow(); });
      mo.observe(appRoot, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
