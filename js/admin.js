/* ==========================================================================
   admin.js - the admin page, for the organisers on match day (owner's
   request, Dec 2026). It has its own address, apart from the public site,
   so visitors never see a link to it.

   A 6-digit PIN opens it. The PIN is the password of the admin login in
   the organisers' Firebase project, so Google checks it (js/desk.js); it is
   not in this code. The first time, "Set the PIN" makes that login with
   the digits chosen here; after that the PIN can only be replaced from the
   Firebase console (README.md).

   Saving goes through js/desk.js, straight to the database the public site
   listens to (Cup.live has the same calls it had on the site).

   What it does:
   - "Now": the match being played and the next one, with one button that
     ends the live match (Past) and starts the next (Live). Undo for a few
     seconds after.
   - Every schedule entry as a card, in order: tap it to open. Status
     buttons (Upcoming / Live / Past) save at once; scores, result, the
     CricHeroes link (and for the final, its two teams) save with "Save".
     "Reset" removes what was saved, so data/tournament.js shows again.
   - Heroes: the Orange Cap and Purple Cap leaders, picked from the squads.
   Everything saved shows for every visitor within seconds. Only what
   differs from data/tournament.js is saved.
   ========================================================================== */
(function () {
  "use strict";

  var Cup = window.Cup;
  if (!Cup || !Cup.data) return;
  var esc = Cup.esc;

  var FIELDS = ["score1", "score2", "result", "cricheroes", "team1", "team2"];

  var tries = 0;
  var waitUntil = 0;
  var expanded = null; // { index: true } - which cards are open, kept between visits
  var filter = "all";
  var view = null; // the mounted page

  var ICON = {
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.2"></rect><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2"></path></svg>',
    chev: '<svg class="acard__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9.5 6 6 6-6"></path></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"></path></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>',
    pencil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16v4Z"></path><path d="m13.5 6.5 4 4"></path></svg>',
    image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><circle cx="9" cy="10" r="1.6"></circle><path d="m20.5 16-4.5-4.5L7 19.5"></path></svg>',
  };

  /* ------------------------------ the PIN ------------------------------ */

  /* Signed in to the database (js/desk.js) for as long as this tab is open. */
  function isUnlocked() {
    return Cup.live.signedIn();
  }

  /* "Set the PIN" shows until this phone has seen a PIN work (or heard
     that one is set). While setting it: { first: "" } then the digits. */
  var KNOWN_KEY = "cup-admin-pin-set";
  var choosing = null;

  function pinKnown() {
    try { return localStorage.getItem(KNOWN_KEY) === "1"; } catch (e) { return false; }
  }

  function markKnown() {
    try { localStorage.setItem(KNOWN_KEY, "1"); } catch (e) { /* the link just stays */ }
  }

  var GATE_COPY = {
    unlock: { title: "Organisers only", text: "Enter the 6-digit PIN to update matches as the day goes on.", go: "Unlock" },
    choose: { title: "Set the PIN", text: "Choose 6 digits for this page. Anyone with them can update the matches, so share them with the organisers only.", go: "Next" },
    again: { title: "Set the PIN", text: "Enter the same 6 digits again.", go: "Set the PIN" },
  };

  function gate(root, note) {
    var step = !choosing ? "unlock" : choosing.first ? "again" : "choose";
    var copy = GATE_COPY[step];
    var other = step !== "unlock" ? "Back to Unlock" : pinKnown() ? "" : "First time here? Set the PIN";
    root.innerHTML =
      '<div class="page-head"><h1>Admin</h1></div>' +
      '<section class="admin-gate" aria-labelledby="gate-title">' +
        '<span class="admin-gate__lock">' + ICON.lock + "</span>" +
        '<h2 class="admin-gate__title" id="gate-title">' + copy.title + "</h2>" +
        '<p class="admin-gate__text" id="gate-text">' + copy.text + "</p>" +
        '<form class="pin" id="pin-form" novalidate>' +
          '<label class="visually-hidden" for="pin-input">' + (step === "unlock" ? "PIN" : "New PIN") + "</label>" +
          '<div class="pin__box">' +
            '<span class="pin__cells" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></span>' +
            '<input class="pin__input" id="pin-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="gate-text">' +
          "</div>" +
          '<p class="pin__error" id="pin-error" role="alert"></p>' +
          '<button type="submit" class="button button--primary pin__go">' + copy.go + "</button>" +
        "</form>" +
        (other ? '<button type="button" class="admin-gate__switch" id="pin-switch">' + other + "</button>" : "") +
      "</section>";

    var form = root.querySelector("#pin-form");
    var input = root.querySelector("#pin-input");
    var cells = Array.prototype.slice.call(root.querySelectorAll(".pin__cells > span"));
    var error = root.querySelector("#pin-error");
    var box = root.querySelector(".pin__box");
    var busy = false;
    var timer = 0;
    error.textContent = note || "";

    function paint() {
      var n = input.value.length;
      cells.forEach(function (cell, i) {
        cell.classList.toggle("is-filled", i < n);
        cell.classList.toggle("is-here", i === Math.min(n, 5) && document.activeElement === input);
      });
    }

    function waiting() {
      if (step !== "unlock") return false;
      var left = Math.ceil((waitUntil - Date.now()) / 1000);
      if (left <= 0) {
        input.disabled = false;
        if (/^Too many tries\. Try again in/.test(error.textContent)) error.textContent = "";
        clearInterval(timer);
        return false;
      }
      input.disabled = true;
      error.textContent = "Too many tries. Try again in " + left + " s.";
      return true;
    }

    function shake() {
      input.value = "";
      paint();
      box.classList.remove("is-wrong");
      void box.offsetWidth; // restart the shake
      box.classList.add("is-wrong");
    }

    function check() {
      if (busy || waiting()) return;
      var pin = input.value;
      if (pin.length < 6) {
        error.textContent = "The PIN has 6 digits.";
        return;
      }
      if (step === "choose") {
        choosing.first = pin;
        gate(root);
        return;
      }
      if (step === "again" && pin !== choosing.first) {
        choosing.first = "";
        gate(root, "Those didn\u2019t match. Choose the 6 digits again.");
        return;
      }
      busy = true;
      form.classList.add("is-busy");
      (step === "again" ? Cup.live.setPin(pin) : Cup.live.signIn(pin)).then(function () {
        busy = false;
        form.classList.remove("is-busy");
        tries = 0;
        choosing = null;
        markKnown();
        box.classList.add("is-ok");
        setTimeout(function () { if (root.contains(form)) Cup.pages.admin.render(root); }, 260);
      }, function (problem) {
        busy = false;
        form.classList.remove("is-busy");
        if (problem.code === "exists") {
          // A PIN was set before (on another phone, or by someone else):
          // back to Unlock, and no more "Set the PIN" here.
          choosing = null;
          markKnown();
          gate(root, problem.message);
          return;
        }
        if (problem.code !== "wrong") {
          // Not a wrong PIN: no connection, Google asking for a wait, or the
          // database not set up. Keep the digits so a retry is one tap.
          error.textContent = problem.message;
          return;
        }
        tries++;
        shake();
        if (tries >= 5) {
          tries = 0;
          waitUntil = Date.now() + 30000;
          waiting();
          timer = setInterval(function () { if (!root.contains(form) || !waiting()) clearInterval(timer); }, 1000);
        } else {
          error.textContent = "That PIN isn\u2019t right." + (tries >= 3 ? " " + (5 - tries) + " more " + (5 - tries === 1 ? "try" : "tries") + " before a short wait." : "");
        }
      });
    }

    input.addEventListener("input", function () {
      input.value = input.value.replace(/\D/g, "").slice(0, 6);
      if (error.textContent && !waiting()) error.textContent = "";
      paint();
      if (input.value.length === 6) check();
    });
    input.addEventListener("focus", paint);
    input.addEventListener("blur", paint);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      check();
    });
    var toggle = root.querySelector("#pin-switch");
    if (toggle) {
      toggle.addEventListener("click", function () {
        choosing = choosing ? null : { first: "" };
        gate(root);
        root.querySelector("#pin-input").focus();
      });
    }
    if (waiting()) timer = setInterval(function () { if (!root.contains(form) || !waiting()) clearInterval(timer); }, 1000);
    paint();
    // Between the two steps of setting the PIN the keyboard stays up.
    if (step === "again" || (window.matchMedia && matchMedia("(min-width: 768px)").matches)) input.focus();
  }

  /* ------------------------------ helpers ------------------------------ */

  function has(value) {
    return value != null && String(value).trim() !== "";
  }

  function schedule() {
    return Cup.data.schedule || [];
  }

  function stateOf(entry) {
    return Cup.fixtures ? Cup.fixtures.status(entry) : "upcoming";
  }

  function isEvent(entry) {
    return !!entry && entry.type === "event";
  }

  function isOpenTeams(index) {
    var base = Cup.live.base(index) || {};
    return !isEvent(base) && (!Cup.findTeam(base.team1) || !Cup.findTeam(base.team2));
  }

  function label(entry) {
    if (isEvent(entry)) return entry.title || "Event";
    return entry.series || "Match";
  }

  function needsResult(entry) {
    return !isEvent(entry) && stateOf(entry) === "past" && !has(entry.result);
  }

  var WORD = { upcoming: "Upcoming", live: "Live", past: "Past" };

  /* What differs from data/tournament.js, given the values wanted now. */
  function diff(index, wanted) {
    var base = Cup.live.base(index) || {};
    var body = {};
    var baseStatus = WORD[stateOf(base)];
    if (wanted.status && wanted.status !== baseStatus) body.status = wanted.status;
    if (!isEvent(base)) {
      FIELDS.forEach(function (f) {
        if ((f === "team1" || f === "team2") && !isOpenTeams(index)) return;
        var value = wanted[f] == null ? "" : String(wanted[f]).trim();
        if (value !== String(base[f] == null ? "" : base[f]).trim()) body[f] = value;
      });
    }
    return body;
  }

  /* Save "wanted" for one entry: only the differences, or nothing at all. */
  function store(index, wanted) {
    var body = diff(index, wanted);
    if (!Object.keys(body).length) {
      return Cup.live.saved(index) ? Cup.live.resetMatch(index) : Promise.resolve();
    }
    return Cup.live.saveMatch(index, body);
  }

  function current(index) {
    var entry = schedule()[index] || {};
    var out = { status: WORD[stateOf(entry)] };
    FIELDS.forEach(function (f) { out[f] = entry[f] == null ? "" : entry[f]; });
    return out;
  }

  /* ------------------------------ scores and overs ------------------------------
     Each side's score has its own Overs box (owner's request, Dec 2026: a
     chase won early was counted as the full overs, so the net run rate was
     off). They're saved together as the site reads them, "63/1 (6.2)",
     which the Standings page already uses for the run rate. */

  function quotaOvers() {
    var n = Number((Cup.data.tournament || {}).oversPerSide);
    return isFinite(n) && n > 0 ? n : 10;
  }

  function scoreField(n, team, id) {
    return (
      '<div class="afield ascore">' +
        '<span class="afield__label" data-name="' + n + '" id="' + id + "-t" + n + '">' + esc(team) + "</span>" +
        '<input type="hidden" data-f="score' + n + '">' +
        '<div class="ascore__row">' +
          '<input data-s="runs' + n + '" type="text" inputmode="text" autocomplete="off" placeholder="Runs/wkts" maxlength="30" aria-labelledby="' + id + "-t" + n + '" aria-describedby="' + id + "-r" + n + '">' +
          '<span class="visually-hidden" id="' + id + "-r" + n + '">runs and wickets</span>' +
          '<input data-s="overs' + n + '" type="text" inputmode="decimal" autocomplete="off" placeholder="' + quotaOvers() + '" maxlength="4" aria-label="Overs">' +
          '<span class="ascore__ov" aria-hidden="true">ov</span>' +
        "</div>" +
      "</div>"
    );
  }

  /* "101 all out (9.4)" -> { runs: "101 all out", overs: "9.4" } */
  function splitScore(text) {
    var s = String(text == null ? "" : text);
    var m = s.match(/\(\s*(\d+(?:\.\d)?)\s*(?:ov|overs?)?\s*\)/i);
    return { runs: (m ? s.replace(m[0], "") : s).replace(/\s+/g, " ").trim(), overs: m ? m[1] : "" };
  }

  function joinScore(runs, overs) {
    runs = String(runs || "").trim();
    overs = String(overs || "").trim();
    return runs ? runs + (overs ? " (" + overs + ")" : "") : "";
  }

  /* What's wrong with an overs box, or "". */
  function oversProblem(text) {
    var v = String(text || "").trim();
    if (!v) return "";
    if (!/^\d{1,2}(\.[0-5])?$/.test(v)) return "Write overs like 6.2: the part after the point is balls, 0 to 5.";
    var parts = v.split(".");
    if (Number(parts[0]) * 6 + Number(parts[1] || 0) > quotaOvers() * 6) return "Overs can\u2019t be more than " + quotaOvers() + ".";
    return "";
  }

  /* The link out of whatever was pasted (owner's request, Dec 2026): the
     CricHeroes app's Share gives a message such as "View Full Scorecard:
     https://chshare.link/scorecard/lMG0P0", and only the address is kept.
     With more than one, the last: pasted after an old link, it's the new. */
  function cleanLink(text) {
    var raw = String(text == null ? "" : text).trim();
    var all = raw.match(/https?:\/\/[^\s<>"']+/gi);
    if (!all) return raw;
    return all[all.length - 1].replace(/[).,;:!?\]]+$/, "").replace(/^http:\/\//i, "https://");
  }

  function canWrite() {
    var info = Cup.live.info();
    return Cup.live.ready() && info.canSave !== false;
  }

  /* ------------------------------ the page ------------------------------ */

  function syncText() {
    var info = Cup.live.info();
    if (info.reason) return { tone: "off", text: info.reason };
    if (info.state === "connecting" || info.state === "off") return { tone: "wait", text: "Connecting to the database\u2026" };
    if (info.state === "slow") return { tone: "wait", text: "Still connecting. Check the internet connection." };
    if (info.state === "error") return { tone: "off", text: "Connection lost. Reload the page to reconnect." };
    if (!Cup.live.ready()) return { tone: "off", text: "Signed out. Lock the page and enter the PIN again." };
    return { tone: "on", text: "Live: changes show for everyone within seconds." };
  }

  function teamOptions(selected, placeholder) {
    var teams = Cup.data.teams || [];
    var byGroup = {};
    teams.forEach(function (t) { (byGroup[t.group || ""] = byGroup[t.group || ""] || []).push(t); });
    return (
      '<option value="' + esc(placeholder) + '"' + (selected === placeholder ? " selected" : "") + ">" + esc(placeholder) + " (not known yet)</option>" +
      Object.keys(byGroup).sort().map(function (g) {
        return '<optgroup label="' + esc(g ? "Group " + g : "Teams") + '">' +
          byGroup[g].map(function (t) {
            return '<option value="' + esc(t.teamName) + '"' + (selected === t.teamName ? " selected" : "") + ">" + esc(t.teamName) + "</option>";
          }).join("") +
        "</optgroup>";
      }).join("")
    );
  }

  function summaryHTML(index) {
    var entry = schedule()[index];
    var state = stateOf(entry);
    var bits = [];
    if (!isEvent(entry)) {
      if (has(entry.score1) || has(entry.score2)) bits.push((entry.score1 || "\u2013") + "  v  " + (entry.score2 || "\u2013"));
      if (has(entry.result)) bits.push(entry.result);
    }
    var tag = isEvent(entry) ? "" : [entry.group ? "Group " + entry.group : "", /final/i.test(entry.series || "") ? "Final" : ""].filter(has).join(" \u00b7 ");
    return (
      '<span class="acard__when">' + esc(Cup.isTBA(entry.matchTime) ? "TBA" : entry.matchTime) + "</span>" +
      '<span class="acard__what">' +
        '<span class="acard__label">' + esc(label(entry)) + (tag && !/final/i.test(label(entry)) ? " \u00b7 " + esc(tag) : "") + "</span>" +
        (isEvent(entry)
          ? ""
          : '<span class="acard__teams">' + esc(entry.team1) + ' <span class="acard__v">v</span> ' + esc(entry.team2) + "</span>") +
        (bits.length ? '<span class="acard__line">' + esc(bits.join(" \u00b7 ")) + "</span>" : "") +
      "</span>" +
      '<span class="acard__flags">' +
        '<span class="apill apill--' + state + '">' + (state === "live" ? '<span class="live-dot" aria-hidden="true"></span>' : "") + WORD[state] + "</span>" +
        (needsResult(entry) ? '<span class="apill apill--todo">Add result</span>' : "") +
      "</span>" +
      ICON.chev
    );
  }

  function cardHTML(index) {
    var entry = schedule()[index];
    var base = Cup.live.base(index) || {};
    var event = isEvent(entry);
    var open = !!expanded[index];
    var id = "acard-" + index;

    var seg =
      '<div class="aseg" role="group" aria-label="Status">' +
        ["Upcoming", "Live", "Past"].map(function (s) {
          return '<button type="button" data-status="' + s + '" aria-pressed="false">' + s + "</button>";
        }).join("") +
      "</div>";

    var teams = "";
    if (!event && isOpenTeams(index)) {
      teams =
        '<div class="afields afields--teams">' +
          '<label class="afield"><span class="afield__label">Team 1</span><select data-f="team1">' + teamOptions(entry.team1, base.team1) + "</select></label>" +
          '<label class="afield"><span class="afield__label">Team 2</span><select data-f="team2">' + teamOptions(entry.team2, base.team2) + "</select></label>" +
          (base.group ? "" : '<button type="button" class="button button--small" data-leaders>Use the two group leaders</button>') +
        "</div>";
    }

    var fields = event ? "" :
      '<div class="afields">' +
        scoreField(1, entry.team1, id) +
        scoreField(2, entry.team2, id) +
        '<p class="afield__hint afields__wide">Runs/wickets, then overs (6.2 is 6 overs and 2 balls). Empty overs count as the full ' + quotaOvers() + ", and so does all out, as CricHeroes does.</p>" +
        '<label class="afield afields__wide"><span class="afield__label">Result</span>' +
          '<input data-f="result" type="text" autocomplete="off" placeholder="' + esc(entry.team1) + ' won by 12 runs" maxlength="140"></label>' +
        '<div class="aquick afields__wide" role="group" aria-label="Fill in the result">' +
          '<button type="button" class="chip" data-quick="1">' + esc(entry.team1) + " won</button>" +
          '<button type="button" class="chip" data-quick="2">' + esc(entry.team2) + " won</button>" +
          '<button type="button" class="chip" data-quick="tie">Tied</button>' +
          '<button type="button" class="chip" data-quick="nr">No result</button>' +
        "</div>" +
        '<div class="afield afields__wide"><label class="afield__label" for="' + id + '-ch">CricHeroes link</label>' +
          '<div class="alink">' +
            '<input id="' + id + '-ch" data-f="cricheroes" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the CricHeroes share link" maxlength="400">' +
            '<button type="button" class="button button--small alink__paste" data-paste>Paste</button>' +
          "</div>" +
          '<small class="afield__hint" data-hint></small></div>' +
      "</div>";

    return (
      '<li class="acard" id="' + id + '" data-i="' + index + '">' +
        '<button type="button" class="acard__top" aria-expanded="' + open + '" aria-controls="' + id + '-body">' + summaryHTML(index) + "</button>" +
        '<div class="acard__body" id="' + id + '-body"' + (open ? "" : " hidden") + ">" +
          seg + teams + fields +
          '<div class="acard__actions">' +
            (event ? "" : '<button type="button" class="button button--primary" data-save disabled>Save</button>') +
            '<span class="acard__msg" role="status"></span>' +
            '<button type="button" class="text-button" data-reset>Reset</button>' +
          "</div>" +
        "</div>" +
      "</li>"
    );
  }

  function nowHTML() {
    var list = schedule();
    var live = [];
    var next = -1;
    list.forEach(function (entry, i) {
      var s = stateOf(entry);
      if (s === "live") live.push(i);
      else if (s === "upcoming" && next === -1) next = i;
    });
    var liveNames = live.map(function (i) { return label(list[i]); });
    var title;
    var action;
    if (live.length && next !== -1) action = "End " + liveNames.join(" & ") + " \u00b7 Start " + label(list[next]);
    else if (live.length) action = "End " + liveNames.join(" & ");
    else if (next !== -1) action = "Start " + label(list[next]);

    function who(i) {
      var e = list[i];
      return isEvent(e) ? esc(label(e)) : esc(label(e)) + ': <span class="admin-now__teams">' + esc(e.team1) + " v " + esc(e.team2) + "</span>";
    }

    if (live.length) title = live.map(who).join("<br>");
    else if (next !== -1) title = "Nothing live yet";
    else title = "Every match is done";

    return (
      '<p class="admin-now__eyebrow">' + (live.length ? '<span class="live-dot" aria-hidden="true"></span>Live now' : "Now") + "</p>" +
      '<p class="admin-now__title">' + title + "</p>" +
      (next !== -1 ? '<p class="admin-now__next"><span>Up next</span> ' + who(next) + " \u00b7 " + esc(list[next].matchTime || "") + "</p>" : "") +
      (action
        ? '<button type="button" class="admin-now__go" data-advance>' + ICON.play + "<span>" + esc(action) + "</span></button>"
        : "") +
      (live.length ? '<p class="admin-now__tip">Add the score and result below when you have a minute.</p>' : "")
    );
  }

  /* ------------------------------ heroes editor ------------------------------ */

  var CAP = {
    orange: { title: "Orange Cap", sub: "Most runs", where: "Batting, Most runs", main: "runs", cols: [["runs", "Runs", "number"], ["balls", "Balls", "number"], ["matches", "Mat", "number"]] },
    purple: { title: "Purple Cap", sub: "Most wickets", where: "Bowling, Most wickets", main: "wickets", cols: [["wickets", "Wkts", "number"], ["overs", "Overs", "text"], ["runs", "Runs", "number"], ["matches", "Mat", "number"]] },
  };

  var playerOptionsCache = "";
  function playerOptions() {
    if (playerOptionsCache) return playerOptionsCache;
    // A name in more than one squad shows its team, so the right one is clear.
    var count = {};
    (Cup.data.teams || []).forEach(function (team) {
      Cup.players(team).forEach(function (p) { count[p.name] = (count[p.name] || 0) + 1; });
    });
    playerOptionsCache =
      '<option value="">Choose a player</option>' +
      (Cup.data.teams || []).map(function (team) {
        return '<optgroup label="' + esc(team.teamName) + '">' +
          Cup.players(team).map(function (p) {
            var label = count[p.name] > 1 ? p.name + " (" + team.teamName + ")" : p.name;
            return '<option value="' + esc(team.teamName + "|" + p.name) + '">' + esc(label) + "</option>";
          }).join("") +
        "</optgroup>";
      }).join("");
    return playerOptionsCache;
  }

  /* A player as the list shows them: name, team, and the numbers. The
     fields behind the pencil hold the real values; this reads from them. */
  function heroView(kind, row) {
    var bits = [];
    function n(v) { return v !== "" && v != null; }
    var big = row[CAP[kind].main];
    if (kind === "orange") {
      if (n(row.balls)) bits.push(row.balls + " balls");
    } else {
      if (n(row.overs)) bits.push(row.overs + " ov");
      if (n(row.runs)) bits.push(row.runs + " runs");
    }
    if (n(row.matches)) bits.push(row.matches + " mat");
    return (
      '<span class="hrow__who-text">' +
        (has(row.player)
          ? '<strong class="hrow__name">' + esc(row.player) + '</strong><span class="hrow__team">' + esc(row.team || "") + "</span>"
          : '<strong class="hrow__name hrow__name--none">Choose the player</strong><span class="hrow__team">' + esc(row.read ? "Read as \u201c" + row.read + "\u201d" : "Tap the pencil") + "</span>") +
      "</span>" +
      '<span class="hrow__stat"><span class="hrow__big">' + (n(big) ? esc(big) : "\u2013") + '</span><span class="hrow__unit">' + (kind === "orange" ? "runs" : "wkts") + "</span>" +
        (bits.length ? '<span class="hrow__more">' + esc(bits.join(" \u00b7 ")) + "</span>" : "") +
      "</span>"
    );
  }

  /* The values in a row's fields, as heroView takes them. */
  function heroFields(li, kind) {
    var who = li.querySelector('[data-h="who"]').value;
    var parts = who ? who.split("|") : ["", ""];
    var row = { team: parts[0], player: parts.slice(1).join("|"), read: li.getAttribute("data-read") || "" };
    CAP[kind].cols.forEach(function (c) { row[c[0]] = li.querySelector('[data-h="' + c[0] + '"]').value.trim(); });
    return row;
  }

  function heroRowHTML(kind, row, open) {
    row = row || {};
    var value = has(row.player) ? row.team + "|" + row.player : "";
    var known = !value || (Cup.findTeam(row.team) && Cup.players(Cup.findTeam(row.team)).some(function (p) { return p.name === row.player; }));
    var check = !has(row.player) && open;
    return (
      '<li class="hrow' + (open ? " is-open" : "") + (check ? " is-check" : "") + '"' + (row.read ? ' data-read="' + esc(row.read) + '"' : "") + ">" +
        '<div class="hrow__view">' +
          '<span class="hrow__rank" aria-hidden="true"></span>' +
          '<span class="hrow__show">' + heroView(kind, row) + "</span>" +
          '<button type="button" class="icon-button hrow__edit" data-edit aria-expanded="' + !!open + '" aria-label="Edit ' + esc(has(row.player) ? row.player : "this player") + '">' + ICON.pencil + "</button>" +
        "</div>" +
        '<div class="hrow__form"' + (open ? "" : " hidden") + ">" +
          '<label class="afield hrow__who"><span class="afield__label">Player</span>' +
            '<select data-h="who">' +
              (known ? "" : '<option value="' + esc(value) + '">' + esc(row.player + (row.team ? " (" + row.team + ")" : "")) + "</option>") +
              playerOptions().replace('value="' + esc(value) + '"', 'value="' + esc(value) + '" selected') +
            "</select></label>" +
          CAP[kind].cols.map(function (c) {
            return '<label class="afield hrow__num"><span class="afield__label">' + c[1] + "</span>" +
              '<input data-h="' + c[0] + '" type="text" inputmode="' + (c[2] === "number" ? "numeric" : "decimal") + '" autocomplete="off" maxlength="6" value="' + esc(row[c[0]] == null ? "" : row[c[0]]) + '"></label>';
          }).join("") +
          '<div class="hrow__bar">' +
            '<button type="button" class="text-button hrow__x" data-remove>' + ICON.x + "Remove</button>" +
            '<button type="button" class="button button--small hrow__done" data-done>Done</button>' +
          "</div>" +
        "</div>" +
      "</li>"
    );
  }

  function heroHTML(kind) {
    var cap = CAP[kind];
    var rows = (Cup.data.caps || {})[kind] || [];
    return (
      '<section class="aheroes aheroes--' + kind + '" data-kind="' + kind + '">' +
        '<div class="aheroes__head"><h3>' + cap.title + "</h3><span>" + cap.sub + "</span></div>" +
        '<p class="aheroes__note" role="status" hidden></p>' +
        '<ol class="hrows">' + rows.map(function (r) { return heroRowHTML(kind, r); }).join("") + "</ol>" +
        '<p class="aheroes__empty"' + (rows.length ? " hidden" : "") + ">No players yet. Read the screenshots above, or add a player.</p>" +
        '<button type="button" class="text-button aheroes__add" data-add>' + ICON.plus + "Add a player</button>" +
        '<div class="acard__actions">' +
          '<button type="button" class="button button--primary" data-hsave disabled>Save ' + cap.title + "</button>" +
          '<span class="acard__msg" role="status"></span>' +
          '<button type="button" class="text-button" data-hreset>Reset</button>' +
        "</div>" +
      "</section>"
    );
  }

  /* The big button at the top of Heroes: both caps from one go. */
  function shotHTML() {
    return (
      '<div class="ashot">' +
        '<button type="button" class="ashot__button" data-shot>' +
          '<span class="ashot__icon">' + ICON.image + "</span>" +
          '<span class="ashot__words"><strong>Read from screenshots</strong><span>Most runs and Most wickets, both at once</span></span>' +
        "</button>" +
        '<input type="file" accept="image/*" multiple hidden data-shot-file>' +
        '<p class="ashot__msg" role="status">In CricHeroes, open the tournament\u2019s Leaderboard. Screenshot Batting, Most runs, and Bowling, Most wickets, then choose both here.</p>' +
      "</div>"
    );
  }

  function readHeroes(section, kind) {
    var rows = [];
    var problem = "";
    var bad = null;
    function flag(text, li) {
      if (problem) return;
      problem = text;
      bad = li;
    }
    section.querySelectorAll(".hrow").forEach(function (li) {
      var who = li.querySelector('[data-h="who"]').value;
      if (!who) {
        var typed = Array.prototype.some.call(li.querySelectorAll("input"), function (f) { return f.value.trim() !== ""; });
        if (typed) flag("Choose the player for each row with numbers, or remove the row.", li);
        return;
      }
      var parts = who.split("|");
      var row = { team: parts[0], player: parts.slice(1).join("|") };
      CAP[kind].cols.forEach(function (c) {
        var raw = li.querySelector('[data-h="' + c[0] + '"]').value.trim();
        if (c[0] === "overs") {
          if (raw && !/^\d{1,2}(\.[0-5])?$/.test(raw)) flag("Write overs like 7.4 (the part after the point is balls, 0 to 5).", li);
          row.overs = raw;
        } else {
          if (raw && !/^\d{1,4}$/.test(raw)) flag("Use whole numbers for " + c[1].toLowerCase() + ".", li);
          row[c[0]] = raw === "" ? "" : Number(raw);
        }
      });
      if (row[CAP[kind].main] === "") flag("Each player needs their " + (kind === "orange" ? "runs" : "wickets") + ".", li);
      rows.push(row);
    });
    return { rows: rows, problem: problem, bad: bad };
  }

  /* ------------------------------ mounting ------------------------------ */

  /* Matches or Heroes (owner's request, Dec 2026: Heroes on its own tab, so
     there's no scrolling past the matches). The address keeps it: #heroes. */
  var tab = location.hash === "#heroes" ? "heroes" : "matches";

  function mount(root) {
    if (!expanded) {
      expanded = {};
      schedule().forEach(function (entry, i) {
        var s = stateOf(entry);
        if (s === "live" || needsResult(entry)) expanded[i] = true;
      });
    }

    var counts = { all: 0, live: 0, upcoming: 0, past: 0 };
    root.innerHTML =
      '<div class="page-head"><h1>Admin</h1></div>' +
      '<div class="admin-bar">' +
        '<p class="admin-sync" id="admin-sync"><span class="admin-sync__dot" aria-hidden="true"></span><span class="admin-sync__text"></span></p>' +
        '<button type="button" class="button button--small admin-lock" id="admin-lock">' + ICON.lock + "Lock</button>" +
      "</div>" +
      '<div class="atabs" role="tablist" aria-label="Admin">' +
        [["matches", "Matches"], ["heroes", "Heroes"]].map(function (t) {
          return '<button type="button" role="tab" class="atabs__tab" id="atab-' + t[0] + '" data-tab="' + t[0] + '" aria-controls="apanel-' + t[0] + '" aria-selected="' + (tab === t[0]) + '"' + (tab === t[0] ? "" : ' tabindex="-1"') + ">" + t[1] + "</button>";
        }).join("") +
      "</div>" +
      '<div class="apanel" id="apanel-matches" role="tabpanel" aria-labelledby="atab-matches"' + (tab === "matches" ? "" : " hidden") + ">" +
      '<section class="admin-now" id="admin-now" aria-label="Now"></section>' +
      '<div class="chips admin-filter" role="group" aria-label="Show">' +
        [["all", "All"], ["live", "Live"], ["upcoming", "Upcoming"], ["past", "Past"]].map(function (f) {
          return '<button type="button" class="chip" data-filter="' + f[0] + '" aria-pressed="' + (filter === f[0]) + '">' + f[1] + '<span class="admin-filter__n"></span></button>';
        }).join("") +
      "</div>" +
      '<ol class="admin-list" id="admin-list">' + schedule().map(function (e, i) { return cardHTML(i); }).join("") + "</ol>" +
      '<p class="panel empty admin-none" id="admin-none" hidden>Nothing here right now.</p>' +
      "</div>" +
      '<div class="apanel" id="apanel-heroes" role="tabpanel" aria-labelledby="atab-heroes"' + (tab === "heroes" ? "" : " hidden") + ">" +
      shotHTML() +
      '<div class="admin-heroes">' + heroHTML("orange") + heroHTML("purple") + "</div>" +
      "</div>" +
      '<details class="admin-help">' +
        "<summary>How saving works</summary>" +
        "<div>" +
          "<p>This page has its own address, and nothing on the public site links to it. Each change is saved to the database the site listens to.</p>" +
          "<p>Changes show for everyone viewing the site within a few seconds: \u201cWhat visitors see\u201d is the real site.</p>" +
          "<p>Only the admin login can save: the PIN is its password, and the database checks it.</p>" +
          "<p>Reset takes a match (or a cap) back to what data/tournament.js says.</p>" +
        "</div>" +
      "</details>" +
      '<p class="out-toast admin-toast" id="admin-toast" role="status" aria-live="polite">' +
        '<span class="admin-toast__text"></span>' +
        '<button type="button" class="admin-toast__undo" hidden>Undo</button>' +
      "</p>";

    var list = root.querySelector("#admin-list");
    var now = root.querySelector("#admin-now");
    var sync = root.querySelector("#admin-sync");
    var toast = root.querySelector("#admin-toast");
    var undoButton = toast.querySelector(".admin-toast__undo");
    var toastTimer = 0;
    var undoWork = null;
    var dirty = {}; // index -> true while a card has unsaved edits
    var heroDirty = {};

    function card(index) {
      return list.querySelector('.acard[data-i="' + index + '"]');
    }

    function say(text, undo) {
      toast.querySelector(".admin-toast__text").textContent = text;
      undoWork = undo || null;
      undoButton.hidden = !undo;
      toast.classList.add("is-on");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toast.classList.remove("is-on");
        undoWork = null;
      }, undo ? 7000 : 3200);
    }

    undoButton.addEventListener("click", function () {
      var work = undoWork;
      undoWork = null;
      toast.classList.remove("is-on");
      if (work) work();
    });

    function message(el, text, bad) {
      var box = el.querySelector(".acard__msg");
      if (!box) return;
      box.textContent = text;
      box.classList.toggle("is-bad", !!bad);
      if (!bad && text) {
        clearTimeout(box._t);
        box._t = setTimeout(function () { box.textContent = ""; }, 2400);
      }
    }

    /* Fill one card from the data, leaving alone anything being edited. */
    function sync1(index) {
      var el = card(index);
      if (!el) return;
      var entry = schedule()[index];
      var state = stateOf(entry);
      el.className = "acard acard--" + state + (isEvent(entry) ? " acard--event" : "") + (needsResult(entry) ? " needs-result" : "") + (expanded[index] ? " is-open" : "");
      var top = el.querySelector(".acard__top");
      top.innerHTML = summaryHTML(index);
      top.setAttribute("aria-expanded", String(!!expanded[index]));
      el.querySelector(".acard__body").hidden = !expanded[index];
      el.querySelectorAll("[data-status]").forEach(function (b) {
        b.setAttribute("aria-pressed", String(b.getAttribute("data-status") === WORD[state]));
      });
      var reset = el.querySelector("[data-reset]");
      if (reset) reset.hidden = !Cup.live.saved(index);
      var busy = el.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName);
      if (!dirty[index] && !busy) {
        el.querySelectorAll("[data-f]").forEach(function (input) {
          input.value = entry[input.getAttribute("data-f")] == null ? "" : entry[input.getAttribute("data-f")];
        });
        splitScores(el);
        hint(el);
      }
      names(index, el);
      var visible = filter === "all" || filter === state;
      el.hidden = !visible;
    }

    /* The two teams as the card shows them: for the final, the teams picked
       in its selects (saved or not), so the score labels and "won" chips
       follow the pick straight away. */
    function picked(index, el) {
      var entry = schedule()[index];
      return ["team1", "team2"].map(function (f) {
        var select = el.querySelector('select[data-f="' + f + '"]');
        return select && select.value ? select.value : entry[f];
      });
    }

    function names(index, el) {
      var teams = picked(index, el);
      var labels = el.querySelectorAll("[data-name]");
      var quick = el.querySelectorAll("[data-quick]");
      teams.forEach(function (team, n) {
        if (labels[n]) labels[n].textContent = team;
        if (quick[n]) quick[n].textContent = team + " won";
      });
    }

    /* The score boxes from the saved scores, and back. */
    function splitScores(el) {
      [1, 2].forEach(function (n) {
        var whole = el.querySelector('[data-f="score' + n + '"]');
        if (!whole) return;
        var parts = splitScore(whole.value);
        el.querySelector('[data-s="runs' + n + '"]').value = parts.runs;
        el.querySelector('[data-s="overs' + n + '"]').value = parts.overs;
      });
    }

    function joinScores(el) {
      [1, 2].forEach(function (n) {
        var whole = el.querySelector('[data-f="score' + n + '"]');
        if (!whole) return;
        whole.value = joinScore(el.querySelector('[data-s="runs' + n + '"]').value, el.querySelector('[data-s="overs' + n + '"]').value);
      });
    }

    /* A side that won by wickets chased, usually in fewer than the full
       overs, so its overs are needed for the run rate (owner's request, Dec
       2026: the table must stay right without being typed in by hand). */
    function chaseWithoutOvers(index, el) {
      var result = (el.querySelector('[data-f="result"]') || {}).value || "";
      if (!/won by\s+\d+\s*wick/i.test(result)) return null;
      var said = result.trim().toLowerCase();
      var found = null;
      picked(index, el).forEach(function (team, n) {
        if (!found && team && said.indexOf(String(team).toLowerCase()) === 0) found = { team: team, n: n + 1 };
      });
      if (!found) return null;
      var runs = el.querySelector('[data-s="runs' + found.n + '"]');
      var box = el.querySelector('[data-s="overs' + found.n + '"]');
      if (!runs || !box || !runs.value.trim() || box.value.trim()) return null;
      if (/all\s*out|\/\s*10\b/i.test(runs.value)) return null;
      return { team: found.team, box: box };
    }

    function hint(el) {
      var input = el.querySelector('[data-f="cricheroes"]');
      var box = el.querySelector("[data-hint]");
      if (!input || !box) return;
      var v = input.value.trim();
      box.textContent = !v ? "In CricHeroes, open the match, tap Share and copy, then tap Paste. Empty links to the tournament\u2019s matches."
        : !Cup.link(v) ? "Needs a full address starting with https://"
        : /^https:\/\/chshare\.link\//i.test(v) ? "CricHeroes share link: good."
        : "";
      box.classList.toggle("is-bad", !!v && !Cup.link(v));
    }

    function paintAll() {
      var s = syncText();
      sync.className = "admin-sync admin-sync--" + s.tone;
      sync.querySelector(".admin-sync__text").textContent = s.text;
      var allowed = canWrite();
      root.querySelectorAll("[data-status], [data-advance], [data-reset], [data-hreset], [data-leaders]").forEach(function (b) {
        b.disabled = !allowed;
      });
      root.querySelectorAll("[data-save]").forEach(function (b) {
        var i = Number(b.closest(".acard").getAttribute("data-i"));
        b.disabled = !allowed || !dirty[i];
      });
      root.querySelectorAll("[data-hsave]").forEach(function (b) {
        b.disabled = !allowed || !heroDirty[b.closest(".aheroes").getAttribute("data-kind")];
      });

      now.innerHTML = nowHTML();
      var adv = now.querySelector("[data-advance]");
      if (adv) adv.disabled = !allowed;

      schedule().forEach(function (e, i) { sync1(i); });
      counts = { all: 0, live: 0, upcoming: 0, past: 0 };
      schedule().forEach(function (e) { counts.all++; counts[stateOf(e)]++; });
      root.querySelectorAll("[data-filter]").forEach(function (chip) {
        var n = counts[chip.getAttribute("data-filter")];
        chip.querySelector(".admin-filter__n").textContent = n ? " " + n : " 0";
      });
      root.querySelector("#admin-none").hidden = !!counts[filter];

      ["orange", "purple"].forEach(function (kind) {
        var section = root.querySelector('.aheroes[data-kind="' + kind + '"]');
        var resetH = section.querySelector("[data-hreset]");
        resetH.hidden = !Cup.live.savedHeroes(kind);
        var busy = !!section.querySelector(".hrow.is-open") ||
          (section.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName));
        if (!heroDirty[kind] && !busy) {
          var rows = (Cup.data.caps || {})[kind] || [];
          section.querySelector(".hrows").innerHTML = rows.map(function (r) { return heroRowHTML(kind, r); }).join("");
          section.querySelector(".aheroes__empty").hidden = rows.length > 0;
        }
      });
    }

    /* ---- matches ---- */

    function setStatus(index, status) {
      var wanted = current(index);
      wanted.status = status;
      return store(index, wanted);
    }

    list.addEventListener("click", function (event) {
      var el = event.target.closest(".acard");
      if (!el) return;
      var index = Number(el.getAttribute("data-i"));

      if (event.target.closest(".acard__top")) {
        expanded[index] = !expanded[index];
        el.querySelector(".acard__top").setAttribute("aria-expanded", String(!!expanded[index]));
        el.querySelector(".acard__body").hidden = !expanded[index];
        el.classList.toggle("is-open", !!expanded[index]);
        return;
      }

      var statusButton = event.target.closest("[data-status]");
      if (statusButton && !statusButton.disabled) {
        var status = statusButton.getAttribute("data-status");
        if (status === WORD[stateOf(schedule()[index])]) return;
        var before = Cup.live.saved(index);
        message(el, "Saving\u2026");
        setStatus(index, status).then(function () {
          message(el, "Saved");
          say(label(schedule()[index]) + " is now " + status, function () { restore([{ i: index, doc: before }]); });
        }, function (error) {
          message(el, error.message, true);
          paintAll();
        });
        return;
      }

      var quick = event.target.closest("[data-quick]");
      if (quick) {
        var result = el.querySelector('[data-f="result"]');
        var teams = picked(index, el);
        var kind = quick.getAttribute("data-quick");
        result.value = kind === "tie" ? "Match tied" : kind === "nr" ? "No result" : (kind === "1" ? teams[0] : teams[1]) + " won by ";
        markDirty(index, el);
        result.focus();
        var end = result.value.length;
        try { result.setSelectionRange(end, end); } catch (e) { /* some inputs */ }
        return;
      }

      if (event.target.closest("[data-leaders]")) {
        // "Group A winner" -> the top of Group A's table, once it has played.
        var leaders = Cup.standings && Cup.standings.leaders ? Cup.standings.leaders() : {};
        var base = Cup.live.base(index) || {};
        var filled = 0;
        var missing = [];
        ["team1", "team2"].forEach(function (f) {
          var g = String(base[f] || "").match(/group\s+([a-z])\b/i);
          if (!g) return;
          var letter = g[1].toUpperCase();
          if (leaders[letter]) {
            el.querySelector('[data-f="' + f + '"]').value = leaders[letter];
            filled++;
          } else {
            missing.push("Group " + letter);
          }
        });
        if (filled) { markDirty(index, el); names(index, el); }
        message(el, filled
          ? (missing.length ? missing.join(" and ") + " has no results yet. " : "") + "Filled in from the tables. Save to keep it."
          : "The group tables have no results yet.", !filled);
        return;
      }

      if (event.target.closest("[data-paste]")) {
        var field = el.querySelector('[data-f="cricheroes"]');
        var box = el.querySelector("[data-hint]");
        var manual = function () {
          field.focus();
          box.textContent = "Long-press the box and tap Paste.";
          box.classList.remove("is-bad");
        };
        if (!navigator.clipboard || !navigator.clipboard.readText) { manual(); return; }
        navigator.clipboard.readText().then(function (text) {
          var got = cleanLink(text);
          if (!/https?:\/\//i.test(text || "")) {
            box.textContent = "No link was copied. In CricHeroes, open the match, tap Share, and copy the link.";
            box.classList.add("is-bad");
            return;
          }
          field.value = got;
          markDirty(index, el);
        }, manual);
        return;
      }

      if (event.target.closest("[data-save]")) {
        joinScores(el);
        var badOvers = "";
        el.querySelectorAll('[data-s^="overs"]').forEach(function (box) {
          var problem = oversProblem(box.value);
          if (problem && !badOvers) { badOvers = problem; box.focus(); }
          box.classList.toggle("is-bad", !!problem);
        });
        if (badOvers) {
          message(el, badOvers, true);
          return;
        }
        el.querySelectorAll('[data-s^="runs"]').forEach(function (box) {
          var n = box.getAttribute("data-s").slice(-1);
          var ov = el.querySelector('[data-s="overs' + n + '"]');
          if (!box.value.trim() && ov.value.trim() && !badOvers) badOvers = "Add the runs for the overs you typed.";
        });
        if (badOvers) {
          message(el, badOvers, true);
          return;
        }
        var chase = chaseWithoutOvers(index, el);
        if (chase) {
          chase.box.classList.add("is-bad");
          chase.box.focus();
          message(el, "Add the overs " + chase.team + " took to win the chase (like 6.2): the Standings\u2019 run rate needs them.", true);
          return;
        }
        var wanted = current(index);
        el.querySelectorAll("[data-f]").forEach(function (input) { wanted[input.getAttribute("data-f")] = input.value; });
        var link = cleanLink(wanted.cricheroes);
        wanted.cricheroes = link;
        if (link && !Cup.link(link)) {
          message(el, "The CricHeroes link needs to start with https://", true);
          return;
        }
        var prior = Cup.live.saved(index);
        message(el, "Saving\u2026");
        store(index, wanted).then(function () {
          dirty[index] = false;
          message(el, "Saved");
          say(label(schedule()[index]) + " saved", function () { restore([{ i: index, doc: prior }]); });
          paintAll();
        }, function (error) {
          message(el, error.message, true);
        });
        return;
      }

      if (event.target.closest("[data-reset]")) {
        if (!window.confirm("Reset " + label(schedule()[index]) + " to the schedule file? What was saved for it is removed.")) return;
        var was = Cup.live.saved(index);
        Cup.live.resetMatch(index).then(function () {
          dirty[index] = false;
          paintAll();
          say(label(schedule()[index]) + " reset", function () { restore([{ i: index, doc: was }]); });
        }, function (error) { message(el, error.message, true); });
      }
    });

    function markDirty(index, el) {
      dirty[index] = true;
      var save = el.querySelector("[data-save]");
      if (save) save.disabled = !canWrite();
      hint(el);
    }

    /* A paste into the CricHeroes box replaces what was there with the link. */
    list.addEventListener("paste", function (event) {
      var el = event.target.closest(".acard");
      if (!el || !event.target.matches('[data-f="cricheroes"]') || !event.clipboardData) return;
      var text = event.clipboardData.getData("text");
      if (!/https?:\/\//i.test(text)) return;
      event.preventDefault();
      event.target.value = cleanLink(text);
      markDirty(Number(el.getAttribute("data-i")), el);
    });

    list.addEventListener("input", function (event) {
      var el = event.target.closest(".acard");
      if (el && event.target.matches("[data-s]")) {
        joinScores(el);
        event.target.classList.toggle("is-bad", /^overs/.test(event.target.getAttribute("data-s")) && !!oversProblem(event.target.value));
        var msg = el.querySelector(".acard__msg");
        if (msg && msg.classList.contains("is-bad") && !el.querySelector("[data-s].is-bad")) message(el, "", false);
        markDirty(Number(el.getAttribute("data-i")), el);
        return;
      }
      if (!el || !event.target.matches("[data-f]")) return;
      if (event.target.matches('[data-f="cricheroes"]') && /\s|^[^h]/i.test(event.target.value.trim()) && /https?:\/\//i.test(event.target.value)) {
        event.target.value = cleanLink(event.target.value);
      }
      markDirty(Number(el.getAttribute("data-i")), el);
    });
    list.addEventListener("change", function (event) {
      var el = event.target.closest(".acard");
      if (!el || !event.target.matches("select[data-f]")) return;
      var index = Number(el.getAttribute("data-i"));
      markDirty(index, el);
      names(index, el);
    });

    /* Put entries back as they were saved before (null: nothing saved). */
    function restore(items) {
      var chain = Promise.resolve();
      items.forEach(function (item) {
        chain = chain.then(function () {
          if (!item.doc) return Cup.live.saved(item.i) ? Cup.live.resetMatch(item.i) : null;
          var fields = {};
          for (var k in item.doc) if (k !== "at") fields[k] = item.doc[k];
          return Cup.live.saveMatch(item.i, fields);
        });
      });
      chain.then(function () { say("Undone"); }, function (error) { say(error.message); });
    }

    now.addEventListener("click", function (event) {
      var go = event.target.closest("[data-advance]");
      if (!go || go.disabled) return;
      var all = schedule();
      var changes = [];
      var next = -1;
      all.forEach(function (entry, i) {
        var s = stateOf(entry);
        if (s === "live") changes.push({ i: i, status: "Past" });
        else if (s === "upcoming" && next === -1) next = i;
      });
      if (next !== -1) changes.push({ i: next, status: "Live" });
      if (!changes.length) return;
      var before = changes.map(function (c) { return { i: c.i, doc: Cup.live.saved(c.i) }; });
      go.disabled = true;
      go.classList.add("is-busy");
      var chain = Promise.resolve();
      changes.forEach(function (c) { chain = chain.then(function () { return setStatus(c.i, c.status); }); });
      chain.then(function () {
        changes.forEach(function (c) {
          if (c.status === "Past" && !isEvent(all[c.i])) expanded[c.i] = true; // ready for the result
          if (c.status === "Live" && !isEvent(all[c.i])) expanded[c.i] = true;
        });
        var ended = changes.filter(function (c) { return c.status === "Past"; }).map(function (c) { return label(all[c.i]); });
        var started = changes.filter(function (c) { return c.status === "Live"; }).map(function (c) { return label(all[c.i]); });
        say([ended.length ? ended.join(" & ") + " ended" : "", started.length ? started[0] + " is live" : ""].filter(has).join(" \u00b7 "), function () { restore(before); });
        paintAll();
      }, function (error) {
        say(error.message);
        paintAll();
      });
    });

    /* ---- heroes ---- */

    function capSection(kind) {
      return root.querySelector('.aheroes[data-kind="' + kind + '"]');
    }

    function heroChanged(kind) {
      heroDirty[kind] = true;
      capSection(kind).querySelector("[data-hsave]").disabled = !canWrite();
    }

    function heroEmpty(section) {
      section.querySelector(".aheroes__empty").hidden = !!section.querySelector(".hrow");
    }

    function repaintRow(li, kind) {
      li.querySelector(".hrow__show").innerHTML = heroView(kind, heroFields(li, kind));
    }

    function openRow(li, open, kind) {
      li.classList.toggle("is-open", open);
      li.querySelector(".hrow__form").hidden = !open;
      li.querySelector("[data-edit]").setAttribute("aria-expanded", String(open));
      if (!open) repaintRow(li, kind);
    }

    /* Highest first, as the Heroes page shows them. */
    function sortRows(section, kind) {
      var box = section.querySelector(".hrows");
      var main = CAP[kind].main;
      Array.prototype.slice.call(box.children)
        .map(function (li, i) { return { li: li, i: i, v: Number(li.querySelector('[data-h="' + main + '"]').value) || 0 }; })
        .sort(function (a, b) { return b.v - a.v || a.i - b.i; })
        .forEach(function (x) { box.appendChild(x.li); });
    }

    root.querySelectorAll(".aheroes").forEach(function (section) {
      var kind = section.getAttribute("data-kind");

      function edited(event) {
        var li = event.target.closest(".hrow");
        if (!li) return;
        if (event.target.matches("select") && event.target.value) li.classList.remove("is-check");
        repaintRow(li, kind);
        heroChanged(kind);
      }

      section.addEventListener("input", edited);
      section.addEventListener("change", edited);

      section.addEventListener("click", function (event) {
        var edit = event.target.closest("[data-edit]");
        if (edit) {
          var row = edit.closest(".hrow");
          var opening = !row.classList.contains("is-open");
          section.querySelectorAll(".hrow.is-open").forEach(function (li) { if (li !== row) openRow(li, false, kind); });
          openRow(row, opening, kind);
          if (opening) {
            var first = row.querySelector('[data-h="who"]').value ? row.querySelector("input") : row.querySelector("select");
            first.focus();
          }
          return;
        }
        var done = event.target.closest("[data-done]");
        if (done) {
          var li = done.closest(".hrow");
          openRow(li, false, kind);
          sortRows(section, kind);
          li.querySelector("[data-edit]").focus();
          return;
        }
        if (event.target.closest("[data-add]")) {
          var rows = section.querySelector(".hrows");
          if (rows.children.length >= 5) {
            message(section, "Five is the most: the Heroes page shows the top five.", true);
            return;
          }
          section.querySelectorAll(".hrow.is-open").forEach(function (open) { openRow(open, false, kind); });
          rows.insertAdjacentHTML("beforeend", heroRowHTML(kind, {}, true));
          rows.lastElementChild.classList.remove("is-check");
          rows.lastElementChild.querySelector("select").focus();
          heroEmpty(section);
          heroChanged(kind);
          return;
        }
        var remove = event.target.closest("[data-remove]");
        if (remove) {
          remove.closest(".hrow").remove();
          heroEmpty(section);
          heroChanged(kind);
          return;
        }
        if (event.target.closest("[data-hsave]")) {
          var read = readHeroes(section, kind);
          if (read.problem) {
            message(section, read.problem, true);
            if (read.bad) {
              openRow(read.bad, true, kind);
              read.bad.scrollIntoView({ block: "center" });
            }
            return;
          }
          message(section, "Saving\u2026");
          Cup.live.saveHeroes(kind, read.rows).then(function () {
            heroDirty[kind] = false;
            section.querySelectorAll(".hrow.is-open").forEach(function (open) { openRow(open, false, kind); });
            section.querySelector(".aheroes__note").hidden = true;
            message(section, "Saved");
            say(CAP[kind].title + " saved");
            paintAll();
          }, function (error) { message(section, error.message, true); });
          return;
        }
        if (event.target.closest("[data-hreset]")) {
          if (!window.confirm("Reset the " + CAP[kind].title + " to the file? What was saved for it is removed.")) return;
          Cup.live.resetHeroes(kind).then(function () {
            heroDirty[kind] = false;
            section.querySelectorAll(".hrow.is-open").forEach(function (open) { openRow(open, false, kind); });
            section.querySelector(".aheroes__note").hidden = true;
            paintAll();
            say(CAP[kind].title + " reset");
          }, function (error) { message(section, error.message, true); });
        }
      });
    });

    /* Read from screenshots (js/shots.js): fills both lists; Save still saves. */
    var shot = root.querySelector(".ashot");
    var shotFile = shot.querySelector("[data-shot-file]");
    var shotButton = shot.querySelector("[data-shot]");
    var shotMsg = shot.querySelector(".ashot__msg");
    function shotSay(text, bad) {
      shotMsg.textContent = text;
      shotMsg.classList.toggle("is-bad", !!bad);
    }
    shotButton.addEventListener("click", function () { shotFile.click(); });
    shotFile.addEventListener("change", function () {
      var files = shotFile.files;
      if (!files || !files.length) return;
      if (!Cup.shots) {
        shotSay("The screenshot reader didn\u2019t load. Reload the page and try again.", true);
        return;
      }
      shotButton.disabled = true;
      shot.classList.add("is-busy");
      Cup.shots.read(files, function (text) { shotSay(text); }).then(function (result) {
        var told = [];
        ["orange", "purple"].forEach(function (kind) {
          var got = result[kind];
          if (!got) return;
          var section = capSection(kind);
          var box = section.querySelector(".hrows");
          var unknown = got.unknown.slice();
          box.innerHTML = got.rows.map(function (r) {
            return heroRowHTML(kind, has(r.player) ? r : Object.assign({ read: unknown.shift() }, r), !has(r.player));
          }).join("");
          heroEmpty(section);
          heroChanged(kind);
          var n = got.rows.length;
          var note = n + (n === 1 ? " player" : " players") + " read. Tap the pencil to change one, then Save.";
          if (n < 5) note += " Only " + n + "? If one was behind an ad, choose both screenshots again with that one scrolled a little further.";
          if (got.unknown.length) note += " Not in any squad: " + got.unknown.join(", ") + ". Choose the player in the red " + (got.unknown.length === 1 ? "row" : "rows") + ", or remove " + (got.unknown.length === 1 ? "it" : "them") + ".";
          if (got.unsure.length) note += " Check the team for " + got.unsure.join(", ") + ": that name is in more than one squad.";
          var noteBox = section.querySelector(".aheroes__note");
          noteBox.textContent = note;
          noteBox.hidden = false;
          noteBox.classList.toggle("is-bad", got.unknown.length > 0);
          told.push(CAP[kind].title + ": " + n);
        });
        var missing = !result.orange ? "Most runs" : !result.purple ? "Most wickets" : "";
        shotSay("Done. " + told.join(", ") + ". Check the lists below, then tap Save on each." +
          (missing ? " There was no " + missing + " screenshot, so the " + (result.orange ? "Purple" : "Orange") + " Cap is as it was." : ""));
        say("Read from the screenshot" + (files.length > 1 ? "s" : ""));
        capSection(result.orange ? "orange" : "purple").scrollIntoView({ behavior: "smooth", block: "start" });
      }, function (error) {
        shotSay(error.message, true);
      }).then(function () {
        shotButton.disabled = false;
        shot.classList.remove("is-busy");
        shotFile.value = "";
      });
    });

    /* ---- tabs ---- */

    var tabs = root.querySelector(".atabs");
    function showTab(name, focus) {
      tab = name;
      tabs.querySelectorAll("[data-tab]").forEach(function (b) {
        var on = b.getAttribute("data-tab") === name;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      });
      root.querySelector("#apanel-matches").hidden = name !== "matches";
      root.querySelector("#apanel-heroes").hidden = name !== "heroes";
      try { history.replaceState(null, "", name === "heroes" ? "#heroes" : location.pathname + location.search); } catch (e) { /* fine */ }
      window.scrollTo(0, 0); // the new tab from its start
    }
    tabs.addEventListener("click", function (event) {
      var b = event.target.closest("[data-tab]");
      if (b) showTab(b.getAttribute("data-tab"));
    });
    tabs.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      var next = event.key === "Home" ? "matches" : event.key === "End" ? "heroes" : tab === "matches" ? "heroes" : "matches";
      showTab(next, true);
    });

    /* ---- filter and lock ---- */

    root.querySelector(".admin-filter").addEventListener("click", function (event) {
      var chip = event.target.closest("[data-filter]");
      if (!chip) return;
      filter = chip.getAttribute("data-filter");
      root.querySelectorAll("[data-filter]").forEach(function (c) { c.setAttribute("aria-pressed", String(c === chip)); });
      paintAll();
    });

    root.querySelector("#admin-lock").addEventListener("click", function () {
      Cup.live.signOut();
      Cup.pages.admin.render(root);
      window.scrollTo(0, 0);
    });

    paintAll();
    view = { root: root, paint: paintAll, marker: list };
  }

  /* Connection changes and saved data repaint the page while it is open. */
  Cup.live && Cup.live.watch(function () {
    if (view && view.root.contains(view.marker) && view.root.getAttribute("data-page") === "admin") view.paint();
  });

  Cup.pages.admin = {
    render: function (root) {
      view = null;
      if (!Cup.live) {
        root.innerHTML = '<div class="page-head"><h1>Admin</h1></div><p class="panel empty">The admin tools could not load. Reload to try again.</p>';
        return;
      }
      var open = isUnlocked();
      Cup.live.unlock(open);
      if (open) mount(root);
      else gate(root);
    },
    onData: function () {
      if (view && view.root.contains(view.marker)) view.paint();
    },
  };
})();
