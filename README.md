# Top 10 Quiz

A small static web app for running Top 10 quizzes in a room. You create a quiz, put the **Present** screen on a TV or projector, and the quiz itself happens out loud:

- Each question hides a ranked Top 10 list (e.g. *Most-streamed songs on Spotify of all time*).
- Players guess something they think is on the list — without going over.
- A guess at **#10 scores 10 points**, #9 scores 9, … #1 scores 1. Anything outside the top 10 scores **0**.
- Closest to 10th place wins the round.

No account, no backend, no build step — plain HTML, CSS and JavaScript.

## Pages

| Page | What it does |
| --- | --- |
| `index.html` | Your quiz library (saved in this browser). Create, import, present, edit, copy share link, export, duplicate, delete. |
| `builder.html` | Create/edit a quiz: prompt, optional source/note, ten ranked answers (reorderable). Autosaves as you type. |
| `present.html` | The big-screen display: reveal answers one at a time (#1 → #10), optional scoreboard. |

## Presenting

1. Open a quiz with **Present** and press **Start quiz** (or `Space`).
2. Press `Space` / click **Reveal** to reveal the next rank, #1 first so the 10-pointer is saved for last. `Reveal all` (or `A`) skips ahead.
3. After a question, **Next question** (or `→`) moves on. After the last one, **Finish quiz** shows the final podium.

Keyboard shortcuts:

| Key | Action |
| --- | --- |
| `Space` | Start quiz / reveal next answer |
| `A` | Reveal all remaining answers |
| `←` / `→` | Previous / next question |
| `F` | Toggle fullscreen |
| `Esc` | Cancel a picked-up player / a drag (or leave fullscreen) |

### Players, avatars and points

The right-hand side is the **player rail** — it stays visible for the whole quiz.

- **Add players** with the field at the top of the rail. Each player gets a coloured initials avatar, or upload a photo with the camera button on their card (the photo is centre-cropped to a square and stored as a small thumbnail). Click the camera button again to replace it.
- **Award points by dragging:** drag a player (or team) card from the rail onto a revealed answer in the Top 10 list. The row lights up with the points it is worth (e.g. `#7 · +7 pts`); drop it and the contestant is attached to that answer with an avatar pill and the rank's points. Each contestant can hold one answer per question — dragging them to a different answer moves their points. Drag works with mouse, touch and pen.
- **Tap alternative:** tap a player/team card (it highlights), then tap the revealed answer they guessed. `Esc` cancels.
- **Undo:** click a contestant's pill on an answer to remove them from it. **Remove** (`×` on a solo player's card) deletes a player and their points; **Reset scores** zeroes everyone but keeps names, teams and photos.
- Totals update in the rail as you go (leader in gold) and the final screen shows a podium with avatars. **Play again** resets reveals and points but keeps the players and teams.

### Playing in teams

Every player stays registered in the rail, but players can be grouped into **teams** — and a team then plays as a single contestant:

