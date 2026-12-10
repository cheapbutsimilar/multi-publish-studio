// Instagram web: Create → Post → upload → (crop) → (edit/cover) → caption
import type { Adapter, AdapterContext } from '../adapter';
import {
  StepError,
  attachFileToInput,
  editorText,
  ensureToggleOn,
  fillText,
  findByText,
  findFirst,
  safeClick,
  sleep,
  waitFor,
  waitForText,
} from '../dom';

const DIALOG = 'div[role="dialog"]';
const CAPTION = [
  'div[aria-label="Write a caption..."]',
  'div[aria-label="문구를 입력하세요..."]',
  `${DIALOG} div[contenteditable="true"][role="textbox"]`,
];
const NEXT = ['Next', '다음'];

function dialog(): HTMLElement | undefined {
  const all = Array.from(document.querySelectorAll<HTMLElement>(DIALOG));
  return all[all.length - 1];
}

async function openCreate(ctx: AdapterContext) {
  if (findFirst([`${DIALOG} input[type="file"]`])) return;
  const create =
    findFirst(ctx.sel('createButton', ['svg[aria-label="New post"]', 'svg[aria-label="새로운 게시물"]', 'svg[aria-label="만들기"]', 'svg[aria-label="Create"]']), { visible: true }) ??
    findByText(['Create', '만들기'], { selector: 'a, [role="link"], div[role="button"], span' });
  if (!create) throw new StepError('create button not found (logged in?)', ['svg[aria-label="New post"]', 'Create/만들기']);
  safeClick(create, { menuItem: true });
  await sleep(800);
  // Newer UI shows a submenu: Post / Live video / Ad
  const sub = findByText(['Post', '게시물'], { selector: 'a, [role="link"], [role="menuitem"], div[role="button"], span' });
  if (sub && !findFirst([`${DIALOG} input[type="file"]`])) {
    safeClick(sub, { menuItem: true });
    await sleep(800);
  }
}

async function clickNext(ctx: AdapterContext) {
  const btn = await waitForText(NEXT, { root: dialog() ?? document, selector: 'div[role="button"], button', timeout: 15_000 });
  safeClick(btn);
  await ctx.delay(1.5);
}

/** Moves forward until the caption editor is visible (crop → edit → caption). */
async function gotoCaption(ctx: AdapterContext) {
  for (let i = 0; i < 3; i++) {
    if (findFirst(ctx.sel('caption', CAPTION), { visible: true })) return;
    await clickNext(ctx);
  }
  await waitFor(ctx.sel('caption', CAPTION), { visible: true, timeout: 10_000 });
}

export const instagram: Adapter = {
  platform: 'instagram',
  order: ['video', 'cover', 'body', 'tags', 'ai'],
  critical: ['video'],
  publishSelectors: [],
  publishTexts: ['Share', '공유하기'],
  detectLogin: () => (document.querySelector('svg[aria-label="Home"], svg[aria-label="홈"]') ? 'logged-in' : 'unknown'),

  async prepare() {
    if (location.pathname.startsWith('/accounts/login')) throw new StepError('not logged in');
  },

  steps: {
    async video(ctx) {
      const v = ctx.payload.video;
      if (!v) throw new StepError('Instagram requires a video or image');
      await openCreate(ctx);
      const input = (await waitFor(ctx.sel('fileInput', [`${DIALOG} input[type="file"]`, 'form input[type="file"][accept*="video"]', 'input[type="file"][multiple]']), {
        timeout: 15_000,
      })) as HTMLInputElement;
      attachFileToInput(input, [await ctx.file(v)]);
      await sleep(1500);
      // "Video posts are now shared as reels" info modal
      const ok = findByText(['OK', '확인'], { selector: `${DIALOG} button` });
      if (ok) safeClick(ok);
      await waitForText(NEXT, { root: document, selector: 'div[role="button"], button', timeout: 60_000 });
      // crop step → keep original ratio choice of the user; move to the edit step
      await clickNext(ctx);
      ctx.state.atEdit = true;
    },

    async cover(ctx) {
      const c = ctx.payload.cover;
      if (!c) return { status: 'skipped', note: 'noCover' };
      if (findFirst(ctx.sel('caption', CAPTION), { visible: true })) return { status: 'manual', note: 'coverPassed' };
      const tab = findByText(['Cover photo', '커버 사진', 'Cover', '커버'], { root: dialog(), selector: 'div[role="button"], button, span' });
      if (!tab) return { status: 'manual', note: 'manualCover' };
      safeClick(tab);
      await sleep(600);
      const pick = findByText(['Select from computer', '컴퓨터에서 선택'], { root: dialog(), selector: 'div[role="button"], button, span', exact: false });
      if (pick) {
        const input = findFirst([`${DIALOG} input[type="file"][accept*="image"]`, `${DIALOG} input[type="file"]`]) as HTMLInputElement | undefined;
        if (!input) throw new StepError('cover file input not found', [`${DIALOG} input[type=file]`]);
        attachFileToInput(input, [await ctx.file(c)]);
        await sleep(1200);
        const done = findByText(['Done', '완료'], { root: dialog(), selector: 'div[role="button"], button' });
        if (done) safeClick(done);
      } else {
        return { status: 'manual', note: 'manualCover' };
      }
    },

    async body(ctx) {
      await gotoCaption(ctx);
      const el = await waitFor(ctx.sel('caption', CAPTION), { visible: true });
      await fillText(el, ctx.payload.text);
    },

    async tags(ctx) {
      const el = findFirst(ctx.sel('caption', CAPTION));
      if (!el) throw new StepError('caption editor missing', CAPTION);
      const text = editorText(el);
      const missing = ctx.payload.hashtags.filter((h) => !text.includes(`#${h}`));
      if (missing.length) throw new StepError(`hashtags missing: ${missing.join(', ')}`);
    },

    async ai(ctx) {
      if (!ctx.payload.aiGenerated) return { status: 'skipped', note: 'notAi' };
      const adv = findByText(['Advanced settings', '고급 설정'], { root: dialog(), selector: 'div[role="button"], button, span', exact: false });
      if (adv) {
        safeClick(adv);
        await sleep(600);
      }
      await ensureToggleOn([/AI label|AI 레이블|AI 정보|AI info/i], dialog() ?? document);
    },
  },
};
