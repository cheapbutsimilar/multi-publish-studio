import type { FillPayload, LoginState, PlatformId, StepId, StoredFileRef } from '../shared/types';

export interface StepOutcome {
  status: 'done' | 'manual' | 'skipped';
  note?: string;
}

export interface AdapterContext {
  payload: FillPayload;
  /** Selector list for a key, with user overrides ("platform.key") taking priority. */
  sel(key: string, defaults: string[]): string[];
  file(ref: StoredFileRef): Promise<File>;
  log(message: string, level?: 'info' | 'warn' | 'error'): void;
  /** Human-ish pause between actions (settings.stepDelayMs × factor). */
  delay(factor?: number): Promise<void>;
  /** Shared scratch space between steps. */
  state: Record<string, unknown>;
}

export type StepFn = (ctx: AdapterContext) => Promise<void | StepOutcome>;

export interface Adapter {
  platform: PlatformId;
  /** Custom step order (defaults to STEP_ORDER). */
  order?: StepId[];
  /** If one of these fails, the remaining steps are marked as blocked. */
  critical?: StepId[];
  steps: Partial<Record<StepId, StepFn>>;
  /** Runs before the first step (e.g. open the composer). */
  prepare?: (ctx: AdapterContext) => Promise<void>;
  /** Runs after all steps; failures are logged as warnings only. */
  finalize?: (ctx: AdapterContext) => Promise<void>;
  /** The final publish control — highlighted, NEVER clicked. */
  publishSelectors: string[];
  publishTexts: (string | RegExp)[];
  detectLogin?: () => LoginState;
}
