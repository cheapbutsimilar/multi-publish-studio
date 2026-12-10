// bridge.html runs in the extension origin inside a hidden iframe injected by the
// content script. It reads a blob from IndexedDB and hands it to the parent page via
// postMessage (structured clone keeps it a real File, no base64 round trip).
import { getFile } from '../shared/fileStore';
import type { BridgeRequest, BridgeResponse } from '../shared/messages';

window.addEventListener('message', async (ev: MessageEvent<BridgeRequest>) => {
  const msg = ev.data;
  if (!msg || msg.type !== 'CP_BRIDGE_GET' || ev.source !== window.parent) return;
  const reply = (r: Omit<BridgeResponse, 'type' | 'nonce'>) =>
    window.parent.postMessage({ type: 'CP_BRIDGE_FILE', nonce: msg.nonce, ...r } satisfies BridgeResponse, '*');
  try {
    const key = `bridge:${msg.token}`;
    const rec = (await chrome.storage.session.get(key))[key] as { fileId: string; exp: number } | undefined;
    await chrome.storage.session.remove(key);
    if (!rec || rec.fileId !== msg.fileId || rec.exp < Date.now()) return reply({ error: 'invalid token' });
    const file = await getFile(msg.fileId);
    if (!file) return reply({ error: 'file not found' });
    reply({ file });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : String(e) });
  }
});

window.parent.postMessage({ type: 'CP_BRIDGE_READY' }, '*');
