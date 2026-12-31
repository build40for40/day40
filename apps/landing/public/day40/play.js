const API = '/day40/api';
const $ = (id) => document.getElementById(id);
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const params = new URLSearchParams(location.search);
const preview = params.get('preview');
const embedded = params.has('embed') && window.parent !== window;
if (embedded) document.documentElement.classList.add('embed');
if (params.get('theme')) document.documentElement.dataset.theme = params.get('theme');

let puzzle, cells, order, active, here;
let state;
let host = null; // what the page around us said: { url, top, height }
let member = null; // the signed-in Ghost member's id
let paused = false;
let started = false;

const blank = () => ({ letters: {}, helped: [], shown: [], hints: 0, seconds: 0, done: false, play: crypto.randomUUID(), rating: '', at: 0 });
const name = () => puzzle.name + (puzzle.number ? ` #${puzzle.number}` : '');
const clock = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

/* ---------- Saving ---------- */

const storeKey = () => `companion:${puzzle.id}:${puzzle.version}`;
function loadLocal() {
  try { return { ...blank(), ...JSON.parse(localStorage.getItem(storeKey()) || '{}') }; } catch { return blank(); }
}
function storeLocal() {
  if (preview) return;
  try { localStorage.setItem(storeKey(), JSON.stringify(state)); } catch {}
}
let syncTimer, dirty = false;
function changed() {
  state.at = Date.now();
  dirty = true;
  storeLocal();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 2500);
}
let tokenWaiters = [];
function askToken() {
  if (!embedded || !host) return Promise.resolve(null);
  return new Promise((resolve) => {
    tokenWaiters.push(resolve);
    parent.postMessage({ type: 'crossword:token' }, '*');
    setTimeout(() => resolve(null), 8000);
  });
}
const uuidIn = (token) => { try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).member_uuid; } catch { return null; } };
const saveUrl = () => `${API}/play/${puzzle.id}/save`;

async function sync() {
  if (!member || !dirty || preview) return;
  const token = await askToken();
  if (!token) return;
  dirty = false;
  try {
    const res = await fetch(saveUrl(), {
      method: 'PUT', keepalive: true,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ version: puzzle.version, state }),
    });
    if (!res.ok) throw new Error();
    $('saved').textContent = 'Progress saved to your Companion account.';
  } catch {
    dirty = true;
    $('saved').textContent = "Couldn't reach your account just now. Your progress is safe on this device.";
  }
}

/** Once the host page answers, see whether a member is signed in and bring in whatever they've already done. */
async function meetMember() {
  const token = await askToken();
  if (!token) { showJoin(); return; }
  try {
    const res = await fetch(saveUrl(), { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error();
    const { state: theirs } = await res.json();
    member = uuidIn(token);
    // Someone else's progress left behind on a shared computer isn't theirs to inherit.
    if (state.owner && state.owner !== member) state = blank();
    const takeTheirs = theirs && (theirs.done !== state.done ? theirs.done : theirs.at > state.at);
    if (takeTheirs) { state = { ...blank(), ...theirs }; started = state.at > 0; draw(); }
    state.owner = member;
    storeLocal();
    if (!takeTheirs && state.at) { dirty = true; sync(); }
    $('saved').textContent = 'Progress saves to your Companion account.';
  } catch {}
  showJoin();
}
function showJoin() { $('join').hidden = !(state.done && embedded && host && !member); }

function tell(type, extra = {}) {
  if (preview) return;
  fetch(`${API}/play/${puzzle.id}/event`, {
    method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type, play: state.play, ...extra }),
  }).catch(() => {});
}

/* ---------- The grid ---------- */

const at = (r, c) => `${r},${c}`;
const squaresOf = (p) => Array.from({ length: p.answer.length }, (_, n) => (p.dir === 'across' ? at(p.row, p.col + n) : at(p.row + n, p.col)));

