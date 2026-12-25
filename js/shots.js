/* ==========================================================================
   shots.js - "Read from screenshot" in Heroes (owner's request, Dec 2026).

   Reads CricHeroes leaderboard screenshots (Leaderboard > Batting > Most
   runs, or Bowling > Most wickets) on this phone with Tesseract, from
   vendor/tesseract/ (loaded the first time it's used; nothing is sent
   anywhere), and turns each card into a row for the Orange or Purple Cap
   editor in js/admin.js. A card reads:

     Name                                              01
     Team
     Inn: 8 | Runs: 145 | Avg: 24.17 | SR: 161.11      (batting)
     Inn: 4 | W: 10 | Eco: 3.62 | Avg: 2.9             (bowling)

   - Names are matched to the squads in data/tournament.js, so a letter or
     two read wrong still finds the player; the team line settles a name
     that is in more than one squad. A name that matches no one comes back
     with its numbers and no player, for the admin to pick.
   - Orange: runs, and balls = runs x 100 / SR, so the site's strike rate is
     CricHeroes'. Purple: wickets, runs given = wickets x Avg, and overs from
     runs given / Eco, so the site's economy is CricHeroes'. Innings are
     left out ("Mat" on the site means matches).
   - Several screenshots at once are read in turn and merged, for players
     hidden behind an ad or further down the list.
   The admin checks the rows and saves as usual: nothing is saved here.
   ========================================================================== */
