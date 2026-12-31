const API = '/day40/api/admin';
const PLAY = new URL('../', location.href);
const $ = (id) => document.getElementById(id);
const view = $('view');
/** el('p', { className: 'x' }, 'text', child) */
const el = (tag, props = {}, ...kids) => {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, data);
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
};
const button = (text, onclick, className = '') => el('button', { type: 'button', className, onclick }, text);
const label = (q) => q.name + (q.number ? ` #${q.number}` : '');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }) : '');
const clock = (s) => (s === null ? 'None yet' : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${s % 60}s`);
const percent = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : 'None yet');
const normal = (s) => s.normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '');

let quiz = null;
let dirty = false;

function alertUser(text) { $('alert').textContent = text || ''; $('alert').hidden = !text; if (text) scrollTo({ top: 0, behavior: 'smooth' }); }
class SignedOut extends Error {}
async function call(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch(API + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error("Can't reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({ error: 'Something went wrong. Try again in a minute.' }));
  if (res.status === 401 && path !== '/verify') throw new SignedOut(data.error);
  if (!res.ok) throw new Error(data.error);
  return data;
}
/** Runs a button's work with the button held down, and shows whatever goes wrong. */
async function run(work, btn) {
  if (btn) btn.disabled = true;
  try { await work(); alertUser(''); return true; } catch (err) {
    // Signed out half way through writing: keep the page as it is, so nothing typed is lost.
    if (err instanceof SignedOut && !dirty) login();
    else alertUser(err instanceof SignedOut ? 'You have been signed out. Sign in from another tab, then save again here.' : err.message);
    return false;
  } finally { if (btn) btn.disabled = false; }
}
async function copy(text, btn) {
  const was = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select it and copy'; }
  setTimeout(() => { btn.textContent = was; }, 1800);
}

/* ---------- Sign in ---------- */

function login() {
  $('logout').hidden = true;
  const email = el('input', { type: 'email', required: true, autocomplete: 'email', name: 'email' });
  const send = el('button', { className: 'main' }, 'Email me a code');
  const form = el('form', {}, el('label', {}, 'Email', email), send);
  form.onsubmit = (e) => {
    e.preventDefault();
    run(async () => { await call('/login', 'POST', { email: email.value }); codeStep(email.value); }, send);
  };
  view.replaceChildren(el('div', { className: 'login' }, el('h1', {}, 'Sign in'), form));
}
function codeStep(email) {
  const code = el('input', { inputMode: 'numeric', autocomplete: 'one-time-code', required: true, maxLength: 7 });
  const go = el('button', { className: 'main' }, 'Sign in');
  const form = el('form', {}, el('label', {}, '6-digit code', code), el('div', { className: 'row' }, go, button('Use another email', login, 'link')));
  form.onsubmit = (e) => {
    e.preventDefault();
    run(async () => { await call('/verify', 'POST', { email, code: code.value }); await route(); }, go);
  };
  view.replaceChildren(el('div', { className: 'login' }, el('h1', {}, 'Check your email'),
    el('p', { className: 'note' }, `If ${email} is allowed in, a code is on its way. It lasts 10 minutes.`), form));
  code.focus();
}
$('logout').onclick = () => run(async () => { await call('/logout', 'POST', {}); dirty = false; location.hash = ''; login(); });

/* ---------- The list ---------- */

async function showList() {
  const list = await call('/quizzes');
  quiz = null; dirty = false;
  document.title = 'Crossword admin';
  const top = el('div', { className: 'top' }, el('h1', {}, 'Crosswords'), button('New crossword', () => { $('newForm').reset(); $('newBox').showModal(); }, 'main'));
  if (!list.length) return view.replaceChildren(top, el('p', {}, 'Nothing here yet. Make your first one.'));
  const heads = ['Name', 'Status', 'Questions', 'Created', 'Ready since', 'Plays', 'Finished'];
  const rows = list.map((q) => el('tr', {},
    el('td', {}, el('a', { href: `#${q.id}` }, label(q))),
    el('td', {}, el('span', { className: `status ${q.status}` }, q.status === 'published' ? 'Ready' : 'Draft')),
    el('td', { data: { l: 'Questions' } }, String(q.questions)),
    el('td', { data: { l: 'Created' } }, day(q.createdAt)),
    el('td', { data: { l: 'Ready since' } }, q.status === 'published' ? day(q.publishedAt) : 'Not yet'),
    el('td', { data: { l: 'Plays' } }, String(q.starts)),
    el('td', { data: { l: 'Finished' } }, percent(q.finishes, q.starts))));
  view.replaceChildren(top, el('table', { className: 'list' },
    el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...rows)));
}
$('newForm').onsubmit = (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  run(async () => {
    const made = await call('/quizzes', 'POST', { name: f.get('name'), number: f.get('number') });
    $('newBox').close();
    location.hash = made.id;
  }, e.submitter);
};
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

