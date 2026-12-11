// YouTube Studio upload dialog (studio.youtube.com, opened through youtube.com/upload)
import type { Adapter, AdapterContext } from '../adapter';
import { StepError, attachFileToInput, fillText, findByText, findFirst, safeClick, sleep, waitFor, waitUntil } from '../dom';

const DIALOG = 'ytcp-uploads-dialog';

async function ensureDialog(ctx: AdapterContext) {
  if (findFirst([DIALOG], { visible: true })) return;
  // youtube.com/upload redirects to Studio with the dialog open; if not, press "Create → Upload".
  const create = findFirst(ctx.sel('createButton', ['#create-icon', 'ytcp-button#create-icon']), { visible: true });
  if (create) {
    safeClick(create);
    await sleep(600);
    const item = findFirst(['#text-item-0', 'tp-yt-paper-item[test-id="upload-beta"]'], { visible: true }) ??
      findByText(['Upload videos', '동영상 업로드'], { selector: 'tp-yt-paper-item, [role="menuitem"]', exact: false });
    if (item) safeClick(item);
  }
  await waitFor([DIALOG], { timeout: 20_000 });
}

async function expandMore(ctx: AdapterContext) {
  if (ctx.state.expanded) return;
  const btn = findFirst(ctx.sel('showMore', [`${DIALOG} #toggle-button`, '#toggle-button']), { visible: true });
  if (btn && !/less|간단히/i.test(btn.innerText)) {
    safeClick(btn);
    await sleep(700);
  }
  ctx.state.expanded = true;
}

async function clickRadio(name: string) {
  const r = findFirst([`tp-yt-paper-radio-button[name="${name}"]`, `[name="${name}"]`]);
  if (!r) throw new StepError('radio not found', [name]);
  if (r.getAttribute('aria-checked') !== 'true' && !r.hasAttribute('checked')) safeClick(r);
  await sleep(200);
}

export const youtube: Adapter = {
  platform: 'youtube',
  order: ['video', 'title', 'body', 'cover', 'tags', 'ai', 'schedule'],
  critical: ['video'],
  publishSelectors: ['#next-button', '#done-button'],
  publishTexts: ['Next', '다음', 'Publish', '게시', 'Save', '저장'],

  detectLogin: () => (document.querySelector('#avatar-btn, ytcp-account-avatar, button#avatar-btn') ? 'logged-in' : 'unknown'),

  async prepare(ctx) {
    if (location.hostname === 'accounts.google.com') throw new StepError('not logged in (Google sign-in page)');
    if (ctx.payload.onlySteps?.includes('video') || !ctx.payload.onlySteps) await ensureDialog(ctx);
  },

  steps: {
    async video(ctx) {
      const v = ctx.payload.video;
      if (!v) return { status: 'skipped', note: 'noVideo' };
      const input = (await waitFor(
        ctx.sel('fileInput', [`${DIALOG} input[type="file"]`, 'ytcp-uploads-file-picker input[type="file"]', 'input[type="file"][name="Filedata"]']),
        { timeout: 20_000 },
      )) as HTMLInputElement;
      const file = await ctx.file(v);
      attachFileToInput(input, [file]);
      // Details form appears once the upload starts.
      await waitFor(ctx.sel('title', ['#title-textarea #textbox', 'ytcp-social-suggestions-textbox#title-textarea [contenteditable="true"]']), {
        timeout: 60_000,
      });
      await ctx.delay(1.5); // YouTube writes the filename into the title — let it settle before we overwrite
    },

    async title(ctx) {
      if (!ctx.payload.title) return { status: 'skipped', note: 'empty' };
      const el = await waitFor(ctx.sel('title', ['#title-textarea #textbox', 'ytcp-social-suggestions-textbox#title-textarea [contenteditable="true"]', '#textbox[aria-label*="title" i]']));
      await fillText(el, ctx.payload.title);
    },

    async body(ctx) {
      if (!ctx.payload.text) return { status: 'skipped', note: 'empty' };
      const el = await waitFor(ctx.sel('description', ['#description-textarea #textbox', 'ytcp-social-suggestions-textbox#description-textarea [contenteditable="true"]']));
      await fillText(el, ctx.payload.text);
    },

    async cover(ctx) {
      const c = ctx.payload.cover;
      if (!c) return { status: 'skipped', note: 'noCover' };
      const input = (await waitFor(
        ctx.sel('thumbnailInput', ['ytcp-thumbnails-compact-editor-uploader input#file-loader', 'input#file-loader', `${DIALOG} input[type="file"][accept*="image"]`]),
        { timeout: 20_000 },
      )) as HTMLInputElement;
      attachFileToInput(input, [await ctx.file(c)]);
      await sleep(1500);
      // Unverified channels see a "verify your phone" prompt instead of the uploader.
      if (findByText([/verify|인증/i], { selector: 'ytcp-thumbnails-compact-editor-uploader *', exact: false })) {
        return { status: 'manual', note: 'thumbVerify' };
      }
    },

    async tags(ctx) {
      if (!ctx.payload.tags.length) return { status: 'skipped', note: 'noTags' };
      await expandMore(ctx);
      const input = (await waitFor(ctx.sel('tagsInput', ['#tags-container input#text-input', 'ytcp-free-text-chip-bar input', 'input[aria-label="Tags"]', 'input[aria-label="태그"]']), {
        timeout: 10_000,
      })) as HTMLInputElement;
      input.focus();
      // The chip bar splits on commas → insert as one comma separated string.
      document.execCommand('insertText', false, ctx.payload.tags.join(',') + ',');
      await sleep(300);
      input.blur();
      const ok = await waitUntil(() => document.querySelectorAll('#tags-container ytcp-chip, ytcp-free-text-chip-bar ytcp-chip').length > 0, 3000);
      if (!ok) throw new StepError('tags were not converted into chips', ['ytcp-chip']);
    },

    async ai(ctx) {
      if (!ctx.payload.aiGenerated) return { status: 'skipped', note: 'notAi' };
      await expandMore(ctx);
      await clickRadio('VIDEO_HAS_ALTERED_CONTENT_YES');
    },

    async schedule(ctx) {
      // Visibility & schedule live on the last wizard page — the human decides there.
      if (!ctx.payload.schedule?.enabled) return { status: 'skipped', note: 'noSchedule' };
      return { status: 'manual', note: `schedule:${ctx.payload.schedule.datetime}` };
    },
  },

  async finalize(ctx) {
    // "Made for kids" is mandatory — answer it so the Next button unlocks.
    await clickRadio(ctx.payload.madeForKids ? 'VIDEO_MADE_FOR_KIDS_MFK' : 'VIDEO_MADE_FOR_KIDS_NOT_MFK').catch((e) =>
      ctx.log(`made-for-kids radio: ${e.message}`, 'warn'),
    );
  },
};
