// X (Twitter) composer — x.com/compose/post
import type { Adapter, AdapterContext } from '../adapter';
import { StepError, attachFileToInput, editorText, fillText, waitFor, waitUntil } from '../dom';

const EDITOR = ['[data-testid="tweetTextarea_0"]', 'div[role="textbox"][data-testid^="tweetTextarea"]', 'div[contenteditable="true"][role="textbox"]'];

function editor(ctx: AdapterContext) {
  return waitFor(ctx.sel('editor', EDITOR), { timeout: 20_000, visible: true });
}

export const x: Adapter = {
  platform: 'x',
  order: ['body', 'video', 'tags', 'ai'],
  publishSelectors: ['[data-testid="tweetButton"]', '[data-testid="tweetButtonInline"]'],
  publishTexts: ['Post', '게시하기', '게시'],
  detectLogin: () => (document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]') ? 'logged-in' : 'unknown'),

  async prepare(ctx) {
    if (/\/(login|i\/flow\/login)/.test(location.pathname)) throw new StepError('not logged in');
    await editor(ctx);
  },

  steps: {
    async body(ctx) {
      await fillText(await editor(ctx), ctx.payload.text);
    },
    async video(ctx) {
      const v = ctx.payload.video;
      if (!v) return { status: 'skipped', note: 'noVideo' };
      const input = (await waitFor(ctx.sel('fileInput', ['input[data-testid="fileInput"]', 'input[type="file"][accept*="video"]', 'input[type="file"]']), {
        timeout: 15_000,
      })) as HTMLInputElement;
      attachFileToInput(input, [await ctx.file(v)]);
      const ok = await waitUntil(
        () => !!document.querySelector('[data-testid="attachments"], [data-testid="videoPlayer"], [aria-label*="Uploaded"], [data-testid="progressBar"]'),
        30_000,
      );
      if (!ok) throw new StepError('video attachment did not appear', ['[data-testid="attachments"]']);
    },
    async tags(ctx) {
      const text = editorText(await editor(ctx));
      const missing = ctx.payload.hashtags.filter((h) => !text.includes(`#${h}`));
      if (missing.length) throw new StepError(`hashtags missing in post: ${missing.join(', ')}`);
    },
    async ai(ctx) {
      // X has no native AI label — disclosure line (if enabled) is already in the text.
      return { status: 'manual', note: ctx.payload.text.includes('🤖') ? 'aiInText' : 'manualAi' };
    },
  },
};