function build() {
  document.title = `${name()} · The Companion Crossword`;
  $('title').textContent = name();
  $('credit').textContent = puzzle.credit || '';
  $('preview').hidden = !preview;
  order = [...puzzle.placements].sort((a, b) => (a.dir === b.dir ? a.number - b.number : a.dir === 'across' ? -1 : 1));
  cells = new Map();
  for (const p of puzzle.placements) {
    squaresOf(p).forEach((key, n) => {
      if (!cells.has(key)) cells.set(key, { letter: p.answer[n], words: [] });
      cells.get(key).words.push(p);
    });
  }
  const grid = $('grid');
  const input = $('key');
  grid.replaceChildren(input);
  grid.style.gridTemplateColumns = `repeat(${puzzle.width}, var(--size))`;
  for (let r = 0; r < puzzle.height; r++) {
    for (let c = 0; c < puzzle.width; c++) {
      const cell = cells.get(at(r, c));
      const box = el('div', cell ? 'sq on' : 'sq');
      if (cell) {
        const start = cell.words.find((p) => p.row === r && p.col === c);
        cell.box = box;
        cell.text = document.createTextNode('');
        box.append(cell.text);
        if (start) box.append(el('small', '', start.number));
        box.addEventListener('click', () => tap(at(r, c)));
      }
      grid.append(box);
    }
  }
  for (const dir of ['across', 'down']) {
    const list = $(dir);
    list.replaceChildren();
    for (const p of order.filter((o) => o.dir === dir)) {
      const li = el('li'), b = el('button'), words = el('span', '', `${p.clue} `);
      words.append(el('span', 'size', `(${p.size})`));
      b.append(el('b', '', p.number), words);
      b.addEventListener('click', () => { pick(p); focusKey(); reveal(); });
      p.item = b;
      li.append(b); list.append(li);
    }
    list.parentElement.hidden = list.children.length === 0;
  }
  resize();
  active = order[0];
  here = squaresOf(active)[0];
}

function resize() {
  const room = $('board').clientWidth - 4 - (puzzle.width - 1);
  $('grid').style.setProperty('--size', `${Math.max(19, Math.min(42, Math.floor((room / puzzle.width) * 10) / 10))}px`);
  if (here) placeKey();
}

/** Shows the current state: letters, highlights, clue, counts and the result card. */
function draw() {
  const word = new Set(squaresOf(active));
  for (const [key, cell] of cells) {
    cell.text.data = state.letters[key] || '';
    cell.box.classList.toggle('word', !state.done && word.has(key));
    cell.box.classList.toggle('here', !state.done && key === here);
  }
  const full = (p) => squaresOf(p).every((k) => state.letters[k]);
  for (const p of order) {
    p.item.classList.toggle('on', p === active && !state.done);
    p.item.classList.toggle('full', full(p));
  }
  $('clueNo').textContent = `${active.number} ${active.dir}`;
  $('clueText').textContent = `${active.clue} (${active.size})`;
  const showHint = active.hint && state.shown.includes(active.id);
  $('clueHint').hidden = !showHint;
  $('clueHint').textContent = showHint ? active.hint : '';
  $('count').textContent = `${order.filter(full).length} of ${order.length} filled in`;
  $('time').textContent = clock(state.seconds);
  $('cover').hidden = !paused;
  $('pause').disabled = state.done;
  $('pauseIcon').parentElement.style.display = state.done ? 'none' : '';
  $('pauseIcon').setAttribute('d', paused ? 'M4 2l10 6-10 6z' : 'M4 3h3v10H4zM9 3h3v10H9z');
  $('pause').setAttribute('aria-label', paused ? 'Carry on' : 'Pause the timer');
  $('cluebar').hidden = state.done;
  $('hint').hidden = $('check').hidden = state.done;
  $('tools').style.gridTemplateColumns = state.done ? '1fr' : '';
  $('key').disabled = state.done || paused;
  drawResult();
  placeKey();
  stick();
}

