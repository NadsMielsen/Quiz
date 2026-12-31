# Top 10 Quiz

A small static web app for running quiz nights in a room — **Top 10 quizzes** and **emoji quizzes**. Put the **Present** screen on a TV or projector and the quiz itself happens out loud. Both quiz types share the same player rail: registered players, photos, teams and scores.

Top 10 rounds (the default quiz type):

- Each question hides a ranked Top 10 list (e.g. *Most-streamed songs on Spotify of all time*).
- Players guess something they think is on the list — without going over.
- A guess at **#10 scores 10 points**, #9 scores 9, … #1 scores 1. Anything outside the top 10 scores **0**.
- Closest to 10th place wins the round.

Emoji rounds (e.g. the built-in *Den store emoji-nytårsquiz 2026*):

- One emoji is revealed at a time; players guess what the emojis have in common.
- Each revealed emoji is worth a different amount: a correct answer on the **first emoji scores 4 points**, on the second 3, on the third 2 and on the fourth 1. Players/teams are added to the emoji they answered on (drag them onto it, like dropping them on a Top 10 row).
- Players or teams can also be docked points by hand (**−** / **+** on every card) — e.g. for a wrong guess.
- An **answer key** page lists every answer at a glance, so the host can check guesses on their phone.

No account, no backend, no build step — plain HTML, CSS and JavaScript.

## Pages