/* ---------- The editor ---------- */

const newQuestion = (q = {}) => ({ id: crypto.randomUUID(), answer: '', clue: '', hint: '', ...q });

async function openQuiz(id) {
  quiz = await call(`/quizzes/${id}`);
  dirty = false; savedAt = null; saveState = '';
  if (!quiz.questions.length) quiz.questions.push(newQuestion(), newQuestion(), newQuestion());
  drawEditor();
}

let saveNote, saveBtn, rowsBox, side, countNote, statusPick, pendingBox;
let savedAt = null, saveState = '';
function drawEditor() {
  document.title = `${label(quiz)} · Crossword admin`;
  const name = el('input', { value: quiz.name, maxLength: 80, oninput: () => { quiz.name = name.value; touch(); } });
  const number = el('input', { value: quiz.number, maxLength: 12, oninput: () => { quiz.number = number.value; touch(); } });
  saveNote = el('span', { role: 'status' });
  saveBtn = button('Save', save);
  statusPick = el('select', { onchange: () => changeStatus() }, el('option', { value: 'draft' }, 'Draft'), el('option', { value: 'published' }, 'Ready'));
  const update = button('Give readers the new grid', () => run(publish, update), 'main');
  pendingBox = el('div', { className: 'pending' }, el('p', {}, "You've changed the grid since you set this to Ready. Readers still get the old one."), update);
  rowsBox = el('div');
  side = el('div');
  countNote = el('p', { className: 'note' });
  view.replaceChildren(
    el('a', { href: '#', className: 'btn link' }, 'All crosswords'),
    el('div', { className: 'savebar' }, el('label', { className: 'pick' }, 'Status', statusPick), saveNote, saveBtn),
    pendingBox,
    el('div', { className: 'names' }, el('label', {}, 'Name', name), el('label', {}, 'Number', number)),
    el('div', { className: 'cols' },
      el('section', {}, el('h2', {}, 'Questions'), countNote, rowsBox,
        el('div', { className: 'row', style: 'margin-top:16px' },
          button('Add a question', () => { quiz.questions.push(newQuestion()); drawRows(); touch(); rowsBox.lastElementChild.querySelector('textarea').focus(); }),
          button('Paste a list', () => { $('pasteForm').reset(); $('pasteCount').textContent = ''; $('pasteBox').showModal(); }))),
      side));
  drawRows(); drawSide(); drawStatus();
}

function touch() { dirty = true; saveState = ''; drawStatus(); }
function drawStatus() {
  const busy = saveState === 'saving';
  saveNote.className = saveState === 'failed' ? 'failed' : dirty ? 'unsaved' : 'saved';
  saveNote.textContent = busy ? 'Saving…' : saveState === 'failed' ? 'Not saved. The message at the top says why.'
    : dirty ? 'You have unsaved changes' : savedAt ? `Saved at ${savedAt}` : 'No changes to save';
  saveBtn.textContent = busy ? 'Saving…' : !dirty && savedAt ? 'Saved' : 'Save';
  saveBtn.className = dirty ? 'main' : '';
  saveBtn.disabled = busy || !dirty;
  statusPick.value = quiz.status;
  statusPick.className = quiz.status;
  pendingBox.hidden = !quiz.pending;
}
/** Saves, saying so while it happens and afterwards. */
async function save() {
  if (!dirty || saveState === 'saving') return;
  saveState = 'saving'; drawStatus();
  const ok = await run(saveQuiz);
  saveState = ok ? '' : 'failed';
  if (saveBtn.isConnected) drawStatus();
}
/** We can't see Ghost, so this is the admin's own switch: may the embed show this crossword or not? */
async function changeStatus() {
  const ready = statusPick.value === 'published';
  statusPick.disabled = true;
  await run(async () => {
    if (ready) await publish();
    else if (confirm('Readers will see that this crossword is not available. Your questions and results stay here.')) await act('unpublish');
  });
  statusPick.disabled = false;
  drawStatus();
}

