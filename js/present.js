/* Top 10 Quiz — present mode: big-screen display, reveal, persistent player rail
   and drag-and-drop scoring (drag a player onto the answer they guessed). */
(function () {
  'use strict';
  const { h, icon, toast, confirmDialog } = UI;
  const Store = QuizStore;

  const app = document.getElementById('app');
  const avatarInput = document.getElementById('avatar-file');
  const SEALED_WIDTHS = ['42%', '34%', '48%', '32%', '40%', '36%', '46%', '34%', '38%', '44%'];
  const HINT_DEFAULT = 'Drag a player onto the answer they guessed — or tap a player, then tap the answer.';

  let quiz = null;
  let shared = false;
  let state = null;
  let roster = [];            // players + avatar photos (persisted in localStorage)
  let sessionKey = null;
  let armedPlayerId = null;   // player picked with a click, waiting for an answer tap
  let drag = null;            // pointer drag in progress
  let photoTargetId = null;   // player whose photo is being chosen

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

      const ids = new Set(roster.map(p => p.id));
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

  // ---------- roster + scoring ----------
  function playerById(id) { return roster.find(p => p.id === id) || null; }

  function totalFor(playerId) {
    let total = 0;
    for (const key of Object.keys(state.assignments)) {
      if (state.assignments[key].includes(playerId)) total += parseInt(key.split(':')[1], 10) + 1;
    }
    return total;
  }

  function sortedPlayers() {
    return roster
      .map((p, i) => ({ id: p.id, name: p.name, photo: p.photo, total: totalFor(p.id), order: i }))
      .sort((a, b) => b.total - a.total || a.order - b.order);
  }

  /** Rank index (0-based) this player is assigned to in question qi, or -1. */
  function assignedIndexFor(qi, playerId) {
    for (let i = 0; i < 10; i++) {
      const ids = state.assignments[qi + ':' + i];
      if (ids && ids.includes(playerId)) return i;
    }
    return -1;
  }

  /** Awards answer ii (0-based) of question qi to a player. Each player can hold one answer per question. */
  function assignPlayer(qi, ii, playerId) {
    if (!playerById(playerId)) return;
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
        'Tip: press ', h('kbd', null, 'F'), ' for fullscreen. Once the quiz starts, drag players onto the answers they guessed.'
      ),
      shared
        ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-action': 'save-shared' }, icon('download', 15), 'Save to my quizzes')
        : null
    );
  }

  function viewEnd() {
    const players = sortedPlayers();
    const body = [];
    if (players.length) {
      const top = players[0].total;
      const winners = players.filter(p => p.total === top && top > 0);
      body.push(h('div', { class: 'podium' },
        players.map((p, i) => h('div', { class: 'podium-row' + (i === 0 && top > 0 ? ' winner' : '') },
          h('span', { class: 'podium-rank' }, String(i + 1)),
          avatarEl(p, 'avatar-sm'),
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
      const p = playerById(id);
      if (!p) continue;
      wrap.appendChild(h('button', {
        class: 'row-player', type: 'button',
        'data-action': 'unassign', 'data-key': qi + ':' + ii, 'data-player': id,
        title: 'Remove ' + p.name + ' from #' + (ii + 1) + ' (−' + (ii + 1) + (ii === 0 ? ' pt' : ' pts') + ')',
        'aria-label': 'Remove ' + p.name + ' from number ' + (ii + 1),
      }, avatarEl(p, 'avatar-sm'), h('span', { class: 'row-player-name' }, p.name)));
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
        h('div', { class: 'rail-foot' },
          h('button', { class: 'link-btn', type: 'button', 'data-action': 'reset-scores' }, 'Reset scores')
        )
      )
    );
  }

  function rosterListEl() {
    const list = h('ol', { class: 'roster', id: 'roster' });
    const players = sortedPlayers();
    if (!players.length) {
      list.appendChild(h('li', { class: 'roster-empty' }, 'No players yet. Add the people in the room — then drag them onto the answer they guessed.'));
      return list;
    }
    players.forEach((p, i) => {
      const leader = i === 0 && p.total > 0;
      const selected = armedPlayerId === p.id;
      list.appendChild(h('li', {
        class: 'player-card' + (selected ? ' selected' : '') + (leader ? ' leader' : ''),
        'data-player': p.id,
        title: 'Drag onto a revealed answer — or tap, then tap the answer',
      },
        avatarEl(p, 'avatar-md'),
        h('span', { class: 'player-meta' },
          h('span', { class: 'player-name' }, p.name),
          h('span', { class: 'player-pts' }, String(p.total), ' ', h('small', null, 'pts'))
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
      const p = armedPlayerId ? playerById(armedPlayerId) : null;
      hint.textContent = p ? 'Now tap the answer ' + p.name + ' guessed. (Esc to cancel)' : HINT_DEFAULT;
      hint.classList.toggle('armed', !!p);
    }
    for (const card of app.querySelectorAll('.player-card')) {
      card.classList.toggle('selected', card.dataset.player === armedPlayerId);
    }
  }

  function toggleArmed(playerId) {
    if (!playerById(playerId)) return;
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
    const player = playerById(drag.playerId);
    drag.badge = h('span', { class: 'drag-ghost-badge' }, player ? player.name : '');
    drag.ghost = h('div', { class: 'drag-ghost', 'aria-hidden': 'true' },
      player ? avatarEl(player, 'avatar-xl') : null,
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
    const player = playerById(drag.playerId);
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
      drag.badge.textContent = player ? player.name : '';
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
    roster.push({ id: Store.newId('p'), name: name.slice(0, 24), photo: '' });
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

  async function resetScores() {
    const yes = await confirmDialog({
      title: 'Reset scores?',
      message: 'Every player goes back to 0 points. Players and photos stay in the list.',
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
