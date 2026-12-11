import type { FillPayload, LogEntry, LoginState, PlatformId, StepId, StepState } from './types';

// Side panel → background
export type PanelRequest =
  | { type: 'CHECK_LOGIN'; platforms: PlatformId[] }
  | { type: 'START'; packageId: string; platforms: PlatformId[] }
  | { type: 'RETRY'; platform: PlatformId; mode: 'failed' | 'all' }
  | { type: 'FOCUS'; platform: PlatformId }
  | { type: 'CANCEL'; platform?: PlatformId }
  | { type: 'CLEAR_JOBS' }
  | { type: 'OPEN_LOGIN'; platform: PlatformId };

// Background → content script
export type ContentRequest =
  | { type: 'CP_PING' }
  | { type: 'CP_FILL'; payload: FillPayload }
  | { type: 'CP_CANCEL' }
  | { type: 'CP_DOM_LOGIN' };

// Content script → background
export type ContentEvent =
  | { type: 'CP_STEP'; platform: PlatformId; step: StepState }
  | { type: 'CP_LOG'; platform: PlatformId; entry: LogEntry }
  | { type: 'CP_DONE'; platform: PlatformId; ok: boolean }
  | { type: 'CP_FILE_META'; id: string }
  | { type: 'CP_FILE_CHUNK'; id: string; offset: number; length: number }
  | { type: 'CP_BRIDGE_TOKEN'; id: string };

/** Message protocol between content script and the bridge.html iframe. */
export interface BridgeRequest {
  type: 'CP_BRIDGE_GET';
  token: string;
  fileId: string;
  nonce: string;
}
export interface BridgeResponse {
  type: 'CP_BRIDGE_FILE';
  nonce: string;
  file?: File;
  error?: string;
}

export interface FileMetaResponse {
  ok: boolean;
  name?: string;
  type?: string;
  size?: number;
  error?: string;
}

export interface FileChunkResponse {
  ok: boolean;
  data?: string; // base64
  error?: string;
}

export interface PingResponse {
  ok: true;
  platform: PlatformId | undefined;
  busy: boolean;
  version: string;
}

export type LoginResult = Partial<Record<PlatformId, LoginState>>;

export interface Ack {
  ok: boolean;
  error?: string;
}

export type { StepId };
