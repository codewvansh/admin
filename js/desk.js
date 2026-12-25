/* ==========================================================================
   desk.js - signing in and saving, for the admin page.

   The page loads the public site's own data/tournament.js, js/core.js and
   js/live.js first (from SITE below, the public site's own address,
   pramukhcup.ca), so it has the site's schedule, keys and live data: the
   site's Cup.live keeps listening to the database, here as on the site.
   This file replaces Cup.live with the calls the admin page uses, and adds:

   - Signing in: the PIN is the password of the admin login in the Firebase
     project (Authentication > Users: ADMIN_EMAIL below). Google checks it;
     it is not written anywhere in this code. The sign-in lasts while this
     tab is open (sessionStorage), and "Lock" ends it.
   - Setting the PIN, the first time: setPin() makes that login with the
     PIN chosen on the page. Once the login exists, Google refuses to make
     it again (EMAIL_EXISTS), so nobody can replace the PIN this way.
   - Saving: each change is written to the live/state document through
     Firestore's REST API with the sign-in's token. The database's rules
     (Firebase console > Firestore > Rules) accept writes from ADMIN_EMAIL
     only, so nobody else can save, whatever they do with this page.
   - "What visitors see": the public site in a frame, listening to the
     database like every visitor's copy, so a save shows there within a
     second or two.
   One save at a time: each waits for the one before it, so "Now" (which
   ends one match and starts the next) lands in order.
   ========================================================================== */
