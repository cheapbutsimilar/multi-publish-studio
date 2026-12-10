// ───────────────────────────────────────────────────────────────
// Background service worker
//  - opens / reuses platform tabs
//  - injects & drives the content script
//  - tracks per-platform job progress (persisted in chrome.storage)
//  - login detection via cookies
//  - serves file chunks to content scripts (fallback transport)
// ───────────────────────────────────────────────────────────────
import { PLATFORMS } from '../shared/platforms';
import { buildPlatformText, pickCover } from '../shared/textTransform';
import { getFile } from '../shared/fileStore';
import { getPackage, loadJobs, loadSettings, saveJobs, type JobMap } from '../shared/storage';
import type {
  Ack,
  ContentEvent,
  ContentRequest,
  FileChunkResponse,
  FileMetaResponse,
  LoginResult,
  PanelRequest,
  PingResponse,
} from '../shared/messages';
import {
  STEP_ORDER,
  type ContentPackage,
  type FillPayload,
  type LogEntry,
  type LoginState,
  type PlatformId,
  type PlatformJob,
  type Settings,
  type StepId,
  type StepState,
} from '../shared/types';

// ─── Side panel opens on toolbar click ─────────────────────────
const enablePanel = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
chrome.runtime.onInstalled.addListener(enablePanel);
chrome.runtime.onStartup?.addListener(enablePanel);
enablePanel();

// ─── Job state (serialized writes) ─────────────────────────────
let jobs: JobMap | undefined;
let chain: Promise<unknown> = Promise.resolve();

function mutate<T>(fn: (j: JobMap) => T): Promise<T> {
  const run = chain.then(async () => {
    jobs ??= await loadJobs();
    const r = fn(jobs);
    await saveJobs(jobs);
    return r;
  });
  chain = run.catch(() => {});
  return run;
}

async function readJobs(): Promise<JobMap> {
  await chain;
  jobs ??= await loadJobs();
  return jobs;
}

function log(job: PlatformJob, level: LogEntry['level'], message: string, step?: StepId, detail?: string) {
  job.log.push({ at: Date.now(), level, message, step, detail });
  if (job.log.length > 200) job.log.splice(0, job.log.length - 200);
}

function initSteps(pkg: ContentPackage, platform: PlatformId, payload: FillPayload): Record<StepId, StepState> {
  const info = PLATFORMS[platform];
  const steps = Object.fromEntries(STEP_ORDER.map((id) => [id, { id, status: 'pending' } as StepState])) as Record<
    StepId,
    StepState
  >;
  const mark = (id: StepId, status: StepState['status'], note?: string) => (steps[id] = { id, status, note });

  for (const id of STEP_ORDER) {
    const sup = info.supports[id];
    if (sup === 'na') mark(id, 'skipped', 'na');
  }
  if (!pkg.video) mark('video', 'skipped', 'noVideo');
  if (!payload.cover && steps.cover.status !== 'skipped') {
    mark('cover', 'skipped', platform === 'youtube' && payload.isShort ? 'shortsNoThumb' : 'noCover');
  } else if (info.supports.cover === 'manual') {
    mark('cover', 'manual', 'manualCover');
  }
  if (!pkg.aiGenerated) mark('ai', 'skipped', 'notAi');
  else if (info.supports.ai === 'manual') mark('ai', 'manual', pkg.aiDisclosureText ? 'aiInText' : 'manualAi');
  if (!pkg.schedule.enabled) mark('schedule', 'skipped', 'noSchedule');
  else mark('schedule', 'manual', `schedule:${pkg.schedule.datetime}`);
  if (platform !== 'youtube' && payload.hashtags.length === 0) mark('tags', 'skipped', 'noHashtags');
  if (platform === 'youtube' && payload.tags.length === 0) mark('tags', 'skipped', 'noTags');
  return steps;
}

function buildPayload(pkg: ContentPackage, platform: PlatformId, settings: Settings): FillPayload {
  const built = buildPlatformText(pkg, platform, { lang: settings.language });
  const cover = pickCover(pkg, platform);
  return {
    platform,
    packageId: pkg.id,
    title: built.title,
    text: built.text,
    hashtags: built.hashtags,
    tags: built.tags,
    video: pkg.video,
    cover: cover?.file,
    aiGenerated: pkg.aiGenerated,
    madeForKids: pkg.madeForKids,
    isShort: built.isShort,
    schedule: pkg.schedule.enabled ? pkg.schedule : undefined,
    selectorOverrides: settings.selectorOverrides,
    stepDelayMs: settings.stepDelayMs,
    lang: settings.language,
    highlightPublish: settings.highlightPublish,
  };
}

// ─── Tabs ──────────────────────────────────────────────────────
let sharedWindowId: number | undefined;

