// ───────────────────────────────────────────────────────────────
// Shared domain types for Content Publisher
// ───────────────────────────────────────────────────────────────

export type PlatformId = 'youtube' | 'x' | 'instagram' | 'tiktok' | 'threads';

export const PLATFORM_IDS: PlatformId[] = ['youtube', 'x', 'instagram', 'tiktok', 'threads'];

/** Aspect-ratio slots for covers / thumbnails. */
export type AspectSlot = '16:9' | '9:16' | '4:5' | '1:1';

export const ASPECT_SLOTS: AspectSlot[] = ['16:9', '9:16', '4:5', '1:1'];

/** Reference to a binary file stored in the extension's IndexedDB. */
export interface StoredFileRef {
  id: string;
  name: string;
  type: string;
  size: number;
  /** Pixel size for images / videos when known. */
  width?: number;
  height?: number;
  /** Video duration in seconds when known. */
  duration?: number;
}

export type TextMode = 'auto' | 'original' | 'custom';

/** Per-platform overrides inside a package. */
export interface PlatformOverride {
  /** How the caption/description is derived. */
  mode: TextMode;
  /** Used when mode === 'custom'. */
  customText?: string;
  /** Optional custom title (YouTube). */
  customTitle?: string;
  /** Which cover slot to use; undefined = platform default. */
  coverSlot?: AspectSlot;
}

export interface ScheduleOption {
  enabled: boolean;
  /** Local datetime string "YYYY-MM-DDTHH:mm". */
  datetime: string;
}

export interface ContentPackage {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;

  video?: StoredFileRef;
  covers: Partial<Record<AspectSlot, StoredFileRef>>;

  title: string;
  description: string;
  hashtags: string[];
  /** Comma separated YouTube-style tags (no #). */
  tags: string[];

  aiGenerated: boolean;
  /** YouTube: made for kids? (required question) */
  madeForKids: boolean;
  /** YouTube: force #Shorts handling. 'auto' decides by aspect ratio / duration. */
  youtubeFormat: 'auto' | 'shorts' | 'long';
  /** Append an "AI generated" disclosure line when a platform has no native toggle. */
  aiDisclosureText: boolean;

  schedule: ScheduleOption;

  targets: Record<PlatformId, boolean>;
  overrides: Partial<Record<PlatformId, PlatformOverride>>;
}

/** Portable JSON form (files are referenced by name only). */
export interface PackageExport {
  $schema: 'content-publisher/package@1';
  name: string;
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
  aiGenerated: boolean;
  madeForKids: boolean;
  youtubeFormat: ContentPackage['youtubeFormat'];
  aiDisclosureText: boolean;
  schedule: ScheduleOption;
  targets: Record<PlatformId, boolean>;
  overrides: ContentPackage['overrides'];
  files?: {
    video?: string;
    covers?: Partial<Record<AspectSlot, string>>;
  };
}

// ─── Job / progress model ──────────────────────────────────────

export type StepId = 'open' | 'video' | 'title' | 'body' | 'tags' | 'cover' | 'ai' | 'schedule' | 'ready';

export const STEP_ORDER: StepId[] = ['open', 'video', 'title', 'body', 'tags', 'cover', 'ai', 'schedule', 'ready'];

export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'manual';

export interface StepState {
  id: StepId;
  status: StepStatus;
  /** Short human readable note (e.g. "플랫폼 미지원"). */
  note?: string;
  error?: string;
  /** Selectors that were attempted (for the debug log). */
  tried?: string[];
  at?: number;
}

export type JobStatus = 'idle' | 'opening' | 'filling' | 'waiting' | 'failed' | 'cancelled';

export interface PlatformJob {
  platform: PlatformId;
  packageId: string;
  tabId?: number;
  windowId?: number;
  status: JobStatus;
  steps: Record<StepId, StepState>;
  startedAt: number;
  updatedAt: number;
  url?: string;
  log: LogEntry[];
}

export interface LogEntry {
  at: number;
  level: 'info' | 'warn' | 'error';
  step?: StepId;
  message: string;
  detail?: string;
}

/** Payload sent to the content script — everything it needs to fill the form. */
export interface FillPayload {
  platform: PlatformId;
  packageId: string;
  title: string;
  text: string;
  hashtags: string[];
  tags: string[];
  video?: StoredFileRef;
  cover?: StoredFileRef;
  aiGenerated: boolean;
  madeForKids: boolean;
  isShort: boolean;
  schedule?: ScheduleOption;
  /** Only run these steps (retry). */
  onlySteps?: StepId[];
  selectorOverrides?: Record<string, string[]>;
  stepDelayMs: number;
  lang: 'ko' | 'en';
  highlightPublish: boolean;
}

export type LoginState = 'logged-in' | 'logged-out' | 'unknown';

export interface Settings {
  language: 'ko' | 'en';
  /** Reuse an already-open tab of the platform instead of opening a new one. */
  reuseTabs: boolean;
  /** Open platform tabs in a new window. */
  newWindow: boolean;
  /** Delay between steps to look less robotic & let SPAs settle. */
  stepDelayMs: number;
  /** Highlight the final publish button once ready. */
  highlightPublish: boolean;
  /** User supplied selector overrides: key "platform.step" → selectors. */
  selectorOverrides: Record<string, string[]>;
  /** Fill platforms one after another instead of in parallel. */
  sequential: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'ko',
  reuseTabs: true,
  newWindow: false,
  stepDelayMs: 600,
  highlightPublish: true,
  selectorOverrides: {},
  sequential: false,
};
