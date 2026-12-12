// Gives every button its travel (press.css): down while a finger is on it, up when the finger slides off,
// and down long enough to be seen on a quick tap. Keys press it too.
const MIN_DOWN_MS = 150;
/** How far a finger may stray before the button lets go. */
const SLACK = 12;

export function installPress(): void {
  let b: HTMLButtonElement | null = null;
  let id = -1;
  let at = 0;
  let box: DOMRect | null = null;
  /** A press that ended on its button and still waits for its click. */
  let owed: HTMLButtonElement | null = null;
  let timer = 0;
  /** The last one pressed. While it is still coming up, a tap on its place is a tap on it. */
  let last: HTMLButtonElement | null = null;
  let proxied = false;

  const within = (e: MouseEvent, slack = 0) => !!box && e.clientX >= box.left - slack && e.clientX <= box.right + slack
    && e.clientY >= box.top - slack && e.clientY <= box.bottom + slack;

  const down = (n: HTMLButtonElement) => {
    const st = getComputedStyle(n), r = n.getBoundingClientRect(), sink = parseFloat(st.getPropertyValue('--sink')) || 0;
    // Its place at rest, even if it is caught on its way up.
    box = new DOMRect(r.left, r.top - sink, r.width, r.height);
    // The front edge of the hole has exactly the button's own corners.
    const round = parseFloat(st.borderBottomLeftRadius) * (st.borderBottomLeftRadius.includes('%') ? r.width / 100 : 1);
    n.style.setProperty('--hole', `${Math.min(round, r.width / 2, r.height / 2)}px`);
    at = performance.now();
    n.classList.add('sunk');
  };
  const rise = (n: HTMLButtonElement) => {
    const t = at;
    setTimeout(() => { if (b !== n || at === t) n.classList.remove('sunk'); }, Math.max(0, MIN_DOWN_MS - (performance.now() - at)));
  };
  /** detail 1: a pointer's click. Restart takes a click without one as the keyboard's, and restarts at once. */
  const click = (n: HTMLButtonElement, e: MouseEvent) => {
    if (n.isConnected && !n.disabled) n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: e.clientX, clientY: e.clientY }));
  };
  const end = (e?: PointerEvent) => {
    const n = b;
    if (!n || (e && e.pointerId !== id)) return;
    b = null;
    rise(n);
    if (proxied) { proxied = false; if (e) n.dispatchEvent(new PointerEvent(e.type, e)); }
    if (!e || e.type !== 'pointerup' || !within(e)) return;
    // The face has moved out from under a finger on its top edge, where the browser sees no click, or
    // gives it to whatever lies behind. The press still belongs to the button.
    owed = n;
    timer = window.setTimeout(() => { if (owed === n) { owed = null; click(n, e); } }, 60);
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    end();
    if (owed) { clearTimeout(timer); const n = owed; owed = null; click(n, e); }
    let n = (e.target as Element | null)?.closest?.('button') ?? null;
    if (!n && last?.isConnected && !last.disabled && performance.now() - at < 600 && within(e)
      && getComputedStyle(last).pointerEvents !== 'none' && last.checkVisibility?.({ visibilityProperty: true }) !== false) {
      e.stopImmediatePropagation();
      e.preventDefault();
      n = last;
      n.dispatchEvent(new PointerEvent('pointerdown', e)); // comes back through here as its own press
      proxied = true;
      return;
    }
    if (!n || n.disabled || !getComputedStyle(n).getPropertyValue('--down')) return;
    b = last = n;
    id = e.pointerId;
    proxied = false;
    down(n);
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (b && e.pointerId === id) b.classList.toggle('sunk', within(e, SLACK));
  }, true);
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', () => end(), true);
  window.addEventListener('blur', () => end());

  document.addEventListener('click', (e) => {
    if (!owed || !e.isTrusted || e.detail === 0) return;
    const n = owed;
    owed = null;
    clearTimeout(timer);
    if (n.contains(e.target as Node)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    click(n, e);
  }, true);

  document.addEventListener('keydown', (e) => {
    const n = document.activeElement;
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ') || !(n instanceof HTMLButtonElement) || n.disabled) return;
    if (!getComputedStyle(n).getPropertyValue('--down')) return;
    down(n);
    rise(n);
  }, true);
}
