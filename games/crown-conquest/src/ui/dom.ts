// Small DOM helpers. Panels are rendered as HTML strings with data-act attributes;
// a single delegated click handler dispatches actions.

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T;
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] => Array.from(root.querySelectorAll(sel)) as T[];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: string): string => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

/** Replaces innerHTML only when it changed, keeping focus and scroll stable. */
export function setHtml(e: HTMLElement, html: string): boolean {
  if ((e as HTMLElement & { _h?: string })._h === html) return false;
  // keep focused input value and caret
  const active = document.activeElement as HTMLInputElement | null;
  const keepId = active && e.contains(active) ? active.dataset.k : undefined;
  const val = keepId ? active!.value : undefined;
  const scroll = e.scrollTop;
  // inner scroll areas marked data-scroll keep their position across re-renders
  const inner = Array.from(e.querySelectorAll<HTMLElement>("[data-scroll]")).map((n) => [n.dataset.scroll!, n.scrollLeft, n.scrollTop] as const);
  e.innerHTML = html;
  (e as HTMLElement & { _h?: string })._h = html;
  e.scrollTop = scroll;
  for (const [key, l, t] of inner) {
    const n = e.querySelector<HTMLElement>(`[data-scroll="${key}"]`);
    if (n) { n.scrollLeft = l; n.scrollTop = t; }
  }
  if (keepId) {
    const n = e.querySelector(`[data-k="${keepId}"]`) as HTMLInputElement | null;
    if (n) { n.value = val ?? n.value; n.focus(); try { n.setSelectionRange(n.value.length, n.value.length); } catch { /* not a text input */ } }
  }
  return true;
}

export function modal(title: string, body: string, buttons: { label: string; cls?: string; act: () => void | boolean }[] = [{ label: "Close", act: () => {} }], opts: { wide?: boolean; dismiss?: boolean } = {}): { close: () => void; root: HTMLElement } {
  const back = el("div", "modal-back");
  const m = el("div", "modal parch");
  if (opts.wide) m.style.width = "min(900px, 100%)";
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-modal", "true");
  m.innerHTML = `<header><h2>${title}</h2></header><div class="body">${body}</div><footer></footer>`;
  const foot = m.querySelector("footer")!;
  const close = () => back.remove();
  for (const b of buttons) {
    const btn = el("button", `btn ${b.cls ?? ""}`, b.label);
    btn.onclick = () => { if (b.act() !== false) close(); };
    foot.appendChild(btn);
  }
  if (opts.dismiss !== false) back.addEventListener("pointerdown", (e) => { if (e.target === back) close(); });
  back.appendChild(m);
  document.body.appendChild(back);
  (foot.querySelector(".btn.primary") as HTMLElement | null ?? foot.querySelector(".btn") as HTMLElement | null)?.focus();
  return { close, root: m };
}

export function confirmBox(title: string, text: string, ok: string, act: () => void, danger = false): void {
  modal(title, `<p>${text}</p>`, [{ label: "Cancel", act: () => {} }, { label: ok, cls: danger ? "danger" : "primary", act }]);
}

let tipEl: HTMLElement | null = null;
/** Tooltips from data-tip attributes (desktop hover, long-press on touch). */
export function installTooltips(): void {
  tipEl = el("div", "tip hidden");
  document.body.appendChild(tipEl);
  let cur: HTMLElement | null = null;
  document.addEventListener("pointerover", (e) => {
    if ((e as PointerEvent).pointerType === "touch") return;
    const t = (e.target as HTMLElement).closest?.("[data-tip]") as HTMLElement | null;
    if (t === cur) return;
    cur = t;
    if (!t) { tipEl!.classList.add("hidden"); return; }
    tipEl!.innerHTML = t.dataset.tip!;
    tipEl!.classList.remove("hidden");
    const r = t.getBoundingClientRect();
    const tw = tipEl!.offsetWidth, th = tipEl!.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2, y = r.bottom + 6;
    if (y + th > innerHeight - 4) y = r.top - th - 6;
    x = Math.max(4, Math.min(innerWidth - tw - 4, x));
    tipEl!.style.left = `${x}px`; tipEl!.style.top = `${y}px`;
  });
  document.addEventListener("pointerdown", () => { tipEl!.classList.add("hidden"); cur = null; });
}

export const isMobile = (): boolean => window.matchMedia("(max-width: 899px)").matches;