async function findPlatformTab(platform: PlatformId): Promise<chrome.tabs.Tab | undefined> {
  const info = PLATFORMS[platform];
  const tabs = await chrome.tabs.query({});
  return (
    tabs.find((t) => info.uploadUrlPrefixes.some((p) => t.url?.startsWith(p)) && !t.discarded) ??
    tabs.find((t) => {
      try {
        return t.url ? info.hosts.includes(new URL(t.url).hostname) : false;
      } catch {
        return false;
      }
    })
  );
}

async function openTab(platform: PlatformId, settings: Settings, existingTabId?: number): Promise<chrome.tabs.Tab> {
  const url = PLATFORMS[platform].uploadUrl;
  if (existingTabId !== undefined) {
    try {
      const t = await chrome.tabs.update(existingTabId, { url });
      if (t) return t;
    } catch {
      /* tab closed — fall through */
    }
  }
  if (settings.reuseTabs) {
    const t = await findPlatformTab(platform);
    if (t?.id !== undefined) {
      const u = await chrome.tabs.update(t.id, { url });
      if (u) return u;
    }
  }
  if (settings.newWindow) {
    if (sharedWindowId !== undefined) {
      try {
        await chrome.windows.get(sharedWindowId);
        return chrome.tabs.create({ windowId: sharedWindowId, url, active: false });
      } catch {
        sharedWindowId = undefined;
      }
    }
    const w = await chrome.windows.create({ url, focused: false });
    sharedWindowId = w?.id;
    return w!.tabs![0];
  }
  return chrome.tabs.create({ url, active: false });
}

function waitForTabComplete(tabId: number, timeoutMs = 45_000): Promise<chrome.tabs.Tab> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpd);
      chrome.tabs.onRemoved.removeListener(onRem);
      fn();
    };
    const onUpd = (id: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (id === tabId && info.status === 'complete') finish(() => resolve(tab));
    };
    const onRem = (id: number) => {
      if (id === tabId) finish(() => reject(new Error('tab closed')));
    };
    const timer = setTimeout(() => finish(() => reject(new Error('page load timeout'))), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpd);
    chrome.tabs.onRemoved.addListener(onRem);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete' && !t.pendingUrl) finish(() => resolve(t));
    }, () => finish(() => reject(new Error('tab closed'))));
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sendToTab<T>(tabId: number, msg: ContentRequest): Promise<T> {
  return chrome.tabs.sendMessage(tabId, msg) as Promise<T>;
}

async function ensureContentScript(tabId: number): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await sendToTab<PingResponse>(tabId, { type: 'CP_PING' });
      if (r?.ok) return;
    } catch {
      /* not injected yet */
    }
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    } catch (e) {
      if (attempt === 2) throw e;
    }
    await sleep(400);
  }
  const r = await sendToTab<PingResponse>(tabId, { type: 'CP_PING' });
  if (!r?.ok) throw new Error('content script not reachable');
}

// ─── Run / retry ───────────────────────────────────────────────
const doneWaiters = new Map<PlatformId, (ok: boolean) => void>();

function waitDone(platform: PlatformId, timeoutMs = 10 * 60_000): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      doneWaiters.delete(platform);
      resolve(false);
    }, timeoutMs);
    doneWaiters.set(platform, (ok) => {
      clearTimeout(t);
      doneWaiters.delete(platform);
      resolve(ok);
    });
  });
}

const runnable = (steps: Record<StepId, StepState>): StepId[] =>
  STEP_ORDER.filter((s) => s !== 'open' && s !== 'ready' && steps[s]?.status === 'pending');