function placeKey() {
  const box = cells.get(here).box, key = $('key');
  key.style.left = `${box.offsetLeft}px`;
  key.style.top = `${box.offsetTop}px`;
  const word = squaresOf(active);
  key.setAttribute('aria-label', `${active.number} ${active.dir}, letter ${word.indexOf(here) + 1} of ${word.length}. ${active.clue}. ${state.letters[here] || 'Empty'}`);
}
function focusKey() { if (!state.done && !paused) { $('key').value = BLANK; $('key').focus({ preventScroll: true }); } }
/** Keeps the current square on screen, clear of the clue bar and the phone's keyboard. */
function reveal() {
  const box = cells.get(here).box, board = $('board');
  if (board.scrollWidth > board.clientWidth) board.scrollLeft = box.offsetLeft - board.clientWidth / 2;
  if (!embedded) { box.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return; }
  if (!host || !host.height) return;
  // An embed can't scroll the page it sits in, so it asks.
  const y = board.offsetTop + box.offsetTop, bar = $('cluebar').offsetHeight;
  if (y < host.top + bar || y + box.offsetHeight > host.top + host.height) scrollToY(Math.max($('cluebar').offsetTop, y - bar - 90));
}
const open = (p) => squaresOf(p).find((k) => !state.letters[k]);

function pick(p, square) { active = p; here = square || open(p) || squaresOf(p)[0]; draw(); }
/** Tapping the current square again swaps direction, but the very first tap only starts typing. */
function tap(key, swap = document.activeElement === $('key')) {
  if (state.done || paused) return;
  const { words } = cells.get(key);
  if (key === here && words.length > 1 && swap) active = words.find((p) => p !== active);
  else if (!words.includes(active)) active = words[0];
  here = key;
  draw(); focusKey();
}
function step(by, needGap) {
  let i = order.indexOf(active);
  for (let n = 0; n < order.length; n++) {
    i = (i + by + order.length) % order.length;
    if (!needGap || open(order[i])) { pick(order[i]); reveal(); return; }
  }
}

/* ---------- Typing ---------- */

// The box always holds an invisible character, so a phone's delete key has something to delete.
const BLANK = '\u200b';
function begin() {
  if (started) return;
  started = true;
  tell('start');
}
function type(letters) {
  begin();
  unmark();
  for (const letter of letters) {
    const word = squaresOf(active), n = word.indexOf(here);
    state.letters[here] = letter;
    if (n < word.length - 1) here = word[n + 1];
    else if (!open(active)) { changed(); if (finish()) return; step(1, true); break; }
  }
  changed();
  if (finish()) return;
  draw(); reveal();
}
function rub() {
  unmark();
  const word = squaresOf(active), n = word.indexOf(here);
  if (!state.letters[here] && n > 0) here = word[n - 1];
  delete state.letters[here];
  changed(); draw(); reveal();
}
// Keeps the box focused while squares are tapped, so a phone's keyboard doesn't blink.
$('grid').addEventListener('mousedown', (e) => e.preventDefault());
$('key').addEventListener('input', (e) => {
  const raw = e.target.value;
  e.target.value = BLANK;
  const letters = raw.normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (letters) type(letters);
  else if (!raw.includes(BLANK)) rub();
});
$('key').addEventListener('keydown', (e) => {
  const go = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (go) {
    e.preventDefault();
    let [r, c] = here.split(',').map(Number);
    do { r += go[0]; c += go[1]; } while (r >= 0 && c >= 0 && r < puzzle.height && c < puzzle.width && !cells.has(at(r, c)));
    if (!cells.has(at(r, c))) return;
    here = at(r, c);
    const { words } = cells.get(here), dir = go[0] ? 'down' : 'across';
    if (!words.includes(active)) active = words.find((p) => p.dir === dir) || words[0];
    draw(); reveal();
  } else if (e.key === 'Backspace') { e.preventDefault(); rub(); }
  else if (e.key === 'Enter') { e.preventDefault(); step(1); }
  else if (e.key === ' ') { e.preventDefault(); tap(here); }
});

/* ---------- Hints and checking ---------- */

