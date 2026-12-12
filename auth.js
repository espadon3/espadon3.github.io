/* ============================================================
   Pi Authentication — Maghreb Hub
   ------------------------------------------------------------
   Nothing appears on the site and the Pi SDK is never loaded
   until BOTH constants below are filled in.

     1. BACKEND_URL      the Cloudflare Worker address, no trailing
                         slash, e.g. https://maghreb-hub-auth.moncompte.workers.dev
     2. PI_AUTH_ENABLED  true

   The Pi Browser is detected by user agent: the Pi SDK defines
   window.Pi in every browser, so window.Pi alone cannot be used
   for detection. Outside the Pi Browser the SDK is never loaded
   and the block shows one plain line.

   Verification has two modes, chosen by BACKEND_URL alone:
     - BACKEND_URL empty  -> the page calls https://api.minepi.com/v2/me
                             directly with the token (no server needed).
     - BACKEND_URL set    -> the page POSTs the token to the Cloudflare
                             Worker maghreb-hub-auth, which calls /v2/me.
   Setting BACKEND_URL later is a drop-in upgrade, no other change.

   The site keeps the returned uid and username in localStorage,
   display only; the access token is never stored.
   ============================================================ */

const BACKEND_URL = "";        /* <-- one line to change when the Worker is live */
const PI_AUTH_ENABLED = true;  /* enabled: Mainnet app verified on espadon3.github.io */

const PI_SDK_URL = "https://sdk.minepi.com/pi-sdk.js";
const PI_ME_URL = "https://api.minepi.com/v2/me";
const PI_UID_KEY = "maghreb-pi-uid";
const PI_NAME_KEY = "maghreb-pi-name";

(function () {
  if (!PI_AUTH_ENABLED) return;

  function langNow() {
    if (typeof currentLang === "string") return currentLang;
    return document.documentElement.lang || "fr";
  }
  function dict() {
    if (typeof translations !== "object" || !translations) return {};
    return translations[langNow()] || translations.fr || {};
  }
  function say(key, fallback) {
    const d = dict();
    return d[key] || fallback;
  }
  function relabel() {
    if (typeof setLanguage === "function") setLanguage(langNow());
  }
  function storedUid() {
    try { return localStorage.getItem(PI_UID_KEY) || ""; } catch (e) { return ""; }
  }
  function storedName() {
    try { return localStorage.getItem(PI_NAME_KEY) || ""; } catch (e) { return ""; }
  }
  function storeUid(uid, username) {
    try {
      localStorage.setItem(PI_UID_KEY, uid);
      if (username) localStorage.setItem(PI_NAME_KEY, username);
    } catch (e) {}
  }
  function inPiBrowser() {
    return /PiBrowser/i.test(navigator.userAgent || "");
  }

  function buildBlock() {
    const section = document.createElement("section");
    section.className = "pi-auth";
    section.setAttribute("aria-live", "polite");
    section.innerHTML =
      '<div class="container pi-auth-inner">' +
        '<p class="pi-auth-title" data-i18n="piTitle">Espace personnel</p>' +
        '<button type="button" class="btn btn-gold pi-auth-btn" data-i18n="piLogin">Se connecter avec Pi</button>' +
        '<p class="pi-auth-who" hidden></p>' +
        '<p class="pi-auth-note" data-i18n="piHint"></p>' +
        '<p class="pi-auth-error" data-i18n="piError" hidden></p>' +
      "</div>";
    const footer = document.querySelector("footer.footer");
    if (footer && footer.parentNode) footer.parentNode.insertBefore(section, footer);
    else document.body.appendChild(section);
    return section;
  }

  function showSignedIn(section, username) {
    const who = section.querySelector(".pi-auth-who");
    const btn = section.querySelector(".pi-auth-btn");
    const note = section.querySelector(".pi-auth-note");
    if (btn) btn.hidden = true;
    if (note) note.hidden = true;
    if (who) {
      who.hidden = false;
      who.textContent = say("piConnected", "Vous êtes connecté.") + (username ? " · " + username : "");
    }
  }

  function showBrowserOnly(section) {
    const btn = section.querySelector(".pi-auth-btn");
    const note = section.querySelector(".pi-auth-note");
    const err = section.querySelector(".pi-auth-error");
    if (btn) btn.hidden = true;
    if (err) err.hidden = true;
    if (note) {
      note.hidden = false;
      note.setAttribute("data-i18n", "piBrowserOnly");
      note.textContent = say("piBrowserOnly", "Ouvrez ce site dans le navigateur Pi pour vous connecter.");
    }
  }

  function loadSdk() {
    return new Promise(function (resolve, reject) {
      if (window.Pi) { resolve(window.Pi); return; }
      const s = document.createElement("script");
      s.src = PI_SDK_URL;
      s.async = true;
      s.onload = function () { window.Pi ? resolve(window.Pi) : reject(new Error("Pi SDK absent")); };
      s.onerror = function () { reject(new Error("Pi SDK failed to load")); };
      document.head.appendChild(s);
    });
  }

  function onIncompletePaymentFound(payment) {
    /* No payments on this site; the SDK requires this callback. */
    if (window.console) console.info("Pi incomplete payment", payment);
  }

  function verifyWithBackend(accessToken) {
    return fetch(BACKEND_URL + "/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken: accessToken })
    }).then(function (res) {
      if (!res.ok) throw new Error("verify " + res.status);
      return res.json();
    });
  }

  function verifyDirect(accessToken) {
    return fetch(PI_ME_URL, {
      method: "GET",
      headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" }
    }).then(function (res) {
      if (!res.ok) throw new Error("me " + res.status);
      return res.json();
    });
  }

  function verifyToken(accessToken) {
    return BACKEND_URL ? verifyWithBackend(accessToken) : verifyDirect(accessToken);
  }

  function start() {
    const section = buildBlock();
    relabel();
    section.hidden = false;

    const uid = storedUid();
    if (uid) { showSignedIn(section, storedName()); return; }

    if (!inPiBrowser()) { showBrowserOnly(section); relabel(); return; }

    loadSdk().then(function (Pi) {
      return Pi.init({ version: "2.0", sandbox: false }).then(function () {
        const btn = section.querySelector(".pi-auth-btn");
        const err = section.querySelector(".pi-auth-error");
        btn.hidden = false;
        btn.addEventListener("click", function () {
          btn.disabled = true;
          if (err) err.hidden = true;
          Pi.authenticate(["username", "payments"], onIncompletePaymentFound).then(function (auth) {
            const token = auth && auth.accessToken;
            if (!token) throw new Error("no access token");
            return verifyToken(token);
          }).then(function (me) {
            if (!me || !me.uid) throw new Error("no uid");
            storeUid(me.uid, me.username || "");
            showSignedIn(section, me.username || "");
            relabel();
          }).catch(function () {
            btn.disabled = false;
            if (err) err.hidden = false;
            relabel();
          });
        });
      });
    }).catch(function () {
      showBrowserOnly(section);
      relabel();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