function drawRows() {
  const usable = quiz.questions.filter((q) => q.answer && q.clue).length;
  countNote.textContent = `${usable} ready. 10 to 15 suits a weekly puzzle, 20 to 25 a special. More than 40 is a squeeze on a phone.`;
  rowsBox.replaceChildren(...quiz.questions.map((q, i) => {
    const clue = el('textarea', { rows: 1, value: q.clue, maxLength: 400, placeholder: 'Question', ariaLabel: `Question ${i + 1}`, oninput: () => { q.clue = clue.value; touch(); } });
    const size = el('span', { className: 'note', style: 'margin:0' });
    const count = () => { const n = normal(q.answer).length; size.textContent = n ? `${n} ${n === 1 ? 'square' : 'squares'}${n > 15 ? ', which makes a big grid' : ''}` : ''; };
    const answer = el('input', { value: q.answer, maxLength: 60, placeholder: 'Answer', ariaLabel: `Answer ${i + 1}`, autocapitalize: 'words', oninput: () => { q.answer = answer.value; count(); touch(); } });
    const hint = el('input', { value: q.hint, maxLength: 300, className: 'wide', placeholder: 'Extra hint players can ask for', ariaLabel: `Hint ${i + 1}`, hidden: !q.hint, oninput: () => { q.hint = hint.value; touch(); } });
    const addHint = button('Add a hint', () => { hint.hidden = false; addHint.hidden = true; hint.focus(); }, 'link');
    addHint.hidden = Boolean(q.hint);
    count();
    const wrong = quiz.problems[q.id] || (quiz.grid.unplaced.includes(q.id) ? 'Not on the grid: it shares no letters with a free spot' : '');
    const remove = button('×', () => { quiz.questions = quiz.questions.filter((o) => o !== q); drawRows(); touch(); }, 'x');
    remove.ariaLabel = `Remove question ${i + 1}`;
    return el('div', { className: 'q' }, el('b', {}, String(i + 1)),
      el('div', { className: 'fields' }, clue, answer, hint,
        el('div', { className: 'foot wide' }, el('span', { className: 'bad' }, wrong), size, addHint)), remove);
  }));
}

async function saveQuiz() {
  const sent = JSON.stringify(quiz.questions);
  const saved = await call(`/quizzes/${quiz.id}`, 'PUT', {
    name: quiz.name, number: quiz.number, postUrl: quiz.postUrl, questions: quiz.questions, updatedAt: quiz.updatedAt,
  });
  // Typed something while it was saving? Keep that, and stay unsaved.
  if (JSON.stringify(quiz.questions) !== sent) { quiz = { ...saved, questions: quiz.questions, name: quiz.name, number: quiz.number }; } else { quiz = saved; dirty = false; }
  savedAt = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  drawRows(); drawSide(); drawStatus();
}
async function act(action) {
  if (dirty) await saveQuiz();
  quiz = await call(`/quizzes/${quiz.id}/${action}`, 'POST', {});
  drawRows(); drawSide(); drawStatus();
}
async function publish() {
  if (dirty) await saveQuiz();
  const out = quiz.grid.unplaced.length;
  if (out && !confirm(`${out} ${out === 1 ? "question isn't" : "questions aren't"} on the grid, so players won't see ${out === 1 ? 'it' : 'them'}. Carry on anyway?`)) return;
  if (quiz.status === 'published' && quiz.stats.starts && !confirm('This swaps in the new grid. Anyone part way through starts again. Go ahead?')) return;
  await act('publish');
}

/** The words inside are what email readers see, because newsletters can't run the game. */
function embedCode() {
  const safe = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const words = quiz.postUrl ? `<a href="${safe(quiz.postUrl)}">Play ${safe(label(quiz))}</a>` : 'Open this post on our website to play the crossword.';
  return `<div data-companion-crossword="${quiz.id}"><p>${words}</p></div>\n<script async src="${PLAY.href}embed.js"><\/script>`;
}