(function () {
  "use strict";

  var Cup = window.Cup;
  if (!Cup || !Cup.data) return;
  var core = Cup.live; // the site's js/live.js
  if (!core || typeof core.keys !== "function") return;

  var SITE = "https://pramukhcup.ca/"; // the public site (same as in index.html)
  var PAGE = "schedule"; // the site page "What visitors see" opens on
  var ADMIN_EMAIL = "pramukh-cup-admin@example.com";
  var SESSION_KEY = "cup-admin-session";
  var STATUSES = core.STATUSES;
  var LIMITS = core.LIMITS;
  var CAP_FIELDS = core.CAP_FIELDS;

  var config = core.config();
  var keys = core.keys();
  var session = null; // { id, refresh, until }
  var memory = null; // the session, when sessionStorage is not available
  var element = null;
  var frame = null;
  var watchers = [];
  var chain = Promise.resolve();

  /* The schedule's states, as the site's js/schedule.js reads them. */
  if (!Cup.fixtures) {
    Cup.fixtures = {
      status: function (match) {
        var value = String((match && match.status) || "").trim().toLowerCase();
        if (/^(past|completed?|finished|result|done)/.test(value)) return "past";
        if (/^live/.test(value)) return "live";
        return "upcoming";
      },
    };
  }

  function isObject(value) { return !!value && typeof value === "object" && !Array.isArray(value); }

  function failure(message, code) {
    var error = new Error(message);
    error.code = code || "";
    return error;
  }

  /* ------------------------------ the sign-in ------------------------------ */

  function readSession() {
    if (session) return session;
    var value = null;
    try { value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch (e) { value = memory; }
    session = value && value.refresh ? value : null;
    return session;
  }

  function keep(value) {
    session = value;
    memory = value;
    try {
      if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch (e) { /* kept in memory */ }
  }

  function post(url, body, form) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" },
      body: form ? body : JSON.stringify(body),
    }).then(function (response) {
      return response.json().then(null, function () { return {}; }).then(function (data) {
        if (response.ok) return data;
        var message = String((data && data.error && (data.error.message || data.error)) || response.status);
        throw failure(message, "auth");
      });
    }, function () {
      throw failure("No connection. Check the internet and try again.", "offline");
    });
  }

  /* Resolves once signed in; rejects with code "wrong", "wait", "offline" or "setup". */
  function signIn(pin) {
    if (!config) return Promise.reject(failure("This page isn\u2019t connected to the database yet.", "setup"));
    return post("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(config.apiKey), {
      email: ADMIN_EMAIL,
      password: String(pin || ""),
      returnSecureToken: true,
    }).then(start, function (error) {
      if (error.code === "offline") throw error;
      var m = error.message;
      if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|MISSING_PASSWORD|WEAK_PASSWORD/.test(m)) throw failure("That PIN isn\u2019t right.", "wrong");
      throw common(m, "sign-in");
    });
  }

  /* Resolves once the login is made and signed in; rejects with code
     "exists" (a PIN is set already), "wait", "offline" or "setup". */
  function setPin(pin) {
    if (!config) return Promise.reject(failure("This page isn\u2019t connected to the database yet.", "setup"));
    return post("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + encodeURIComponent(config.apiKey), {
      email: ADMIN_EMAIL,
      password: String(pin || ""),
      returnSecureToken: true,
    }).then(start, function (error) {
      if (error.code === "offline") throw error;
      var m = error.message;
      if (/EMAIL_EXISTS/.test(m)) throw failure("A PIN is set already. Enter it to unlock.", "exists");
      if (/WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET/.test(m)) throw failure("The Firebase project asks for more than 6 digits. In the Firebase console, Authentication > Settings > Password policy, take the extra rules off.", "setup");
      throw common(m, "PIN");
    });
  }

  function start(data) {
    keep({ id: data.idToken, refresh: data.refreshToken, until: Date.now() + Number(data.expiresIn || 3600) * 1000 });
    tell();
  }

  /* Google's answers that mean the same for signing in and setting the PIN. */
  function common(m, what) {
    if (/TOO_MANY_ATTEMPTS/.test(m)) return failure("Too many tries. Wait a few minutes, then try again.", "wait");
    if (/OPERATION_NOT_ALLOWED|ADMIN_ONLY_OPERATION|CONFIGURATION_NOT_FOUND/.test(m)) {
      return failure("PIN sign-in isn\u2019t switched on yet. In the Firebase console: Authentication > Sign-in method > Email/Password.", "setup");
    }
    if (/API_KEY|API key/i.test(m)) return failure("The database doesn\u2019t know this page\u2019s key. Check FIREBASE in the site\u2019s js/live.js.", "setup");
    return failure("The database turned the " + what + " down (" + m.split(" ")[0].slice(0, 60) + "). Check Authentication in the Firebase console.", "setup");
  }

  function signOut() {
    keep(null);
    tell();
  }

  function token() {
    var s = readSession();
    if (!s) return Promise.reject(failure("Lock the page and enter the PIN again.", "signed-out"));
    if (s.id && s.until - 5 * 60 * 1000 > Date.now()) return Promise.resolve(s.id);
    return post("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(config.apiKey),
      "grant_type=refresh_token&refresh_token=" + encodeURIComponent(s.refresh), true
    ).then(function (data) {
      keep({ id: data.id_token, refresh: data.refresh_token || s.refresh, until: Date.now() + Number(data.expires_in || 3600) * 1000 });
      return session.id;
    }, function (error) {
      if (error.code === "offline") throw error;
      signOut();
      throw failure("The sign-in has ended. Enter the PIN again.", "signed-out");
    });
  }

  /* ------------------------------ saving ------------------------------ */

  /* A value as Firestore's REST API writes it. */
  function encode(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number") {
      if (!isFinite(value)) return { nullValue: null };
      return Math.floor(value) === value && Math.abs(value) < 9e15 ? { integerValue: String(value) } : { doubleValue: value };
    }
    if (typeof value === "string") return { stringValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
    var fields = {};
    Object.keys(value).forEach(function (name) {
      if (value[name] !== undefined) fields[name] = encode(value[name]);
    });
    return { mapValue: { fields: fields } };
  }

  /* Field path for part.name: names with a "-" need back quotes. */
  function path(part, name) {
    return part + ".`" + String(name).replace(/[`\\]/g, "\\$&") + "`";
  }

  function documentUrl(masks) {
    return "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(config.projectId) +
      "/databases/(default)/documents/" + config.doc + "?" +
      masks.map(function (m) { return "updateMask.fieldPaths=" + encodeURIComponent(m); }).join("&");
  }

  function sendOnce(part, name, value) {
    var at = Date.now();
    var fields = { at: encode(at) };
    if (value != null) {
      var inner = {};
      inner[name] = encode(value);
      fields[part] = { mapValue: { fields: inner } };
    }
    // A field in the mask but not in the body is removed: that is a reset.
    var url = documentUrl([path(part, name), "at"]);
    return token().then(function (id) {
      return fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + id },
        body: JSON.stringify({ fields: fields }),
      }).then(function (response) {
        if (response.ok) return;
        return response.json().then(null, function () { return {}; }).then(function (data) {
          var status = String((data && data.error && data.error.status) || response.status);
          if (response.status === 401) { session && (session.until = 0); throw failure("expired", "expired"); }
          if (response.status === 403 || status === "PERMISSION_DENIED") {
            throw failure("The database didn\u2019t accept the save. Check the rules in the Firebase console (README.md).", "denied");
          }
          if (response.status === 429 || response.status >= 500) throw failure("busy", "busy");
          throw failure("Couldn\u2019t save (" + status + "). Try again.", "bad");
        });
      }, function () {
        throw failure("No connection. Check the internet and try again.", "offline");
      });
    });
  }

  function send(part, name, value) {
    var job = chain.then(function () {
      if (!config) throw failure("This page isn\u2019t connected to the database yet.", "setup");
      return sendOnce(part, name, value).then(null, function (error) {
        if (error.code !== "expired" && error.code !== "busy") throw error;
        return new Promise(function (resolve) { setTimeout(resolve, 600 + Math.random() * 900); })
          .then(function () { return sendOnce(part, name, value); })
          .then(null, function (again) {
            if (again.code === "expired" || again.code === "busy") throw failure("Couldn\u2019t save just now. Try again in a moment.", "busy");
            throw again;
          });
      });
    });
    chain = job.then(null, function () {});
    return job.then(function () {
      core.put(part, name, value); // shown at once; the database's own update follows
    });
  }

  /* Everything a match card holds, as a whole (as the site's live.js reads it). */
  function matchBody(index, fields) {
    var entry = core.base().schedule[index];
    fields = isObject(fields) ? fields : {};
    var body = { at: Date.now() };
    if (STATUSES.indexOf(fields.status) !== -1) body.status = fields.status;
    if (entry.type !== "event") {
      Object.keys(LIMITS).forEach(function (field) {
        if (fields[field] != null) body[field] = String(fields[field]).trim().slice(0, LIMITS[field]);
      });
      ["team1", "team2"].forEach(function (field) {
        if (fields[field] != null && !Cup.findTeam(entry[field])) body[field] = String(fields[field]).slice(0, 80);
      });
    }
    return body;
  }

  /* ------------------------------ what visitors see ------------------------------ */

  function showSite() {
    if (!element || frame) return;
    element.innerHTML = "";
    frame = document.createElement("iframe");
    frame.src = SITE + "#" + PAGE;
    frame.title = "Pramukh Cup 2026, as visitors see it";
    frame.setAttribute("loading", "lazy");
    element.appendChild(frame);
  }

  function hideSite() {
    if (!frame) return;
    frame.remove();
    frame = null;
  }

  /* ------------------------------ the calls the page uses ------------------------------ */

  function info() {
    var live = core.info();
    var out = { state: live.state, canSave: readSession() ? true : null, reason: "" };
    if (!config) out.reason = "Live updates aren\u2019t set up yet: the site has no Firebase project (README.md).";
    else if (live.state === "error" && live.error === "permission-denied") out.reason = "The database won\u2019t share the scores. Check the rules in the Firebase console (README.md).";
    else if (live.state === "error" && live.error === "sdk") out.reason = "The live connection didn\u2019t load. Reload the page.";
    return out;
  }

  function tell() {
    var now = info();
    watchers.slice().forEach(function (fn) {
      try { fn(now); } catch (error) { if (window.console) console.error(error); }
    });
  }

  core.watch(tell);

  function savedDoc(index) {
    var doc = core.saved().matches[keys[index]];
    return isObject(doc) ? doc : null;
  }

  Cup.live = {
    STATUSES: STATUSES,
    info: info,
    ready: function () { return !!config && core.info().state === "on" && !!readSession(); },
    key: function (index) { return keys[index]; },
    base: function (index) { return core.base().schedule[index]; },
    saved: savedDoc,
    savedHeroes: function (kind) {
      var doc = core.saved().heroes[kind];
      if (!isObject(doc) || !Array.isArray(doc.rows)) return null;
      return (Cup.data.caps && Cup.data.caps[kind]) || doc.rows;
    },
    baseCaps: function (kind) { return (core.base().caps && core.base().caps[kind]) || []; },

    saveMatch: function (index, fields) {
      if (!keys[index]) return Promise.reject(new Error("That match is not in the site\u2019s schedule."));
      return send("matches", keys[index], matchBody(index, fields));
    },
    resetMatch: function (index) {
      if (!keys[index]) return Promise.reject(new Error("That match is not in the site\u2019s schedule."));
      return send("matches", keys[index], null);
    },
    saveHeroes: function (kind, rows) {
      if (!CAP_FIELDS[kind]) return Promise.reject(new Error("Unknown cap."));
      return send("heroes", kind, { rows: (Array.isArray(rows) ? rows : []).slice(0, 10), at: Date.now() });
    },
    resetHeroes: function (kind) {
      if (!CAP_FIELDS[kind]) return Promise.reject(new Error("Unknown cap."));
      return send("heroes", kind, null);
    },

    /* fn(info) runs whenever the connection, the sign-in or the saved data changes. Returns a stop function. */
    watch: function (fn) {
      watchers.push(fn);
      return function () {
        var at = watchers.indexOf(fn);
        if (at !== -1) watchers.splice(at, 1);
      };
    },

    signedIn: function () { return !!readSession(); },
    signIn: signIn,
    setPin: setPin,
    signOut: signOut,

    /* Where to show the site (js/main.js). */
    attach: function (el) {
      element = el;
      if (readSession()) showSite();
    },

    /* The page calls this as it draws: open shows the site beside it. */
    unlock: function (open) {
      document.documentElement.classList.toggle("is-unlocked", !!open);
      if (open) showSite();
      else hideSite();
    },
  };
})();
