// chrome.storage wrappers for packages, settings and job state.
import { DEFAULT_SETTINGS, PLATFORM_IDS, type ContentPackage, type PlatformId, type PlatformJob, type Settings } from './types';
import { newId } from './fileStore';

const K_PACKAGES = 'packages';
const K_ACTIVE = 'activePackageId';
const K_SETTINGS = 'settings';
const K_JOBS = 'jobs';

export function emptyPackage(name = '새 작업 패키지'): ContentPackage {
  const now = Date.now();
  return {
    id: newId('pkg'),
    name,
    createdAt: now,
    updatedAt: now,
    covers: {},
    title: '',
    description: '',
    hashtags: [],
    tags: [],
    aiGenerated: false,
    madeForKids: false,
    youtubeFormat: 'auto',
    aiDisclosureText: true,
    schedule: { enabled: false, datetime: '' },
    targets: Object.fromEntries(PLATFORM_IDS.map((p) => [p, true])) as Record<PlatformId, boolean>,
    overrides: {},
  };
}

export async function loadPackages(): Promise<ContentPackage[]> {
  const r = await chrome.storage.local.get(K_PACKAGES);
  return (r[K_PACKAGES] as ContentPackage[] | undefined) ?? [];
}

export async function savePackages(pkgs: ContentPackage[]): Promise<void> {
  await chrome.storage.local.set({ [K_PACKAGES]: pkgs });
}

export async function getPackage(id: string): Promise<ContentPackage | undefined> {
  return (await loadPackages()).find((p) => p.id === id);
}

export async function upsertPackage(pkg: ContentPackage): Promise<void> {
  const pkgs = await loadPackages();
  const i = pkgs.findIndex((p) => p.id === pkg.id);
  const next = { ...pkg, updatedAt: Date.now() };
  if (i >= 0) pkgs[i] = next;
  else pkgs.unshift(next);
  await savePackages(pkgs);
}

export async function removePackage(id: string): Promise<void> {
  await savePackages((await loadPackages()).filter((p) => p.id !== id));
}

export async function getActivePackageId(): Promise<string | undefined> {
  return (await chrome.storage.local.get(K_ACTIVE))[K_ACTIVE] as string | undefined;
}

export async function setActivePackageId(id: string): Promise<void> {
  await chrome.storage.local.set({ [K_ACTIVE]: id });
}

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(K_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...((r[K_SETTINGS] as Partial<Settings> | undefined) ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [K_SETTINGS]: s });
}

export type JobMap = Partial<Record<PlatformId, PlatformJob>>;

export async function loadJobs(): Promise<JobMap> {
  return ((await chrome.storage.local.get(K_JOBS))[K_JOBS] as JobMap | undefined) ?? {};
}

export async function saveJobs(jobs: JobMap): Promise<void> {
  await chrome.storage.local.set({ [K_JOBS]: jobs });
}

export const STORAGE_KEYS = { K_PACKAGES, K_ACTIVE, K_SETTINGS, K_JOBS };
