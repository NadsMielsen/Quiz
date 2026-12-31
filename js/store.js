/* Top 10 Quiz — data layer: quiz model, localStorage library, import/export, share links. */
(function () {
  'use strict';

  const LIB_KEY = 'top10quiz:library:v1';
  const SEEN_KEY = 'top10quiz:builtin-seen:v1';
  const ROSTER_KEY = 'top10quiz:roster:v1';
  const TEAMS_KEY = 'top10quiz:teams:v1';
  const ITEM_COUNT = 10;
  const MAX_PHOTO_CHARS = 600000; // ~450 KB data URL guard per avatar

  // ---------- ids ----------
  function newId(prefix) {
    let s = '';
    try {
      const b = new Uint8Array(6);
      crypto.getRandomValues(b);
      for (let i = 0; i < b.length; i++) s += b[i].toString(36).padStart(2, '0');
    } catch (e) {
      s = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    }
    return prefix + '_' + s;
  }

  // ---------- model ----------
  // Two quiz types share the library, the roster and the presenter:
  //   'top10' (default): hidden Top 10 lists — guess the 10th place, the rank is the score
  //   'emoji': emoji rebuses — one emoji is revealed at a time, points depend on how many were needed
  const MAX_EMOJIS = 8;

  function normalizeItems(items) {
    const out = [];
    for (let i = 0; i < ITEM_COUNT; i++) {
      out.push(items && typeof items[i] === 'string' ? items[i].trim() : '');
    }
    return out;
  }

  function createQuestion() {
    return { id: newId('qq'), prompt: '', note: '', excluded: '', items: normalizeItems([]) };
  }

  function cloneQuestion(q) {
    return { id: newId('qq'), prompt: q.prompt || '', note: q.note || '', excluded: typeof q.excluded === 'string' ? q.excluded : '', items: normalizeItems(q.items) };
  }

  /** Emoji tokens: a literal emoji ("📚") or a bundled picture ("img:building.png" → assets/emoji/). */
  function normalizeEmojis(list) {
    const out = [];
    if (!Array.isArray(list)) return out;
    for (const e of list) {
      if (typeof e !== 'string') continue;
      const s = e.trim();
      if (!s) continue;
      out.push(s.slice(0, 120));
      if (out.length >= MAX_EMOJIS) break;
    }
    return out;
  }

  function normalizeEmojiQuestion(rq) {
    return {
      id: typeof rq.id === 'string' && rq.id ? rq.id : newId('qq'),
      category: typeof rq.category === 'string' ? rq.category.trim().slice(0, 80) : '',
      emojis: normalizeEmojis(rq.emojis),
      answer: typeof rq.answer === 'string' ? rq.answer.trim() : '',
    };
  }

  function normalizeQuiz(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const now = new Date().toISOString();
    const type = raw.type === 'emoji' ? 'emoji' : 'top10';
    const quiz = {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId('q'),
      type: type,
      title: typeof raw.title === 'string' ? raw.title.trim() : '',
      credit: typeof raw.credit === 'string' ? raw.credit.trim().slice(0, 160) : '',
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      questions: [],
    };
    const list = Array.isArray(raw.questions) ? raw.questions : [];
    for (const rq of list) {
      if (!rq || typeof rq !== 'object') continue;
      if (type === 'emoji') {
        quiz.questions.push(normalizeEmojiQuestion(rq));
      } else {
        quiz.questions.push({
          id: typeof rq.id === 'string' && rq.id ? rq.id : newId('qq'),
          prompt: typeof rq.prompt === 'string' ? rq.prompt.trim() : '',
          note: typeof rq.note === 'string' ? rq.note.trim() : '',
          excluded: typeof rq.excluded === 'string' ? rq.excluded.trim() : '',
          items: normalizeItems(rq.items),
        });
      }
    }
    return quiz;
  }

  function createBlankQuiz() {
    return normalizeQuiz({ title: '', questions: [createQuestion()] });
  }

  function validateQuiz(quiz) {
    const issues = [];
    if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length === 0) {
      issues.push('Add at least one question.');
      return { ok: false, issues };
    }
    if (quiz.type === 'emoji') {
      quiz.questions.forEach((q, i) => {
        const n = i + 1;
        if (!q.emojis || !q.emojis.length) issues.push('Question ' + n + ' needs at least one emoji.');
        if (!q.answer || !q.answer.trim()) issues.push('Question ' + n + ' needs an answer.');
      });
      return { ok: issues.length === 0, issues };
    }
    quiz.questions.forEach((q, i) => {
      const n = i + 1;
      if (!q.prompt || !q.prompt.trim()) issues.push('Question ' + n + ' needs a prompt.');
      const filled = (q.items || []).filter(s => typeof s === 'string' && s.trim()).length;
      const missing = ITEM_COUNT - filled;
      if (missing > 0) issues.push('Question ' + n + ' is missing ' + missing + ' answer' + (missing === 1 ? '' : 's') + '.');
    });
    return { ok: issues.length === 0, issues };
  }

  // ---------- library (localStorage) ----------
  function readLibrary() {
    try {
      const raw = JSON.parse(localStorage.getItem(LIB_KEY) || '[]');
      return Array.isArray(raw) ? raw.map(normalizeQuiz) : [];
    } catch (e) {
      return [];
    }
  }

  function writeLibrary(list) {
    try {
      localStorage.setItem(LIB_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  function listQuizzes() {
    return readLibrary().sort((a, b) =>
      String(b.updatedAt).localeCompare(String(a.updatedAt)) ||
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
  }

  function getQuiz(id) {
    return readLibrary().find(q => q.id === id) || null;
  }

  /**
   * Save a quiz. By default keeps its id (upsert). With { asNew: true } stores
   * a fresh copy with a new id and returns the stored copy.
   */
  function saveQuiz(quiz, opts) {
    opts = opts || {};
    const lib = readLibrary();
    const now = new Date().toISOString();
    const target = normalizeQuiz(JSON.parse(JSON.stringify(quiz)));
    target.id = opts.asNew ? newId('q') : quiz.id;
    target.createdAt = opts.asNew || !quiz.createdAt ? now : quiz.createdAt;
    target.updatedAt = now;
    const idx = lib.findIndex(q => q.id === target.id);
    if (idx >= 0) lib[idx] = target; else lib.unshift(target);
    writeLibrary(lib);
    quiz.updatedAt = now;
    return target;
  }

  function deleteQuiz(id) {
    writeLibrary(readLibrary().filter(q => q.id !== id));
  }

  function duplicateQuiz(id) {
    const src = getQuiz(id);
    if (!src) return null;
    const now = new Date().toISOString();
    const copy = normalizeQuiz(JSON.parse(JSON.stringify(src)));
    copy.id = newId('q');
    copy.title = ((src.title || 'Untitled quiz') + ' (copy)').slice(0, 80);
    copy.questions = copy.questions.map(q => Object.assign({}, q, { id: newId('qq') }));
    copy.createdAt = now;
    copy.updatedAt = now;
    const lib = readLibrary();
    lib.unshift(copy);
    writeLibrary(lib);
    return copy;
  }

  // ---------- import / export ----------
  function slugify(text) {
    return String(text || 'quiz')
      .toLowerCase()
      .replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'quiz';
  }

  function shareable(quiz) {
    const type = quiz.type === 'emoji' ? 'emoji' : 'top10';
    return {
      id: quiz.id,
      type: type,
      title: quiz.title || '',
      credit: quiz.credit || '',
      questions: (quiz.questions || []).map(q => type === 'emoji'
        ? { id: q.id, category: q.category || '', emojis: normalizeEmojis(q.emojis), answer: q.answer || '' }
        : { id: q.id, prompt: q.prompt || '', note: q.note || '', excluded: q.excluded || '', items: normalizeItems(q.items) }),
    };
  }

  function exportObject(quiz) {
    const out = shareable(quiz);
    out.format = 'top10quiz';
    out.version = 1;
    out.createdAt = quiz.createdAt;
    out.updatedAt = quiz.updatedAt;
    return out;
  }

  function exportQuizFile(quiz) {
    const blob = new Blob([JSON.stringify(exportObject(quiz), null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = slugify(quiz.title) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Parses the text of an exported file. Accepts a single quiz, an array, or { quizzes: [...] }. */
  function parseImport(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      throw new Error('That file is not valid JSON.');
    }
    const items = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.quizzes) ? raw.quizzes : [raw]);
    const quizzes = [];
    for (const item of items) {
      if (!item || typeof item !== 'object' || !Array.isArray(item.questions)) continue;
      const questions = item.questions.filter(q => q && typeof q === 'object');
      if (!questions.length) continue;
      quizzes.push(normalizeQuiz({
        id: item.id,
        type: item.type,
        title: item.title,
        credit: item.credit,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        questions: questions,
      }));
    }
    if (!quizzes.length) throw new Error('No quizzes found in that file.');
    return quizzes;
  }

  /** Upserts imported quizzes (same id replaces the existing one). Returns how many were imported. */
  function importQuizzes(quizzes) {
    const lib = readLibrary();
    const now = new Date().toISOString();
    let count = 0;
    for (const quiz of quizzes) {
      quiz.updatedAt = now;
      const idx = lib.findIndex(q => q.id === quiz.id);
      if (idx >= 0) lib[idx] = quiz; else lib.unshift(quiz);
      count++;
    }
    writeLibrary(lib);
    return count;
  }

  // ---------- share links (#q=<base64url json>) ----------
  function encodeQuiz(quiz) {
    const json = JSON.stringify(shareable(quiz));
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeQuiz(code) {
    try {
      let b64 = String(code).replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const raw = JSON.parse(new TextDecoder().decode(bytes));
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.questions)) return null;
      return normalizeQuiz(raw);
    } catch (e) {
      return null;
    }
  }

  function shareLink(quiz) {
    const url = new URL('present.html', location.href);
    url.search = '';
    url.hash = 'q=' + encodeQuiz(quiz);
    return url.href;
  }

  /** Answer-key link (key.html#q=…): the quiz is packed into the URL, so it opens on a phone too. */
  function keyLink(quiz) {
    const url = new URL('key.html', location.href);
    url.search = '';
    url.hash = 'q=' + encodeQuiz(quiz);
    return url.href;
  }

  // ---------- players (roster with avatars, kept across quiz nights) ----------
  function normalizePlayer(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = typeof raw.name === 'string' ? raw.name.trim().replace(/\s+/g, ' ').slice(0, 24) : '';
    if (!name) return null;
    const photo = typeof raw.photo === 'string' && raw.photo.indexOf('data:image/') === 0 && raw.photo.length <= MAX_PHOTO_CHARS
      ? raw.photo
      : '';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId('p'),
      name: name,
      photo: photo,
      teamId: typeof raw.teamId === 'string' && raw.teamId.indexOf('t_') === 0 ? raw.teamId.slice(0, 40) : '',
    };
  }

  function listPlayers() {
    try {
      const raw = JSON.parse(localStorage.getItem(ROSTER_KEY) || '[]');
      return Array.isArray(raw) ? raw.map(normalizePlayer).filter(Boolean) : [];
    } catch (e) {
      return [];
    }
  }

  /** Persists the roster (names + avatar photos + team membership). Returns false when storage is full/unavailable. */
  function savePlayers(list) {
    const clean = (Array.isArray(list) ? list : []).map(normalizePlayer).filter(Boolean);
    try {
      localStorage.setItem(ROSTER_KEY, JSON.stringify(clean));
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------- teams (players with a teamId play together as one contestant) ----------
  function normalizeTeam(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = typeof raw.name === 'string' ? raw.name.trim().replace(/\s+/g, ' ').slice(0, 30) : '';
    if (!name) return null;
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId('t'),
      name: name,
    };
  }

  function listTeams() {
    try {
      const raw = JSON.parse(localStorage.getItem(TEAMS_KEY) || '[]');
      return Array.isArray(raw) ? raw.map(normalizeTeam).filter(Boolean) : [];
    } catch (e) {
      return [];
    }
  }

  function saveTeams(list) {
    const clean = (Array.isArray(list) ? list : []).map(normalizeTeam).filter(Boolean);
    try {
      localStorage.setItem(TEAMS_KEY, JSON.stringify(clean));
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------- reset ----------
  /** Deletes every key this app keeps in localStorage and sessionStorage (quizzes, built-ins' seen list, players, teams, photos, scores). */
  function deleteAllData() {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      try {
        for (let i = storage.length - 1; i >= 0; i--) {
          const key = storage.key(i);
          if (key && key.indexOf('top10quiz:') === 0) storage.removeItem(key);
        }
      } catch (e) { /* storage unavailable — ignore */ }
    }
  }

  // ---------- built-in quizzes ----------
  // Built-ins (see data/builtin-quizzes.js) are copied into the local library once.
  // Deleting one later does not bring it back: its id is remembered in `seen`.
  function installBuiltins() {
    try {
      const builtins = Array.isArray(window.BUILTIN_QUIZZES) ? window.BUILTIN_QUIZZES : [];
      if (!builtins.length) return;
      let seen = null;
      const rawSeen = localStorage.getItem(SEEN_KEY);
      if (rawSeen !== null) {
        try { seen = JSON.parse(rawSeen); } catch (e) { seen = null; }
      }
      const lib = readLibrary();
      if (!Array.isArray(seen)) seen = [];
      const base = Date.now();
      let changed = false;
      // The old built-in demo quiz is no longer shipped: remove its untouched copy from existing libraries.
      const demoIdx = lib.findIndex(x => x.id === 'q_builtin_demo');
      if (demoIdx >= 0 && lib[demoIdx].createdAt === lib[demoIdx].updatedAt) {
        lib.splice(demoIdx, 1);
        changed = true;
      }
      const demoSeen = seen.indexOf('q_builtin_demo');
      if (demoSeen >= 0) seen.splice(demoSeen, 1);
      builtins.forEach((raw, i) => {
        const q = normalizeQuiz(raw);
        if (seen.indexOf(q.id) >= 0) return;
        // Swap out an older edition this built-in replaces — but only if that
        // edition is untouched (never edited/saved in the builder).
        if (Array.isArray(raw.replaces)) {
          for (const oldId of raw.replaces) {
            const idx = lib.findIndex(x => x.id === oldId);
            if (idx >= 0 && lib[idx].createdAt === lib[idx].updatedAt) {
              lib.splice(idx, 1);
              changed = true;
            }
          }
        }
        if (!lib.some(x => x.id === q.id)) {
          // Earlier entries in the built-in list sort first in the library.
          q.createdAt = q.updatedAt = new Date(base - i * 1000).toISOString();
          lib.push(q);
          changed = true;
        }
        seen.push(q.id);
      });
      if (changed) writeLibrary(lib);
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch (e) { /* storage unavailable — ignore */ }
  }

  window.QuizStore = {
    ITEM_COUNT: ITEM_COUNT,
    newId: newId,
    createQuestion: createQuestion,
    cloneQuestion: cloneQuestion,
    normalizeQuiz: normalizeQuiz,
    createBlankQuiz: createBlankQuiz,
    validateQuiz: validateQuiz,
    listQuizzes: listQuizzes,
    getQuiz: getQuiz,
    saveQuiz: saveQuiz,
    deleteQuiz: deleteQuiz,
    duplicateQuiz: duplicateQuiz,
    listPlayers: listPlayers,
    savePlayers: savePlayers,
    listTeams: listTeams,
    saveTeams: saveTeams,
    parseImport: parseImport,
    importQuizzes: importQuizzes,
    exportQuizFile: exportQuizFile,
    encodeQuiz: encodeQuiz,
    decodeQuiz: decodeQuiz,
    shareLink: shareLink,
    keyLink: keyLink,
    deleteAllData: deleteAllData,
    installBuiltins: installBuiltins,
  };
})();