function say(text) { $('said').textContent = text; }
function unmark() { cells.forEach((c) => c.box.classList.remove('wrong')); say(''); }
function used(...words) {
  begin();
  state.hints++;
  state.helped = [...new Set([...state.helped, ...words.map((p) => p.id)])];
}
function check() {
  unmark();
  const wrong = [...cells].filter(([k, c]) => state.letters[k] && state.letters[k] !== c.letter);
  if (!Object.keys(state.letters).length) return say('Nothing to check yet.');
  if (!wrong.length) return say('All correct so far.');
  wrong.forEach(([, c]) => c.box.classList.add('wrong'));
  used(...new Set(wrong.flatMap(([, c]) => c.words)));
  changed();
  const [first, { words }] = wrong[0];
  pick(words.includes(active) ? active : words[0], first);
  reveal(); focusKey();
  say(`${wrong.length} wrong ${wrong.length === 1 ? 'letter' : 'letters'}. That counts as a hint.`);
}
function finish() {
  if (state.done || ![...cells.keys()].every((k) => state.letters[k])) return false;
  if ([...cells].some(([k, c]) => state.letters[k] !== c.letter)) {
    draw(); reveal();
    say("Every square is full, but something isn't right. Check will show you where.");
    return true;
  }
  state.done = true;
  changed(); sync();
  tell('finish', { seconds: state.seconds, hints: state.hints, helped: state.helped });
  $('key').blur();
  draw();
  showJoin();
  $('resultTitle').focus({ preventScroll: true });
  scrollToY($('result').offsetTop);
  return true;
}
$('check').addEventListener('click', check);
$('hint').addEventListener('click', () => {
  $('hintExtra').hidden = !active.hint || state.shown.includes(active.id);
  $('hints').style.setProperty('--top', `${Math.max(12, host ? host.top + 24 : 12)}px`);
  $('hints').showModal();
});
const closeHints = () => { $('hints').close(); draw(); focusKey(); };
$('hintNone').addEventListener('click', closeHints);
$('hints').addEventListener('click', (e) => { if (e.target === $('hints')) closeHints(); });
$('hintExtra').addEventListener('click', () => { used(active); state.shown.push(active.id); changed(); closeHints(); });
$('hintLetter').addEventListener('click', () => {
  // Already right? Give the next one that isn't, so a hint is never wasted.
  const bad = (k) => state.letters[k] !== cells.get(k).letter;
  if (!bad(here)) here = squaresOf(active).find(bad) || here;
  $('hints').close();
  if (!bad(here)) return say('That answer is already right.');
  used(active); type(cells.get(here).letter); focusKey();
});
$('hintWord').addEventListener('click', () => {
  $('hints').close(); unmark();
  const word = squaresOf(active);
  if (word.every((k) => state.letters[k] === cells.get(k).letter)) return say('That answer is already right.');
  used(active);
  word.forEach((k) => { state.letters[k] = cells.get(k).letter; });
  changed();
  if (!finish()) { step(1, true); draw(); focusKey(); }
});

// Browsers block pop-up confirms inside embeds, so this asks for a second tap instead.
let sure;
$('again').addEventListener('click', () => {
  if (!sure) {
    $('again').textContent = 'Tap to clear it';
    sure = setTimeout(() => { sure = null; $('again').textContent = 'Start again'; }, 3500);
    return;
  }
  clearTimeout(sure); sure = null;
  $('again').textContent = 'Start again';
  // Same play id, so a second go never counts twice.
  state = { ...blank(), play: state.play, rating: state.rating, owner: state.owner };
  paused = false;
  unmark(); changed(); showJoin(); pick(order[0]);
});

/* ---------- Timer ---------- */

setInterval(() => {
  if (!state || !started || state.done || paused || document.hidden) return;
  state.seconds++;
  $('time').textContent = clock(state.seconds);
  if (state.seconds % 5 === 0) storeLocal();
}, 1000);
const togglePause = () => { paused = !paused; draw(); if (!paused) focusKey(); };
$('pause').addEventListener('click', togglePause);
$('cover').addEventListener('click', togglePause);
document.addEventListener('visibilitychange', () => { if (state && document.hidden) { storeLocal(); sync(); } });

