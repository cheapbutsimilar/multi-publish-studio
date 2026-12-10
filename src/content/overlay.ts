// Floating status banner + publish-button highlight (Shadow DOM, no CSS leakage).
import { findByText, findFirst } from './dom';

const HOST_ID = 'content-publisher-overlay';
const HL_CLASS = 'cp-publish-highlight';

function host(): ShadowRoot {
  let el = document.getElementById(HOST_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = HOST_ID;
    el.style.cssText = 'all:initial;position:fixed;z-index:2147483647;right:16px;bottom:16px;';
    const sr = el.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <style>
        .box{font:13px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI','Apple SD Gothic Neo','Noto Sans KR',sans-serif;
          background:#111827;color:#f9fafb;border-radius:12px;padding:12px 14px;max-width:340px;
          box-shadow:0 10px 30px rgba(0,0,0,.35);display:flex;gap:10px;align-items:flex-start}
        .dot{width:10px;height:10px;border-radius:50%;margin-top:5px;flex:none;background:#60a5fa;animation:p 1.2s infinite}
        .ok .dot{background:#34d399;animation:none}.err .dot{background:#f87171;animation:none}
        b{display:block;margin-bottom:2px}.x{margin-left:auto;cursor:pointer;opacity:.6;background:none;border:0;color:inherit;font-size:16px}
        @keyframes p{50%{opacity:.3}}
      </style><div class="box"><span class="dot"></span><div><b class="t"></b><span class="m"></span></div><button class="x" title="close">×</button></div>`;
    sr.querySelector('.x')!.addEventListener('click', () => el!.remove());
    document.documentElement.appendChild(el);
  }
  return el.shadowRoot!;
}

export function showBanner(kind: 'run' | 'ok' | 'err', title: string, message: string) {
  const sr = host();
  const box = sr.querySelector('.box')!;
  box.className = `box ${kind === 'run' ? '' : kind}`;
  sr.querySelector('.t')!.textContent = title;
  sr.querySelector('.m')!.textContent = message;
}

export function hideBanner() {
  document.getElementById(HOST_ID)?.remove();
}

function ensureHighlightStyle() {
  if (document.getElementById('cp-hl-style')) return;
  const st = document.createElement('style');
  st.id = 'cp-hl-style';
  st.textContent = `.${HL_CLASS}{outline:3px solid #f59e0b !important;outline-offset:3px !important;border-radius:8px;
    animation:cpPulse 1.4s ease-in-out infinite !important}
    @keyframes cpPulse{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,.7)}50%{box-shadow:0 0 0 10px rgba(245,158,11,0)}}`;
  document.head.appendChild(st);
}

/** Outline the final publish button (never clicks it). Returns true if found. */
export function highlightPublish(selectors: string[], texts: (string | RegExp)[]): boolean {
  const el = findFirst(selectors, { visible: true }) ?? findByText(texts, { selector: 'button, [role="button"], ytcp-button' });
  if (!el) return false;
  ensureHighlightStyle();
  document.querySelectorAll(`.${HL_CLASS}`).forEach((n) => n.classList.remove(HL_CLASS));
  el.classList.add(HL_CLASS);
  return true;
}
