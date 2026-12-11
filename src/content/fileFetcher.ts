// Gets a File stored in the extension's IndexedDB into the page's isolated world.
// 1) fast path: hidden bridge.html iframe → postMessage(File)
// 2) fallback: chunked base64 transfer through the background service worker
import type { BridgeResponse, ContentEvent, FileChunkResponse, FileMetaResponse } from '../shared/messages';
import type { StoredFileRef } from '../shared/types';

const CHUNK = 8 * 1024 * 1024;
const cache = new Map<string, File>();

function send<T>(msg: ContentEvent): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

async function viaBridge(ref: StoredFileRef, timeoutMs = 90_000): Promise<File> {
  const { token } = await send<{ ok: boolean; token: string }>({ type: 'CP_BRIDGE_TOKEN', id: ref.id });
  const iframe = document.createElement('iframe');
  iframe.src = chrome.runtime.getURL('bridge.html');
  iframe.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;border:0;left:-10px;top:-10px;';
  iframe.setAttribute('aria-hidden', 'true');
  const nonce = Math.random().toString(36).slice(2);

  return new Promise<File>((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
      iframe.remove();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('bridge timeout'));
    }, timeoutMs);
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== iframe.contentWindow) return;
      const d = ev.data as BridgeResponse | { type: 'CP_BRIDGE_READY' };
      if (d?.type === 'CP_BRIDGE_READY') {
        iframe.contentWindow?.postMessage({ type: 'CP_BRIDGE_GET', token, fileId: ref.id, nonce }, '*');
      } else if (d?.type === 'CP_BRIDGE_FILE' && d.nonce === nonce) {
        cleanup();
        if (d.file instanceof Blob) resolve(d.file instanceof File ? d.file : new File([d.file], ref.name, { type: ref.type }));
        else reject(new Error(d.error ?? 'bridge failed'));
      }
    };
    window.addEventListener('message', onMsg);
    iframe.addEventListener('error', () => {
      cleanup();
      reject(new Error('bridge iframe blocked'));
    });
    (document.body ?? document.documentElement).appendChild(iframe);
  });
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function viaChunks(ref: StoredFileRef, onProgress?: (pct: number) => void): Promise<File> {
  const meta = await send<FileMetaResponse>({ type: 'CP_FILE_META', id: ref.id });
  if (!meta.ok || meta.size === undefined) throw new Error(meta.error ?? 'file meta failed');
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let off = 0; off < meta.size; off += CHUNK) {
    const r = await send<FileChunkResponse>({ type: 'CP_FILE_CHUNK', id: ref.id, offset: off, length: CHUNK });
    if (!r.ok || r.data === undefined) throw new Error(r.error ?? 'chunk failed');
    parts.push(b64ToBytes(r.data));
    onProgress?.(Math.min(100, Math.round(((off + CHUNK) / meta.size) * 100)));
  }
  return new File(parts, meta.name ?? ref.name, { type: meta.type ?? ref.type });
}

export async function fetchStoredFile(ref: StoredFileRef, log?: (m: string) => void): Promise<File> {
  const hit = cache.get(ref.id);
  if (hit) return hit;
  let file: File;
  try {
    file = await viaBridge(ref);
    log?.(`file via bridge: ${ref.name} (${(file.size / 1e6).toFixed(1)} MB)`);
  } catch (e) {
    log?.(`bridge unavailable (${e instanceof Error ? e.message : e}) → chunked transfer`);
    file = await viaChunks(ref);
  }
  cache.set(ref.id, file);
  return file;
}
