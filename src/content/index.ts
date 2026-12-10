// ───────────────────────────────────────────────────────────────
// Content script entry: one bundle for every supported platform.
// Receives a FillPayload, runs the platform adapter step by step,
// reports progress, then highlights (never clicks) the publish button.
// ───────────────────────────────────────────────────────────────
import { platformForUrl } from '../shared/platforms';
import { STEP_ORDER, type FillPayload, type PlatformId, type StepId, type StepState } from '../shared/types';
import type { ContentEvent, ContentRequest, PingResponse } from '../shared/messages';
import type { Adapter, AdapterContext } from './adapter';
import { CancelledError, StepError, setCancelled, sleep } from './dom';
import { fetchStoredFile } from './fileFetcher';
import { highlightPublish, showBanner } from './overlay';
import { youtube } from './adapters/youtube';
import { x } from './adapters/x';
import { instagram } from './adapters/instagram';
import { tiktok } from './adapters/tiktok';
import { threads } from './adapters/threads';

declare global {
  interface Window {
    __contentPublisherLoaded?: boolean;
  }
}

const ADAPTERS: Record<PlatformId, Adapter> = { youtube, x, instagram, tiktok, threads };
const VERSION = '1.0.0';

const T = {
  ko: {
    running: 'Content Publisher · 자동 입력 중',
    step: (s: string) => `진행 단계: ${s}`,
    done: '자동 입력 완료 ✓',
    doneMsg: '내용을 검토한 뒤, 강조 표시된 [게시] 버튼을 직접 눌러 주세요.',
    partial: '일부 단계 실패',
    partialMsg: '사이드 패널에서 문제 로그를 확인하거나 [재시도]를 눌러 주세요.',
    cancelled: '자동 입력이 취소되었습니다.',
  },
  en: {
    running: 'Content Publisher · filling in',
    step: (s: string) => `Step: ${s}`,
    done: 'Auto-fill complete ✓',
    doneMsg: 'Review everything, then press the highlighted Publish button yourself.',
    partial: 'Some steps failed',
    partialMsg: 'Check the problem log in the side panel or hit Retry.',
    cancelled: 'Auto-fill cancelled.',
  },
};

if (!window.__contentPublisherLoaded) {
  window.__contentPublisherLoaded = true;

  let busy = false;

  const send = (msg: ContentEvent): Promise<void> => chrome.runtime.sendMessage(msg).then(() => undefined, () => undefined);

  async function run(payload: FillPayload) {
    const adapter = ADAPTERS[payload.platform];
    const t = T[payload.lang] ?? T.ko;
    const platform = payload.platform;
    busy = true;
    setCancelled(false);

    const report = (step: StepState) => send({ type: 'CP_STEP', platform, step });
    const ctx: AdapterContext = {
      payload,
      state: {},
      sel: (key, defaults) => [...(payload.selectorOverrides?.[`${platform}.${key}`] ?? []), ...defaults],
      file: (ref) => fetchStoredFile(ref, (m) => ctx.log(m)),
      log: (message, level = 'info') => send({ type: 'CP_LOG', platform, entry: { at: Date.now(), level, message } }),
      delay: (factor = 1): Promise<void> => sleep(Math.max(0, payload.stepDelayMs * factor) + Math.random() * 150),
    };

    const order = (adapter.order ?? STEP_ORDER).filter((s) => s !== 'open' && s !== 'ready');
    const wanted = new Set<StepId>(payload.onlySteps ?? order);
    let failed = false;
    let blockedBy: StepId | undefined;

    try {
      showBanner('run', t.running, '');
      if (adapter.prepare) await adapter.prepare(ctx);
      for (const id of order) {
        if (!wanted.has(id)) continue;
        if (blockedBy) {
          report({ id, status: 'failed', error: `blocked: ${blockedBy} failed` });
          continue;
        }
        const fn = adapter.steps[id];
        if (!fn) {
          report({ id, status: 'skipped', note: 'na' });
          continue;
        }
        showBanner('run', t.running, t.step(id));
        report({ id, status: 'running' });
        try {
          const out = await fn(ctx);
          report({ id, status: out?.status ?? 'done', note: out?.note });
        } catch (e) {
          if (e instanceof CancelledError) throw e;
          failed = true;
          const err = e instanceof Error ? e.message : String(e);
          report({ id, status: 'failed', error: err, tried: e instanceof StepError ? e.tried : undefined });
          if (adapter.critical?.includes(id)) blockedBy = id;
        }
        await ctx.delay();
      }
      if (adapter.finalize) {
        try {
          await adapter.finalize(ctx);
        } catch (e) {
          ctx.log(`finalize: ${e instanceof Error ? e.message : e}`, 'warn');
        }
      }
      if (payload.highlightPublish) {
        // the button may render late — try a few times
        for (let i = 0; i < 8 && !highlightPublish(adapter.publishSelectors, adapter.publishTexts); i++) await sleep(500);
      }
      showBanner(failed ? 'err' : 'ok', failed ? t.partial : t.done, failed ? t.partialMsg : t.doneMsg);
      await send({ type: 'CP_DONE', platform, ok: !failed });
    } catch (e) {
      if (e instanceof CancelledError) {
        showBanner('err', t.cancelled, '');
      } else {
        ctx.log(`fatal: ${e instanceof Error ? e.message : e}`, 'error');
      }
      await send({ type: 'CP_DONE', platform, ok: false });
    } finally {
      busy = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg: ContentRequest, _sender, sendResponse) => {
    switch (msg.type) {
      case 'CP_PING': {
        const r: PingResponse = { ok: true, platform: platformForUrl(location.href), busy, version: VERSION };
        sendResponse(r);
        return false;
      }
      case 'CP_FILL':
        if (busy) {
          sendResponse({ ok: false, error: 'already running in this tab' });
          return false;
        }
        run(msg.payload);
        sendResponse({ ok: true });
        return false;
      case 'CP_CANCEL':
        setCancelled(true);
        sendResponse({ ok: true });
        return false;
      case 'CP_DOM_LOGIN': {
        const p = platformForUrl(location.href);
        sendResponse({ ok: true, state: p ? (ADAPTERS[p].detectLogin?.() ?? 'unknown') : 'unknown' });
        return false;
      }
    }
    return false;
  });
}
