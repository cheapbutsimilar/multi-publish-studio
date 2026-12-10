import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteFile, getFile } from '../shared/fileStore';
import {
  STORAGE_KEYS,
  emptyPackage,
  getActivePackageId,
  loadJobs,
  loadPackages,
  loadSettings,
  savePackages,
  saveSettings,
  setActivePackageId,
  type JobMap,
} from '../shared/storage';
import { DEFAULT_SETTINGS, type ContentPackage, type Settings, type StoredFileRef } from '../shared/types';
import { newId } from '../shared/fileStore';

export function usePackages() {
  const [pkgs, setPkgs] = useState<ContentPackage[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const [savedAt, setSavedAt] = useState<number>();
  const [loaded, setLoaded] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<ContentPackage[]>([]);

  useEffect(() => {
    (async () => {
      let list = await loadPackages();
      if (!list.length) {
        list = [emptyPackage()];
        await savePackages(list);
      }
      const a = await getActivePackageId();
      latest.current = list;
      setPkgs(list);
      setActiveId(list.some((p) => p.id === a) ? a : list[0].id);
      setLoaded(true);
    })();
  }, []);

  const persist = useCallback((list: ContentPackage[], immediate = false) => {
    latest.current = list;
    setPkgs(list);
    window.clearTimeout(timer.current);
    const save = () => savePackages(latest.current).then(() => setSavedAt(Date.now()));
    if (immediate) return save();
    timer.current = window.setTimeout(save, 350);
  }, []);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    await savePackages(latest.current);
    setSavedAt(Date.now());
  }, []);

  const active = pkgs.find((p) => p.id === activeId);

  const update = useCallback(
    (fn: (p: ContentPackage) => ContentPackage) => {
      const list = latest.current.map((p) => (p.id === activeId ? { ...fn(p), updatedAt: Date.now() } : p));
      persist(list);
    },
    [activeId, persist],
  );

  const select = useCallback((id: string) => {
    setActiveId(id);
    setActivePackageId(id);
  }, []);

  const create = useCallback(
    (base?: ContentPackage) => {
      const pkg = base ?? emptyPackage();
      persist([pkg, ...latest.current], true);
      select(pkg.id);
      return pkg;
    },
    [persist, select],
  );

  const duplicate = useCallback(() => {
    if (!active) return;
    const now = Date.now();
    create({ ...structuredClone(active), id: newId('pkg'), name: `${active.name} (copy)`, createdAt: now, updatedAt: now });
  }, [active, create]);

  const remove = useCallback(async () => {
    if (!active) return;
    // delete blobs that no other package references
    const others = latest.current.filter((p) => p.id !== active.id);
    const used = new Set(others.flatMap((p) => [p.video?.id, ...Object.values(p.covers).map((c) => c?.id)]).filter(Boolean));
    for (const ref of [active.video, ...Object.values(active.covers)]) if (ref && !used.has(ref.id)) await deleteFile(ref.id).catch(() => {});
    const list = others.length ? others : [emptyPackage()];
    await persist(list, true);
    select(list[0].id);
  }, [active, persist, select]);

  return { pkgs, active, loaded, savedAt, update, select, create, duplicate, remove, flush };
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    loadSettings().then(setSettings);
    const onChange = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && c[STORAGE_KEYS.K_SETTINGS]) setSettings({ ...DEFAULT_SETTINGS, ...(c[STORAGE_KEYS.K_SETTINGS].newValue as Settings) });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const save = useCallback(async (s: Settings) => {
    setSettings(s);
    await saveSettings(s);
  }, []);
  return { settings, save };
}

export function useJobs() {
  const [jobs, setJobs] = useState<JobMap>({});
  useEffect(() => {
    loadJobs().then(setJobs);
    const onChange = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && c[STORAGE_KEYS.K_JOBS]) setJobs((c[STORAGE_KEYS.K_JOBS].newValue as JobMap) ?? {});
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  return jobs;
}

/** Object URL for a stored file (revoked on change/unmount). */
export function useFileUrl(ref?: StoredFileRef): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let u: string | undefined;
    let alive = true;
    setUrl(undefined);
    if (ref) {
      getFile(ref.id).then((f) => {
        if (!alive || !f) return;
        u = URL.createObjectURL(f);
        setUrl(u);
      });
    }
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [ref?.id]);
  return url;
}

export function send<T = unknown>(msg: unknown): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}