async function runPlatform(pkg: ContentPackage, platform: PlatformId, settings: Settings, retrySteps?: StepId[]) {
  const payload: FillPayload = buildPayload(pkg, platform, settings);
  const prev = (await readJobs())[platform];

  // A step retry keeps the current page when the tab is still alive; otherwise it is a full run.
  let tabId = prev?.tabId;
  if (tabId !== undefined) {
    try {
      await chrome.tabs.get(tabId);
    } catch {
      tabId = undefined;
    }
  }
  const partial = !!retrySteps && tabId !== undefined && prev?.packageId === pkg.id;

  await mutate((j) => {
    const now = Date.now();
    const job: PlatformJob = partial
      ? { ...prev!, status: 'opening', updatedAt: now }
      : { platform, packageId: pkg.id, tabId, status: 'opening', steps: initSteps(pkg, platform, payload), startedAt: now, updatedAt: now, log: prev?.packageId === pkg.id ? prev.log : [] };
    if (partial) for (const s of retrySteps!) job.steps[s] = { id: s, status: 'pending' };
    job.steps.open = { id: 'open', status: 'running', at: now };
    job.steps.ready = { id: 'ready', status: 'pending' };
    log(job, 'info', partial ? `retry: ${retrySteps!.join(', ')}` : 'start');
    payload.onlySteps = runnable(job.steps);
    j[platform] = job;
  });

  try {
    if (!partial) {
      const tab = await openTab(platform, settings, prev?.tabId);
      tabId = tab.id!;
      await mutate((j) => {
        j[platform]!.tabId = tabId;
        j[platform]!.windowId = tab.windowId;
      });
      await sleep(300);
      await waitForTabComplete(tabId);
    }
    await ensureContentScript(tabId!);
    const tab = await chrome.tabs.get(tabId!);
    await mutate((j) => {
      const job = j[platform]!;
      job.steps.open = { id: 'open', status: 'done', at: Date.now() };
      job.status = 'filling';
      job.url = tab.url;
      job.updatedAt = Date.now();
    });
    const waiter = waitDone(platform);
    const ack = await sendToTab<Ack>(tabId!, { type: 'CP_FILL', payload });
    if (!ack?.ok) throw new Error(ack?.error ?? 'content script rejected job');
    if (settings.sequential) await waiter;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await mutate((j) => {
      const job = j[platform]!;
      job.steps.open = { ...job.steps.open, status: 'failed', error: msg, at: Date.now() };
      job.status = 'failed';
      log(job, 'error', msg, 'open');
    });
    doneWaiters.get(platform)?.(false);
  }
}

async function start(packageId: string, platforms: PlatformId[]) {
  const pkg = await getPackage(packageId);
  if (!pkg) throw new Error('package not found');
  const settings = await loadSettings();
  if (settings.sequential) {
    for (const p of platforms) await runPlatform(pkg, p, settings);
  } else {
    await Promise.all(platforms.map((p, i) => sleep(i * 250).then(() => runPlatform(pkg, p, settings))));
  }
}

async function retry(platform: PlatformId, mode: 'failed' | 'all') {
  const job = (await readJobs())[platform];
  if (!job) throw new Error('no job');
  const pkg = await getPackage(job.packageId);
  if (!pkg) throw new Error('package not found');
  const settings = await loadSettings();
  if (mode === 'all') return runPlatform(pkg, platform, settings);
  const failed = STEP_ORDER.filter(
    (s) => s !== 'open' && s !== 'ready' && (job.steps[s]?.status === 'failed' || job.steps[s]?.status === 'pending'),
  );
  if (job.steps.open.status === 'failed' || failed.length === 0) return runPlatform(pkg, platform, settings);
  return runPlatform(pkg, platform, settings, failed);
}

// ─── Login detection ───────────────────────────────────────────
async function checkLogin(platforms: PlatformId[]): Promise<LoginResult> {
  const out: LoginResult = {};
  await Promise.all(
    platforms.map(async (p) => {
      let state: LoginState = 'logged-out';
      try {
        for (const { url, names } of PLATFORMS[p].loginCookies) {
          for (const name of names) {
            const c = await chrome.cookies.get({ url, name });
            if (c?.value) state = 'logged-in';
          }
        }
      } catch {
        state = 'unknown';
      }
      out[p] = state;
    }),
  );
  return out;
}

// ─── File transport (fallback for when the bridge iframe is blocked) ──
const fileCache = new Map<string, { file: File; at: number }>();

