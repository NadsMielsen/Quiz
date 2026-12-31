/* Top 10 Quiz — builder: create and edit a quiz. */
(function () {
  'use strict';
  const { h, icon, toast, confirmDialog, copyText } = UI;
  const Store = QuizStore;

  const titleEl = document.getElementById('quiz-title');
  const statusEl = document.getElementById('save-status');
  const qList = document.getElementById('q-list');
  const qProgress = document.getElementById('q-progress');
  const qEditor = document.getElementById('q-editor');

  // ---------- load (or create) the quiz ----------
  const params = new URLSearchParams(location.search);
  let quiz = null;
  if (params.get('new')) {
    quiz = Store.createBlankQuiz();
    Store.saveQuiz(quiz);
    try { history.replaceState(null, '', 'builder.html?id=' + encodeURIComponent(quiz.id)); } catch (e) { /* file:// */ }
  } else {
    quiz = Store.getQuiz(params.get('id') || '');
  }
  if (!quiz) {
    location.replace('index.html');
    return;
  }
  // The builder edits Top 10 quizzes only — emoji quizzes are presented as-is
  if (quiz.type === 'emoji') {
    location.replace('present.html?id=' + encodeURIComponent(quiz.id));
    return;
  }

  let sel = 0;
  let saveTimer = null;

  // ---------- saving ----------
  function setDocTitle() {
    document.title = (quiz.title.trim() || 'Untitled quiz') + ' · Builder';
  }

  function scheduleSave() {
    statusEl.textContent = 'Saving…';
    statusEl.classList.add('dirty');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 350);
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    Store.saveQuiz(quiz);
    statusEl.textContent = 'Saved';
    statusEl.classList.remove('dirty');
  }

  window.addEventListener('pagehide', () => { if (saveTimer) flushSave(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flushSave(); });

  // ---------- sidebar ----------
  function filledCount(q) {
    return q.items.filter(s => typeof s === 'string' && s.trim()).length;
  }

  function renderSidebar() {
    qList.innerHTML = '';
    quiz.questions.forEach((q, i) => {
      const filled = filledCount(q);
      const prompt = (q.prompt || '').trim();
      qList.appendChild(h('li', null,
        h('button', {
          class: 'q-list-item' + (i === sel ? ' active' : ''),
          type: 'button',
          'data-q': String(i),
          'aria-current': i === sel ? 'true' : null,
        },
          h('span', { class: 'q-list-num' }, String(i + 1)),
          h('span', { class: 'q-list-text' + (prompt ? '' : ' empty') }, prompt || 'Untitled question'),
          h('span', { class: 'q-list-count' + (filled === 10 ? ' full' : ''), title: filled + ' of 10 answers filled in' }, filled + '/10')
        )
      ));
    });
    if (!quiz.questions.length) {
      qList.appendChild(h('li', { class: 'q-list-empty' }, 'No questions yet'));
    }
    qProgress.textContent = quiz.questions.length
      ? quiz.questions.length + (quiz.questions.length === 1 ? ' question' : ' questions')
      : '';
  }

  function updateSidebarItem(i) {
    const q = quiz.questions[i];
    if (!q) return;
    const btn = qList.querySelector('[data-q="' + i + '"]');
    if (!btn) return;
    const text = btn.querySelector('.q-list-text');
    const count = btn.querySelector('.q-list-count');
    const prompt = (q.prompt || '').trim();
    const filled = filledCount(q);
    text.textContent = prompt || 'Untitled question';
    text.classList.toggle('empty', !prompt);
    count.textContent = filled + '/10';
    count.classList.toggle('full', filled === 10);
  }

  qList.addEventListener('click', e => {
    const target = e.target instanceof Element ? e.target : e.target.parentElement;
    const btn = target && target.closest('[data-q]');
    if (!btn) return;
    sel = parseInt(btn.dataset.q, 10) || 0;
    renderSidebar();
    renderEditor();
  });

  // ---------- editor ----------
  function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 180) + 'px';
  }

  function renderEditor() {
    qEditor.innerHTML = '';
    if (!quiz.questions.length) {
      qEditor.appendChild(h('div', { class: 'empty-editor' },
        h('div', { class: 'empty-icon' }, icon('plus', 26)),
        h('h3', null, 'No questions yet'),
        h('p', null, 'A quiz is a list of Top 10 questions. Add your first one to get started.'),
        h('button', { class: 'btn btn-primary', type: 'button', 'data-action': 'add-question' }, icon('plus', 18), 'Add question')
      ));
      return;
    }

    sel = Math.min(Math.max(sel, 0), quiz.questions.length - 1);
    const q = quiz.questions[sel];
    const total = quiz.questions.length;

    // prompt
    const promptEl = h('textarea', {
      class: 'textarea', id: 'q-prompt', rows: 1, maxlength: 140,
      placeholder: 'e.g. Most-streamed songs on Spotify of all time',
      'aria-label': 'Question prompt',
    });
    promptEl.value = q.prompt;
    promptEl.addEventListener('input', () => {
      q.prompt = promptEl.value;
      autoGrow(promptEl);
      scheduleSave();
      updateSidebarItem(sel);
    });

    // note
    const noteEl = h('input', {
      class: 'input', id: 'q-note', type: 'text', maxlength: 120,
      placeholder: 'Optional — e.g. Source: Spotify, 2025',
      'aria-label': 'Source or note',
    });
    noteEl.value = q.note;
    noteEl.addEventListener('input', () => {
      q.note = noteEl.value;
      scheduleSave();
    });

    // excluded / not in the list (shown in red under the source on the big screen)
    const excludedEl = h('input', {
      class: 'input', id: 'q-excluded', type: 'text', maxlength: 200,
      placeholder: 'Optional — e.g. something left out of the list, and why',
      'aria-label': 'Not in the list',
    });
    excludedEl.value = q.excluded || '';
    excludedEl.addEventListener('input', () => {
      q.excluded = excludedEl.value;
      scheduleSave();
    });

    // ten ranked slots
    const slots = h('ol', { class: 'slot-list' });
    for (let i = 0; i < 10; i++) {
      const rank = i + 1;
      const input = h('input', {
        class: 'slot-input', type: 'text', maxlength: 120,
        placeholder: 'Answer at #' + rank,
        'data-slot': String(i),
        'aria-label': 'Answer at number ' + rank,
      });
      input.value = q.items[i];
      input.addEventListener('input', () => {
        q.items[i] = input.value;
        const row = input.closest('.slot-row');
        if (row) row.classList.toggle('filled', !!input.value.trim());
        scheduleSave();
        updateSidebarItem(sel);
      });
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const next = slots.querySelector('[data-slot="' + (i + 1) + '"]');
          if (next) next.focus();
        }
      });
      slots.appendChild(h('li', { class: 'slot-row' + (q.items[i].trim() ? ' filled' : '') },
        h('span', { class: 'slot-rank' }, String(rank)),
        input,
        h('span', { class: 'slot-pts' }, rank + (rank === 1 ? ' pt' : ' pts')),
        h('button', {
          class: 'slot-btn', type: 'button', 'data-move': 'up', 'data-slot': String(i),
          disabled: i === 0, title: 'Move up', 'aria-label': 'Move answer at number ' + rank + ' up',
        }, icon('chev-up', 16)),
        h('button', {
          class: 'slot-btn', type: 'button', 'data-move': 'down', 'data-slot': String(i),
          disabled: i === 9, title: 'Move down', 'aria-label': 'Move answer at number ' + rank + ' down',
        }, icon('chev-down', 16))
      ));
    }
    slots.addEventListener('click', e => {
      const target = e.target instanceof Element ? e.target : e.target.parentElement;
      const btn = target && target.closest('[data-move]');
      if (!btn) return;
      const i = parseInt(btn.dataset.slot, 10);
      const j = btn.dataset.move === 'up' ? i - 1 : i + 1;
      if (j < 0 || j > 9) return;
      const tmp = q.items[i];
      q.items[i] = q.items[j];
      q.items[j] = tmp;
      scheduleSave();
      renderEditor();
      updateSidebarItem(sel);
      const moved = qEditor.querySelector('.slot-input[data-slot="' + j + '"]');
      if (moved) moved.focus();
    });

    qEditor.append(
      h('div', { class: 'editor-top' },
        h('span', { class: 'q-badge' }, 'Question ' + (sel + 1) + ' of ' + total),
        h('div', { class: 'editor-tools' },
          h('button', { class: 'icon-btn', type: 'button', 'data-action': 'q-up', disabled: sel === 0, title: 'Move question up', 'aria-label': 'Move question up' }, icon('chev-up', 17)),
          h('button', { class: 'icon-btn', type: 'button', 'data-action': 'q-down', disabled: sel === total - 1, title: 'Move question down', 'aria-label': 'Move question down' }, icon('chev-down', 17)),
          h('button', { class: 'icon-btn', type: 'button', 'data-action': 'q-dup', title: 'Duplicate question', 'aria-label': 'Duplicate question' }, icon('copy', 16)),
          h('button', { class: 'icon-btn danger', type: 'button', 'data-action': 'q-del', title: 'Delete question', 'aria-label': 'Delete question' }, icon('trash', 16))
        )
      ),
      h('div', { class: 'field' },
        h('label', { htmlFor: 'q-prompt' }, 'Prompt'),
        promptEl
      ),
      h('div', { class: 'field' },
        h('label', { htmlFor: 'q-note' }, 'Source / note ', h('span', { class: 'opt' }, 'optional')),
        noteEl
      ),
      h('div', { class: 'field' },
        h('label', { htmlFor: 'q-excluded' }, 'Not in the list ', h('span', { class: 'opt' }, 'optional — shown in red below the source')),
        excludedEl
      ),
      h('div', { class: 'slots' },
        h('div', { class: 'slots-head' },
          h('h3', null, 'Top 10'),
          h('span', { class: 'slots-hint' }, 'Fill in from #1 to #10 — the points on the right are what a correct guess earns.')
        ),
        slots
      )
    );

    autoGrow(promptEl);
  }

  // ---------- question operations ----------
  function addQuestion() {
    quiz.questions.push(Store.createQuestion());
    sel = quiz.questions.length - 1;
    scheduleSave();
    renderSidebar();
    renderEditor();
    const p = document.getElementById('q-prompt');
    if (p) p.focus();
  }

  function swapQuestions(a, b) {
    const tmp = quiz.questions[a];
    quiz.questions[a] = quiz.questions[b];
    quiz.questions[b] = tmp;
  }

  function afterStructureChange() {
    renderSidebar();
    renderEditor();
  }

  qEditor.addEventListener('click', async e => {
    const target = e.target instanceof Element ? e.target : e.target.parentElement;
    const btn = target && target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'add-question') {
      addQuestion();
      return;
    }
    if (!quiz.questions.length) return;

    if (action === 'q-up' && sel > 0) {
      swapQuestions(sel, sel - 1);
      sel--;
      scheduleSave();
      afterStructureChange();
    } else if (action === 'q-down' && sel < quiz.questions.length - 1) {
      swapQuestions(sel, sel + 1);
      sel++;
      scheduleSave();
      afterStructureChange();
    } else if (action === 'q-dup') {
      const copy = Store.cloneQuestion(quiz.questions[sel]);
      quiz.questions.splice(sel + 1, 0, copy);
      sel++;
      scheduleSave();
      afterStructureChange();
    } else if (action === 'q-del') {
      const q = quiz.questions[sel];
      const yes = await confirmDialog({
        title: 'Delete question?',
        message: (q.prompt.trim() ? '“' + q.prompt.trim() + '”' : 'This question') + ' and its ten answers will be removed.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!yes) return;
      quiz.questions.splice(sel, 1);
      sel = Math.min(sel, quiz.questions.length - 1);
      scheduleSave();
      afterStructureChange();
    }
  });

  document.getElementById('btn-add-q').addEventListener('click', addQuestion);

  // ---------- header actions ----------
  titleEl.value = quiz.title;
  titleEl.addEventListener('input', () => {
    quiz.title = titleEl.value;
    setDocTitle();
    scheduleSave();
  });

  document.getElementById('btn-present').addEventListener('click', () => {
    flushSave();
    const check = Store.validateQuiz(quiz);
    if (!check.ok) {
      toast(check.issues[0], 'error');
      return;
    }
    location.href = 'present.html?id=' + encodeURIComponent(quiz.id);
  });

  document.getElementById('btn-share').addEventListener('click', async () => {
    flushSave();
    const ok = await copyText(Store.shareLink(quiz));
    toast(ok ? 'Share link copied' : 'Could not copy the link', ok ? 'success' : 'error');
  });

  document.getElementById('btn-export').addEventListener('click', () => {
    flushSave();
    Store.exportQuizFile(quiz);
    toast('Quiz exported', 'success');
  });

  // ---------- go ----------
  if (!quiz.questions.length) sel = 0;
  setDocTitle();
  renderSidebar();
  renderEditor();
})();
