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
- **Award points by dragging:** drag a player card from the rail onto a revealed answer in the Top 10 list. The row lights up with the points it is worth (e.g. `#7 · +7 pts`); drop it and the player is attached to that answer with an avatar pill and the rank's points. Each player can hold one answer per question — dragging them to a different answer moves their points. Drag works with mouse, touch and pen.
- **Tap alternative:** tap a player card (it highlights), then tap the revealed answer they guessed. `Esc` cancels.
- **Undo:** click a player's pill on an answer to remove them from it. **Remove** (`×` on the card) deletes a player and their points; **Reset scores** zeroes everyone but keeps names and photos.
- Totals update in the rail as you go (leader in gold) and the final screen shows a podium with avatars. **Play again** resets reveals and points but keeps the players.

Players and their photos live in `localStorage` (`top10quiz:roster:v1`) so the same group is ready for the next quiz night. Scores are per quiz session in `sessionStorage`, so a refresh keeps them but a new tab starts with a clean score.

## Built-in quizzes

Two quizzes ship with the app and are installed into the library once (deleting them later doesn't bring them back):

- **2026-quizzen** — a 12-question general-knowledge quiz built around broad, guessable themes (as of 2026, with a Danish/global mix). Every question has 10 ranked answers and a source line shown under the prompt on the big screen:

  | # | Question | Theme |
  | --- | --- | --- |
  | 1 | Danmarks 10 største byer (2026) | Dansk · geografi (Danmarks Statistik) |
  | 2 | De 10 mest streamede sange i Danmark i 2026 | Dansk · musik (Spotify Wrapped DK) |
  | 3 | Verdens 10 mest folkerige lande (2026) | Global · geografi (FN, UN WPP 2024) |
  | 4 | De 10 mest indtjenende film nogensinde (2026) | Global · film (Box Office Mojo) |
  | 5 | De 10 mest streamede sange nogensinde på Spotify (2026) | Global · musik (Spotify) |
  | 6 | Forbes' 10 rigeste personer i verden (2026) | Global · erhverv (Forbes, marts 2026) |
  | 7 | Netflix' 10 mest sete serier nogensinde (2026) | Global · streaming (Netflix Tudum) |
  | 8 | De 10 mest abonnerede YouTube-kanaler i verden (2026) | Global · internet (Wikipedia/Social Blade) |
  | 9 | De 10 bedst sælgende computerspil nogensinde (2026) | Global · gaming (Wikipedia) |
  | 10 | Danmarks 10 største virksomheder (2026) | Dansk · erhverv (Børsen Top 1000) |
  | 11 | Danskernes 10 mest populære hunderacer (2025) | Dansk · dyr (Dansk Hunderegister) |
  | 12 | Folketingsvalget 2026: De 10 største partier | Dansk · politik (Danmarks Statistik, 24. marts 2026) |

  The themes are chosen so most people can name several likely top-10 entries even without knowing the exact ranking. Lists were compiled from public sources (Danmarks Statistik, Spotify, UN, Box Office Mojo, Forbes, Netflix Tudum, Wikipedia/Social Blade, Børsen, Dansk Hunderegister). Where sources tie, the note on the question explains the order (e.g. Tetris and Minecraft share 1st among best-selling games; Netflix ranks seasons separately). Double-check anything before the quiz night, and edit freely in the builder. Earlier editions of a built-in quiz are swapped out automatically if they were never edited.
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