async function cachedFile(id: string): Promise<File | undefined> {
  const hit = fileCache.get(id);
  if (hit) {
    hit.at = Date.now();
    return hit.file;
  }
  const f = await getFile(id);
  if (f) {
    fileCache.set(id, { file: f, at: Date.now() });
    // keep cache small
    if (fileCache.size > 4) {
      const oldest = [...fileCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      fileCache.delete(oldest[0]);
    }
  }
  return f;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

// ─── Message routing ───────────────────────────────────────────
async function handleContentEvent(msg: ContentEvent, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (msg.type) {
    case 'CP_STEP':
      await mutate((j) => {
        const job = j[msg.platform];
        if (!job || (sender.tab?.id !== undefined && job.tabId !== undefined && job.tabId !== sender.tab.id)) return;
        job.steps[msg.step.id] = { ...msg.step, at: Date.now() };
        job.updatedAt = Date.now();
        if (msg.step.status === 'failed') log(job, 'error', msg.step.error ?? 'failed', msg.step.id, msg.step.tried?.join('\n'));
      });
      return { ok: true };
    case 'CP_LOG':
      await mutate((j) => {
        const job = j[msg.platform];
        if (job) log(job, msg.entry.level, msg.entry.message, msg.entry.step, msg.entry.detail);
      });
      return { ok: true };
    case 'CP_DONE':
      await mutate((j) => {
        const job = j[msg.platform];
        if (!job) return;
        const anyFailed = STEP_ORDER.some((s) => job.steps[s]?.status === 'failed');
        job.status = anyFailed ? 'failed' : 'waiting';
        job.steps.ready = { id: 'ready', status: anyFailed ? 'failed' : 'done', at: Date.now() };
        job.url = sender.tab?.url ?? job.url;
        log(job, anyFailed ? 'warn' : 'info', anyFailed ? 'finished with errors' : 'ready — waiting for manual publish');
      });
      doneWaiters.get(msg.platform)?.(msg.ok);
      return { ok: true };
    case 'CP_BRIDGE_TOKEN': {
      // one-time token that lets bridge.html hand exactly this file to the requesting tab
      const token = crypto.randomUUID();
      const key = `bridge:${token}`;
      await chrome.storage.session.set({ [key]: { fileId: msg.id, exp: Date.now() + 120_000 } });
      return { ok: true, token };
    }
    case 'CP_FILE_META': {
      const f = await cachedFile(msg.id);
      const r: FileMetaResponse = f ? { ok: true, name: f.name, type: f.type, size: f.size } : { ok: false, error: 'file not found' };
      return r;
    }
    case 'CP_FILE_CHUNK': {
      const f = await cachedFile(msg.id);
      if (!f) return { ok: false, error: 'file not found' } satisfies FileChunkResponse;
      const buf = await f.slice(msg.offset, msg.offset + msg.length).arrayBuffer();
      return { ok: true, data: toBase64(buf) } satisfies FileChunkResponse;
    }
  }
}

async function handlePanel(msg: PanelRequest): Promise<unknown> {
  switch (msg.type) {
    case 'CHECK_LOGIN':
      return checkLogin(msg.platforms);
    case 'START':
      // don't block the panel; progress flows through storage
      start(msg.packageId, msg.platforms).catch((e) => console.error('[publisher] start failed', e));
      return { ok: true };
    case 'RETRY':
      retry(msg.platform, msg.mode).catch((e) => console.error('[publisher] retry failed', e));
      return { ok: true };
    case 'FOCUS': {
      const job = (await readJobs())[msg.platform];
      if (job?.tabId === undefined) return { ok: false, error: 'no tab' };
      try {
        const t = await chrome.tabs.update(job.tabId, { active: true });
        if (t?.windowId !== undefined) await chrome.windows.update(t.windowId, { focused: true });
        return { ok: true };
      } catch {
        return { ok: false, error: 'tab closed' };
      }
    }
    case 'OPEN_LOGIN': {
      const t = await findPlatformTab(msg.platform);
      if (t?.id !== undefined) {
        await chrome.tabs.update(t.id, { active: true });
        if (t.windowId !== undefined) await chrome.windows.update(t.windowId, { focused: true });
      } else {
        await chrome.tabs.create({ url: PLATFORMS[msg.platform].uploadUrl, active: true });
      }
      return { ok: true };
    }
    case 'CANCEL': {
      const all = await readJobs();
      const targets = msg.platform ? [msg.platform] : (Object.keys(all) as PlatformId[]);
      for (const p of targets) {
        const job = all[p];
        if (job?.tabId !== undefined) sendToTab(job.tabId, { type: 'CP_CANCEL' }).catch(() => {});
        doneWaiters.get(p)?.(false);
      }
      await mutate((j) => {
        for (const p of targets) {
          const job = j[p];
          if (job && (job.status === 'filling' || job.status === 'opening')) {
            job.status = 'cancelled';
            log(job, 'warn', 'cancelled by user');
          }
        }
      });
      return { ok: true };
    }
    case 'CLEAR_JOBS':
      await mutate((j) => {
        for (const k of Object.keys(j)) delete j[k as PlatformId];
      });
      return { ok: true };
  }
}

chrome.runtime.onMessage.addListener((msg: PanelRequest | ContentEvent, sender, sendResponse) => {
  const isContent = typeof msg?.type === 'string' && msg.type.startsWith('CP_');
  const p = isContent ? handleContentEvent(msg as ContentEvent, sender) : handlePanel(msg as PanelRequest);
  p.then(sendResponse, (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  return true; // async response
});

// Mark jobs whose tab got closed.
chrome.tabs.onRemoved.addListener((tabId) => {
  readJobs().then((all) => {
    const hit = (Object.values(all) as PlatformJob[]).filter((j) => j?.tabId === tabId);
    if (!hit.length) return;
    mutate((j) => {
      for (const job of hit) {
        const cur = j[job.platform];
        if (!cur) continue;
        cur.tabId = undefined;
        if (cur.status === 'filling' || cur.status === 'opening') cur.status = 'cancelled';
        log(cur, 'warn', 'tab closed');
      }
    });
  });
});