function drawSide() {
  const { grid, stats } = quiz;
  const letters = new Map();
  for (const p of grid.placements) [...p.answer].forEach((ch, n) => letters.set(`${p.row + (p.dir === 'down' ? n : 0)},${p.col + (p.dir === 'across' ? n : 0)}`, ch));
  const box = el('div', { className: 'grid', role: 'img', ariaLabel: `Grid with ${grid.placements.length} answers` });
  box.style.gridTemplateColumns = `repeat(${grid.width}, 1fr)`;
  box.style.setProperty('--fs', `${Math.round(220 / Math.max(grid.width, 1))}px`);
  for (let r = 0; r < grid.height; r++) for (let c = 0; c < grid.width; c++) { const ch = letters.get(`${r},${c}`); box.append(el('i', { className: ch ? '' : 'off' }, ch || '')); }
  const shuffle = button('Try another layout', () => run(() => act('shuffle'), shuffle));
  const seePreview = button('Play a preview', () => {
    const tab = window.open('', '_blank');
    run(async () => { if (dirty) await saveQuiz(); tab.location = `${PLAY.href}?preview=${quiz.id}`; }, seePreview).then((ok) => { if (!ok) tab.close(); });
  });
  const gridPanel = el('section', { className: 'panel' }, el('h2', {}, 'Grid'),
    ...(grid.placements.length
      ? [el('p', { className: 'note' }, `${grid.placements.length} answers, ${grid.width} squares wide and ${grid.height} tall.`), box, el('div', { className: 'row', style: 'margin-top:12px' }, seePreview, shuffle)]
      : [el('p', { className: 'note' }, 'Write a question and its answer, then save. Your grid appears here.')]));

  const code = el('textarea', { className: 'code', rows: 7, readOnly: true, value: embedCode(), ariaLabel: 'Embed code' });
  const post = el('input', { value: quiz.postUrl, placeholder: 'https://www.thecompanion.app/stargate-1/', oninput: () => { quiz.postUrl = post.value; touch(); } });
  const copyBtn = button('Copy embed code', () => copy(code.value, copyBtn), 'main');
  const image = button('Download newsletter image', () => run(cover, image));
  const ghost = el('section', { className: 'panel' }, el('h2', {}, 'Put it in Ghost'),
    ...(quiz.status === 'published' ? [
      el('p', { className: 'note' }, 'Ready means the crossword works wherever you paste this code. Ghost decides when readers see the post.'),
      el('label', {}, 'Link to the Ghost post', post),
      el('p', { className: 'note' }, 'Optional, but add it once you know it and save. Then the newsletter gets a working link, and nobody can play outside your post.'),
      el('ol', { className: 'steps' }, el('li', {}, 'Copy the code and paste it into an HTML card in your post.'), el('li', {}, 'Add the newsletter image to the email version, linked to the post.'), el('li', {}, 'Schedule the post in Ghost as usual.')),
      code, el('div', { className: 'row', style: 'margin-top:10px' }, copyBtn, image),
    ] : [el('p', { className: 'note' }, "Set the status to Ready and your embed code appears here. Nobody sees the crossword until your Ghost post goes out.")]));

  const byId = new Map(quiz.questions.map((q) => [q.id, q]));
  const hardest = Object.entries(stats.helped).filter(([id]) => byId.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const rated = stats.ratings.easy + stats.ratings.right + stats.ratings.hard;
  const fact = (k, v) => el('div', {}, el('dt', {}, k), el('dd', {}, v));
  const results = stats.starts > 0 && el('section', { className: 'panel' }, el('h2', {}, 'Results'),
    el('dl', { className: 'stats' }, fact('Started', String(stats.starts)), fact('Finished', percent(stats.finishes, stats.starts)),
      fact('Typical time', clock(stats.seconds)), fact('Hints each', stats.hints === null ? 'None yet' : stats.hints.toFixed(1))),
    rated > 0 && el('p', {}, `Too easy ${percent(stats.ratings.easy, rated)}, just right ${percent(stats.ratings.right, rated)}, too hard ${percent(stats.ratings.hard, rated)}, from ${rated} ${rated === 1 ? 'vote' : 'votes'}.`),
    hardest.length > 0 && el('h2', {}, 'Needed the most help'),
    hardest.length > 0 && el('ol', { className: 'hard' }, ...hardest.map(([id, share]) => el('li', {}, el('span', {}, byId.get(id).answer), el('b', {}, `${Math.round(share * 100)}%`)))));

  const remove = button('Delete', () => {
    if (!confirm(`Delete ${label(quiz)}, with all its results and saved games? This can't be undone.`)) return;
    run(async () => { await call(`/quizzes/${quiz.id}`, 'DELETE'); dirty = false; location.hash = ''; }, remove);
  }, 'link danger');
  side.replaceChildren(gridPanel, ghost, ...(results ? [results] : []), el('div', { className: 'row' }, remove));
}

/** A blank grid with the name on it, for the newsletter and the post's feature image. */
async function cover() {
  await document.fonts.load('700 80px "Source Serif Pro"');
  await document.fonts.load('700 40px Inter');
  const W = 1200, H = 630, c = el('canvas', { width: W, height: H }), g = c.getContext('2d'), { grid } = quiz;
  g.fillStyle = '#101010'; g.fillRect(0, 0, W, H);
  const size = Math.min(530 / grid.height, 530 / grid.width), left = W - 50 - grid.width * size, top = (H - grid.height * size) / 2;
  const drawn = new Set();
  for (const p of grid.placements) for (let n = 0; n < p.answer.length; n++) {
    const r = p.row + (p.dir === 'down' ? n : 0), col = p.col + (p.dir === 'across' ? n : 0);
    if (drawn.has(`${r},${col}`)) continue;
    drawn.add(`${r},${col}`);
    g.fillStyle = '#fff'; g.fillRect(left + col * size + 1, top + r * size + 1, size - 2, size - 2);
  }
  g.fillStyle = '#101010'; g.font = `600 ${size * 0.3}px Inter, sans-serif`; g.textBaseline = 'top';
  for (const p of grid.placements) g.fillText(p.number, left + p.col * size + 3, top + p.row * size + 3);
  g.textBaseline = 'alphabetic';
  const room = left - 100;
  g.fillStyle = '#fff'; g.font = '700 30px Inter, sans-serif'; g.fillText('The Companion Crossword', 56, 190, room);
  let px = 84, lines;
  do {
    g.font = `700 ${px}px "Source Serif Pro", Georgia, serif`;
    lines = label(quiz).split(' ').reduce((all, w) => { const last = all[all.length - 1]; if (last && g.measureText(`${last} ${w}`).width <= room) all[all.length - 1] = `${last} ${w}`; else all.push(w); return all; }, []);
    px -= 4;
  } while (px > 30 && (lines.length > 3 || lines.some((l) => g.measureText(l).width > room)));
  lines.forEach((l, i) => g.fillText(l, 56, 280 + i * (px + 12), room));
  const y = 280 + lines.length * (px + 12) - 20;
  g.fillStyle = '#d70f19'; g.fillRect(56, y, 220, 72);
  g.fillStyle = '#fff'; g.font = '700 32px Inter, sans-serif'; g.fillText('Play now', 96, y + 47);
  const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
  const a = el('a', { href: URL.createObjectURL(blob), download: `${label(quiz).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function parseList(text) {
  return text.split(/\r?\n/).map((line) => line.split(/\t|\|/).map((s) => s.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"')))
    .filter((p) => p[0] && p[1]).map(([clue, answer, hint = '']) => newQuestion({ clue, answer, hint }));
}
$('pasteForm').list.oninput = (e) => {
  const lines = e.target.value.split('\n').filter((l) => l.trim()).length, good = parseList(e.target.value).length;
  $('pasteCount').textContent = lines ? `${good} ready to add${lines > good ? `, ${lines - good} missing an answer` : ''}.` : '';
};
$('pasteForm').onsubmit = (e) => {
  e.preventDefault();
  const added = parseList(e.target.list.value);
  if (!added.length) { $('pasteCount').textContent = 'Nothing to add yet. Put a | between the question and the answer.'; return; }
  quiz.questions = [...quiz.questions.filter((q) => q.answer || q.clue || q.hint), ...added];
  $('pasteBox').close();
  drawRows(); touch();
};

/* ---------- Getting around ---------- */

addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's' && quiz) { e.preventDefault(); save(); } });
let current = location.hash;
async function route() {
  await run(async () => {
    await call('/me');
    $('logout').hidden = false;
    const id = location.hash.slice(1);
    if (id) await openQuiz(id); else await showList();
    scrollTo(0, 0);
  });
}
addEventListener('hashchange', () => {
  if (location.hash === current) return;
  if (dirty && !confirm('You have unsaved changes. Leave without saving?')) { history.replaceState(null, '', current || '#'); return; }
  dirty = false; current = location.hash;
  route();
});
route();