$('prev').addEventListener('click', () => { step(-1); focusKey(); });
$('next').addEventListener('click', () => { step(1); focusKey(); });
$('clue').addEventListener('click', () => { if (cells.get(here).words.length > 1) tap(here, true); else focusKey(); });

/* ---------- Result and sharing ---------- */

const perRow = () => (order.length > 30 ? 10 : 5);
const inOrder = () => [...puzzle.placements].sort((a, b) => a.number - b.number || (a.dir === 'across' ? -1 : 1));
const howDid = () => `Solved in ${clock(state.seconds)} with ${state.hints ? `${state.hints} ${state.hints === 1 ? 'hint' : 'hints'}` : 'no hints'}.`;
const link = () => (host && host.url) || puzzle.postUrl || `${location.origin}/day40/?p=${puzzle.id}`;

function shareText() {
  const marks = inOrder().map((p) => (state.helped.includes(p.id) ? '🟨' : '🟩'));
  const rows = [];
  for (let i = 0; i < marks.length; i += perRow()) rows.push(marks.slice(i, i + perRow()).join(''));
  return ['The Companion Crossword', name(), ...rows, `${howDid()} Can you beat me?`, link()].join('\n');
}
function drawResult() {
  $('result').hidden = !state.done;
  if (!state.done) return;
  $('resultLine').textContent = howDid();
  const box = $('squares');
  box.style.gridTemplateColumns = `repeat(${Math.min(perRow(), order.length)}, 26px)`;
  box.replaceChildren(...inOrder().map((p) => el('i', state.helped.includes(p.id) ? 'helped' : '')));
  box.setAttribute('aria-label', `${order.length - state.helped.length} answers without help, ${state.helped.length} with a hint`);
  $('native').hidden = !navigator.share;
  document.querySelectorAll('[data-rate]').forEach((b) => {
    b.classList.toggle('picked', b.dataset.rate === state.rating);
    b.setAttribute('aria-pressed', b.dataset.rate === state.rating);
  });
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = el('textarea'); t.value = text; document.body.append(t); t.select();
  const ok = document.execCommand('copy'); t.remove();
  return ok;
}
$('copy').addEventListener('click', async () => {
  $('shareSaid').textContent = (await copy(shareText())) ? 'Copied. Paste it wherever your friends are.' : "Your browser wouldn't let us copy. Try Save as image.";
});
$('native').addEventListener('click', () => navigator.share({ text: shareText() }).catch(() => {}));

