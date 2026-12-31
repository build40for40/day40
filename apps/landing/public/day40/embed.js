// The Companion Crossword embed. Paste the code from the admin into a Ghost HTML card.
// It swaps the placeholder for the game, keeps it the right height, and lets signed-in members save.
(() => {
  const script = document.currentScript;
  const base = new URL('.', script ? script.src : 'https://build40for40.com/day40/');
  const TOKEN_LIFE = 4 * 60_000; // Ghost's last five minutes
  let token = null;

  function memberToken() {
    if (token && Date.now() - token.at < TOKEN_LIFE) return token.value;
    // Ghost's read-only pass for other apps. It answers 204 when nobody is signed in.
    const value = fetch('/members/api/entitlements/')
      .then((r) => (r.status === 200 ? r.text() : null))
      .catch(() => null);
    token = { value, at: Date.now() };
    value.then((v) => { if (!v) token = null; });
    return value;
  }

  /** How much of the top of the screen the site's own sticky header covers. */
  function headerHeight() {
    for (let el = document.elementFromPoint(innerWidth / 2, 1); el && el !== document.body; el = el.parentElement) {
      if (/fixed|sticky/.test(getComputedStyle(el).position)) {
        const { bottom } = el.getBoundingClientRect();
        return bottom < innerHeight / 3 ? bottom : 0;
      }
    }
    return 0;
  }

  function isDark(el) {
    for (; el; el = el.parentElement) {
      const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (a > 0.5 && r !== undefined) return r * 0.3 + g * 0.6 + b * 0.1 < 110;
    }
    return false;
  }

  function mount(spot) {
    if (spot.dataset.ready) return;
    spot.dataset.ready = '1';
    const theme = isDark(spot) ? 'dark' : 'light';
    const frame = document.createElement('iframe');
    frame.src = `${base.href}?p=${encodeURIComponent(spot.dataset.companionCrossword)}&embed&theme=${theme}`;
    frame.title = 'The Companion Crossword';
    frame.allow = 'clipboard-write; web-share';
    frame.style.cssText = 'display:block;width:100%;height:1100px;border:0;';
    spot.replaceChildren(frame);

    const send = (message) => frame.contentWindow && frame.contentWindow.postMessage(message, base.origin);
    const where = () => {
      const shift = window.visualViewport ? visualViewport.offsetTop : 0;
      const height = window.visualViewport ? visualViewport.height : innerHeight;
      const header = Math.max(0, headerHeight() - shift);
      send({
        type: 'crossword:host',
        url: location.origin + location.pathname,
        top: shift + header - frame.getBoundingClientRect().top,
        height: height - header,
      });
    };
    let waiting = false;
    const moved = () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => { waiting = false; where(); });
    };
    addEventListener('scroll', moved, { passive: true });
    addEventListener('resize', moved);
    if (window.visualViewport) {
      visualViewport.addEventListener('resize', moved);
      visualViewport.addEventListener('scroll', moved);
    }
    addEventListener('message', async (e) => {
      if (e.origin !== base.origin || e.source !== frame.contentWindow || !e.data) return;
      if (e.data.type === 'crossword:height' && e.data.height > 0) frame.style.height = `${Math.ceil(e.data.height)}px`;
      if (e.data.type === 'crossword:hello') where();
      if (e.data.type === 'crossword:token') send({ type: 'crossword:token', token: await memberToken() });
      if (e.data.type === 'crossword:join') location.hash = e.data.signin ? '#/portal/signin' : '#/portal/signup';
      if (e.data.type === 'crossword:scroll') {
        scrollTo({ top: scrollY + frame.getBoundingClientRect().top + Number(e.data.y || 0) - headerHeight() - 12, behavior: 'smooth' });
      }
    });
  }

  const all = () => document.querySelectorAll('[data-companion-crossword]').forEach(mount);
  all();
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', all);
})();
