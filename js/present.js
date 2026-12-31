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
  function defaultSession() {
    return { view: 'start', qIndex: 0, revealed: {}, assignments: {} };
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

  function totalFor(contestantId) {
    let total = 0;
    for (const key of Object.keys(state.assignments)) {
      if (state.assignments[key].includes(contestantId)) total += parseInt(key.split(':')[1], 10) + 1;
    }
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
    document.title = (quiz.title || 'Untitled quiz') + ' · Top 10 Quiz';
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
      shared
        ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-action': 'save-shared' }, icon('download', 15), 'Save to my quizzes')
        : null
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
    return h('div', { class: 'present-shell' },
      topBar(),
      mainArea(),
      controlsArea(),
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
        h('button', {
          class: 'icon-btn', id: 'fs-btn', type: 'button', 'data-action': 'fullscreen',
          title: 'Fullscreen (F)', 'aria-label': 'Toggle fullscreen',
        }, icon(isFullscreen() ? 'minimize' : 'maximize', 18))
      )
    );
  }

  function progressEl() {
    const total = quiz.questions.length;
    const dots = h('div', { class: 'progress-dots' });
    for (let i = 0; i < total; i++) {
      dots.appendChild(h('i', { class: i === state.qIndex ? 'current' : (allRevealed(i) ? 'done' : '') }));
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
        h('p', { class: 'rail-hint', id: 'rail-hint' }, HINT_DEFAULT),
        rosterListEl(),
        h('button', { class: 'btn btn-soft btn-block rail-new-team', type: 'button', 'data-action': 'new-team', title: 'Group players into a team that plays as one contestant' }, icon('users', 15), 'New team'),
        h('div', { class: 'rail-foot' },
          h('button', { class: 'link-btn', type: 'button', 'data-action': 'reset-scores' }, 'Reset scores')
        )
      )
    );
  }

  /** The rail list: team cards (contestants) and solo player cards, best score first. */
  function rosterListEl() {
    const list = h('ol', { class: 'roster', id: 'roster' });
    const items = contestantList();
    if (!items.length) {
      list.appendChild(h('li', { class: 'roster-empty' }, 'No players yet. Add the people in the room — then drag them onto the answer they guessed.'));
      return list;
    }
    items.forEach((c, i) => {
      const leader = i === 0 && c.total > 0;
      const selected = armedPlayerId === c.id;
      const classes = 'player-card' + (c.kind === 'team' ? ' team-card' : '') + (selected ? ' selected' : '') + (leader ? ' leader' : '');

      if (c.kind === 'team') {
        const names = c.members.map(m => m.name).join(', ');
        list.appendChild(h('li', {
          class: classes,
          'data-player': c.id,
          title: (names ? names + ' — ' : '') + 'Drag onto a revealed answer — or tap, then tap the answer',
        },
          teamClusterEl(c.members, 'avatar-md'),
          h('span', { class: 'player-meta' },
            h('span', { class: 'player-name' }, c.name),
            h('span', { class: 'player-pts' }, String(c.total), ' ', h('small', null, 'pts'))
          ),
          h('span', { class: 'player-tools' },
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
        title: 'Drag onto a revealed answer — or tap, then tap the answer',
      },
        avatarEl(p, 'avatar-md'),
        h('span', { class: 'player-meta' },
          h('span', { class: 'player-name' }, p.name),
          h('span', { class: 'player-pts' }, String(c.total), ' ', h('small', null, 'pts'))
        ),
        h('span', { class: 'player-tools' },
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

  function refreshControls() {
    const old = document.getElementById('present-controls');
    if (old) old.replaceWith(controlsArea());
  }

  function refreshProgress() {
    const old = document.getElementById('present-progress');
    if (old) old.replaceWith(progressEl());
  }

  function refreshRoster() {
    const old = document.getElementById('roster');
    if (old) old.replaceWith(rosterListEl());
    const c = document.getElementById('rail-count');
    if (c) c.textContent = String(roster.length);
    updateArmedUi();
  }

  /** Reflects the "player picked, now tap an answer" state in the UI. */
  function updateArmedUi() {
    const shell = app.querySelector('.present-shell');
    if (shell) shell.classList.toggle('armed', !!armedPlayerId);
    const hint = document.getElementById('rail-hint');
    if (hint) {
      const c = armedPlayerId ? contestantById(armedPlayerId) : null;
      hint.textContent = c ? 'Now tap the answer ' + c.name + ' guessed. (Esc to cancel)' : HINT_DEFAULT;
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
    if (target.closest('button, input, a, form')) return;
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
    const row = under && under.closest ? under.closest('.top-item.revealed') : null;
    setDropRow(row && app.contains(row) ? row : null);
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
    for (const row of app.querySelectorAll('.top-item.revealed')) row.classList.add('drop-ready');
    const current = assignedIndexFor(state.qIndex, drag.playerId);
    if (current >= 0) {
      const row = app.querySelector('.top-item[data-rank="' + (current + 1) + '"]');
      if (row) row.classList.add('drop-origin');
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
    const qi = state.qIndex;
    const rev = revealedOf(qi);
    if (rev.every(Boolean)) return;
    rev.fill(true);
    saveSession();
    refreshList(-1);
    refreshControls();
    refreshProgress();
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
    saveSession();
    refreshRoster();
    refreshList(-1);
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
    saveSession();
    if (armedPlayerId === teamId) armedPlayerId = null;
    refreshRoster();
    refreshList(-1);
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
        refreshList(-1); // answer pills show the team's name / avatar cluster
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

  async function resetScores() {
    const yes = await confirmDialog({
      title: 'Reset scores?',
      message: 'Every player and team goes back to 0 points. Players, teams and photos stay.',
      confirmLabel: 'Reset scores',
      danger: true,
    });
    if (!yes) return;
    state.assignments = {};
    saveSession();
    refreshRoster();
    refreshList(-1);
  }

  function playAgain() {
    armedPlayerId = null;
    state.revealed = {};
    state.assignments = {};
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
      refreshList(-1);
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
        case 'player-remove': removePlayer(actionEl.dataset.player); break;
        case 'player-photo': requestPhoto(actionEl.dataset.player); break;
        case 'new-team': openTeamDialog(null); break;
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
