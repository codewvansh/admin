# Pramukh Cup 2026 admin page: handover notes

The organisers' match day page for the Pramukh Cup 2026 site. It moves
matches from Upcoming to Live to Past, takes scores, results and CricHeroes
links, sets the final's teams, and keeps the Orange and Purple Cap leaders.
Every save shows on the public site, for every visitor, within a second or
two.

It is kept apart from the public site (owner's request, Dec 2026): the
public site has no link, page or wording about it. Don't add a link to this
page anywhere on the public site.

Address: https://codewvansh.github.io/admin/ (this repository, `codewvansh/admin`,
served by GitHub Pages).

## How it works

- **Served by GitHub Pages** from this repository's `main` branch. It loads
  the public site's `css/site.css`, `data/tournament.js`, `js/core.js`,
  `js/live.js` and `js/standings.js` from the site's own address,
  `https://pramukhcup.ca/` (in `index.html` and `SITE` in `js/desk.js`), so
  the schedule, the teams and the way saves are laid over the file always
  match the site. Change those in the public site's repository,
  `Siddharth0903/pramukh-cup-2026`; this page follows. Until Dec 2026 it
  loaded them from `/pramukh-cup-2026/` on codewvansh.github.io; that
  stopped working when the site's repository moved to Siddharth0903 and
  pramukhcup.ca. The site must answer on https (GitHub Pages settings:
  Enforce HTTPS), or the browser blocks its files on this https page.
  Moving those files, or the site's address, breaks this page.
- **The PIN** (6 digits) is the password of the admin login in the
  organisers' Firebase project: user `pramukh-cup-admin@example.com` in
  Authentication > Users. That address is a login name, not a mailbox.
  Google checks the PIN when it's entered (`js/desk.js`, through the
  Identity Toolkit REST API); the PIN is not in this code. The sign-in lasts
  while the tab is open, and **Lock** ends it.
- **Setting the PIN** happens once, on this page: "First time here? Set
  the PIN" asks for 6 digits twice and makes that login with them. Once the
  login exists, Google refuses to make it again, so nobody can replace the
  PIN from the page; they're told a PIN is set and sent back to Unlock. The
  link hides itself on a phone once a PIN has worked there (it remembers
  only that, never the PIN). **To change the PIN** (or if it's forgotten):
  in the Firebase console, Authentication > Users, delete
  `pramukh-cup-admin@example.com`, then open this page and set it again.
- **Saving**: each change is written to the `live/state` document in Cloud
  Firestore through its REST API, with the sign-in's token, one save at a
  time. The database's rules (set in the Firebase console, shown in the
  public site's README.md) let only that login write, so nobody else can
  save, whatever they do with this page. The public site's `js/live.js`
  describes the document's fields.
- **"What visitors see"** is the real public site in a frame, listening to
  the database like every visitor's copy. It's a sheet at the bottom on
  phones and a column on wide screens.

## Using it on the day

1. Open the admin address and enter the PIN. (The very first time, tap
   "First time here? Set the PIN" instead.)
2. The page has two tabs, **Matches** and **Heroes**, which stay at the
   top while you scroll. The address remembers the tab (`#heroes`).
   **Now**, on Matches, shows the match being played and the next one. Its button ends
   the live match (Past) and starts the next (Live). **Undo** shows for a
   few seconds after.
3. Tap a match card to open it. The status buttons save at once. Each
   side's score has two boxes: runs/wickets (63/1) and overs (6.2). Fill in
   the overs whenever a side batted less than the full overs without being
   all out, above all a chase won early: the Standings' net run rate uses
   them. Empty overs count as the full overs, and so does all out, as
   CricHeroes does. They save together as "63/1 (6.2)". When the result
   says a side won by wickets, Save asks for that side's overs, so the
   Standings stay right without anyone typing the table in. Scores, the
   result, the CricHeroes link (and the final's two teams) save with
   **Save**. **Reset** takes the match back to what `data/tournament.js`
   says. For the CricHeroes link, open the match in the CricHeroes app,
   tap Share and copy, then tap **Paste** (or paste into the box): the
   whole share message is fine ("View Full Scorecard: https://chshare.link/
   ..."), only the link is kept, and a paste replaces what was in the box.
   Share links are fine: the site opens them in the CricHeroes app on
   Android too (the public site's `js/core.js`, `Cup.appLink`).
4. **Heroes** tab: after each match, take screenshots of the tournament's
   CricHeroes leaderboard (Leaderboard > Batting > Most runs, and Bowling >
   Most wickets). Tap **Read from screenshots** at the top and choose both;
   each goes to its cap. Add another screenshot of the same list if a
   player is hidden behind an ad. Each cap then lists its top five. Tap a
   player's pencil only to change that player, tap **Done**, then tap
   **Save** on each cap. A red row is a name that's in no squad: pick the
   player or remove the row. **Add a player** does it by hand.
5. The dot at the top turns green when it's connected and signed in.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page: top bar, `<main>` (drawn by `js/admin.js`), "What visitors see", and the scripts, the site's first. |
| `css/admin.css` | The admin parts only (PIN gate, Now, match cards, caps editor, preview). The site's own stylesheet loads first. |
| `js/desk.js` | Signing in with the PIN, saving to Firestore, and the preview frame. Replaces the site's `Cup.live` with the calls the page uses. `SITE` (the site's address), `ADMIN_EMAIL` and `PAGE` are at the top. |
| `js/admin.js` | The page itself: the PIN gate, the Matches and Heroes tabs, Now, the match cards, Heroes (**Read from screenshots**, and a list of up to five players per cap with a pencil to edit each), the help. |
| `js/shots.js` | **Read from screenshots** (owner's request, Dec 2026): reads CricHeroes leaderboard screenshots (Most runs and Most wickets in one go; each goes to its cap, which keeps its top five) on the phone with Tesseract (nothing is sent anywhere), matches the names to the squads (a letter or two read wrong still finds the player; the team line settles a name in more than one squad) and gives back rows for the editor. Orange: runs, and balls from runs and SR. Purple: wickets, runs given (wickets x Avg) and overs (runs / Eco), so the site's strike rate and economy are CricHeroes'. A name in no squad comes back highlighted for the admin to pick. Nothing is saved until **Save**. `Cup.shots.lastText` holds what was read, for checking in the browser console. |
| `vendor/tesseract/` | Tesseract (text recognition) for `js/shots.js`, kept here so match day doesn't depend on another server: about 7 MB is fetched the first time the button is used, then cached. See its README. |
| `js/main.js` | Starts it, redraws if the schedule's shape changes, and runs the preview sheet. |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are. |

## If something is wrong

- **"This page isn't connected to the database yet"**: `FIREBASE` in the
  public site's `js/live.js` is empty.
- **"That PIN isn't right" with the right PIN**: check the user's email in
  Authentication > Users is exactly `pramukh-cup-admin@example.com`. If
  there's no user there, no PIN has been set yet: use "Set the PIN".
- **"PIN sign-in isn't switched on yet"**: Authentication > Sign-in method >
  Email/Password > Enable.
- **"The Firebase project asks for more than 6 digits"**: Authentication >
  Settings > Password policy has extra rules switched on; take them off.
- **"The database didn't accept the save"**: the rules in Firestore > Rules
  are missing or have a typo.
- **The dot stays amber**: no internet, or Firestore isn't created yet.