async function picture() {
  await document.fonts.ready;
  const S = 1080, c = el('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), mid = S / 2;
  g.fillStyle = '#101010'; g.fillRect(0, 0, S, S);
  g.fillStyle = '#d70f19'; g.fillRect(0, 0, S, 24);
  g.textAlign = 'center'; g.fillStyle = '#fff';
  g.font = '700 44px Inter, sans-serif'; g.fillText('The Companion Crossword', mid, 130);
  let size = 96;
  do { g.font = `700 ${size}px "Source Serif Pro", Georgia, serif`; size -= 4; } while (g.measureText(name()).width > S - 120 && size > 36);
  g.fillText(name(), mid, 240);
  const marks = inOrder(), cols = Math.min(perRow(), marks.length), rows = Math.ceil(marks.length / cols);
  const box = Math.min(96, Math.floor(480 / rows), Math.floor(900 / cols)), gap = box * 0.16;
  const left = mid - (cols * box - gap) / 2, top = 545 - (rows * box - gap) / 2;
  marks.forEach((p, i) => {
    g.fillStyle = state.helped.includes(p.id) ? '#f5b700' : '#1f9d55';
    g.beginPath();
    g.roundRect(left + (i % cols) * box, top + Math.floor(i / cols) * box, box - gap, box - gap, box * 0.12);
    g.fill();
  });
  g.fillStyle = '#fff';
  g.font = '700 48px Inter, sans-serif'; g.fillText(howDid().slice(0, -1), mid, 890);
  g.font = '400 40px Inter, sans-serif'; g.fillText('Can you beat me? thecompanion.app', mid, 965);
  return new Promise((done) => c.toBlob(done, 'image/png'));
}
$('image').addEventListener('click', async () => {
  const file = new File([await picture()], 'companion-crossword.png', { type: 'image/png' });
  // Phones get their own share sheet, which can save to photos. Computers get a download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = el('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  $('shareSaid').textContent = 'Image saved.';
});
$('rate').addEventListener('click', (e) => {
  const rating = e.target.dataset.rate;
  if (!rating) return;
  state.rating = rating;
  changed(); tell('rate', { rating }); drawResult();
});
$('joinUp').addEventListener('click', () => { storeLocal(); parent.postMessage({ type: 'crossword:join' }, '*'); });
$('joinIn').addEventListener('click', () => { storeLocal(); parent.postMessage({ type: 'crossword:join', signin: true }, '*'); });

/* ---------- Living inside a Ghost post ---------- */

function scrollToY(y) {
  if (embedded) parent.postMessage({ type: 'crossword:scroll', y }, '*');
  else scrollTo({ top: Math.max(0, y - 12), behavior: 'smooth' });
}
/** The embed is as tall as the whole game, so "sticky" does nothing in there. Follow the reader's scroll by hand. */
function stick() {
  if (!embedded || !host || state.done) return;
  const bar = $('cluebar'), board = $('board');
  const most = board.offsetTop + board.offsetHeight - bar.offsetTop - bar.offsetHeight * 2;
  bar.style.transform = `translateY(${Math.max(0, Math.min(host.top - bar.offsetTop, most))}px)`;
}
addEventListener('message', (e) => {
  if (!embedded || e.source !== parent || !e.data) return;
  if (e.data.type === 'crossword:host') {
    const first = !host;
    // The page is sizing us to fit, so there's never anything to scroll in here.
    document.documentElement.classList.add('hosted');
    const before = first ? 0 : host.height;
    host = { url: /^https?:\/\//.test(e.data.url) ? e.data.url : '', top: Number(e.data.top) || 0, height: Number(e.data.height) || 0 };
    if (state) {
      stick();
      if (first) report();
      // The keyboard just slid up: make sure it isn't covering the square being typed in.
      if (host.height < before - 80 && document.activeElement === $('key')) reveal();
      if (first) meetMember();
    }
  }
  if (e.data.type === 'crossword:token') {
    tokenWaiters.forEach((resolve) => resolve(typeof e.data.token === 'string' ? e.data.token : null));
    tokenWaiters = [];
  }
});
const report = () => { if (embedded) parent.postMessage({ type: 'crossword:height', height: document.body.offsetHeight }, '*'); };
if (embedded) {
  new ResizeObserver(report).observe(document.body);
}

/* ---------- Start ---------- */

(async () => {
  const id = params.get('p');
  const url = preview ? `${API}/admin/quizzes/${encodeURIComponent(preview)}/preview` : `${API}/play${id ? `/${encodeURIComponent(id)}` : ''}`;
  let res, data;
  try { res = await fetch(url); data = await res.json(); } catch {}
  if (!res || !res.ok || !data.placements.length) {
    $('empty').textContent = (data && data.error) || (res && res.ok ? 'No questions on the grid yet.' : "The crossword didn't load. Check your connection and reload.");
    return;
  }
  puzzle = data;
  if (!embedded && !preview && puzzle.postUrl) {
    const a = el('a', '', `Play ${name()} on The Companion`);
    a.href = puzzle.postUrl;
    $('empty').replaceChildren(a);
    return;
  }
  state = preview ? blank() : loadLocal();
  started = state.at > 0;
  $('app').hidden = false; $('empty').hidden = true;
  $('saved').textContent = preview ? '' : 'Progress saves on this device.';
  build();
  pick(order.find(open) || order[0]);
  new ResizeObserver(resize).observe($('board'));
  // Observers wait for the browser to draw, which it can put off for an embed. Say how tall we are now.
  report();
  if (embedded) { if (host) meetMember(); parent.postMessage({ type: 'crossword:hello' }, '*'); }
})();
