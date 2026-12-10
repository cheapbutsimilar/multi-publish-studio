// End-to-end smoke test: loads the built extension in Chromium, serves mock X / YouTube
// upload pages (network is intercepted — no real sites are touched), runs a full auto-fill
// and checks the result. Usage: npm run build && npm run e2e
import { createRequire } from 'node:module';
// playwright is resolved from the project or the global NODE_PATH (not a hard dependency)
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { png } from '../../scripts/make-icons.mjs';
import { resolve } from 'node:path';

const dist = resolve('dist');
const mock = (n) => readFileSync(resolve('tests/e2e/mocks', n), 'utf8');
const outDir = process.env.E2E_OUT ?? resolve('tests/e2e/out');
mkdirSync(outDir, { recursive: true });

const ctx = await chromium.launchPersistentContext('', {
  headless: true,
  channel: 'chromium', // full Chromium (new headless) — the headless shell cannot load extensions
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
let failed = false;
const check = (cond, msg) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failed = true;
};

try {
  await ctx.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html', body: mock('x.html') }));
  await ctx.route('https://www.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body: mock('youtube.html') }));
  await ctx.route('https://studio.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body: mock('youtube.html') }));
  await ctx.addCookies([{ name: 'auth_token', value: 'test', domain: '.x.com', path: '/', secure: true, httpOnly: true }]);

  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  console.log('extension id', extId);

  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 400, height: 900 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await panel.waitForSelector('.tabs');
  check(await panel.isVisible('text=Content Publisher'), 'side panel renders');

  // Seed a package directly through the extension APIs (files go to IndexedDB).
  const pkgId = await panel.evaluate(async () => {
    const open = () =>
      new Promise((res, rej) => {
        const q = indexedDB.open('content-publisher', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('files', { keyPath: 'id' });
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
    const db = await open();
    const put = (rec) =>
      new Promise((res, rej) => {
        const t = db.transaction('files', 'readwrite');
        t.objectStore('files').put(rec);
        t.oncomplete = res;
        t.onerror = () => rej(t.error);
      });
    const video = new Blob([new Uint8Array(3 * 1024 * 1024).fill(7)], { type: 'video/mp4' });
    const c = new OffscreenCanvas(1280, 720);
    const g = c.getContext('2d');
    g.fillStyle = '#4f46e5';
    g.fillRect(0, 0, 1280, 720);
    const thumb = await c.convertToBlob({ type: 'image/jpeg' });
    await put({ id: 'file_v', blob: video, name: 'jeju_vlog.mp4', type: 'video/mp4', size: video.size, createdAt: Date.now() });
    await put({ id: 'file_t', blob: thumb, name: 'thumb.jpg', type: 'image/jpeg', size: thumb.size, createdAt: Date.now() });
    const pkg = {
      id: 'pkg_e2e', name: 'E2E', createdAt: Date.now(), updatedAt: Date.now(),
      video: { id: 'file_v', name: 'jeju_vlog.mp4', type: 'video/mp4', size: video.size, width: 1920, height: 1080, duration: 300 },
      covers: { '16:9': { id: 'file_t', name: 'thumb.jpg', type: 'image/jpeg', size: thumb.size, width: 1280, height: 720 } },
      title: '제주도 3박 4일 여행 브이로그',
      description: '이번 영상에서는 제주도 동쪽 해안을 따라 여행했습니다. 성산일출봉에서 해돋이를 보고, 우도에서 땅콩 아이스크림을 먹었어요!\n\n촬영 장비: Sony A7C',
      hashtags: ['제주', '여행', 'vlog'], tags: ['제주도', '제주 여행'],
      aiGenerated: true, madeForKids: false, youtubeFormat: 'auto', aiDisclosureText: true,
      schedule: { enabled: false, datetime: '' },
      targets: { youtube: true, x: true, instagram: false, tiktok: false, threads: false },
      overrides: {},
    };
    await chrome.storage.local.set({ packages: [pkg], activePackageId: pkg.id, jobs: {} });
    return pkg.id;
  });

  const login = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'CHECK_LOGIN', platforms: ['x', 'youtube'] }));
  check(login.x === 'logged-in' && login.youtube === 'logged-out', `login detection via cookies ${JSON.stringify(login)}`);

  await panel.reload();
  await panel.waitForSelector('.tabs');

  // ── folder import: meta.json + loose txt + images classified by measured ratio ──
  const folder = resolve(outDir, 'pkg-folder');
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/meta.json`, JSON.stringify({ title: '폴더에서 불러온 제목', hashtags: '#a #b', aiGenerated: true }));
  writeFileSync(`${folder}/description.txt`, '폴더 설명글입니다.');
  writeFileSync(`${folder}/clip.mp4`, Buffer.alloc(1024, 1));
  const grad = (u, v) => [u * 255, v * 255, 180, 1];
  writeFileSync(`${folder}/a.png`, png(160, grad, 90)); // 16:9
  writeFileSync(`${folder}/b.png`, png(90, grad, 160)); // 9:16
  writeFileSync(`${folder}/c.png`, png(80, grad, 100)); // 4:5
  await panel.click('text=📦 패키지');
  await panel.click('button[title="새 패키지"]');
  await panel.setInputFiles('[data-testid="folder-input"]', folder);
  await panel.waitForSelector('.toast');
  await panel.waitForTimeout(800);
  const imported = await panel.evaluate(async () => {
    const { packages, activePackageId } = await chrome.storage.local.get(['packages', 'activePackageId']);
    const p = packages.find((x) => x.id === activePackageId);
    return { title: p.title, desc: p.description, tags: p.hashtags, ai: p.aiGenerated, video: p.video?.name, covers: Object.fromEntries(Object.entries(p.covers).map(([k, v]) => [k, v.name])) };
  });
  check(
    imported.title === '폴더에서 불러온 제목' && imported.desc === '폴더 설명글입니다.' && imported.tags.join() === 'a,b' && imported.ai && imported.video === 'clip.mp4',
    `folder import metadata ${JSON.stringify(imported)}`,
  );
  check(imported.covers['16:9'] === 'a.png' && imported.covers['9:16'] === 'b.png' && imported.covers['4:5'] === 'c.png', 'folder import classifies covers by ratio');

  // ── auto-crop: one image → all four ratios ──
  await panel.setInputFiles('[data-testid="crop-image-input"]', `${folder}/a.png`);
  await panel.waitForSelector('.modal');
  await panel.screenshot({ path: `${outDir}/panel-cropper.png` });
  await panel.click('text=모든 비율에 적용');
  await panel.waitForSelector('.modal', { state: 'detached' });
  await panel.waitForTimeout(600);
  const cropped = await panel.evaluate(async () => {
    const { packages, activePackageId } = await chrome.storage.local.get(['packages', 'activePackageId']);
    const p = packages.find((x) => x.id === activePackageId);
    return Object.fromEntries(Object.entries(p.covers).map(([k, v]) => [k, `${v.width}x${v.height}`]));
  });
  check(
    cropped['16:9'] === '1280x720' && cropped['9:16'] === '1080x1920' && cropped['4:5'] === '1080x1350' && cropped['1:1'] === '1080x1080',
    `auto-crop renders every ratio ${JSON.stringify(cropped)}`,
  );
  await panel.screenshot({ path: `${outDir}/panel-package.png` });

  // back to the seeded package for the fill run
  await panel.selectOption('.section select', pkgId);
  await panel.click('.tabs button:nth-child(2)');
  await panel.click('.plat:first-child .link');
  await panel.screenshot({ path: `${outDir}/panel-platforms.png` });

  // Playwright can only intercept requests of pages it is attached to, so pre-open the platform
  // tabs; the extension reuses them (settings.reuseTabs, default on) and navigates them itself.
  for (const url of ['https://x.com/home', 'https://studio.youtube.com/']) await (await ctx.newPage()).goto(url);
  await panel.bringToFront();

  await panel.evaluate((id) => chrome.runtime.sendMessage({ type: 'START', packageId: id, platforms: ['youtube', 'x'] }), pkgId);

  const t0 = Date.now();
  let jobs;
  while (Date.now() - t0 < 60_000) {
    jobs = await panel.evaluate(async () => (await chrome.storage.local.get('jobs')).jobs);
    const st = ['youtube', 'x'].map((p) => jobs?.[p]?.status);
    if (st.every((s) => s === 'waiting' || s === 'failed' || s === 'cancelled')) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  for (const p of ['youtube', 'x']) {
    const j = jobs?.[p];
    const summary = Object.values(j?.steps ?? {}).map((s) => `${s.id}:${s.status}${s.error ? `(${s.error})` : ''}`).join(' ');
    check(j?.status === 'waiting', `${p} job finished → ${j?.status} | ${summary}`);
    const via = j?.log.find((l) => /^file via bridge|chunked/.test(l.message))?.message;
    check(!!via, `${p}: file transport → ${via}`);
  }

  await panel.click('.tabs button:nth-child(3)');
  await panel.waitForSelector('.job');
  await panel.screenshot({ path: `${outDir}/panel-dashboard.png`, fullPage: true });

  const pages = ctx.pages();
  const xPage = pages.find((p) => p.url().startsWith('https://x.com'));
  const ytPage = pages.find((p) => p.url().startsWith('https://www.youtube.com'));

  const xs = await xPage.evaluate(() => ({
    text: document.querySelector('[data-testid="tweetTextarea_0"]').innerText,
    att: document.querySelector('[data-testid="attachments"]')?.textContent,
    published: !!window.__published,
    highlighted: document.querySelector('[data-testid="tweetButton"]').classList.contains('cp-publish-highlight'),
  }));
  check(xs.text.includes('#제주') && xs.text.includes('🤖'), 'X: text with hashtags + AI disclosure filled');
  check(xs.att === `jeju_vlog.mp4 ${3 * 1024 * 1024}`, `X: video attached with exact bytes (${xs.att})`);
  check(!xs.published && xs.highlighted, 'X: Post button highlighted but NOT clicked');
  await xPage.screenshot({ path: `${outDir}/x-mock.png` });

  const ys = await ytPage.evaluate(() => ({
    title: document.querySelector('#title-textarea #textbox').innerText,
    desc: document.querySelector('#description-textarea #textbox').innerText,
    chips: [...document.querySelectorAll('ytcp-chip')].map((c) => c.textContent),
    ai: document.querySelector('[name="VIDEO_HAS_ALTERED_CONTENT_YES"]').getAttribute('aria-checked'),
    kids: document.querySelector('[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').getAttribute('aria-checked'),
    thumb: window.__thumb,
    video: window.__videoName,
    published: !!window.__published,
  }));
  check(ys.video === 'jeju_vlog.mp4', 'YouTube: video attached');
  check(ys.title === '제주도 3박 4일 여행 브이로그', `YouTube: title replaced (${ys.title})`);
  check(ys.desc.includes('촬영 장비') && ys.desc.includes('#vlog'), 'YouTube: long description filled');
  check(ys.chips.join('|') === '제주도|제주 여행', `YouTube: tags → chips (${ys.chips.join('|')})`);
  check(ys.ai === 'true', 'YouTube: altered/synthetic content = Yes');
  check(ys.kids === 'true', 'YouTube: made-for-kids answered');
  check(!!ys.thumb?.startsWith('thumb.jpg'), `YouTube: thumbnail attached (${ys.thumb})`);
  check(!ys.published, 'YouTube: Next/Publish NOT clicked');
  await ytPage.screenshot({ path: `${outDir}/youtube-mock.png` });
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  await ctx.close();
}
console.log(failed ? '\nE2E FAILED' : '\nE2E PASSED');
process.exit(failed ? 1 : 0);
