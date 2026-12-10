// DOM helpers used by platform adapters. Built to survive React/Lexical/Draft.js editors.
import { PUBLISH_BUTTON_PATTERN } from '../shared/platforms';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class StepError extends Error {
  constructor(
    message: string,
    public tried: string[] = [],
  ) {
    super(message);
  }
}

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
  }
}

let cancelled = false;
export function setCancelled(v: boolean) {
  cancelled = v;
}
export function checkCancelled() {
  if (cancelled) throw new CancelledError();
}

// ─── Querying (shadow-DOM aware) ───────────────────────────────

export function isVisible(el: Element | null | undefined): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement || el instanceof SVGElement)) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return el instanceof HTMLInputElement && el.type === 'file';
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none';
}

/** querySelectorAll that also descends into open shadow roots. */
export function queryAllDeep<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] {
  const out: T[] = [];
  const visit = (node: ParentNode) => {
    try {
      out.push(...(Array.from(node.querySelectorAll(selector)) as T[]));
    } catch {
      return; // invalid selector
    }
    const all = node.querySelectorAll('*');
    for (const el of Array.from(all)) {
      const sr = (el as HTMLElement).shadowRoot;
      if (sr) visit(sr);
    }
  };
  visit(root);
  return [...new Set(out)];
}

export interface FindOptions {
  root?: ParentNode;
  visible?: boolean;
  timeout?: number;
  interval?: number;
  /** Extra predicate. */
  filter?: (el: HTMLElement) => boolean;
}

export function findFirst(selectors: string[], opts: FindOptions = {}): HTMLElement | undefined {
  const { root = document, visible = false, filter } = opts;
  const ok = (el: HTMLElement) => (!visible || isVisible(el)) && (!filter || filter(el));
  // pass 1: light DOM (cheap) — pass 2: pierce open shadow roots
  for (const sel of selectors) {
    let list: HTMLElement[] = [];
    try {
      list = Array.from(root.querySelectorAll<HTMLElement>(sel));
    } catch {
      continue;
    }
    const found = list.find(ok);
    if (found) return found;
  }
  for (const sel of selectors) {
    const found = queryAllDeep<HTMLElement>(sel, root).find(ok);
    if (found) return found;
  }
  return undefined;
}

export async function waitFor(selectors: string[], opts: FindOptions = {}): Promise<HTMLElement> {
  const { timeout = 15_000, interval = 250 } = opts;
  const t0 = Date.now();
  for (;;) {
    checkCancelled();
    const el = findFirst(selectors, opts);
    if (el) return el;
    if (Date.now() - t0 > timeout) throw new StepError(`element not found (${Math.round(timeout / 1000)}s)`, selectors);
    await sleep(interval);
  }
}

export async function waitUntil(pred: () => boolean, timeout = 10_000, interval = 250): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    checkCancelled();
    if (pred()) return true;
    await sleep(interval);
  }
  return false;
}

// ─── Text-based lookup ─────────────────────────────────────────

export function labelOf(el: Element): string {
  const aria = el.getAttribute('aria-label');
  const text = (el as HTMLElement).innerText ?? el.textContent ?? '';
  return (aria || text).replace(/\s+/g, ' ').trim();
}

const CLICKABLE = 'button, [role="button"], a, [role="link"], [role="menuitem"], [role="tab"], div[tabindex], span[tabindex], label, ytcp-button, tp-yt-paper-item';

/** Finds a clickable element whose label matches one of `texts` (exact or regex). */
export function findByText(texts: (string | RegExp)[], opts: { root?: ParentNode; selector?: string; exact?: boolean } = {}): HTMLElement | undefined {
  const { root = document, selector = CLICKABLE, exact = true } = opts;
  const candidates = queryAllDeep<HTMLElement>(selector, root).filter((el) => isVisible(el));
  for (const t of texts) {
    const match = candidates.filter((el) => {
      const l = labelOf(el);
      if (!l) return false;
      if (t instanceof RegExp) return t.test(l);
      return exact ? l.toLowerCase() === t.toLowerCase() : l.toLowerCase().includes(t.toLowerCase());
    });
    // innermost match wins (avoids clicking whole containers)
    const inner = match.find((el) => !match.some((o) => o !== el && el.contains(o)));
    if (inner) return inner;
  }
  return undefined;
}

export async function waitForText(texts: (string | RegExp)[], opts: { root?: ParentNode; selector?: string; exact?: boolean; timeout?: number } = {}): Promise<HTMLElement> {
  const timeout = opts.timeout ?? 10_000;
  const t0 = Date.now();
  for (;;) {
    checkCancelled();
    const el = findByText(texts, opts);
    if (el) return el;
    if (Date.now() - t0 > timeout) throw new StepError('button/text not found', texts.map(String));
    await sleep(250);
  }
}

// ─── Interaction ───────────────────────────────────────────────

/** Is this the FINAL publish button? We never click those. */
export function isPublishControl(el: Element): boolean {
  const l = labelOf(el);
  if (PUBLISH_BUTTON_PATTERN.test(l)) return true;
  const testId = el.getAttribute('data-testid') ?? el.getAttribute('data-e2e') ?? el.id ?? '';
  return /tweetButton|post_video_button|done-button|publish/i.test(testId);
}

/**
 * Clicks an element unless it looks like the final publish control.
 * `menuItem: true` is only for navigation entries (e.g. Instagram's "Create → Post" menu),
 * which share a label with publish buttons but merely open a composer; it is
 * still refused for <button type=submit> and known publish test-ids.
 */
