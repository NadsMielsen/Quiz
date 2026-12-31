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
| `S` | Toggle scoreboard |
| `F` | Toggle fullscreen |
| `Esc` | Close the scoreboard (or leave fullscreen) |

### Scoreboard (optional)

Open **Scores** in the top bar, add the players in the room, then tap the players who guessed an answer under that revealed row. Each tap awards that row's points (tap again to undo, tap another player to share the points). Totals and the final podium are automatic. Scores live in the browser tab's `sessionStorage`, so a refresh doesn't lose them but a new tab starts fresh.

## Sharing and moving quizzes

- **Share link** — the whole quiz is packed into the URL (`present.html#q=…`). Whoever opens it goes straight to Present mode and can choose *Save to my quizzes*.
- **Export / Import** — a quiz downloads as a `.json` file and can be imported again from the home page.
- Quizzes are stored in this browser's `localStorage`. Nothing is uploaded anywhere.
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
css/style.css   all styling (dark theme, responsive, presentation-first)
js/store.js     data model, localStorage library, import/export, share links, demo seed
js/ui.js        DOM helper, inline SVG icons, toast, confirm dialog, clipboard
js/home.js      home page logic
js/builder.js   builder logic
js/present.js   present mode logic (reveal, navigation, scoreboard, fullscreen)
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