| Page | What it does |
| --- | --- |
| `index.html` | Your quiz library (saved in this browser). Create, import, present, edit, copy share link, open the answer key, export, duplicate, delete. |
| `builder.html` | Create/edit a Top 10 quiz: prompt, optional source/note, ten ranked answers (reorderable). Autosaves as you type. |
| `present.html` | The big-screen display for both quiz types: reveal Top 10 answers (#1 → #10) or emojis one at a time, with the player rail and scoreboard. |
| `key.html` | The **answer key**: every answer of a quiz at a glance, phone-friendly, for the host while presenting. |

## Presenting

1. Open a quiz with **Present** and press **Start quiz** (or `Space`).
2. Press `Space` / click **Reveal** to reveal the next rank, #1 first so the 10-pointer is saved for last. `Reveal all` (or `A`) skips ahead.
3. After a question, **Next question** (or `→`) moves on. After the last one, **Finish quiz** shows the final podium.

### Emoji quizzes

1. **Start quiz** (`Space`), then press `Space` / **Reveal emoji** to bring up the next emoji. Unrevealed emojis appear as sealed, striped slots; every revealed emoji shows what a correct answer on it is worth (`+4` on the 1st, `+3` on the 2nd, `+2` on the 3rd, `+1` on the 4th).
2. When a player or team knows the answer, **drag their card onto the emoji they answered on** (or tap the card, then tap that emoji) — the same idea as dropping them on a Top 10 row. They score what that emoji is worth and appear as a pill under the board, e.g. `Team 1 +4 · emoji 2`. You can still add someone to an earlier emoji after later ones are revealed (a correct answer on the 1st emoji is always 4 points). Each contestant can answer a question once: dropping them on another emoji moves them there and re-scores them; click a pill to take the points back.
3. When the fourth emoji is showing, `Space` reveals the answer (the question's category is shown above the board). `Reveal all` (or `A`) shows every emoji and the answer at once.

Keyboard shortcuts:

| Key | Action |
| --- | --- |
| `Space` | Start quiz / reveal next answer (emoji quizzes: next emoji, then the answer) |
| `A` | Reveal everything for the question |
| `←` / `→` | Previous / next question |
| `F` | Toggle fullscreen |
| `Esc` | Cancel a picked-up player / a drag (or leave fullscreen) |

### Answer key on your phone

Every quiz has a read-only **answer key** at `key.html` — all the answers at a glance, made for a phone screen:

- **Emoji quizzes:** questions grouped under their category, each with its emojis in reveal order and the answer text. **Top 10 quizzes:** the prompt, the source note and all ten answers in rank order.
- **Open it** from the library (the eye button on a quiz card, opens in a new tab), from the Present start screen (**Answer key**), or from the eye icon in the Present top bar while presenting. The key is numbered the same way as the Present screen ("Question 12 of 39").
- **To use it on your phone:** press **Copy link** on the answer-key page. The link packs the whole quiz into the URL (`key.html#q=…`), so it opens on any device — even for quizzes that only exist in your browser (like the built-in *Den store emoji-nytårsquiz 2026*). The built-ins are also installed automatically in any browser that opens the site: **My quizzes → eye button**.
- The key shows every answer — keep it to the host, not on the big screen.

### Players, avatars and points

The right-hand side is the **player rail** — it stays visible for the whole quiz.

- **Add players** with the field at the top of the rail. Each player gets a coloured initials avatar, or upload a photo with the camera button on their card (the photo is centre-cropped to a square and stored as a small thumbnail). Click the camera button again to replace it.
- **Award points by dragging:** drag a player (or team) card from the rail onto a revealed answer in the Top 10 list. The row lights up with the points it is worth (e.g. `#7 · +7 pts`); drop it and the contestant is attached to that answer with an avatar pill and the rank's points. Each contestant can hold one answer per question — dragging them to a different answer moves their points. Drag works with mouse, touch and pen.
- **Tap alternative:** tap a player/team card (it highlights), then tap the revealed answer they guessed. `Esc` cancels.
- **Undo:** click a contestant's pill on an answer to remove them from it. **Remove** (`×` on a solo player's card) deletes a player and their points; **Reset scores** zeroes everyone but keeps names, teams and photos.
- **Manual points (− / +):** every player and team card has **−** and **+** buttons around its score. Click them at any time to give −1 or +1 point by hand — e.g. −1 for a wrong guess. Scores can go negative, and the adjustment counts everywhere (rail, podium, stored session). While you click, the cards stay put; a second later the rail re-sorts by score.
- Totals update in the rail as you go (leader in gold) and the final screen shows a podium with avatars. **Play again** resets reveals and points but keeps the players and teams.

### Playing in teams

Every player stays registered in the rail, but players can be grouped into **teams** — and a team then plays as a single contestant:

- **Create a team** with **New team** at the bottom of the rail. Give it a name, tick the players who belong to it (players already on another team show that team's name and move over when ticked), and save. The team appears as its own card with a cluster of its members' avatars, and players who are on a team no longer have separate cards — they compete only as part of the team.
- **Shuffle into teams** with **Shuffle teams**: enter how many teams to make (1 to the number of players not on a team). All players who are not already on a team are shuffled with the browser's cryptographic random generator into that many new teams, split as evenly as possible (team sizes differ by at most one). Existing teams are left untouched.
- **A team plays as one contestant:** drag/tap the team card onto one answer per question exactly like a player. Team points belong to the team; its members don't score individually while grouped.
- **Edit a team** with the button on its card: rename it, add or remove players, or **Dissolve team** (clears the team's points; its members go back to being individual players with the points they had before joining). A team left with no players is dissolved automatically on save. Player photos can be added or changed from the team dialog too.
- Players not on any team stay in the rail as solo contestants, so teams and solo players can play side by side.

Players (`top10quiz:roster:v1`, including each player's `teamId`) and teams (`top10quiz:teams:v1`) live in `localStorage`, so the same group and teams are ready for the next quiz night. Scores are per quiz session in `sessionStorage`, so a refresh keeps them but a new tab starts with a clean score.

## Built-in quizzes

Built-in quizzes ship with the app and are installed into the library once (deleting them later doesn't bring them back):

- **2026-quizzen** — a 12-question quiz where every list is a 2026 source (snapshot or year list), with a Danish/global mix and themes chosen so most people can name several likely top-10 entries:

  | # | Question | Theme |
  | --- | --- | --- |
  | 1 | Danmarks 10 største byer (2026) | Dansk · geografi (Danmarks Statistik, 1. januar 2026) |
  | 2 | De 10 mest streamede sange i Danmark i 2026 | Dansk · musik (Spotify Wrapped 2026) |
  | 3 | De 10 mest indtjenende film nogensinde (2026) | Global · film (Box Office Mojo, december 2026) |
  | 4 | Google: De 10 mest trendende søgninger i Danmark i 2026 | Dansk · internet (Google Danmark, 9. december 2026) |
  | 5 | Forbes' 10 rigeste personer i verden (2026) | Global · erhverv (Forbes World's Billionaires List 2026) |
  | 6 | Netflix' 10 mest sete serier i de første 91 dage (2026) | Global · streaming (Netflix Tudum, 2026 — visninger i første 91 dage) |
  | 7 | Circana: De 10 bedst sælgende spil i USA i 2026 | USA · gaming (Circana, 4. januar-28. november 2026 — dollarsalg) |
  | 8 | Danmarks 10 største virksomheder (2026) | Dansk · erhverv (Børsen Top 1000, 2026) |
  | 9 | De 10 mest streamede podcasts i Danmark i 2026 | Dansk · kultur (Spotify Wrapped 2026) |
  | 10 | Folketingsvalget 2026: De 10 største partier | Dansk · politik (Danmarks Statistik, 24. marts 2026) |
  | 11 | Sinfuls 10 frækkeste byer i 2026 | Dansk · sex & forbrug (Sinful, Året der gik 2026 — sexlegetøj pr. indbygger) |
  | 12 | FindErotik: De 10 mest søgte ord om sexlegetøj og lingeri i Danmark (2026) | Dansk · sex & internet (FindErotik Indblik, Danskernes sexliv i tal 2026 — Google-søgedata) |

  Every question's source line is shown under the prompt on the big screen, so it must never name an answer (or say that several entries share a rank). Entries deliberately left out of a list for a specific reason go in the optional **Not in the list** field instead, shown in small red text under the source (e.g. that Google gives no search figures for “vibrator” and “dildo”, so they cannot appear in that top 10). Double-check anything before the quiz night, and edit freely in the builder. Earlier editions of a built-in quiz are swapped out automatically if they were never edited.
- **Den store emoji-nytårsquiz 2026** — an **emoji quiz** with 39 rebuses in four categories (*Det så og lyttede vi til* · *Det handler om politik & samfund* · *Det sport & godt* · *Det var talk of the town*), imported from the deck and answer sheet by Nicolai Adamsen & Stine Olsen. Every question has four emojis and an answer headline; where the deck used an emoji picture (flags, newer emojis) the picture ships in `assets/emoji/`. Emoji quizzes can be presented, shared, exported, duplicated and deleted like any other quiz; they are not edited in the Top 10 builder (their card has no **Edit** button, and opening `builder.html?id=…` redirects to Present), so a built-in emoji edition is replaced by bumping its `id`/`replaces` like the 2026 quiz.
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

GitHub Pages caches CSS and JS for 10 minutes (`Cache-Control: max-age=600`). The HTML pages load their assets with a `?v=…` query string, so when you change any CSS or JS file, bump that string in all HTML files (`index.html`, `builder.html`, `present.html`, `key.html`) to make returning browsers fetch the new version immediately.

## Project layout

```
index.html      home / quiz library
builder.html    quiz editor (Top 10 quizzes)
present.html    presentation mode (Top 10 and emoji quizzes)
key.html        answer key for the host — every answer at a glance (phone-friendly; also opened via key.html#q=… links)
data/builtin-quizzes.js  built-in quizzes (2026-quizzen, emoji quiz), installed into the library once
assets/emoji/   emoji pictures used by the emoji quiz (img: tokens in the quiz data)
css/style.css   all styling (dark theme, responsive, presentation-first)
js/store.js     data model (top10 + emoji quizzes), localStorage library + player roster + teams, import/export, share links + answer-key links
js/ui.js        DOM helper, inline SVG icons, toast, confirm dialog, clipboard, avatar image resizing
js/home.js      home page logic (library cards, tools incl. answer key)
js/builder.js   builder logic
js/key.js       answer key page (emoji quiz grouped by category; Top 10 lists)
js/present.js   present mode logic (reveal, emoji board with per-emoji targets, navigation, player rail, teams, drag & drop scoring, manual ± points, avatars, fullscreen)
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
      "excluded": "Optional: something left out of the list, and why (shown in red under the source)",
      "items": ["#1 …", "#2 …", "#3 …", "#4 …", "#5 …", "#6 …", "#7 …", "#8 …", "#9 …", "#10 …"]
    }
  ]
}
```

`items` always has exactly 10 entries, ordered from #1 to #10. `note` is the source line, and `excluded` is an optional extra line for entries deliberately left out of the top 10.

### Emoji quiz JSON format

Emoji quizzes use the same envelope with `"type": "emoji"`:

```json
{
  "format": "top10quiz",
  "version": 1,
  "id": "q_emoji123",
  "type": "emoji",
  "title": "Den store emoji-nytårsquiz 2026",
  "credit": "Emoji rebuses by Nicolai Adamsen & Stine Olsen",
  "questions": [
    {
      "id": "qq_emoji_29",
      "category": "Det sport & godt",
      "emojis": ["🍝", "img:mountain.png", "img:wing.png", "img:cyclist.png"],
      "answer": "Jonas Vingegaard vinder Giro d’Italia som den første dansker."
    }
  ]
}
```

- `type` is `"top10"` (the default when omitted) or `"emoji"`.
- `credit` is an optional line under the title on the start screen.
- `emojis` holds 1–8 tokens in reveal order: a literal emoji, or `img:<file>` for a bundled picture in `assets/emoji/`.
- `category` is optional and shown above the board; `answer` is the headline revealed at the end.
- Scoring: with N emojis, a correct answer on the k-th emoji scores N − k + 1 points (at least 1). A contestant can only be added to an emoji that has been revealed, and only once per question (moving them to another emoji re-scores them).
- Session state for emoji quizzes lives in the same session object (`emoji: { <questionIndex>: { shown, answer, solves: [{ id, pts, shown }] } }`, where `shown` on a solve is the 1-based number of the emoji it was scored on); manual ± points are stored in `adjust: { <contestantId>: n }` for both quiz types.
- The answer key (`key.html`) is derived from the same quiz data; `QuizStore.keyLink(quiz)` builds its `key.html#q=…` link.