- **Create a team** with **New team** at the bottom of the rail. Give it a name, tick the players who belong to it (players already on another team show that team's name and move over when ticked), and save. The team appears as its own card with a cluster of its members' avatars, and players who are on a team no longer have separate cards — they compete only as part of the team.
- **A team plays as one contestant:** drag/tap the team card onto one answer per question exactly like a player. Team points belong to the team; its members don't score individually while grouped.
- **Edit a team** with the button on its card: rename it, add or remove players, or **Dissolve team** (clears the team's points; its members go back to being individual players with the points they had before joining). A team left with no players is dissolved automatically on save. Player photos can be added or changed from the team dialog too.
- Players not on any team stay in the rail as solo contestants, so teams and solo players can play side by side.

Players (`top10quiz:roster:v1`, including each player's `teamId`) and teams (`top10quiz:teams:v1`) live in `localStorage`, so the same group and teams are ready for the next quiz night. Scores are per quiz session in `sessionStorage`, so a refresh keeps them but a new tab starts with a clean score.

## Built-in quizzes

Two quizzes ship with the app and are installed into the library once (deleting them later doesn't bring them back):

- **2026-quizzen** — a 10-question quiz where every list is a 2026 source (snapshot or year list), with a Danish/global mix and themes chosen so most people can name several likely top-10 entries:

  | # | Question | Theme |
  | --- | --- | --- |
  | 1 | Danmarks 10 største byer (2026) | Dansk · geografi (Danmarks Statistik, 1. januar 2026) |
  | 2 | De 10 mest streamede sange i Danmark i 2026 | Dansk · musik (Spotify Wrapped 2026) |
  | 3 | De 10 mest indtjenende film nogensinde (2026) | Global · film (Box Office Mojo, december 2026) |
  | 4 | Google: De 10 mest trendende søgninger i Danmark i 2026 | Dansk · internet (Google Danmark, 9. december 2026) |
  | 5 | Forbes' 10 rigeste personer i verden (2026) | Global · erhverv (Forbes World's Billionaires List 2026) |
  | 6 | Netflix' 10 mest sete serier nogensinde (2026) | Global · streaming (Netflix Tudum, 2026) |
  | 7 | De 10 bedst sælgende computerspil nogensinde (2026) | Global · gaming (Wikipedia, 2026) |
  | 8 | Danmarks 10 største virksomheder (2026) | Dansk · erhverv (Børsen Top 1000, 2026) |
  | 9 | De 10 mest streamede podcasts i Danmark i 2026 | Dansk · kultur (Spotify Wrapped 2026) |
  | 10 | Folketingsvalget 2026: De 10 største partier | Dansk · politik (Danmarks Statistik, 24. marts 2026) |

  Every question's source line is shown under the prompt on the big screen. Where sources tie or define things specially, the note says so (e.g. Tetris and Minecraft share 1st and Skyrim and The Witcher 3 share 9th among best-selling games; Netflix ranks seasons separately). Double-check anything before the quiz night, and edit freely in the builder. Earlier editions of a built-in quiz are swapped out automatically if they were never edited.
- **Demo quiz** — the original two-question example (illustrative data).

Built-in quizzes live in `data/builtin-quizzes.js`; add your own there if you want them shipped with the site.

## Sharing and moving quizzes

- **Share link** — the whole quiz is packed into the URL (`present.html#q=…`). Whoever opens it goes straight to Present mode and can choose *Save to my quizzes*.
- **Export / Import** — a quiz downloads as a `.json` file and can be imported again from the home page.
- Quizzes and the player roster (names + avatar photos) are stored in this browser's `localStorage`. Nothing is uploaded anywhere.
- The answers are in the page source, so this is not cheat-proof against someone who goes looking — fine for a living-room quiz.

## Run locally

No build step. Either open `index.html` directly, or serve the folder:

```powershell
python -m http.server 8000
# then http://localhost:8000/
```

## Host on GitHub Pages

1. Push this repository to GitHub (branch `main`).
2. Repo **Settings → Pages → Build and deployment**: Source **Deploy from a branch**, Branch **`main`**, folder **`/ (root)`**, Save.
3. The site is live at `https://<user>.github.io/Quiz/`.

All paths are relative, so it works fine from the `/Quiz/` sub-path.

## Project layout

```
index.html      home / quiz library
builder.html    quiz editor
present.html    presentation mode
data/builtin-quizzes.js  built-in quizzes (Året 2026 + demo), installed into the library once
css/style.css   all styling (dark theme, responsive, presentation-first)
js/store.js     data model, localStorage library + player roster, import/export, share links, demo seed
js/ui.js        DOM helper, inline SVG icons, toast, confirm dialog, clipboard, avatar image resizing
js/home.js      home page logic
js/builder.js   builder logic
js/present.js   present mode logic (reveal, navigation, player rail, drag & drop scoring, avatars, fullscreen)
```

### Quiz JSON format

```json
{
  "format": "top10quiz",
  "version": 1,
  "id": "q_abc123",
  "title": "Music quiz",
  "questions": [
    {
      "id": "qq_xyz789",
      "prompt": "Most-streamed songs on Spotify of all time",
      "note": "Source: Spotify, 2025",
      "items": ["#1 …", "#2 …", "#3 …", "#4 …", "#5 …", "#6 …", "#7 …", "#8 …", "#9 …", "#10 …"]
    }
  ]
}
```

`items` always has exactly 10 entries, ordered from #1 to #10.
