// Threads composer — threads.com
import type { Adapter, AdapterContext } from '../adapter';
import { StepError, attachFileToInput, editorText, fillText, findByText, findFirst, safeClick, sleep, waitFor, waitUntil } from '../dom';

const DIALOG = 'div[role="dialog"]';
const EDITOR = [`${DIALOG} div[contenteditable="true"][role="textbox"]`, `${DIALOG} div[contenteditable="true"]`];

async function ensureComposer(ctx: AdapterContext): Promise<HTMLElement> {
  const existing = findFirst(ctx.sel('editor', EDITOR), { visible: true });
  if (existing) return existing;
  const open =
    findFirst(ctx.sel('createButton', ['svg[aria-label="Create"]', 'svg[aria-label="만들기"]', '[aria-label="Create"]', '[aria-label="만들기"]']), { visible: true }) ??
    findByText([/What'?s new\??/i, /새로운 소식이 있나요/], { selector: 'div[role="button"], span, a', exact: false });
  if (!open) throw new StepError('composer button not found (logged in?)', ['svg[aria-label="Create"]', "What's new?"]);
  safeClick(open, { menuItem: true });
  return waitFor(ctx.sel('editor', EDITOR), { visible: true, timeout: 15_000 });
}

export const threads: Adapter = {
  platform: 'threads',
  order: ['body', 'video', 'tags', 'ai'],
  publishSelectors: [],
  publishTexts: ['Post', '게시'],
  detectLogin: () => (document.querySelector('svg[aria-label="Create"], svg[aria-label="만들기"]') ? 'logged-in' : 'unknown'),

  async prepare(ctx) {
    if (location.pathname.startsWith('/login')) throw new StepError('not logged in');
    await ensureComposer(ctx);
  },

  steps: {
    async body(ctx) {
      await fillText(await ensureComposer(ctx), ctx.payload.text);
    },
    async video(ctx) {
      const v = ctx.payload.video;
      if (!v) return { status: 'skipped', note: 'noVideo' };
      await ensureComposer(ctx);
      const input = (await waitFor(ctx.sel('fileInput', [`${DIALOG} input[type="file"]`, 'input[type="file"][accept*="video"]']), { timeout: 10_000 })) as HTMLInputElement;
      attachFileToInput(input, [await ctx.file(v)]);
      const ok = await waitUntil(() => !!document.querySelector(`${DIALOG} video, ${DIALOG} img[src^="blob:"]`), 30_000);
      if (!ok) throw new StepError('media preview did not appear', [`${DIALOG} video`]);
      await sleep(500);
    },
    async tags(ctx) {
      const text = editorText(await ensureComposer(ctx));
      const missing = ctx.payload.hashtags.filter((h) => !text.includes(h));
      if (missing.length) throw new StepError(`topic tag missing: ${missing.join(', ')}`);
    },
    async ai(ctx) {
      return { status: 'manual', note: ctx.payload.text.includes('🤖') ? 'aiInText' : 'manualAi' };
    },
  },
};