(function () {
  "use strict";

  var Cup = window.Cup;
  if (!Cup || !Cup.data) return;

  var BASE = new URL("vendor/tesseract/", document.baseURI).href;
  var ready = null; // the Tesseract worker, made on first use
  var report = null; // where the current read sends progress

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var tag = document.createElement("script");
      tag.src = src;
      tag.async = true;
      tag.onload = resolve;
      tag.onerror = reject;
      document.head.appendChild(tag);
    });
  }

  function worker() {
    if (!ready) {
      ready = (window.Tesseract ? Promise.resolve() : loadScript(BASE + "tesseract.min.js"))
        .then(function () {
          return window.Tesseract.createWorker("eng", 1, {
            workerPath: BASE + "worker.min.js",
            corePath: BASE + "core/",
            langPath: BASE + "lang/",
            logger: function (m) { if (report) report(m); },
          });
        })
        .catch(function () {
          ready = null;
          throw new Error("The screenshot reader couldn't load. Check the connection and try again.");
        });
    }
    return ready;
  }

  /* The screenshot as a grey picture with dark text on light (Tesseract reads
     that best), at least 1400 pixels wide. */
  function prepare(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var scale = Math.min(2, Math.max(1, 1400 / (img.naturalWidth || 1400)));
        var w = Math.round(img.naturalWidth * scale);
        var h = Math.round(img.naturalHeight * scale);
        var canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        var g = canvas.getContext("2d");
        g.drawImage(img, 0, 0, w, h);
        var pic = g.getImageData(0, 0, w, h);
        var p = pic.data;
        var sum = 0;
        for (var i = 0; i < p.length; i += 4) {
          var y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
          p[i] = y;
          sum += y;
        }
        var dark = sum / (p.length / 4) < 128; // CricHeroes' dark theme
        for (var j = 0; j < p.length; j += 4) {
          var v = dark ? 255 - p[j] : p[j];
          p[j] = p[j + 1] = p[j + 2] = v;
        }
        g.putImageData(pic, 0, 0);
        resolve(canvas);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("That file isn't a picture this phone can open."));
      };
      img.src = url;
    });
  }

  /* ------------------------------ names ------------------------------ */

  function norm(text) {
    return String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function distance(a, b) {
    var prev = [];
    var i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  function alike(a, b) {
    if (!a || !b) return 0;
    return 1 - distance(a, b) / Math.max(a.length, b.length);
  }

  /* How well a line read from the picture fits a name, 0 to 1. */
  function score(text, name) {
    var a = norm(text);
    var b = norm(name);
    if (!a || !b) return 0;
    var at = a.split(" ");
    var bt = b.split(" ");
    var best = Math.max(alike(a, b), alike(at.slice().sort().join(" "), bt.slice().sort().join(" ")));
    function within(small, big) {
      return small.every(function (t) { return big.some(function (u) { return alike(t, u) >= 0.8; }); });
    }
    // "Kirtan" in the squad, "Kirtan Barot" on CricHeroes, or a middle name more
    if (within(bt, at)) best = Math.max(best, bt.length > 1 ? 0.9 : 0.8);
    if (at.length > 1 && within(at, bt)) best = Math.max(best, 0.85);
    return best;
  }

  function roster(teams) {
    var list = [];
    (teams || []).forEach(function (team) {
      Cup.players(team).forEach(function (p) {
        if (p && p.name) list.push({ player: p.name, team: team.teamName });
      });
    });
    return list;
  }

  /* --------------------------- the numbers --------------------------- */

  var NUM = "(\\d{1,4}(?:[.,]\\d{1,2})?)";
  var LABEL = {
    runs: "R\\s?u\\s?n\\s?s?",
    sr: "S\\s?R",
    avg: "A\\s?v\\s?g",
    eco: "E\\s?c\\s?o",
    inn: "I\\s?n\\s?n",
    w: "(?:^|[^A-Za-z])W",
  };

  function grab(line, key) {
    var sep = key === "w" ? "\\s*[:;]\\s*" : "\\s*[:;.,]?\\s*";
    var m = line.match(new RegExp(LABEL[key] + sep + NUM, "i"));
    return m ? Number(m[1].replace(",", ".")) : null;
  }

  function numbers(line) {
    var n = {};
    Object.keys(LABEL).forEach(function (key) { n[key] = grab(line, key); });
    n.batting = n.runs != null && (n.sr != null || n.avg != null || n.inn != null);
    n.bowling = n.w != null && (n.eco != null || n.avg != null);
    return n;
  }

  function oversFrom(balls) {
    return Math.floor(balls / 6) + (balls % 6 ? "." + (balls % 6) : "");
  }

  /* ------------------------------ parse ------------------------------ */

  /* For a name that matched no one: the name as read, to show the admin.
     It's the line ending in the card's rank ("Umer Nazir 05"), or else the
     highest line with capitalised words that isn't a team. */
  function guessName(raw, teams) {
    var best = "";
    var bestKey = -1;
    raw.slice(0, 3).forEach(function (line, up) {
      var text = line.replace(/\b\d{1,2}\s*$/, "");
      var runs = text.match(/[A-Z][a-z'-]+(?:\s+[A-Z][a-z'-]+)*/g) || [];
      var name = runs.sort(function (a, b) { return b.length - a.length; })[0] || "";
      if (!name) return;
      var isTeam = (teams || []).some(function (t) { return score(text, t.teamName) >= 0.8; });
      if (isTeam) return;
      var key = (/\b\d{2}\s*$/.test(line) ? 100 : 0) + up * 10 + Math.min(name.split(" ").length, 3);
      if (key > bestKey) { bestKey = key; best = name; }
    });
    return best;
  }

  /* The cards in the text of one screenshot. */
  function parse(text, teams) {
    teams = teams || Cup.data.teams || [];
    var people = roster(teams);
    var lines = String(text || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var stats = lines.map(numbers);

    // A line of numbers split in two: put it back together.
    for (var k = 0; k < lines.length - 1; k++) {
      var s = stats[k];
      if ((s.runs != null || s.w != null) && !s.batting && !s.bowling) {
        var joined = numbers(lines[k] + " " + lines[k + 1]);
        if (joined.batting || joined.bowling) {
          lines[k] = lines[k] + " " + lines[k + 1];
          stats[k] = joined;
          lines.splice(k + 1, 1);
          stats.splice(k + 1, 1);
        }
      }
    }

    var cards = [];
    stats.forEach(function (n, i) {
      if (!n.batting && !n.bowling) return;
      var raw = []; // the lines above, nearest first
      for (var b = i - 1; b >= 0 && b >= i - 4; b--) {
        if (stats[b].batting || stats[b].bowling) break;
        raw.push(lines[b]);
      }
      var above = raw.map(function (line) { return line.replace(/\b\d{1,2}\s*$/, "").trim(); }); // the rank, "01"

      var best = 0;
      var found = [];
      above.forEach(function (line) {
        people.forEach(function (p) {
          var sc = score(line, p.player);
          if (sc > best + 0.001) { best = sc; found = [p]; }
          else if (Math.abs(sc - best) <= 0.001 && sc > 0) found.push(p);
        });
      });

      var card = { kind: n.batting ? "orange" : "purple", n: n, player: "", team: "", raw: "", unsure: false };
      if (best >= 0.75 && found.length) {
        var pick = found[0];
        if (found.length > 1) {
          // The same name in more than one squad: the team line decides.
          var teamBest = 0;
          found.forEach(function (p) {
            above.forEach(function (line) {
              var t = score(line, p.team);
              if (t > teamBest) { teamBest = t; pick = p; }
            });
          });
          card.unsure = teamBest < 0.7;
        }
        card.player = pick.player;
        card.team = pick.team;
      } else {
        card.raw = guessName(raw, teams);
      }
      cards.push(card);
    });
    return cards;
  }

  function row(card) {
    var n = card.n;
    var r = { player: card.player, team: card.team };
    if (card.kind === "orange") {
      r.runs = Math.round(n.runs);
      r.balls = n.sr > 0 ? Math.round((n.runs * 100) / n.sr) : "";
    } else {
      r.wickets = Math.round(n.w);
      var given = n.avg != null ? Math.round(n.w * n.avg) : null;
      r.runs = given == null ? "" : given;
      r.overs = given != null && n.eco > 0 ? oversFrom(Math.round((given / n.eco) * 6)) : "";
    }
    return r;
  }

  /* ------------------------------ read ------------------------------ */

  /* Read the screenshots for one cap. progress(text) hears how it's going.
     Resolves { rows, unknown, unsure, found }:
       rows    - for the editor, highest first, at most 8; a row with no
                 player is one whose name matched no squad
       unknown - the names read for those rows
       unsure  - names in more than one squad whose team couldn't be read */
  function read(files, kind, progress) {
    files = Array.prototype.slice.call(files || []);
    var say = progress || function () {};
    var cards = [];
    var wrongKind = 0;
    var index = 0;
    Cup.shots.lastText = []; // what was read, for checking by hand

    function next(w) {
      if (index >= files.length) return Promise.resolve();
      var file = files[index++];
      var label = files.length > 1 ? "Reading screenshot " + index + " of " + files.length : "Reading the screenshot";
      say(label + "\u2026");
      return prepare(file).then(function (canvas) {
        report = function (m) {
          if (m && m.status === "recognizing text") say(label + "\u2026 " + Math.round((m.progress || 0) * 100) + "%");
        };
        return w.recognize(canvas);
      }).then(function (result) {
        report = null;
        Cup.shots.lastText.push(result.data.text);
        parse(result.data.text, Cup.data.teams).forEach(function (card) {
          if (card.kind === kind) cards.push(card);
          else wrongKind++;
        });
        return next(w);
      });
    }

    say("Getting the reader ready\u2026");
    report = function (m) {
      if (m && /load|initiali/i.test(m.status || "")) say("Getting the reader ready (the first time takes longest)\u2026");
    };
    return worker().then(next).then(function () {
      report = null;
      if (!cards.length) {
        throw new Error(wrongKind
          ? (kind === "orange"
            ? "That looks like the Most wickets list. Use it for the Purple Cap; the Orange Cap needs Batting, Most runs."
            : "That looks like the Most runs list. Use it for the Orange Cap; the Purple Cap needs Bowling, Most wickets.")
          : "No players found. Use a screenshot of the CricHeroes leaderboard (" +
            (kind === "orange" ? "Batting, Most runs" : "Bowling, Most wickets") + "), not cropped.");
      }
      var seen = {};
      var list = [];
      cards.forEach(function (card) {
        var key = card.player ? card.team + "|" + card.player : "?" + norm(card.raw);
        if (seen[key]) return;
        seen[key] = true;
        list.push({ card: card, row: row(card) });
      });
      var main = kind === "orange" ? "runs" : "wickets";
      list.sort(function (a, b) { return (Number(b.row[main]) || 0) - (Number(a.row[main]) || 0); });
      // A card with no name matched only counts in the top five: lower down
      // it's usually one cut off by an ad, with the ad's words above it.
      list = list.filter(function (x, i) { return x.card.player || i < 5; }).slice(0, 8);
      return {
        rows: list.map(function (x) { return x.row; }),
        unknown: list.filter(function (x) { return !x.card.player; }).map(function (x) { return x.card.raw || "a name"; }),
        unsure: list.filter(function (x) { return x.card.unsure; }).map(function (x) { return x.card.player; }),
        found: list.length,
      };
    }, function (error) {
      report = null;
      throw error;
    });
  }

  Cup.shots = { read: read, parse: parse, score: score };
})();
