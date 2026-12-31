/* Top 10 Quiz — answer key: every answer of a quiz at a glance (phone-friendly, for the host). */
(function () {
  'use strict';
  const { h, icon, toast, copyText } = UI;
  const Store = QuizStore;

  const main = document.getElementById('key-main');
  const copyBtn = document.getElementById('btn-copy-key');

  let quiz = null;

  function boot() {
    Store.installBuiltins(); // so key.html?id=<built-in> works even on a fresh phone
    const match = (location.hash || '').match(/(?:^#|&)q=([^&]+)/);
    if (match) {
      let code = match[1];
      try { code = decodeURIComponent(code); } catch (e) { /* keep raw */ }
      quiz = Store.decodeQuiz(code);
    } else {
      const id = new URLSearchParams(location.search).get('id');
      quiz = id ? Store.getQuiz(id) : null;
    }
    if (!quiz) {
      return showError('Quiz not found', 'Open the answer key from a quiz card on the home page, or press “Answer key” while presenting. To use it on another device, copy the link from there.');
    }
    render();
  }

  function render() {
    const isEmoji = quiz.type === 'emoji';
    const n = quiz.questions.length;
    document.title = 'Answer key · ' + (quiz.title || 'Untitled quiz');
    main.innerHTML = '';
    main.appendChild(h('section', { class: 'key-head' },
      h('p', { class: 'eyebrow' }, 'Answer key'),
      h('h1', { class: 'key-title' }, quiz.title || 'Untitled quiz'),
      h('p', { class: 'key-sub' }, (isEmoji ? 'Emoji quiz' : 'Top 10 quiz') + ' · ' + (n === 1 ? '1 question' : n + ' questions')),
      h('p', { class: 'key-hint' }, 'Every answer at a glance — keep this open on your phone while you present.')
    ));
    main.appendChild(isEmoji ? emojiKey() : top10Key());
  }

  /** Emoji tokens: a literal emoji, or "img:<file>" for a bundled picture in assets/emoji/. */
  function emojiGlyphEl(token) {
    if (token.indexOf('img:') === 0) {
      return h('img', { class: 'key-emoji-img', src: 'assets/emoji/' + token.slice(4), alt: '' });
    }
    return h('span', { class: 'key-emoji-char' }, token);
  }

  /** Emoji quiz: questions grouped under their category, with the emojis in reveal order + the answer. */
  function emojiKey() {
    const wrap = h('div', { class: 'key-sections' });
    let currentCat = null;
    let list = null;
    quiz.questions.forEach((q, qi) => {
      const num = qi + 1;
      const cat = q.category || '';
      if (!list || cat !== currentCat) {
        currentCat = cat;
        const section = h('section', { class: 'key-cat-block' });
        if (cat) section.appendChild(h('h2', { class: 'key-cat' }, cat));
        list = h('ol', { class: 'key-list' });
        section.appendChild(list);
        wrap.appendChild(section);
      }
      const emojis = Array.isArray(q.emojis) ? q.emojis : [];
      list.appendChild(h('li', { class: 'key-item', id: 'q' + num, 'data-q': String(num) },
        h('span', { class: 'key-num' }, String(num)),
        h('div', { class: 'key-body' },
          h('div', { class: 'key-emojis' }, emojis.length ? emojis.map(emojiGlyphEl) : h('span', { class: 'key-empty' }, 'No emojis')),
          h('p', { class: 'key-answer' }, q.answer || '—')
        )
      ));
    });
    return wrap;
  }

  /** Top 10 quiz: prompt, source note and the ten answers in rank order. */
  function top10Key() {
    const list = h('ol', { class: 'key-list key-list-top10' });
    quiz.questions.forEach((q, qi) => {
      const num = qi + 1;
      const answers = h('ol', { class: 'key-answers' });
      (q.items || []).forEach((item, i) => {
        if (!item || !item.trim()) return;
        answers.appendChild(h('li', null,
          h('span', { class: 'key-ans-rank' }, String(i + 1)),
          h('span', { class: 'key-ans-text' }, item)
        ));
      });
      list.appendChild(h('li', { class: 'key-item key-item-top10', id: 'q' + num, 'data-q': String(num) },
        h('span', { class: 'key-num' }, String(num)),
        h('div', { class: 'key-body' },
          h('h3', { class: 'key-prompt' }, q.prompt || 'Untitled question'),
          q.note ? h('p', { class: 'key-note' }, q.note) : null,
          q.excluded ? h('p', { class: 'key-excluded' }, q.excluded) : null,
          answers
        )
      ));
    });
    return list;
  }

  function showError(title, message) {
    document.title = 'Answer key · Top 10 Quiz';
    main.innerHTML = '';
    main.appendChild(h('div', { class: 'key-error' },
      h('p', { class: 'eyebrow' }, 'Answer key'),
      h('h1', { class: 'key-title' }, title),
      h('p', { class: 'key-hint' }, message),
      h('a', { class: 'btn btn-primary', href: 'index.html' }, icon('home', 17), 'My quizzes')
    ));
    if (copyBtn) copyBtn.hidden = true;
  }

  copyBtn.addEventListener('click', async () => {
    if (!quiz) return;
    const ok = await copyText(Store.keyLink(quiz));
    toast(ok ? 'Answer key link copied — open it on your phone' : 'Could not copy the link', ok ? 'success' : 'error');
  });

  boot();
})();
