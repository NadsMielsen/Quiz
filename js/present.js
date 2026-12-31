/* Top 10 Quiz — present mode: big-screen display, reveal, persistent player rail
   and drag-and-drop scoring (drag a player onto the answer they guessed). */
(function () {
  'use strict';
  const { h, icon, toast, confirmDialog } = UI;
  const Store = QuizStore;

  const app = document.getElementById('app');
  const avatarInput = document.getElementById('avatar-file');
  const SEALED_WIDTHS = ['42%', '34%', '48%', '32%', '40%', '36%', '46%', '34%', '38%', '44%'];
  const HINT_DEFAULT = 'Drag a player or team onto the answer they guessed — or tap one, then tap the answer.';
  const HINT_EMOJI = 'Drag a player or team onto the emoji they answered on — or tap one, then tap the emoji.';

  let quiz = null;
  let shared = false;
  let state = null;
  let roster = [];            // players + avatar photos + teamId (persisted in localStorage)
  let teams = [];             // teams {id, name}; a team plays as one contestant
  let sessionKey = null;
  let armedPlayerId = null;   // contestant (player or team) picked with a click, waiting for an answer tap
  let drag = null;            // pointer drag in progress
  let photoTargetId = null;   // player whose photo is being chosen
  let teamDialogCloser = null; // closes the open team dialog (null when none is open)
  let resortTimer = null;     // delayed re-sort of the rail after manual ± clicks

  // =====================================================================
  // Boot: resolve the quiz (from a share link or from the local library)
  // =====================================================================
  function boot() {
    const match = (location.hash || '').match(/(?:^#|&)q=([^&]+)/);
    if (match) {
      let code = match[1];
      try { code = decodeURIComponent(code); } catch (e) { /* keep raw */ }
      quiz = Store.decodeQuiz(code);
      if (!quiz) {
        return showError('That share link looks broken', 'The link does not contain a valid quiz. Ask for a new link, or head back to your own quizzes.');
      }
      shared = true;
    } else {
      const id = new URLSearchParams(location.search).get('id');
      quiz = id ? Store.getQuiz(id) : null;
      if (!quiz) {
        return showError('Quiz not found', 'It may have been deleted from this browser. Head back to your quizzes and pick another one.');
      }
    }

    const check = Store.validateQuiz(quiz);
    if (!check.ok) {
      if (shared) return showError('This shared quiz isn’t ready', 'Some answers are missing from the link. Ask the sender to finish the quiz and share it again.');
      return showError('This quiz isn’t ready yet', check.issues.join(' ') + ' Finish it in the builder first.', quiz.id);
    }

    sessionKey = 'top10quiz:session:v1:' + (shared ? 'shared:' : '') + quiz.id;
    roster = Store.listPlayers();
    teams = Store.listTeams();
    // Drop team links whose team no longer exists
    let fixedLinks = false;
    for (const p of roster) {
      if (p.teamId && !teams.some(t => t.id === p.teamId)) { p.teamId = ''; fixedLinks = true; }
    }
    if (fixedLinks) Store.savePlayers(roster);
    state = loadSession();

    app.addEventListener('click', onClick);
    app.addEventListener('submit', onSubmit);
    app.addEventListener('pointerdown', onPointerDown);
    app.addEventListener('dragstart', e => e.preventDefault()); // no native image/link drags
    avatarInput.addEventListener('change', onAvatarFileChosen);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);

    render();
  }

  // =====================================================================
  // Session state (kept in sessionStorage so a refresh doesn't lose the game)
  // =====================================================================
  // Session shape:
  //   revealed / assignments : Top 10 quiz (which rows are open, who is on which answer)
  //   emoji                  : emoji quiz progress per question { shown, answer, solves: [{ id, pts, shown }] }
  //   adjust                 : manual ± points per contestant id (both quiz types)
  function defaultSession() {
    return { view: 'start', qIndex: 0, revealed: {}, assignments: {}, adjust: {}, emoji: {} };
  }

  function loadSession() {
    const d = defaultSession();
    try {
      const raw = JSON.parse(sessionStorage.getItem(sessionKey) || 'null');
      if (!raw || typeof raw !== 'object') return d;
      if (raw.view === 'start' || raw.view === 'quiz' || raw.view === 'end') d.view = raw.view;
      d.qIndex = Math.min(Math.max(parseInt(raw.qIndex, 10) || 0, 0), quiz.questions.length - 1);

      d.revealed = {};
      for (let qi = 0; qi < quiz.questions.length; qi++) {
        const arr = raw.revealed && Array.isArray(raw.revealed[qi]) ? raw.revealed[qi] : [];
        d.revealed[qi] = Array.from({ length: 10 }, (_, i) => arr[i] === true);
      }

      // Assignments may belong to a team or to a solo player (players on a team don't compete alone)
      const ids = new Set(teams.map(t => t.id));
      for (const p of roster) if (!p.teamId) ids.add(p.id);
      const clean = {};
      if (raw.assignments && typeof raw.assignments === 'object') {
        for (const key of Object.keys(raw.assignments)) {
          const m = key.match(/^(\d+):(\d+)$/);
          if (!m) continue;
          const qi = +m[1], ii = +m[2];
          if (qi >= quiz.questions.length || ii > 9 || !Array.isArray(raw.assignments[key])) continue;
          const list = raw.assignments[key].filter(pid => ids.has(pid));
          if (list.length) clean[key] = list;
        }
      }
      d.assignments = clean;

      // Manual ± adjustments typed in by the host, keyed by contestant id
      d.adjust = {};
      if (raw.adjust && typeof raw.adjust === 'object') {
        for (const id of Object.keys(raw.adjust)) {
          if (!ids.has(id)) continue;
          const n = Math.trunc(Number(raw.adjust[id]));
          if (n && isFinite(n)) d.adjust[id] = Math.max(-999, Math.min(999, n));
        }
      }

      // Emoji quiz progress: how many emojis are shown, whether the answer is revealed, who solved it and for how much
      d.emoji = {};
      if (quiz.type === 'emoji' && raw.emoji && typeof raw.emoji === 'object') {
        for (const key of Object.keys(raw.emoji)) {
          const qi = parseInt(key, 10);
          if (!(qi >= 0 && qi < quiz.questions.length)) continue;
          const r = raw.emoji[key];
          if (!r || typeof r !== 'object') continue;
          const max = quiz.questions[qi].emojis.length;
          const shown = Math.min(Math.max(parseInt(r.shown, 10) || 0, 0), max);
          const solves = [];
          if (Array.isArray(r.solves)) {
            for (const s of r.solves) {
              if (!s || typeof s !== 'object' || !ids.has(s.id) || solves.some(x => x.id === s.id)) continue;
              const pts = Math.trunc(Number(s.pts));
              const after = Math.min(Math.max(parseInt(s.shown, 10) || 1, 1), Math.max(max, 1));
              solves.push({ id: s.id, pts: isFinite(pts) ? Math.max(-99, Math.min(99, pts)) : 1, shown: after });
            }
          }
          d.emoji[qi] = { shown: shown, answer: r.answer === true, solves: solves };
        }
      }
      return d;
    } catch (e) {
      return d;
    }
  }

  function saveSession() {
    try { sessionStorage.setItem(sessionKey, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  // =====================================================================
  // Small helpers
  // =====================================================================
  function currentQuestion() { return quiz.questions[state.qIndex]; }

  function revealedOf(qi) {
    if (!state.revealed[qi]) state.revealed[qi] = Array(10).fill(false);
    return state.revealed[qi];
  }

  function allRevealed(qi) { return revealedOf(qi).every(Boolean); }

  function nextHidden(qi) { return revealedOf(qi).indexOf(false); }

  function isTyping(t) {
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  // ---------- roster, teams + scoring ----------
  function playerById(id) { return roster.find(p => p.id === id) || null; }
  function teamById(id) { return teams.find(t => t.id === id) || null; }
  function teamMembers(teamId) { return roster.filter(p => p.teamId === teamId); }

  /**
   * Contestants are who compete: every team, plus every player who is not on a team.
   * A team plays as a single contestant (one answer per question, own score).
   */
  function contestantById(id) {
    const team = teamById(id);
    if (team) return { id: team.id, kind: 'team', name: team.name, team: team, members: teamMembers(team.id) };
    const player = playerById(id);
    if (player && !player.teamId) return { id: player.id, kind: 'player', name: player.name, player: player };
    return null;
  }

  /** A contestant's score: Top 10 answers + emoji solves + manual ± adjustments. */
  function totalFor(contestantId) {
    let total = 0;
    for (const key of Object.keys(state.assignments)) {
      if (state.assignments[key].includes(contestantId)) total += parseInt(key.split(':')[1], 10) + 1;
    }
    for (const key of Object.keys(state.emoji || {})) {
      const st = state.emoji[key];
      if (st && Array.isArray(st.solves)) {
        for (const s of st.solves) if (s.id === contestantId) total += s.pts;
      }
    }
    total += (state.adjust && state.adjust[contestantId]) || 0;
    return total;
  }

  /** Teams and solo players together, highest score first (ties keep creation/add order). */
  function contestantList() {
    const list = [];
    let order = 0;
    for (const t of teams) {
      list.push({ id: t.id, kind: 'team', name: t.name, team: t, members: teamMembers(t.id), total: totalFor(t.id), order: order++ });
    }
    for (const p of roster) {
      if (p.teamId) continue;
      list.push({ id: p.id, kind: 'player', name: p.name, player: p, total: totalFor(p.id), order: order++ });
    }
    return list.sort((a, b) => b.total - a.total || a.order - b.order);
  }

  /** Rank index (0-based) this contestant is assigned to in question qi, or -1. */
  function assignedIndexFor(qi, playerId) {
    for (let i = 0; i < 10; i++) {
      const ids = state.assignments[qi + ':' + i];
      if (ids && ids.includes(playerId)) return i;
    }
    return -1;
  }

  /** Awards answer ii (0-based) of question qi to a contestant (solo player or team). Each contestant can hold one answer per question. */
  function assignPlayer(qi, ii, playerId) {
    if (!contestantById(playerId)) return;
    if (qi !== state.qIndex || ii < 0 || ii > 9) return;
    if (!revealedOf(qi)[ii]) return; // only revealed answers can be awarded
    for (let i = 0; i < 10; i++) {
      if (i === ii) continue;
      const k = qi + ':' + i;
      if (state.assignments[k]) {
        const left = state.assignments[k].filter(x => x !== playerId);
        if (left.length) state.assignments[k] = left; else delete state.assignments[k];
      }
    }
    const key = qi + ':' + ii;
    const cur = state.assignments[key] || [];
    if (!cur.includes(playerId)) cur.push(playerId);
    state.assignments[key] = cur;
    saveSession();
    refreshList(-1);
    refreshRoster();
  }

  function unassignPlayer(key, playerId) {
    if (!state.assignments[key]) return;
    const left = state.assignments[key].filter(x => x !== playerId);
    if (left.length) state.assignments[key] = left; else delete state.assignments[key];
    saveSession();
    refreshList(-1);
    refreshRoster();
  }

  /** Manual ± adjustment (e.g. −1 for a wrong answer). Any contestant can go below zero. */
  function adjustScore(contestantId, delta) {
    if (!contestantById(contestantId)) return;
    if (!state.adjust) state.adjust = {};
    const next = (state.adjust[contestantId] || 0) + delta;
    if (next) state.adjust[contestantId] = next; else delete state.adjust[contestantId];
    saveSession();
    // Keep the cards where they are while the host clicks ± a few times, then re-sort by score.
    refreshRoster({ keepOrder: true });
    clearTimeout(resortTimer);
    resortTimer = setTimeout(() => {
      resortTimer = null;
      if (!drag && state && state.view === 'quiz') refreshRoster();
    }, 1100);
  }

  // ---------- emoji quiz ----------
  function isEmojiQuiz() { return quiz.type === 'emoji'; }

  /** Link to the phone-friendly answer key — the quiz is packed into the URL, so it works on any device. */
  function keyHref() { return 'key.html#q=' + Store.encodeQuiz(quiz); }

  /** Per-question emoji progress: how many emojis are shown, is the answer revealed, who has answered. */
  function emojiState(qi) {
    if (!state.emoji) state.emoji = {};
    const max = quiz.questions[qi].emojis.length;
    if (!state.emoji[qi]) state.emoji[qi] = { shown: 0, answer: false, solves: [] };
    const st = state.emoji[qi];
    if (typeof st.shown !== 'number' || st.shown < 0) st.shown = 0;
    if (st.shown > max) st.shown = max;
    if (!Array.isArray(st.solves)) st.solves = [];
    return st;
  }

  /**
   * Points for answering on emoji number `emojiNo` (1-based): the 1st emoji is worth 4, the 2nd 3,
   * the 3rd 2 and the 4th 1 — in general total − emojiNo + 1 (at least 1).
   * A solve stores the emoji it was scored on in `shown`.
   */
  function emojiPointsAt(qi, emojiNo) {
    if (emojiNo < 1) return 0;
    const total = quiz.questions[qi].emojis.length;
    return Math.max(1, total - emojiNo + 1);
  }

  /**
   * Emoji quiz: add a contestant to the emoji they answered on (1-based, must be revealed).
   * Each contestant answers a question once — dropping them on another emoji moves them there
   * and their points become what that emoji is worth.
   */
  function assignEmoji(contestantId, emojiNo) {
    if (!isEmojiQuiz() || !contestantById(contestantId)) return;
    const qi = state.qIndex;
    const st = emojiState(qi);
    emojiNo = parseInt(emojiNo, 10);
    if (!(emojiNo >= 1 && emojiNo <= st.shown)) return;
    const pts = emojiPointsAt(qi, emojiNo);
    const existing = st.solves.find(s => s.id === contestantId);
    if (existing) {
      if (existing.shown === emojiNo) return;
      existing.shown = emojiNo;
      existing.pts = pts;
    } else {
      st.solves.push({ id: contestantId, pts: pts, shown: emojiNo });
    }
    saveSession();
    refreshEmoji(-1);
    refreshRoster();
  }

  function unassignEmoji(contestantId) {
    const st = emojiState(state.qIndex);
    const left = st.solves.filter(s => s.id !== contestantId);
    if (left.length === st.solves.length) return;
    st.solves = left;
    saveSession();
    refreshEmoji(-1);
    refreshRoster();
  }

  /** Removes a contestant's emoji solves and manual adjustment (when a team is dissolved or a player deleted). */
  function dropContestantFromScoring(id) {
    for (const key of Object.keys(state.emoji || {})) {
      const st = state.emoji[key];
      if (st && Array.isArray(st.solves)) st.solves = st.solves.filter(s => s.id !== id);
    }
    if (state.adjust) delete state.adjust[id];
  }

  // ---------- avatars ----------
  function initialsOf(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function hueFor(text) {
    let hsh = 0;
    const s = String(text || '?');
    for (let i = 0; i < s.length; i++) hsh = (hsh * 31 + s.charCodeAt(i)) % 360;
    return hsh;
  }

  /** Avatar element: photo when the player has one, otherwise coloured initials. */
  function avatarEl(player, cls) {
    const el = h('span', { class: 'avatar' + (cls ? ' ' + cls : '') + (player.photo ? ' has-photo' : '') });
    el.style.setProperty('--av-hue', String(hueFor(player.name)));
    if (player.photo) {
      el.appendChild(h('img', { src: player.photo, alt: '', draggable: false }));
    } else {
      el.appendChild(h('span', { class: 'avatar-initials' }, initialsOf(player.name)));
    }
    return el;
  }

  /** Team avatar: up to three overlapping member avatars, a "+N" chip, or a placeholder when empty. */
  function teamClusterEl(members, cls) {
    cls = cls || 'avatar-md';
    const wrap = h('span', { class: 'avatar-cluster' });
    const shown = members.slice(0, 3);
    if (!shown.length) {
      wrap.appendChild(h('span', { class: 'avatar avatar-md team-empty', title: 'No players on this team yet' }, icon('users', 16)));
      return wrap;
    }
    for (const m of shown) wrap.appendChild(avatarEl(m, cls));
    if (members.length > shown.length) wrap.appendChild(h('span', { class: 'cluster-more' }, '+' + (members.length - shown.length)));
    return wrap;
  }

  /** Avatar for a contestant: the player's avatar, or the team cluster. */
  function contestantAvatarEl(c, cls) {
    if (!c) return null;
    if (c.kind === 'team') return teamClusterEl(c.members || [], cls || 'avatar-md');
    return avatarEl(c.player, cls);
  }

  // =====================================================================
  // Views
  // =====================================================================
  function render() {
    document.title = (quiz.title || 'Untitled quiz') + ' · ' + (isEmojiQuiz() ? 'Emoji Quiz' : 'Top 10 Quiz');
    app.innerHTML = '';
    if (state.view === 'start') app.appendChild(viewStart());
    else if (state.view === 'end') app.appendChild(viewEnd());
    else {
      app.appendChild(viewQuiz());
      updateArmedUi();
    }
  }

  function scorePill(rankLabel, ptsLabel, cls) {
    return h('span', { class: 'score-pill' + (cls ? ' ' + cls : '') },
      h('span', { class: 'pill-rank' }, rankLabel),
      h('span', null, ptsLabel)
    );
  }

  function viewStart() {
    return isEmojiQuiz() ? viewStartEmoji() : viewStartTop10();
  }

  function viewStartEmoji() {
    const n = quiz.questions.length;
    const maxN = Math.max(1, ...quiz.questions.map(q => (q.emojis || []).length));
    const strip = h('div', { class: 'scoring-strip' });
    for (let k = 1; k <= maxN; k++) {
      const pts = Math.max(1, maxN - k + 1);
      const label = k === 1 ? '1st emoji' : k === 2 ? '2nd emoji' : k === 3 ? '3rd emoji' : k + 'th emoji';
      strip.appendChild(scorePill(label, pts + (pts === 1 ? ' pt' : ' pts'), k === 1 ? 'hot' : ''));
    }
    const rule = maxN === 4
      ? ['they score ', h('strong', null, '4 points on the first emoji'), ', 3 on the second, 2 on the third and 1 on the fourth']
      : ['they score ', h('strong', null, maxN + ' points on the first emoji'), ', one point less for each later emoji'];
    return h('div', { class: 'start-screen' },
      h('p', { class: 'eyebrow' }, 'Emoji quiz'),
      h('h1', { class: 'start-title' }, quiz.title || 'Untitled quiz'),
      quiz.credit ? h('p', { class: 'start-credit' }, quiz.credit) : null,
      h('p', { class: 'start-sub' }, n === 1 ? '1 question' : n + ' questions'),
      strip,
      h('p', { class: 'rules-line' },
        'One emoji is revealed at a time. When a player or team knows what the emojis have in common, drag them onto the emoji they answered on: ',
        rule,
        '. A ', h('strong', null, 'wrong guess'), ' can be penalised with the ', h('strong', null, '− button'), ' on the player card.'
      ),
      h('button', { class: 'btn btn-primary start-btn', type: 'button', 'data-action': 'start' },
        'Start quiz', icon('play', 22), h('kbd', null, 'Space')
      ),
      h('p', { class: 'start-foot' },
        'Tip: press ', h('kbd', null, 'F'), ' for fullscreen. Once the quiz starts, Space reveals the next emoji.'
      ),
      h('div', { class: 'start-links' },
        h('a', {
          class: 'btn btn-ghost btn-sm', id: 'start-key-link', href: keyHref(), target: '_blank', rel: 'noopener',
          title: 'Open the answer key in a new tab — or copy its link on the next page to use it on your phone',
        }, icon('eye', 15), 'Answer key'),
        shared
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-action': 'save-shared' }, icon('download', 15), 'Save to my quizzes')
          : null
      )
    );
  }

  function viewStartTop10() {
    const n = quiz.questions.length;
    const strip = h('div', { class: 'scoring-strip' },
      scorePill('#10', '10 pts', 'hot'),
      scorePill('#9', '9 pts'),
      scorePill('#8', '8 pts'),
      h('span', { class: 'score-pill more' }, '…'),
      scorePill('#1', '1 pt'),
      scorePill('#11+', '0 pts', 'over')
    );
    return h('div', { class: 'start-screen' },
      h('p', { class: 'eyebrow' }, 'Top 10 Quiz'),
      h('h1', { class: 'start-title' }, quiz.title || 'Untitled quiz'),
      h('p', { class: 'start-sub' }, n === 1 ? '1 question' : n + ' questions'),
      strip,
      h('p', { class: 'rules-line' },
        'Each player guesses something they think is on the list. A guess at ', h('strong', null, '#10 scores 10 points'),
        ', #9 scores 9, and so on — while anything ', h('strong', null, 'outside the top 10 scores nothing'),
        '. Get as close to 10th place as you can without going over.'
      ),
      h('button', { class: 'btn btn-primary start-btn', type: 'button', 'data-action': 'start' },
        'Start quiz', icon('play', 22), h('kbd', null, 'Space')
      ),
      h('p', { class: 'start-foot' },
        'Tip: press ', h('kbd', null, 'F'), ' for fullscreen. Once the quiz starts, drag players or teams onto the answers they guessed.'
      ),
      h('div', { class: 'start-links' },
        h('a', {
          class: 'btn btn-ghost btn-sm', id: 'start-key-link', href: keyHref(), target: '_blank', rel: 'noopener',
          title: 'Open the answer key in a new tab — or copy its link on the next page to use it on your phone',
        }, icon('eye', 15), 'Answer key'),
        shared
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-action': 'save-shared' }, icon('download', 15), 'Save to my quizzes')
          : null
      )
    );
  }

  function viewEnd() {
    const players = contestantList();
    const body = [];
    if (players.length) {
      const top = players[0].total;
      const winners = players.filter(p => p.total === top && top > 0);
      body.push(h('div', { class: 'podium' },
        players.map((p, i) => h('div', { class: 'podium-row' + (i === 0 && top > 0 ? ' winner' : '') },
          h('span', { class: 'podium-rank' }, String(i + 1)),
          contestantAvatarEl(p, 'avatar-sm'),
          h('span', { class: 'podium-name' }, p.name),
          h('span', { class: 'podium-pts' }, p.total + ' pts')
        ))
      ));
      body.push(h('p', { class: 'rules-line' },
        winners.length
          ? [h('strong', null, winners.map(p => p.name).join(' & ') + (winners.length > 1 ? ' tie' : ' wins') + '!')]
          : 'No points on the board this time.'
      ));
    } else {
      body.push(h('p', { class: 'rules-line' }, 'That was the last question. Tally the points in the room and crown a winner!'));
    }
    return h('div', { class: 'end-screen' },
      h('p', { class: 'eyebrow' }, 'Quiz complete'),
      h('h1', { class: 'end-title' }, quiz.title || 'Untitled quiz'),
      body,
      h('div', { class: 'end-actions' },
        h('button', { class: 'btn btn-primary', type: 'button', 'data-action': 'play-again' }, icon('reset', 18), 'Play again'),
        h('a', { class: 'btn btn-ghost', href: 'index.html' }, icon('home', 18), 'My quizzes'),
        shared
          ? h('button', { class: 'btn btn-ghost', type: 'button', 'data-action': 'save-shared' }, icon('download', 18), 'Save quiz')
          : null
      )
    );
  }

  function viewQuiz() {
    return h('div', { class: 'present-shell' + (isEmojiQuiz() ? ' emoji-mode' : '') },
      topBar(),
      isEmojiQuiz() ? emojiMain(-1) : mainArea(),
      isEmojiQuiz() ? emojiControls() : controlsArea(),
      playerRail()
    );
  }

  function isFullscreen() { return !!document.fullscreenElement; }

  function topBar() {
    return h('header', { class: 'present-top' },
      h('div', { class: 'present-top-left' },
        h('button', { class: 'icon-btn', type: 'button', 'data-action': 'exit', title: 'Exit to my quizzes', 'aria-label': 'Exit to my quizzes' }, icon('home', 18)),
        h('span', { class: 'present-quiz-title' }, quiz.title || 'Untitled quiz')
      ),
      progressEl(),
      h('div', { class: 'present-top-right' },
        h('a', {
          class: 'icon-btn', id: 'key-btn', href: keyHref(), target: '_blank', rel: 'noopener',
          title: 'Answer key — opens in a new tab (copy its link to use it on your phone)',
          'aria-label': 'Open the answer key in a new tab',
        }, icon('eye', 18)),
        h('button', {
          class: 'icon-btn', id: 'fs-btn', type: 'button', 'data-action': 'fullscreen',
          title: 'Fullscreen (F)', 'aria-label': 'Toggle fullscreen',
        }, icon(isFullscreen() ? 'minimize' : 'maximize', 18))
      )
    );
  }

  /** A question counts as done on the progress dots: all rows open (Top 10) or the answer revealed (emoji). */
  function questionDone(i) {
    if (isEmojiQuiz()) {
      const st = state.emoji && state.emoji[i];
      return !!(st && (st.answer || st.shown >= quiz.questions[i].emojis.length));
    }
    return allRevealed(i);
  }

  function progressEl() {
    const total = quiz.questions.length;
    const dots = h('div', { class: 'progress-dots' + (total > 16 ? ' dense' : '') });
    for (let i = 0; i < total; i++) {
      dots.appendChild(h('i', { class: i === state.qIndex ? 'current' : (questionDone(i) ? 'done' : '') }));
    }
    return h('div', { class: 'present-progress', id: 'present-progress' },
      h('span', { class: 'progress-label' }, 'Question ' + (state.qIndex + 1) + ' of ' + total),
      dots
    );
  }

  function mainArea() {
    const q = currentQuestion();
    return h('main', { class: 'present-main' },
      h('h1', { class: 'present-prompt' }, q.prompt || 'Untitled question'),
      q.note ? h('p', { class: 'present-note' }, q.note) : null,
      q.excluded ? h('p', { class: 'present-excluded' }, q.excluded) : null,
      listEl(-1)
    );
  }

  /** Player pills shown on a revealed row for everyone assigned to that answer. */
  function rowPlayersEl(qi, ii) {
    const ids = state.assignments[qi + ':' + ii];
    if (!ids || !ids.length) return null;
    const wrap = h('span', { class: 'row-players' });
    for (const id of ids) {
      const c = contestantById(id);
      if (!c) continue;
      wrap.appendChild(h('button', {
        class: 'row-player', type: 'button',
        'data-action': 'unassign', 'data-key': qi + ':' + ii, 'data-player': id,
        title: 'Remove ' + c.name + ' from #' + (ii + 1) + ' (−' + (ii + 1) + (ii === 0 ? ' pt' : ' pts') + ')',
        'aria-label': 'Remove ' + c.name + ' from number ' + (ii + 1),
      }, contestantAvatarEl(c, 'avatar-sm'), h('span', { class: 'row-player-name' }, c.name)));
    }
    return wrap;
  }

  function listEl(justIndex) {
    const qi = state.qIndex;
    const q = currentQuestion();
    const rev = revealedOf(qi);
    const list = h('ol', { class: 'top-list', id: 'top-list' });
    for (let i = 0; i < 10; i++) {
      const rank = i + 1;
      const revealed = rev[i];
      list.appendChild(h('li', {
        class: 'top-item ' + (revealed ? 'revealed' : 'locked') + (i === justIndex ? ' just' : ''),
        'data-rank': String(rank),
      },
        h('span', { class: 'rank' }, String(rank)),
        revealed
          ? h('span', { class: 'item-text' }, q.items[i] || '—')
          : h('span', { class: 'item-text' },
              h('span', { class: 'sealed', style: { '--w': SEALED_WIDTHS[i] } },
                icon('lock', 12), h('span', { class: 'sealed-label' }, 'Hidden')
              )
            ),
        revealed ? rowPlayersEl(qi, i) : null,
        h('span', { class: 'pts' }, rank + (rank === 1 ? ' pt' : ' pts'))
      ));
    }
    return list;
  }

  function controlsArea() {
    const qi = state.qIndex;
    const total = quiz.questions.length;
    const all = allRevealed(qi);
    const next = nextHidden(qi);
    const isLast = qi === total - 1;
    return h('footer', { class: 'present-controls', id: 'present-controls' },
      h('div', { class: 'controls-row' },
        h('div', { class: 'controls-left' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-action': 'prev', disabled: qi === 0, title: 'Previous question (←)' }, icon('chev-left', 16), 'Previous')
        ),
        h('div', { class: 'controls-center' },
          all
            ? h('span', { class: 'all-revealed' }, icon('check', 17), 'All answers revealed')
            : h('button', { class: 'btn btn-primary btn-reveal', type: 'button', 'data-action': 'reveal' },
                icon('sparkles', 17), 'Reveal #' + (next + 1), h('kbd', null, 'Space')
              ),
          !all
            ? h('button', { class: 'btn btn-ghost', type: 'button', 'data-action': 'reveal-all', title: 'Reveal every remaining answer (A)' }, 'Reveal all')
            : null
        ),
        h('div', { class: 'controls-right' },
          h('button', {
            class: 'btn ' + (all ? 'btn-primary' : 'btn-ghost'), type: 'button', 'data-action': 'next',
            title: isLast ? 'Finish the quiz' : 'Next question (→)',
          }, isLast ? 'Finish quiz' : 'Next question', icon('chev-right', 16))
        )
      ),
      h('p', { class: 'present-hint' },
        'Guess the 10th place  ·  ', h('b', null, '#10 = 10 pts'), '  ·  #9 = 9 pts  ·  …  ·  ', h('b', null, 'outside the top 10 = 0 pts')
      )
    );
  }

  // ---------- emoji quiz: board, answer, solvers ----------
  /** An emoji token is either a literal emoji or "img:<file>" pointing at a bundled picture in assets/emoji/. */
  function emojiGlyphEl(token) {
    if (token.indexOf('img:') === 0) {
      return h('img', { class: 'emoji-img', src: 'assets/emoji/' + token.slice(4), alt: '', draggable: false });
    }
    return h('span', { class: 'emoji-char' }, token);
  }

  function emojiMain(justIndex) {
    const qi = state.qIndex;
    const q = currentQuestion();
    const list = q.emojis || [];
    const n = list.length;
    const st = emojiState(qi);

    // Revealed emojis are the drop targets (like the revealed rows in a Top 10 quiz): each one shows
    // what it is worth, and adding a player/team to it awards exactly that.
    const board = h('div', { class: 'emoji-board' + (st.shown > 0 ? ' has-revealed' : ''), id: 'emoji-board', 'data-slots': String(n) });
    for (let i = 0; i < n; i++) {
      const emojiNo = i + 1;
      if (i < st.shown) {
        const pts = emojiPointsAt(qi, emojiNo);
        board.appendChild(h('span', {
          class: 'emoji-slot revealed' + (i === justIndex ? ' just' : ''),
          'data-slot': String(emojiNo),
          title: 'Emoji ' + emojiNo + ' · a correct answer here is worth ' + pts + (pts === 1 ? ' pt' : ' pts'),
        },
          emojiGlyphEl(list[i]),
          h('span', { class: 'emoji-slot-pts' + (emojiNo === 1 ? ' hot' : ''), 'aria-hidden': 'true' }, '+' + pts)
        ));
      } else {
        board.appendChild(h('span', { class: 'emoji-slot locked', 'data-slot': String(emojiNo), 'aria-label': 'Hidden emoji' },
          icon('lock', 24)));
      }
    }

    const worth = h('p', { class: 'emoji-worth' + (st.shown < 1 ? ' idle' : ''), id: 'emoji-worth' },
      icon(st.shown < 1 ? 'lock' : 'sparkles', 15),
      st.shown < 1
        ? 'Reveal an emoji — then add a player or team to the emoji they answered on'
        : 'Add a player or team to the emoji they answered on'
    );

    const answer = st.answer
      ? h('div', { class: 'emoji-answer revealed', id: 'emoji-answer' },
          h('span', { class: 'emoji-answer-label' }, 'Answer'),
          h('span', { class: 'emoji-answer-text' }, q.answer || '—')
        )
      : h('div', { class: 'emoji-answer hidden', id: 'emoji-answer' },
          h('span', { class: 'sealed emoji-sealed' }, icon('lock', 12), h('span', { class: 'sealed-label' }, 'Answer hidden'))
        );

    const solves = h('div', { class: 'emoji-solves', id: 'emoji-solves' });
    if (st.solves.length) {
      solves.appendChild(h('span', { class: 'emoji-solves-label' }, 'Correct'));
      for (const s of st.solves) {
        const c = contestantById(s.id);
        if (!c) continue;
        solves.appendChild(h('button', {
          class: 'row-player solve-pill', type: 'button',
          'data-action': 'unemoji', 'data-player': s.id,
          title: 'Remove ' + c.name + ' (on emoji ' + s.shown + ', worth +' + s.pts + (s.pts === 1 ? ' pt' : ' pts') + ')',
          'aria-label': 'Remove ' + c.name + ' from this question',
        },
          contestantAvatarEl(c, 'avatar-sm'),
          h('span', { class: 'row-player-name' }, c.name),
          h('span', { class: 'solve-pts' }, '+' + s.pts),
          h('span', { class: 'solve-when' }, 'emoji ' + s.shown)
        ));
      }
    }

    return h('main', { class: 'present-main emoji-main', id: 'emoji-main' },
      q.category ? h('p', { class: 'emoji-category' }, q.category) : null,
      board,
      worth,
      answer,
      solves
    );
  }

  function emojiControls() {
    const qi = state.qIndex;
    const total = quiz.questions.length;
    const n = quiz.questions[qi].emojis.length;
    const st = emojiState(qi);
    const allShown = st.shown >= n;
    const done = allShown && st.answer;
    const isLast = qi === total - 1;
    let primary;
    if (!allShown) {
      primary = h('button', { class: 'btn btn-primary btn-reveal', type: 'button', 'data-action': 'emoji-next' },
        icon('eye', 17), 'Reveal emoji ' + (st.shown + 1) + ' of ' + n, h('kbd', null, 'Space')
      );
    } else if (!st.answer) {
      primary = h('button', { class: 'btn btn-primary btn-reveal', type: 'button', 'data-action': 'emoji-answer' },
        icon('sparkles', 17), 'Reveal answer', h('kbd', null, 'Space')
      );
    } else {
      primary = h('span', { class: 'all-revealed', id: 'emoji-done' }, icon('check', 17), 'All revealed');
    }
    return h('footer', { class: 'present-controls', id: 'present-controls' },
      h('div', { class: 'controls-row' },
        h('div', { class: 'controls-left' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-action': 'prev', disabled: qi === 0, title: 'Previous question (←)' }, icon('chev-left', 16), 'Previous')
        ),
        h('div', { class: 'controls-center' },
          primary,
          !done
            ? h('button', { class: 'btn btn-ghost', type: 'button', 'data-action': 'reveal-all', title: 'Show every emoji and the answer (A)' }, 'Reveal all')
            : null
        ),
        h('div', { class: 'controls-right' },
          h('button', {
            class: 'btn ' + (done ? 'btn-primary' : 'btn-ghost'), type: 'button', 'data-action': 'next',
            title: isLast ? 'Finish the quiz' : 'Next question (→)',
          }, isLast ? 'Finish quiz' : 'Next question', icon('chev-right', 16))
        )
      ),
      h('p', { class: 'present-hint' },
        'Drop them on the emoji they answered on  ·  ', h('b', null, '1st emoji = ' + n + (n === 1 ? ' pt' : ' pts')), '  ·  2nd = ' + Math.max(1, n - 1) + ' pts  ·  …  ·  ', h('b', null, 'wrong guess → use − on the card')
      )
    );
  }

  // ---------- the always-visible player rail ----------
  function playerRail() {
    return h('aside', { class: 'player-rail', 'aria-label': 'Players and scoreboard' },
      h('div', { class: 'rail-inner' },
        h('div', { class: 'rail-head' },
          h('h2', null, icon('trophy', 17), 'Players'),
          h('span', { class: 'rail-count', id: 'rail-count' }, String(roster.length))
        ),
        h('form', { class: 'add-player', id: 'add-player-form', autocomplete: 'off' },
          h('input', { class: 'input', id: 'add-player-input', type: 'text', placeholder: 'Add a player…', maxlength: 24, 'aria-label': 'Player name' }),
          h('button', { class: 'btn btn-primary', type: 'submit' }, 'Add')
        ),
        h('p', { class: 'rail-hint', id: 'rail-hint' }, isEmojiQuiz() ? HINT_EMOJI : HINT_DEFAULT),
        rosterListEl(),
        h('div', { class: 'rail-team-actions' },
          h('button', { class: 'btn btn-soft rail-new-team', type: 'button', 'data-action': 'new-team', title: 'Group players into a team that plays as one contestant' }, icon('users', 15), 'New team'),
          h('button', { class: 'btn btn-soft rail-new-team', type: 'button', 'data-action': 'shuffle-teams', title: 'Shuffle all players who are not on a team into random, evenly sized teams' }, icon('sparkles', 15), 'Shuffle teams')
        ),
        h('div', { class: 'rail-foot' },
          h('button', { class: 'link-btn', type: 'button', 'data-action': 'reset-scores' }, 'Reset scores')
        )
      )
    );
  }

  /**
   * Manual ±1 buttons for a contestant (e.g. −1 for a wrong answer). They sit at the right edge of the
   * card next to the tool icons, so the avatar/name/points area stays a safe tap-and-drag target.
   */
  function stepButtons(c) {
    return [
      h('button', {
        class: 'step-btn minus', type: 'button', 'data-action': 'score-minus', 'data-player': c.id,
        title: '−1 point for ' + c.name, 'aria-label': 'Subtract 1 point from ' + c.name,
      }, '−'),
      h('button', {
        class: 'step-btn plus', type: 'button', 'data-action': 'score-plus', 'data-player': c.id,
        title: '+1 point for ' + c.name, 'aria-label': 'Add 1 point to ' + c.name,
      }, '+'),
    ];
  }

  /**
   * The rail list: team cards (contestants) and solo player cards, best score first.
   * With keepOrder the cards stay in their current on-screen order (used while clicking ± repeatedly).
   */
  function rosterListEl(keepOrder) {
    const list = h('ol', { class: 'roster', id: 'roster' });
    let items = contestantList();
    if (keepOrder) {
      const current = [...document.querySelectorAll('#roster > .player-card')].map(el => el.dataset.player);
      if (current.length === items.length) {
        const at = new Map(current.map((id, i) => [id, i]));
        items = items.slice().sort((a, b) => (at.has(a.id) ? at.get(a.id) : 1e9) - (at.has(b.id) ? at.get(b.id) : 1e9));
      }
    }
    if (!items.length) {
      list.appendChild(h('li', { class: 'roster-empty' }, isEmojiQuiz()
        ? 'No players yet. Add the people in the room — then drag a player or team onto the emoji they answered on.'
        : 'No players yet. Add the people in the room — then drag them onto the answer they guessed.'));
      return list;
    }
    const dragTitle = isEmojiQuiz()
      ? 'Drag onto the emoji they answered on — or tap, then tap the emoji'
      : 'Drag onto a revealed answer — or tap, then tap the answer';
    items.forEach((c, i) => {
      const leader = i === 0 && c.total > 0;
      const selected = armedPlayerId === c.id;
      const classes = 'player-card' + (c.kind === 'team' ? ' team-card' : '') + (selected ? ' selected' : '') + (leader ? ' leader' : '');

      if (c.kind === 'team') {
        const names = c.members.map(m => m.name).join(', ');
        list.appendChild(h('li', {
          class: classes,
          'data-player': c.id,
          title: (names ? names + ' — ' : '') + dragTitle,
        },
          teamClusterEl(c.members, 'avatar-md'),
          h('span', { class: 'player-meta' },
            h('span', { class: 'player-name' }, c.name),
            h('span', { class: 'player-pts' }, String(c.total), ' ', h('small', null, 'pts'))
          ),
          h('span', { class: 'player-tools' },
            stepButtons(c),
            h('button', {
              class: 'tool-btn', type: 'button', 'data-action': 'team-edit', 'data-player': c.id,
              title: 'Edit ' + c.name, 'aria-label': 'Edit team ' + c.name,
            }, icon('users', 15))
          )
        ));
        return;
      }

      const p = c.player;
      list.appendChild(h('li', {
        class: classes,
        'data-player': p.id,
        title: dragTitle,
      },
        avatarEl(p, 'avatar-md'),
        h('span', { class: 'player-meta' },
          h('span', { class: 'player-name' }, p.name),
          h('span', { class: 'player-pts' }, String(c.total), ' ', h('small', null, 'pts'))
        ),
        h('span', { class: 'player-tools' },
          stepButtons(c),
          h('button', {
            class: 'tool-btn', type: 'button', 'data-action': 'player-photo', 'data-player': p.id,
            title: p.photo ? 'Change photo' : 'Add photo',
            'aria-label': (p.photo ? 'Change photo for ' : 'Add photo for ') + p.name,
          }, icon('camera', 15)),
          h('button', {
            class: 'tool-btn danger', type: 'button', 'data-action': 'player-remove', 'data-player': p.id,
            title: 'Remove ' + p.name, 'aria-label': 'Remove ' + p.name,
          }, icon('x', 15))
        )
      ));
    });
    return list;
  }

  // =====================================================================
  // Targeted refreshes (avoid rebuilding the whole screen on every change)
  // =====================================================================
  function refreshList(justIndex) {
    const old = document.getElementById('top-list');
    if (old) old.replaceWith(listEl(typeof justIndex === 'number' ? justIndex : -1));
  }

  /** Re-renders the emoji board, answer, solvers and the controls/progress that depend on them. */
  function refreshEmoji(justIndex) {
    const old = document.getElementById('emoji-main');
    if (old) old.replaceWith(emojiMain(typeof justIndex === 'number' ? justIndex : -1));
    refreshControls();
    refreshProgress();
    updateArmedUi();
  }

  function refreshControls() {
    const old = document.getElementById('present-controls');
    if (old) old.replaceWith(isEmojiQuiz() ? emojiControls() : controlsArea());
  }

  function refreshProgress() {
    const old = document.getElementById('present-progress');
    if (old) old.replaceWith(progressEl());
  }

  function refreshRoster(opts) {
    const old = document.getElementById('roster');
    if (old) old.replaceWith(rosterListEl(opts && opts.keepOrder));
    const c = document.getElementById('rail-count');
    if (c) c.textContent = String(roster.length);
    updateArmedUi();
  }

  /** Reflects the "player picked, now tap an answer / the board" state in the UI. */
  function updateArmedUi() {
    const shell = app.querySelector('.present-shell');
    if (shell) shell.classList.toggle('armed', !!armedPlayerId);
    const hint = document.getElementById('rail-hint');
    if (hint) {
      const c = armedPlayerId ? contestantById(armedPlayerId) : null;
      hint.textContent = c
        ? (isEmojiQuiz()
            ? 'Now tap the emoji ' + c.name + ' answered on. (Esc to cancel)'
            : 'Now tap the answer ' + c.name + ' guessed. (Esc to cancel)')
        : (isEmojiQuiz() ? HINT_EMOJI : HINT_DEFAULT);
      hint.classList.toggle('armed', !!c);
    }
    for (const card of app.querySelectorAll('.player-card')) {
      card.classList.toggle('selected', card.dataset.player === armedPlayerId);
    }
  }

  function toggleArmed(playerId) {
    if (!contestantById(playerId)) return;
    armedPlayerId = armedPlayerId === playerId ? null : playerId;
    updateArmedUi();
  }

  // =====================================================================
  // Drag & drop: drag a player card from the rail onto a revealed answer
  // (pointer events, so it works with mouse, touch and pen alike)
  // =====================================================================
  function onPointerDown(e) {
    if (!state || state.view !== 'quiz' || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.isPrimary === false) return;
    const target = e.target instanceof Element ? e.target : e.target.parentElement;
    if (!target) return;
    if (target.closest('input, a, form, dialog')) return;
    // The whole card is a drag handle — even its ±/tool buttons: a plain click (no movement) still
    // reaches the button, while moving the pointer drags the card (and swallows the click).
    const card = target.closest('.player-card');
    if (!card || !app.contains(card)) return;
    drag = {
      playerId: card.dataset.player,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      ghost: null,
      badge: null,
      overRow: null,
      overSlot: null,   // emoji quiz: the revealed emoji slot under the pointer
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (dx * dx + dy * dy < 36) return; // 6px threshold: below this it is a click
      startDragVisual();
    }
    e.preventDefault();
    moveGhost(e.clientX, e.clientY);
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (isEmojiQuiz()) {
      const slot = under && under.closest ? under.closest('.emoji-slot.revealed') : null;
      setDropSlot(slot && app.contains(slot) ? slot : null);
    } else {
      const row = under && under.closest ? under.closest('.top-item.revealed') : null;
      setDropRow(row && app.contains(row) ? row : null);
    }
  }

  function startDragVisual() {
    drag.active = true;
    if (armedPlayerId) { armedPlayerId = null; updateArmedUi(); }
    const c = contestantById(drag.playerId);
    drag.badge = h('span', { class: 'drag-ghost-badge' }, c ? c.name : '');
    drag.ghost = h('div', { class: 'drag-ghost', 'aria-hidden': 'true' },
      c ? contestantAvatarEl(c, 'avatar-xl') : null,
      drag.badge
    );
    document.body.appendChild(drag.ghost);
    document.body.classList.add('is-dragging-player');
    const shell = app.querySelector('.present-shell');
    if (shell) shell.classList.add('is-dragging');
    if (isEmojiQuiz()) {
      // Every revealed emoji is a drop target; the one this contestant is already on is marked as the origin
      for (const slot of app.querySelectorAll('#emoji-board .emoji-slot.revealed')) slot.classList.add('drop-ready');
      const mine = emojiState(state.qIndex).solves.find(s => s.id === drag.playerId);
      if (mine) {
        const origin = app.querySelector('#emoji-board .emoji-slot.revealed[data-slot="' + mine.shown + '"]');
        if (origin) origin.classList.add('drop-origin');
      }
      return;
    }
    for (const row of app.querySelectorAll('.top-item.revealed')) row.classList.add('drop-ready');
    const current = assignedIndexFor(state.qIndex, drag.playerId);
    if (current >= 0) {
      const row = app.querySelector('.top-item[data-rank="' + (current + 1) + '"]');
      if (row) row.classList.add('drop-origin');
    }
  }

  /** Emoji quiz drag feedback: highlight the emoji under the pointer and preview what it is worth. */
  function setDropSlot(slot) {
    if (!drag || drag.overSlot === slot) return;
    if (drag.overSlot) drag.overSlot.classList.remove('drop-hover');
    drag.overSlot = slot;
    const c = contestantById(drag.playerId);
    if (slot) {
      slot.classList.add('drop-hover');
      const emojiNo = parseInt(slot.dataset.slot, 10);
      const pts = emojiPointsAt(state.qIndex, emojiNo);
      const origin = slot.classList.contains('drop-origin');
      drag.badge.textContent = origin
        ? 'Already on emoji ' + emojiNo
        : 'Emoji ' + emojiNo + ' · +' + pts + (pts === 1 ? ' pt' : ' pts');
      drag.ghost.classList.add('over');
    } else {
      drag.ghost.classList.remove('over');
      drag.badge.textContent = c ? c.name : '';
    }
  }

  function moveGhost(x, y) {
    if (!drag || !drag.ghost) return;
    drag.ghost.style.left = x + 'px';
    drag.ghost.style.top = y + 'px';
  }

  function setDropRow(row) {
    if (!drag || drag.overRow === row) return;
    if (drag.overRow) drag.overRow.classList.remove('drop-hover');
    drag.overRow = row;
    const c = contestantById(drag.playerId);
    if (row) {
      row.classList.add('drop-hover');
      const rank = parseInt(row.dataset.rank, 10);
      const origin = row.classList.contains('drop-origin');
      drag.badge.textContent = origin
        ? 'Already on #' + rank
        : '#' + rank + ' · +' + rank + (rank === 1 ? ' pt' : ' pts');
      drag.ghost.classList.add('over');
    } else {
      drag.ghost.classList.remove('over');
      drag.badge.textContent = c ? c.name : '';
    }
  }

  /** Tears the drag down and returns its data (or null if there was none). */
  function endDrag() {
    if (!drag) return null;
    const d = drag;
    drag = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove('is-dragging-player');
    const shell = app.querySelector('.present-shell');
    if (shell) shell.classList.remove('is-dragging');
    for (const el of app.querySelectorAll('.drop-ready, .drop-hover, .drop-origin')) {
      el.classList.remove('drop-ready', 'drop-hover', 'drop-origin');
    }
    return d;
  }

  function swallowNextClick() {
    const swallow = ev => {
      ev.stopPropagation();
      ev.preventDefault();
      window.removeEventListener('click', swallow, true);
    };
    window.addEventListener('click', swallow, true);
    setTimeout(() => window.removeEventListener('click', swallow, true), 80);
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = endDrag();
    if (!d.active) return; // plain click → handled by the click listener
    swallowNextClick();
    if (d.overRow) {
      const rank = parseInt(d.overRow.dataset.rank, 10);
      assignPlayer(state.qIndex, rank - 1, d.playerId);
    } else if (d.overSlot) {
      assignEmoji(d.playerId, d.overSlot.dataset.slot);
    }
  }

  function onPointerCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = endDrag();
    if (d.active) swallowNextClick();
  }

  // =====================================================================
  // Actions
  // =====================================================================
  function startQuiz() {
    armedPlayerId = null;
    state.view = 'quiz';
    state.qIndex = 0;
    saveSession();
    render();
  }

  function revealNext() {
    if (isEmojiQuiz()) { emojiRevealNext(); return; }
    const qi = state.qIndex;
    const idx = nextHidden(qi);
    if (idx < 0) return;
    revealedOf(qi)[idx] = true;
    saveSession();
    refreshList(idx);
    refreshControls();
    refreshProgress();
  }

  function revealAll() {
    if (isEmojiQuiz()) { emojiRevealAll(); return; }
    const qi = state.qIndex;
    const rev = revealedOf(qi);
    if (rev.every(Boolean)) return;
    rev.fill(true);
    saveSession();
    refreshList(-1);
    refreshControls();
    refreshProgress();
  }

  /** Emoji quiz: reveal the next emoji; once all are shown, the next press reveals the answer. */
  function emojiRevealNext() {
    const qi = state.qIndex;
    const st = emojiState(qi);
    const n = quiz.questions[qi].emojis.length;
    if (st.shown < n) {
      st.shown += 1;
      saveSession();
      if (!drag) refreshEmoji(st.shown - 1);
      return;
    }
    if (!st.answer) {
      st.answer = true;
      saveSession();
      refreshEmoji(-1);
    }
  }

  function emojiRevealAll() {
    const qi = state.qIndex;
    const st = emojiState(qi);
    const n = quiz.questions[qi].emojis.length;
    if (st.shown >= n && st.answer) return;
    st.shown = n;
    st.answer = true;
    saveSession();
    refreshEmoji(-1);
  }

  function goToQuestion(i) {
    if (i < 0) return;
    if (drag) endDrag();
    armedPlayerId = null;
    if (i >= quiz.questions.length) {
      state.view = 'end';
      saveSession();
      render();
      return;
    }
    state.qIndex = i;
    state.view = 'quiz';
    saveSession();
    render();
  }

  function addPlayer(name) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name) return false;
    if (roster.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      toast('That name is already in the player list', 'error');
      return false;
    }
    roster.push({ id: Store.newId('p'), name: name.slice(0, 24), photo: '', teamId: '' });
    if (!Store.savePlayers(roster)) toast('Could not save the player list in this browser', 'error');
    refreshRoster();
    return true;
  }

  function removePlayer(id) {
    const player = playerById(id);
    if (!player) return;
    roster = roster.filter(p => p.id !== id);
    if (!Store.savePlayers(roster)) toast('Could not save the player list in this browser', 'error');
    if (armedPlayerId === id) armedPlayerId = null;
    for (const key of Object.keys(state.assignments)) {
      const left = state.assignments[key].filter(pid => pid !== id);
      if (left.length) state.assignments[key] = left; else delete state.assignments[key];
    }
    dropContestantFromScoring(id);
    saveSession();
    refreshRoster();
    if (isEmojiQuiz()) refreshEmoji(-1); else refreshList(-1);
  }

  // ---------- teams ----------
  function nextTeamName() {
    const taken = new Set(teams.map(t => t.name.toLowerCase()));
    let n = teams.length + 1;
    while (taken.has(('team ' + n).toLowerCase())) n++;
    return 'Team ' + n;
  }

  function persistTeams() {
    if (!Store.saveTeams(teams)) toast('Could not save the teams in this browser', 'error');
  }

  /** Removes a team; its members stay in the roster as individual players again. */
  function dissolveTeam(teamId) {
    if (!teamById(teamId)) return;
    teams = teams.filter(t => t.id !== teamId);
    persistTeams();
    for (const p of roster) if (p.teamId === teamId) p.teamId = '';
    Store.savePlayers(roster);
    for (const key of Object.keys(state.assignments)) {
      const left = state.assignments[key].filter(id => id !== teamId);
      if (left.length) state.assignments[key] = left; else delete state.assignments[key];
    }
    dropContestantFromScoring(teamId);
    saveSession();
    if (armedPlayerId === teamId) armedPlayerId = null;
    refreshRoster();
    if (isEmojiQuiz()) refreshEmoji(-1); else refreshList(-1);
  }

  /** Dialog to create or edit a team: its name and which players belong to it. */
  function openTeamDialog(teamId) {
    const existing = teamId ? teamById(teamId) : null;
    const isNew = !existing;
    const teamKey = existing ? existing.id : Store.newId('t');
    const picked = new Set(existing ? teamMembers(existing.id).map(p => p.id) : []);
    let closed = false;

    const nameInput = h('input', {
      class: 'input', id: 'team-name-input', type: 'text', maxlength: 30,
      placeholder: 'Team name', autocomplete: 'off', 'aria-label': 'Team name',
    });
    nameInput.value = existing ? existing.name : nextTeamName();

    const countEl = h('span', { class: 'team-pick-count' }, picked.size + ' selected');
    const rowsWrap = h('div', { class: 'team-pick-list' });
    if (!roster.length) {
      rowsWrap.appendChild(h('p', { class: 'team-pick-empty' }, 'No players yet. Close this and add the players with the field in the sidebar first.'));
    }
    for (const p of roster) {
      const other = p.teamId && p.teamId !== teamKey ? teamById(p.teamId) : null;
      const av = avatarEl(p, 'avatar-sm');
      av.dataset.avatarFor = p.id;
      const row = h('button', {
        class: 'pick-row' + (picked.has(p.id) ? ' on' : ''), type: 'button',
        'aria-pressed': picked.has(p.id) ? 'true' : 'false',
      },
        av,
        h('span', { class: 'pick-name' }, p.name),
        other ? h('span', { class: 'pick-tag', title: 'Moves here from ' + other.name }, other.name) : null,
        h('span', { class: 'pick-check' }, icon(picked.has(p.id) ? 'check' : 'plus', 15))
      );
      row.addEventListener('click', () => {
        if (picked.has(p.id)) picked.delete(p.id); else picked.add(p.id);
        row.classList.toggle('on', picked.has(p.id));
        row.setAttribute('aria-pressed', picked.has(p.id) ? 'true' : 'false');
        row.querySelector('.pick-check').replaceChildren(icon(picked.has(p.id) ? 'check' : 'plus', 15));
        countEl.textContent = picked.size + ' selected';
      });
      const camBtn = h('button', {
        class: 'tool-btn pick-cam', type: 'button',
        title: p.photo ? 'Change photo' : 'Add photo', 'aria-label': (p.photo ? 'Change photo for ' : 'Add photo for ') + p.name,
      }, icon('camera', 15));
      camBtn.addEventListener('click', () => requestPhoto(p.id));
      rowsWrap.appendChild(h('div', { class: 'pick-item' }, row, camBtn));
    }

    const finish = () => {
      if (closed) return;
      closed = true;
      if (teamDialogCloser === finish) teamDialogCloser = null;
      if (dialog.open) dialog.close();
      document.body.appendChild(avatarInput); // back out of the dialog before it is removed
      dialog.remove();
    };
    teamDialogCloser = finish;

    const dissolveBtn = isNew ? null : h('button', { class: 'btn btn-ghost btn-danger-ghost', type: 'button' }, 'Dissolve team');
    if (dissolveBtn) {
      dissolveBtn.addEventListener('click', async () => {
        const members = teamMembers(existing.id);
        const ok = await confirmDialog({
          title: 'Dissolve “' + existing.name + '”?',
          message: members.length
            ? 'The team is removed and its points are cleared. ' + members.map(m => m.name).join(', ') + (members.length === 1 ? ' stays' : ' stay') + ' in the player list as ' + (members.length === 1 ? 'an individual player.' : 'individual players.')
            : 'The team is removed.',
          confirmLabel: 'Dissolve team',
          danger: true,
        });
        if (!ok) return;
        dissolveTeam(existing.id);
        finish();
      });
    }

    const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', finish);

    const saveBtn = h('button', { class: 'btn btn-primary', type: 'button' }, isNew ? 'Create team' : 'Save team');
    const saveTeam = () => {
      const name = nameInput.value.trim().replace(/\s+/g, ' ').slice(0, 30) || (existing ? existing.name : nextTeamName());
      let team = existing;
      if (isNew) {
        team = { id: teamKey, name: name };
        teams.push(team);
      } else {
        team.name = name;
      }
      persistTeams();
      for (const p of roster) {
        if (picked.has(p.id)) { if (p.teamId !== team.id) p.teamId = team.id; }
        else if (p.teamId === team.id) p.teamId = '';
      }
      Store.savePlayers(roster);
      if (!isNew && teamMembers(team.id).length === 0) {
        dissolveTeam(team.id); // nobody left on it
      } else {
        if (armedPlayerId && !contestantById(armedPlayerId)) armedPlayerId = null;
        refreshRoster();
        // answer / solver pills show the team's name and avatar cluster
        if (isEmojiQuiz()) refreshEmoji(-1); else refreshList(-1);
      }
      finish();
    };
    saveBtn.addEventListener('click', saveTeam);
    nameInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); saveTeam(); }
    });

    const dialog = h('dialog', { class: 'dialog team-dialog' },
      h('div', { class: 'dialog-card team-dialog-card' },
        h('h2', null, isNew ? 'New team' : 'Edit team'),
        h('p', { class: 'team-dialog-hint' }, 'A team plays as one contestant: it gives one answer per question and scores the points itself.'),
        h('label', { class: 'field-label', htmlFor: 'team-name-input' }, 'Team name'),
        nameInput,
        h('div', { class: 'team-pick-head' },
          h('span', { class: 'field-label' }, 'Players on the team'),
          countEl
        ),
        rowsWrap,
        h('div', { class: 'dialog-actions team-dialog-actions' },
          dissolveBtn,
          h('span', { class: 'team-dialog-spacer' }),
          cancelBtn,
          saveBtn
        )
      )
    );
    dialog.addEventListener('cancel', e => {
      e.preventDefault();
      // A file input inside the dialog fires its own "cancel" when the picker is dismissed – ignore it
      if (e.target === dialog) finish();
    });
    dialog.addEventListener('click', e => { if (e.target === dialog) finish(); });
    dialog.appendChild(avatarInput); // keep the file picker inside the modal so photo buttons work
    document.body.appendChild(dialog);
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
  }

  // ---------- random team shuffle ----------
  /** Unbiased random integer in [0, maxExclusive) from the browser's cryptographic RNG. */
  function randomInt(maxExclusive) {
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive; // reject the tail that would bias the modulo
    const buf = new Uint32Array(1);
    let value;
    do {
      crypto.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return value % maxExclusive;
  }

  /** Returns a cryptographically shuffled copy of the list (Fisher–Yates with unbiased random indices). */
  function shuffledCopy(list) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  /** Shuffles every player who is not on a team into teamCount new teams whose sizes differ by at most one. */
  function shuffleSoloPlayersIntoTeams(teamCount) {
    const solo = roster.filter(p => !p.teamId);
    const n = solo.length;
    if (!(teamCount >= 1 && teamCount <= n)) return false;
    const order = shuffledCopy(solo);
    const newTeams = [];
    for (let i = 0; i < teamCount; i++) {
      const team = { id: Store.newId('t'), name: nextTeamName() };
      teams.push(team);
      newTeams.push(team);
    }
    // Round-robin over the shuffled order: teams differ by at most one player.
    order.forEach((p, i) => { p.teamId = newTeams[i % teamCount].id; });
    persistTeams();
    if (!Store.savePlayers(roster)) toast('Could not save the player list in this browser', 'error');
    if (armedPlayerId && !contestantById(armedPlayerId)) armedPlayerId = null;
    refreshRoster();
    if (isEmojiQuiz()) refreshEmoji(-1); else refreshList(-1);
    toast(teamCount + (teamCount === 1 ? ' team' : ' teams') + ' created', 'success');
    return true;
  }

  /** Dialog: enter how many teams to split the players who are not on a team into. */
  function openShuffleDialog() {
    const solo = roster.filter(p => !p.teamId);
    const n = solo.length;
    if (!n) {
      toast(roster.length ? 'Every player is already on a team' : 'Add some players first', 'error');
      return;
    }
    let closed = false;
    let dialog = null;
    const finish = () => {
      if (closed) return;
      closed = true;
      if (teamDialogCloser === finish) teamDialogCloser = null;
      if (dialog && dialog.open) dialog.close();
      if (dialog) dialog.remove();
    };

    const countInput = h('input', {
      class: 'input shuffle-count-input', id: 'shuffle-count-input', type: 'number',
      min: 1, max: n, step: 1, inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Number of teams',
    });
    countInput.value = String(Math.min(2, n));
    const preview = h('p', { class: 'shuffle-preview', id: 'shuffle-preview' });
    const error = h('p', { class: 'shuffle-error', id: 'shuffle-error', role: 'alert' });

    const readCount = () => {
      const raw = String(countInput.value).trim();
      if (!/^\d+$/.test(raw)) return null;
      const k = parseInt(raw, 10);
      return k >= 1 && k <= n ? k : null;
    };
    const updatePreview = () => {
      const k = readCount();
      error.textContent = '';
      if (k === null) {
        preview.textContent = 'Enter a whole number from 1 to ' + n + '.';
        return;
      }
      const base = Math.floor(n / k);
      const extra = n % k;
      const sizes = [];
      for (let i = 0; i < k; i++) sizes.push(base + (i < extra ? 1 : 0));
      preview.textContent = n + ' players → ' + k + (k === 1 ? ' team' : ' teams') + ': ' + sizes.join(' + ');
    };

    const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', finish);
    const shuffleBtn = h('button', { class: 'btn btn-primary', type: 'button' }, icon('sparkles', 15), 'Shuffle');
    const doShuffle = () => {
      const k = readCount();
      if (k === null) {
        error.textContent = 'Enter a whole number from 1 to ' + n + '.';
        countInput.focus();
        return;
      }
      finish();
      shuffleSoloPlayersIntoTeams(k);
    };
    shuffleBtn.addEventListener('click', doShuffle);
    countInput.addEventListener('input', updatePreview);
    countInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); doShuffle(); }
    });

    dialog = h('dialog', { class: 'dialog team-dialog shuffle-dialog' },
      h('div', { class: 'dialog-card team-dialog-card' },
        h('h2', null, 'Shuffle into teams'),
        h('p', { class: 'team-dialog-hint' }, 'All players who are not already on a team are shuffled randomly and split as evenly as possible. Existing teams stay as they are.'),
        h('p', { class: 'shuffle-players' }, solo.map(p => p.name).join(', ')),
        h('label', { class: 'field-label', htmlFor: 'shuffle-count-input' }, 'Number of teams (1-' + n + ')'),
        countInput,
        preview,
        error,
        h('div', { class: 'dialog-actions team-dialog-actions' },
          h('span', { class: 'team-dialog-spacer' }),
          cancelBtn,
          shuffleBtn
        )
      )
    );
    dialog.addEventListener('cancel', e => { e.preventDefault(); finish(); });
    dialog.addEventListener('click', e => { if (e.target === dialog) finish(); });
    teamDialogCloser = finish;
    document.body.appendChild(dialog);
    dialog.showModal();
    updatePreview();
    countInput.focus();
  }

  async function resetScores() {
    const yes = await confirmDialog({
      title: 'Reset scores?',
      message: 'Every player and team goes back to 0 points — scored answers and manual +/− adjustments are cleared. Players, teams and photos stay.',
      confirmLabel: 'Reset scores',
      danger: true,
    });
    if (!yes) return;
    state.assignments = {};
    state.adjust = {};
    for (const key of Object.keys(state.emoji || {})) {
      if (state.emoji[key]) state.emoji[key].solves = [];
    }
    saveSession();
    refreshRoster();
    if (isEmojiQuiz()) refreshEmoji(-1); else refreshList(-1);
  }

  function playAgain() {
    armedPlayerId = null;
    state.revealed = {};
    state.assignments = {};
    state.adjust = {};
    state.emoji = {};
    state.qIndex = 0;
    state.view = 'start';
    saveSession();
    render();
  }

  function saveShared() {
    const copy = Store.saveQuiz(quiz, { asNew: true });
    quiz = copy;
    shared = false;
    try { history.replaceState(null, '', 'present.html?id=' + encodeURIComponent(copy.id)); } catch (e) { /* file:// */ }
    sessionKey = 'top10quiz:session:v1:' + copy.id;
    saveSession();
    toast('Saved to your quizzes', 'success');
    render();
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      const root = document.documentElement;
      if (root.requestFullscreen) {
        const p = root.requestFullscreen();
        if (p && p.catch) p.catch(() => toast('Fullscreen is not available here', 'error'));
      } else {
        toast('Fullscreen is not available here', 'error');
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  function onFsChange() {
    const btn = document.getElementById('fs-btn');
    if (!btn) return;
    btn.replaceChildren(icon(isFullscreen() ? 'minimize' : 'maximize', 18));
    btn.title = isFullscreen() ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
  }

  // ---------- avatar uploads ----------
  /** While the team dialog is open, swap the avatar previews of a player who just got a photo. */
  function refreshDialogAvatars(playerId) {
    const p = playerById(playerId);
    if (!p) return;
    for (const el of document.querySelectorAll('.team-dialog [data-avatar-for="' + playerId + '"]')) {
      const fresh = avatarEl(p, 'avatar-sm');
      fresh.dataset.avatarFor = playerId;
      el.replaceWith(fresh);
    }
  }

  function requestPhoto(playerId) {
    if (!playerById(playerId)) return;
    photoTargetId = playerId;
    avatarInput.value = '';
    avatarInput.click();
  }

  async function onAvatarFileChosen() {
    const file = avatarInput.files && avatarInput.files[0];
    const pid = photoTargetId;
    photoTargetId = null;
    avatarInput.value = '';
    if (!file || !pid) return;
    const player = playerById(pid);
    if (!player) return;
    try {
      const dataUrl = await UI.imageToSquare(file, 256);
      player.photo = dataUrl;
      if (!Store.savePlayers(roster)) toast('The photo could not be saved (browser storage is full)', 'error');
      refreshRoster();
      if (isEmojiQuiz()) refreshEmoji(-1); else refreshList(-1);
      refreshDialogAvatars(player.id);
      toast('Photo saved for ' + player.name, 'success');
    } catch (err) {
      toast(err && err.message ? err.message : 'Could not read that image', 'error');
    }
  }

  // =====================================================================
  // Events
  // =====================================================================
  function onClick(e) {
    const target = e.target instanceof Element ? e.target : e.target.parentElement;
    if (!target) return;

    const actionEl = target.closest('[data-action]');
    if (actionEl && app.contains(actionEl)) {
      switch (actionEl.dataset.action) {
        case 'start': startQuiz(); break;
        case 'reveal': revealNext(); break;
        case 'reveal-all': revealAll(); break;
        case 'prev': goToQuestion(state.qIndex - 1); break;
        case 'next': goToQuestion(state.qIndex + 1); break;
        case 'unassign': unassignPlayer(actionEl.dataset.key, actionEl.dataset.player); break;
        case 'emoji-next': emojiRevealNext(); break;
        case 'emoji-answer': emojiRevealNext(); break; // all emojis are shown by then, so this reveals the answer
        case 'unemoji': unassignEmoji(actionEl.dataset.player); break;
        case 'score-minus': adjustScore(actionEl.dataset.player, -1); break;
        case 'score-plus': adjustScore(actionEl.dataset.player, 1); break;
        case 'player-remove': removePlayer(actionEl.dataset.player); break;
        case 'player-photo': requestPhoto(actionEl.dataset.player); break;
        case 'new-team': openTeamDialog(null); break;
        case 'shuffle-teams': openShuffleDialog(); break;
        case 'team-edit': openTeamDialog(actionEl.dataset.player); break;
        case 'reset-scores': resetScores(); break;
        case 'play-again': playAgain(); break;
        case 'save-shared': saveShared(); break;
        case 'fullscreen': toggleFullscreen(); break;
        case 'exit': location.href = 'index.html'; break;
      }
      return;
    }

    // Tap a player card to pick them up, then tap the answer they guessed
    const card = target.closest('.player-card');
    if (card && app.contains(card)) {
      toggleArmed(card.dataset.player);
      return;
    }
    if (armedPlayerId) {
      if (isEmojiQuiz()) {
        // Tap a revealed emoji to add the picked player/team to it (locked emojis keep the selection)
        const board = target.closest('#emoji-board');
        if (!board || !app.contains(board)) return;
        const slot = target.closest('.emoji-slot.revealed');
        if (!slot) {
          toast('Tap the emoji they answered on' + (target.closest('.emoji-slot.locked') ? ' — that one is still hidden' : ''), 'error');
          return;
        }
        const pid = armedPlayerId;
        armedPlayerId = null;
        assignEmoji(pid, slot.dataset.slot);
        updateArmedUi();
        return;
      }
      const row = target.closest('.top-item.revealed');
      if (row && app.contains(row)) {
        const rank = parseInt(row.dataset.rank, 10);
        const pid = armedPlayerId;
        armedPlayerId = null;
        assignPlayer(state.qIndex, rank - 1, pid);
        updateArmedUi();
      }
    }
  }

  function onSubmit(e) {
    if (e.target && e.target.id === 'add-player-form') {
      e.preventDefault();
      const input = document.getElementById('add-player-input');
      if (!input) return;
      if (addPlayer(input.value)) {
        input.value = '';
        input.blur(); // so Space goes back to "reveal next"
      } else {
        input.focus();
      }
    }
  }

  function onKeyDown(e) {
    if (!state || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key;
    // A modal dialog is open: it handles its own keys (Escape closes the team dialog, confirm dialog handles itself)
    const openDialogs = document.querySelectorAll('dialog[open]');
    if (openDialogs.length) {
      const top = openDialogs[openDialogs.length - 1];
      if (key === 'Escape' && top.classList.contains('team-dialog') && teamDialogCloser) {
        e.preventDefault();
        teamDialogCloser();
      }
      return;
    }
    if (isTyping(e.target)) {
      // Esc leaves the player-name field so keyboard shortcuts work again
      if (key === 'Escape' && e.target.id === 'add-player-input') e.target.blur();
      return;
    }
    if (key === 'Escape' && (drag || armedPlayerId)) {
      endDrag();
      armedPlayerId = null;
      updateArmedUi();
      return;
    }
    if (key === ' ' || key === 'Spacebar') {
      e.preventDefault(); // Space is always "reveal next" (or "start"), never re-clicks a focused button
      if (state.view === 'start') startQuiz();
      else if (state.view === 'quiz') revealNext();
      return;
    }
    if (key === 'Enter' && state.view === 'start' && !(e.target.closest && e.target.closest('button, a'))) {
      e.preventDefault();
      startQuiz();
      return;
    }
    if (state.view === 'quiz') {
      if (key === 'ArrowRight') { e.preventDefault(); goToQuestion(state.qIndex + 1); }
      else if (key === 'ArrowLeft') { e.preventDefault(); goToQuestion(state.qIndex - 1); }
      else if (key === 'a' || key === 'A') revealAll();
    }
    if (key === 'f' || key === 'F') { e.preventDefault(); toggleFullscreen(); }
  }

  // =====================================================================
  // Error screen
  // =====================================================================
  function showError(title, message, editId) {
    document.title = 'Top 10 Quiz';
    app.innerHTML = '';
    app.appendChild(h('div', { class: 'error-screen' },
      h('p', { class: 'eyebrow' }, 'Top 10 Quiz'),
      h('h1', { class: 'start-title' }, title),
      h('p', { class: 'rules-line' }, message),
      h('div', { class: 'end-actions' },
        editId ? h('a', { class: 'btn btn-primary', href: 'builder.html?id=' + encodeURIComponent(editId) }, icon('pencil', 17), 'Edit quiz') : null,
        h('a', { class: 'btn btn-ghost', href: 'index.html' }, icon('home', 17), 'My quizzes')
      )
    ));
  }

  boot();
})();
