/* ==========================================================================
   main.js - starts the admin page: draws it into <main>, shows the public
   site in "What visitors see" (js/desk.js), and draws the page again if
   the schedule's shape changes.
   ========================================================================== */
(function () {
  "use strict";

  var Cup = window.Cup;
  var main = document.getElementById("main");

  if (!Cup || !Cup.data || !Cup.pages.admin || !Cup.live) {
    main.innerHTML = '<p class="notice notice--error">The admin page could not load. Reload to try again.</p>';
    return;
  }

  main.setAttribute("data-page", "admin");

  function shape() {
    return (Cup.data.schedule || []).map(function (entry) {
      return entry && entry.type === "event" ? "e:" + entry.title : "m:" + (entry && entry.series);
    }).join("|") + "#" + (Cup.data.teams || []).map(function (team) { return team.teamName; }).join("|");
  }

  var drawn = shape();

  Cup.live.attach(document.getElementById("site"));
  Cup.pages.admin.render(main);

  Cup.live.watch(function () {
    var now = shape();
    if (now === drawn) return;
    drawn = now;
    var y = window.scrollY;
    Cup.pages.admin.render(main);
    window.scrollTo(0, y);
  });

  /* "What visitors see": a sheet from the bottom below 1100px wide, a column
     beside the page above it. */
  var preview = document.getElementById("preview");
  var toggle = document.getElementById("preview-toggle");
  toggle.addEventListener("click", function () {
    var open = !preview.classList.contains("is-open");
    preview.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && preview.classList.contains("is-open")) {
      preview.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.focus();
    }
  });

  /* The dot on the sheet's handle follows the connection. */
  var dot = document.getElementById("preview-dot");
  function paintDot() {
    var info = Cup.live.info();
    var tone = info.reason || info.state === "error" || info.state === "off" ? "off"
      : Cup.live.ready() ? (info.canSave === false ? "off" : "on") : "wait";
    dot.className = "admin-sync__dot preview__dot preview__dot--" + tone;
  }
  Cup.live.watch(paintDot);
  paintDot();
})();
