// TikTok Studio upload — tiktok.com/tiktokstudio/upload
import type { Adapter, AdapterContext } from '../adapter';
import { StepError, attachFileToInput, editorText, ensureToggleOn, fillText, findByText, findFirst, pressKey, safeClick, sleep, waitFor } from '../dom';

const CAPTION = ['.public-DraftEditor-content[contenteditable="true"]', '[data-e2e="caption_container"] [contenteditable="true"]', 'div.caption-editor [contenteditable="true"]'];

function caption(ctx: AdapterContext, timeout = 15_000) {
  return waitFor(ctx.sel('caption', CAPTION), { timeout, visible: true });
}

export const tiktok: Adapter = {
  platform: 'tiktok',
  order: ['video', 'body', 'tags', 'cover', 'ai', 'schedule'],
  critical: ['video'],
  publishSelectors: ['button[data-e2e="post_video_button"]'],
  publishTexts: ['Post', '게시'],
  detectLogin: () => (document.querySelector('[data-e2e="profile-icon"], [data-e2e="nav-profile"]') ? 'logged-in' : 'unknown'),

  async prepare() {
    if (location.pathname.startsWith('/login')) throw new StepError('not logged in');
  },

  steps: {
    async video(ctx) {
      const v = ctx.payload.video;
      if (!v) throw new StepError('TikTok requires a video');
      // TikTok Studio sometimes renders the uploader inside an iframe (legacy) — we only support the new Studio page.
      const input = (await waitFor(ctx.sel('fileInput', ['input[type="file"][accept*="video"]', 'input[type="file"]']), { timeout: 20_000 })) as HTMLInputElement;
      attachFileToInput(input, [await ctx.file(v)]);
      await caption(ctx, 90_000);
      await ctx.delay(2); // TikTok pre-fills the caption with the file name
    },

    async body(ctx) {
      const el = await caption(ctx);
      await fillText(el, ctx.payload.text);
      await sleep(300);
      pressKey(el, 'Escape', 'Escape', 27); // close hashtag/mention suggestion popover
    },

    async tags(ctx) {
      const text = editorText(await caption(ctx));
      const missing = ctx.payload.hashtags.filter((h) => !text.includes(`#${h}`));
      if (missing.length) throw new StepError(`hashtags missing: ${missing.join(', ')}`);
    },

    async cover() {
      // Cover upload opens a modal with its own canvas editor — left to the human.
      return { status: 'manual', note: 'manualCover' };
    },

    async ai(ctx) {
      if (!ctx.payload.aiGenerated) return { status: 'skipped', note: 'notAi' };
      const more = findFirst(['[data-e2e="advanced_settings_container"] [role="button"]', 'div.more-btn']) ??
        findByText(['Show more', '더 보기', '자세히 보기'], { selector: 'div, span, button', exact: true });
      if (more) {
        safeClick(more);
        await sleep(700);
      }
      const r = await ensureToggleOn([/AI-generated content|AI 생성 콘텐츠|AI-generated/i]);
      if (r === 'turned-on') {
        await sleep(600);
        const confirm = findByText(['Turn on', '켜기', '사용'], { selector: 'button' });
        if (confirm) safeClick(confirm);
      }
    },

    async schedule(ctx) {
      if (!ctx.payload.schedule?.enabled) return { status: 'skipped', note: 'noSchedule' };
      return { status: 'manual', note: `schedule:${ctx.payload.schedule.datetime}` };
    },
  },
};