export function safeClick(el: HTMLElement, opts: { menuItem?: boolean } = {}) {
  const clickable = (el.closest('button, [role="button"], a, [role="link"], [role="menuitem"], ytcp-button') as HTMLElement | null) ?? el;
  const isNav = opts.menuItem && (clickable.matches('a, [role="link"], [role="menuitem"]') || !!clickable.closest('nav, [role="menu"]'));
  const hardPublish = /tweetButton|post_video_button|done-button/i.test(
    clickable.getAttribute('data-testid') ?? clickable.getAttribute('data-e2e') ?? clickable.id ?? '',
  );
  if (hardPublish || (!isNav && (isPublishControl(clickable) || isPublishControl(el)))) {
    throw new StepError(`refused to click publish control: "${labelOf(clickable)}"`);
  }
  clickable.scrollIntoView({ block: 'center', inline: 'center' });
  const ev: MouseEventInit = { bubbles: true, cancelable: true, view: window, button: 0 };
  clickable.dispatchEvent(new PointerEvent('pointerdown', ev));
  clickable.dispatchEvent(new MouseEvent('mousedown', ev));
  clickable.dispatchEvent(new PointerEvent('pointerup', ev));
  clickable.dispatchEvent(new MouseEvent('mouseup', ev));
  clickable.click();
}

export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function normalize(s: string): string {
  return s.replace(/[\s​ ]+/g, ' ').trim();
}

export function editorText(el: HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value;
  return el.innerText ?? el.textContent ?? '';
}

function textMatches(el: HTMLElement, expected: string): boolean {
  const got = normalize(editorText(el));
  const exp = normalize(expected);
  if (!exp) return got === '';
  // editors may transform hashtags/links → compare a robust prefix & length window
  const probe = exp.slice(0, Math.min(40, exp.length));
  return got.includes(probe) && got.length >= exp.length * 0.85;
}

function placeCaretAtEnd(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function selectAll(el: HTMLElement) {
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.select();
    return;
  }
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(el);
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function firePaste(el: HTMLElement, text: string): boolean {
  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented; // editors that handle paste call preventDefault()
  } catch {
    return false;
  }
}

/**
 * Replace the content of an input / textarea / contenteditable editor.
 * Tries several strategies and verifies the result.
 */
export async function fillText(el: HTMLElement, text: string, opts: { clear?: boolean } = {}): Promise<string> {
  const clear = opts.clear ?? true;
  el.scrollIntoView({ block: 'center' });
  el.focus();
  await sleep(80);

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    setNativeValue(el, clear ? text : el.value + text);
    await sleep(50);
    if (textMatches(el, clear ? text : el.value)) return 'native-setter';
    el.focus();
    el.select();
    document.execCommand('insertText', false, text);
    return 'execCommand';
  }

  const strategies: [string, () => void][] = [
    [
      'paste',
      () => {
        if (clear) {
          selectAll(el);
          document.execCommand('delete');
        } else placeCaretAtEnd(el);
        firePaste(el, text);
      },
    ],
    [
      'insertText',
      () => {
        if (clear) {
          selectAll(el);
          document.execCommand('delete');
        } else placeCaretAtEnd(el);
        // line by line so editors create proper paragraphs
        const lines = text.split('\n');
        lines.forEach((line, i) => {
          if (line) document.execCommand('insertText', false, line);
          if (i < lines.length - 1) document.execCommand('insertLineBreak') || document.execCommand('insertParagraph');
        });
      },
    ],
    [
      'textContent',
      () => {
        el.textContent = text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      },
    ],
  ];

  for (const [name, fn] of strategies) {
    checkCancelled();
    el.focus();
    try {
      fn();
    } catch {
      /* next strategy */
    }
    await sleep(150);
    if (textMatches(el, text)) return name;
  }
  throw new StepError('text could not be inserted into editor');
}

/** Puts a File into an <input type=file> and fires change. */
export function attachFileToInput(input: HTMLInputElement, files: File[]) {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Simulates a drag & drop of files onto a drop zone. */
export function dropFiles(target: HTMLElement, files: File[]) {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  for (const type of ['dragenter', 'dragover', 'drop']) {
    target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }
}

export function pressKey(el: HTMLElement, key: string, code = key, keyCode = 0) {
  const init: KeyboardEventInit = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true } as KeyboardEventInit;
  el.dispatchEvent(new KeyboardEvent('keydown', init));
  el.dispatchEvent(new KeyboardEvent('keypress', init));
  el.dispatchEvent(new KeyboardEvent('keyup', init));
}

/** Finds a switch/checkbox associated with a label text and turns it on. */
export async function ensureToggleOn(labelTexts: (string | RegExp)[], root: ParentNode = document): Promise<'turned-on' | 'already-on'> {
  const label = findByText(labelTexts, { root, selector: 'span, div, label, p, h2, h3, [role="switch"]', exact: false });
  if (!label) throw new StepError('toggle label not found', labelTexts.map(String));
  // walk up until we find a switch/checkbox inside the same row
  let node: HTMLElement | null = label;
  for (let i = 0; i < 6 && node; i++) {
    const sw =
      node.querySelector<HTMLElement>('input[type="checkbox"], [role="switch"], [role="checkbox"], [aria-checked]') ??
      (node.matches('[role="switch"], [aria-checked]') ? node : null);
    if (sw) {
      const on = sw instanceof HTMLInputElement ? sw.checked : sw.getAttribute('aria-checked') === 'true';
      if (on) return 'already-on';
      safeClick(sw instanceof HTMLInputElement ? ((sw.closest('label') as HTMLElement) ?? sw) : sw);
      await sleep(400);
      return 'turned-on';
    }
    node = node.parentElement;
  }
  throw new StepError('toggle control not found next to label', labelTexts.map(String));
}
