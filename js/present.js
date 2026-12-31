/* Top 10 Quiz — present mode: the big-screen display with reveal + optional scoreboard. */
(function () {
  'use strict';
  const { h, icon, toast, confirmDialog } = UI;
  const Store = QuizStore;

  const app = document.getElementById('app');
  const SKELETON_WIDTHS = ['46%', '38%', '52%', '34%', '44%', '40%', '50%', '36%', '42%', '48%'];

  let quiz = null;
  let shared = false;
  let state = null;
  let sessionKey = null;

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
    state = loadSession();

    app.addEventListener('click', onClick);
    app.addEventListener('submit', onSubmit);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);

    render();
  }

  // =====================================================================
  // Session state (kept in sessionStorage so a refresh doesn't lose the game)
  // =====================================================================
  function defaultSession() {
    return { view: 'start', qIndex: 0, revealed: {}, players: [], assignments: {}, scoresOpen: false };
  }

  function loadSession() {
    const d = defaultSession();
    try {
      const raw = JSON.parse(sessionStorage.getItem(sessionKey) || 'null');
      if (!raw || typeof raw !== 'object') return d;
      if (raw.view === 'start' || raw.view === 'quiz' || raw.view === 'end') d.view = raw.view;
      d.qIndex = Math.min(Math.max(parseInt(raw.qIndex, 10) || 0, 0), quiz.questions.length - 1);
      d.players = Array.isArray(raw.players)
        ? raw.players.filter(p => p && typeof p.id === 'string' && typeof p.name === 'string')
        : [];
      d.scoresOpen = !!raw.scoresOpen;

      d.revealed = {};
      for (let qi = 0; qi < quiz.questions.length; qi++) {
        const arr = raw.revealed && Array.isArray(raw.revealed[qi]) ? raw.revealed[qi] : [];
        d.revealed[qi] = Array.from({ length: 10 }, (_, i) => arr[i] === true);
      }

      const ids = new Set(d.players.map(p => p.id));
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

  function totalFor(playerId) {
    let total = 0;
    for (const key of Object.keys(state.assignments)) {
      if (state.assignments[key].includes(playerId)) total += parseInt(key.split(':')[1], 10) + 1;
    }
    return total;
  }

  function sortedPlayers() {
    return state.players
      .map((p, i) => ({ id: p.id, name: p.name, total: totalFor(p.id), order: i }))
      .sort((a, b) => b.total - a.total || a.order - b.order);
  }

  function isTyping(t) {
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  // =====================================================================
  // Views
  // =====================================================================
  function render() {
    document.title = (quiz.title || 'Untitled quiz') + ' · Top 10 Quiz';
    app.innerHTML = '';
    if (state.view === 'start') app.appendChild(viewStart());
    else if (state.view === 'end') app.appendChild(viewEnd());
    else app.appendChild(viewQuiz());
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
    const startBtn = h('button', { class: 'btn btn-primary start-btn', type: 'button', 'data-action': 'start' },
      'Start quiz', icon('play', 22), h('kbd', null, 'Space')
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
      startBtn,
      h('p', { class: 'start-foot' }, 'Tip: press ', h('kbd', null, 'F'), ' for fullscreen while presenting'),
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
    return h('div', { class: 'present-shell', 'data-scores': state.scoresOpen ? 'open' : 'closed' },
      topBar(),
      mainArea(),
      controlsArea(),
      scorePanel()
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
          class: 'btn btn-soft btn-scores', type: 'button', 'data-action': 'toggle-scores',
          'aria-pressed': state.scoresOpen ? 'true' : 'false', title: 'Toggle scoreboard (S)',
        }, icon('trophy', 16), h('span', { class: 'scores-label' }, 'Scores'), h('span', { class: 'count', id: 'score-count' }, String(state.players.length))),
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
          : h('span', { class: 'item-text' }, h('span', { class: 'skeleton', style: { '--w': SKELETON_WIDTHS[i] } })),
        h('span', { class: 'pts' }, rank + (rank === 1 ? ' pt' : ' pts'))
      ));
    }
    return list;
  }

  // Scoreboard panel: one row per revealed answer of the current question,
  // newest (highest rank) first, with a chip per player for awarding its points.
  function awardRowEl(qi, ii) {
    const q = quiz.questions[qi];
    const key = qi + ':' + ii;
    const assigned = state.assignments[key] || [];
    const rank = ii + 1;
    const chips = h('div', { class: 'award-chips' });
    for (const p of state.players) {
      chips.appendChild(h('button', {
        class: 'chip-btn' + (assigned.includes(p.id) ? ' assigned' : ''),
        type: 'button',
        'data-action': 'assign', 'data-key': key, 'data-player': p.id,
        'aria-pressed': assigned.includes(p.id) ? 'true' : 'false',
        title: 'Give ' + rank + ' pts to ' + p.name,
      }, p.name));
    }
    return h('li', { class: 'award-row' + (rank === 10 ? ' gold' : ''), 'data-key': key },
      h('span', { class: 'award-rank', title: '#' + rank + ' · ' + rank + (rank === 1 ? ' pt' : ' pts') }, String(rank)),
      h('div', { class: 'award-body' },
        h('div', { class: 'award-text', title: q.items[ii] || '' }, q.items[ii] || '—'),
        chips
      )
    );
  }

  function awardListEl() {
    const qi = state.qIndex;
    const rev = revealedOf(qi);
    const list = h('ol', { class: 'award-list', id: 'award-list' });
    const revealedIdx = [];
    for (let i = 0; i < 10; i++) if (rev[i]) revealedIdx.push(i);
    if (!revealedIdx.length) {
      list.appendChild(h('li', { class: 'award-empty' }, 'Reveal an answer on the display, then award its points here.'));
      return list;
    }
    if (!state.players.length) {
      list.appendChild(h('li', { class: 'award-empty' }, 'Add players above to start awarding points.'));
      return list;
    }
    revealedIdx.reverse().forEach(ii => list.appendChild(awardRowEl(qi, ii)));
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

  function scorePanel() {
    return h('aside', { class: 'score-panel', 'aria-label': 'Scoreboard' },
      h('div', { class: 'score-panel-inner' },
        h('div', { class: 'score-head' },
          h('h2', null, icon('trophy', 19), 'Scoreboard'),
          h('button', { class: 'icon-btn', type: 'button', 'data-action': 'toggle-scores', title: 'Close scoreboard', 'aria-label': 'Close scoreboard' }, icon('x', 17))
        ),
        h('form', { class: 'add-player', id: 'add-player-form', autocomplete: 'off' },
          h('input', { class: 'input', id: 'add-player-input', type: 'text', placeholder: 'Add a player…', maxlength: 24, 'aria-label': 'Player name' }),
          h('button', { class: 'btn btn-primary', type: 'submit' }, 'Add')
        ),
        h('div', { class: 'score-scroll' },
          h('section', { class: 'score-section' },
            h('h3', null, 'Players'),
            scoreListEl()
          ),
          h('section', { class: 'score-section' },
            h('h3', null, 'Award points'),
            h('p', { class: 'score-hint' }, 'Tap the players who guessed each revealed answer. Tap again to undo.'),
            awardListEl()
          )
        ),
        h('div', { class: 'score-foot' },
          h('button', { class: 'link-btn', type: 'button', 'data-action': 'reset-scores' }, 'Reset scores')
        )
      )
    );
  }

  function scoreListEl() {
    const players = sortedPlayers();
    const list = h('ol', { class: 'score-list', id: 'score-list' });
    if (!players.length) {
      list.appendChild(h('li', { class: 'score-empty' },
        'No players yet. Add the people in the room above, then tap them under the answers they guessed.'
      ));
      return list;
    }
    players.forEach((p, i) => {
      const medal = p.total > 0 && i < 3 ? ' top' + (i + 1) : '';
      list.appendChild(h('li', { class: 'score-row' + medal, 'data-player': p.id },
        h('span', { class: 'score-pos' }, String(i + 1)),
        h('span', { class: 'score-name' }, p.name),
        h('span', { class: 'score-pts' }, String(p.total), ' ', h('small', null, 'pts')),
        h('button', {
          class: 'score-remove', type: 'button', 'data-action': 'remove-player', 'data-player': p.id,
          title: 'Remove ' + p.name, 'aria-label': 'Remove ' + p.name,
        }, icon('x', 14))
      ));
    });
    return list;
  }

  // =====================================================================
  // Targeted refreshes (avoid rebuilding the whole screen on every tap)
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

  function refreshAwardList() {
    const old = document.getElementById('award-list');
    if (old) old.replaceWith(awardListEl());
  }

  function refreshScores() {
    const old = document.getElementById('score-list');
    if (old) old.replaceWith(scoreListEl());
    refreshAwardList();
    const c = document.getElementById('score-count');
    if (c) c.textContent = String(state.players.length);
  }

  // =====================================================================
  // Actions
  // =====================================================================
  function startQuiz() {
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
    refreshAwardList();
    if (state.scoresOpen) {
      const row = app.querySelector('.award-row[data-key="' + qi + ':' + idx + '"]');
      if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
    }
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
    refreshAwardList();
  }

  function goToQuestion(i) {
    if (i < 0) return;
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

  function toggleScores(force) {
    state.scoresOpen = typeof force === 'boolean' ? force : !state.scoresOpen;
    saveSession();
    const shell = app.querySelector('.present-shell');
    if (shell) shell.dataset.scores = state.scoresOpen ? 'open' : 'closed';
    const btn = app.querySelector('.btn-scores');
    if (btn) btn.setAttribute('aria-pressed', state.scoresOpen ? 'true' : 'false');
    if (state.scoresOpen) refreshScores();
    // Deliberately no autofocus on the player input: opening the panel must not
    // steal Space from "reveal next".
  }

  function toggleAssign(key, playerId) {
    const cur = state.assignments[key] ? state.assignments[key].slice() : [];
    const i = cur.indexOf(playerId);
    if (i >= 0) cur.splice(i, 1); else cur.push(playerId);
    if (cur.length) state.assignments[key] = cur; else delete state.assignments[key];
    saveSession();

    const hadFocus = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.action === 'assign';
    refreshScores();
    if (hadFocus) {
      const el = app.querySelector('.chip-btn[data-key="' + key + '"][data-player="' + playerId + '"]');
      if (el) el.focus();
    }
  }

  function addPlayer(name) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name) return false;
    if (state.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      toast('That name is already on the scoreboard', 'error');
      return false;
    }
    state.players.push({ id: Store.newId('p'), name: name.slice(0, 24) });
    saveSession();
    refreshScores();
    return true;
  }

  function removePlayer(id) {
    state.players = state.players.filter(p => p.id !== id);
    for (const key of Object.keys(state.assignments)) {
      state.assignments[key] = state.assignments[key].filter(pid => pid !== id);
      if (!state.assignments[key].length) delete state.assignments[key];
    }
    saveSession();
    refreshScores();
  }

  async function resetScores() {
    const yes = await confirmDialog({
      title: 'Reset scores?',
      message: 'Every player goes back to 0 points. Player names stay on the scoreboard.',
      confirmLabel: 'Reset scores',
      danger: true,
    });
    if (!yes) return;
    state.assignments = {};
    saveSession();
    refreshScores();
  }

  function playAgain() {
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

  // =====================================================================
  // Events
  // =====================================================================
  function onClick(e) {
    const target = e.target instanceof Element ? e.target : e.target.parentElement;
    const btn = target && target.closest('[data-action]');
    if (!btn || !app.contains(btn)) return;
    const action = btn.dataset.action;
    switch (action) {
      case 'start': startQuiz(); break;
      case 'reveal': revealNext(); break;
      case 'reveal-all': revealAll(); break;
      case 'prev': goToQuestion(state.qIndex - 1); break;
      case 'next': goToQuestion(state.qIndex + 1); break;
      case 'toggle-scores': toggleScores(); break;
      case 'assign': toggleAssign(btn.dataset.key, btn.dataset.player); break;
      case 'remove-player': removePlayer(btn.dataset.player); break;
      case 'reset-scores': resetScores(); break;
      case 'play-again': playAgain(); break;
      case 'save-shared': saveShared(); break;
      case 'fullscreen': toggleFullscreen(); break;
      case 'exit': location.href = 'index.html'; break;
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
    const onControl = e.target && e.target.closest && e.target.closest('button, a');

    if (key === ' ' || key === 'Spacebar') {
      e.preventDefault(); // Space is always "reveal next" (or "start"), never re-clicks a focused button
      if (state.view === 'start') startQuiz();
      else if (state.view === 'quiz') revealNext();
      return;
    }
    if (key === 'Enter' && state.view === 'start' && !onControl) {
      e.preventDefault();
      startQuiz();
      return;
    }
    if (state.view === 'quiz') {
      if (key === 'ArrowRight') { e.preventDefault(); goToQuestion(state.qIndex + 1); }
      else if (key === 'ArrowLeft') { e.preventDefault(); goToQuestion(state.qIndex - 1); }
      else if (key === 'a' || key === 'A') { revealAll(); }
      else if (key === 'Escape') { if (state.scoresOpen) toggleScores(false); }
    }
    if (key === 'f' || key === 'F') { e.preventDefault(); toggleFullscreen(); }
    else if (key === 's' || key === 'S') { if (state.view === 'quiz') toggleScores(); }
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
