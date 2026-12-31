/* Top 10 Quiz — home page: the quiz library stored in this browser. */
(function () {
  'use strict';
  const { h, icon, toast, confirmDialog, copyText, formatDate } = UI;
  const Store = QuizStore;

  const grid = document.getElementById('quiz-grid');
  const countEl = document.getElementById('quiz-count');
  const fileInput = document.getElementById('import-file');

  Store.installBuiltins();

  function render() {
    const quizzes = Store.listQuizzes();
    countEl.textContent = quizzes.length ? quizzes.length + (quizzes.length === 1 ? ' quiz' : ' quizzes') : '';
    grid.innerHTML = '';
    if (!quizzes.length) {
      grid.appendChild(emptyState());
      return;
    }
    for (const quiz of quizzes) grid.appendChild(card(quiz));
  }

  function emptyState() {
    return h('div', { class: 'empty-state' },
      h('div', { class: 'empty-icon' }, icon('list', 28)),
      h('h3', null, 'No quizzes yet'),
      h('p', null, 'Create your first Top 10 quiz — add a question, fill in the ten answers, and present it on the big screen.'),
      h('a', { class: 'btn btn-primary', href: 'builder.html?new=1' }, icon('plus', 18), 'Create a quiz')
    );
  }

  function toolBtn(iconName, label, action, danger) {
    return h('button', {
      class: 'icon-btn' + (danger ? ' danger' : ''),
      type: 'button',
      'data-action': action,
      title: label,
      'aria-label': label,
    }, icon(iconName, 17));
  }

  function card(quiz) {
    const issues = Store.validateQuiz(quiz).issues;
    const ready = issues.length === 0;
    const n = quiz.questions.length;
    const isEmoji = quiz.type === 'emoji';
    return h('article', { class: 'quiz-card', 'data-id': quiz.id },
      h('div', { class: 'quiz-card-top' },
        h('div', { class: 'quiz-card-chips' },
          h('span', { class: 'chip' }, n === 1 ? '1 question' : n + ' questions'),
          isEmoji ? h('span', { class: 'chip chip-emoji', title: 'One emoji is revealed at a time — points depend on how many were needed' }, 'Emoji quiz') : null
        ),
        h('span', { class: 'pill ' + (ready ? 'ready' : 'draft'), title: ready ? 'Ready to present' : issues.join(' ') }, ready ? 'Ready' : 'Draft')
      ),
      h('h3', { class: 'quiz-card-title' }, quiz.title || 'Untitled quiz'),
      h('p', { class: 'quiz-card-meta' }, 'Edited ' + formatDate(quiz.updatedAt)),
      h('div', { class: 'quiz-card-actions' },
        ready
          ? h('a', { class: 'btn btn-primary', href: 'present.html?id=' + encodeURIComponent(quiz.id) }, icon('play', 16), 'Present')
          : h('button', { class: 'btn btn-primary is-disabled', type: 'button', 'data-action': 'cant-present', title: issues[0] }, icon('play', 16), 'Present'),
        // The builder edits Top 10 quizzes; emoji quizzes are presented as-is (duplicate/export still work)
        isEmoji ? null : h('a', { class: 'btn btn-soft', href: 'builder.html?id=' + encodeURIComponent(quiz.id) }, icon('pencil', 15), 'Edit')
      ),
      h('div', { class: 'quiz-card-tools' },
        toolBtn('link', 'Copy share link', 'link'),
        toolBtn('eye', 'Answer key (new tab)', 'key'),
        toolBtn('download', 'Export as JSON', 'export'),
        toolBtn('copy', 'Duplicate', 'duplicate'),
        toolBtn('trash', 'Delete', 'delete', true)
      )
    );
  }

  grid.addEventListener('click', async e => {
    const target = e.target instanceof Element ? e.target : e.target.parentElement;
    const btn = target && target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'cant-present') {
      toast(btn.title || 'Finish the quiz in Edit first', 'error');
      return;
    }
    const cardEl = btn.closest('[data-id]');
    const id = cardEl && cardEl.dataset.id;
    const quiz = id ? Store.getQuiz(id) : null;
    if (!quiz) { render(); return; }

    if (action === 'key') {
      window.open(Store.keyLink(quiz), '_blank', 'noopener');
    } else if (action === 'link') {
      const ok = await copyText(Store.shareLink(quiz));
      toast(ok ? 'Share link copied' : 'Could not copy the link', ok ? 'success' : 'error');
    } else if (action === 'export') {
      Store.exportQuizFile(quiz);
      toast('Quiz exported', 'success');
    } else if (action === 'duplicate') {
      Store.duplicateQuiz(id);
      render();
      toast('Quiz duplicated', 'success');
    } else if (action === 'delete') {
      const yes = await confirmDialog({
        title: 'Delete quiz?',
        message: '“' + (quiz.title || 'Untitled quiz') + '” will be permanently removed from this browser.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (yes) {
        Store.deleteQuiz(id);
        render();
        toast('Quiz deleted');
      }
    }
  });

  document.getElementById('btn-import').addEventListener('click', () => fileInput.click());

  document.getElementById('btn-delete-all').addEventListener('click', async () => {
    const yes = await confirmDialog({
      title: 'Delete all data?',
      message: 'This permanently deletes all quizzes, players, teams, photos and scores stored in this browser, and restores the built-in quizzes. It cannot be undone.',
      confirmLabel: 'Delete everything',
      danger: true,
    });
    if (!yes) return;
    Store.deleteAllData();
    window.location.replace('index.html');
  });

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    let total = 0;
    for (const file of files) {
      try {
        const text = await file.text();
        const quizzes = Store.parseImport(text);
        total += Store.importQuizzes(quizzes);
      } catch (err) {
        toast(err && err.message ? err.message : 'Could not import that file', 'error');
      }
    }
    if (total) {
      render();
      toast(total === 1 ? '1 quiz imported' : total + ' quizzes imported', 'success');
    }
  });

  render();
})();
