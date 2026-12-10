// Media helpers for the side panel: metadata probing, cropping, frame grabbing, folder import.
import { putFile } from '../shared/fileStore';
import { parseHashtags, parseTags } from '../shared/textTransform';
import type { AspectSlot, ContentPackage, PackageExport, StoredFileRef } from '../shared/types';

export const SLOT_RATIO: Record<AspectSlot, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '4:5': 4 / 5, '1:1': 1 };
/** Output pixel size for each slot (platform recommended). */
export const SLOT_SIZE: Record<AspectSlot, [number, number]> = {
  '16:9': [1280, 720],
  '9:16': [1080, 1920],
  '4:5': [1080, 1350],
  '1:1': [1080, 1080],
};

export async function probeVideo(file: Blob): Promise<{ width: number; height: number; duration: number }> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.src = url;
    await new Promise<void>((res, rej) => {
      v.onloadedmetadata = () => res();
      v.onerror = () => rej(new Error('cannot read video metadata'));
      setTimeout(() => rej(new Error('metadata timeout')), 15_000);
    });
    return { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function probeImage(file: Blob): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const r = { width: bmp.width, height: bmp.height };
  bmp.close();
  return r;
}

export async function storeVideo(file: File): Promise<StoredFileRef> {
  let meta: Partial<StoredFileRef> = {};
  try {
    meta = await probeVideo(file);
  } catch {
    /* unknown codec — still usable */
  }
  return putFile(file, file.name, meta);
}

export async function storeImage(file: Blob, name: string): Promise<StoredFileRef> {
  let meta: Partial<StoredFileRef> = {};
  try {
    meta = await probeImage(file);
  } catch {
    /* ignore */
  }
  return putFile(file, name, meta);
}

export function nearestSlot(w: number, h: number): AspectSlot {
  const r = w / h;
  let best: AspectSlot = '16:9';
  let bestD = Infinity;
  for (const [slot, ratio] of Object.entries(SLOT_RATIO) as [AspectSlot, number][]) {
    const d = Math.abs(Math.log(r / ratio));
    if (d < bestD) {
      bestD = d;
      best = slot;
    }
  }
  return best;
}

export interface CropParams {
  /** 0..1 focal point */
  fx: number;
  fy: number;
  /** ≥ 1 */
  zoom: number;
}

/** Computes the source rectangle for a crop of `ratio` from a `sw×sh` image. */
export function cropRect(sw: number, sh: number, ratio: number, p: CropParams) {
  let cw = sw;
  let ch = sw / ratio;
  if (ch > sh) {
    ch = sh;
    cw = sh * ratio;
  }
  cw /= p.zoom;
  ch /= p.zoom;
  const x = Math.min(Math.max(0, p.fx * sw - cw / 2), sw - cw);
  const y = Math.min(Math.max(0, p.fy * sh - ch / 2), sh - ch);
  return { x, y, w: cw, h: ch };
}

export function drawCrop(
  canvas: HTMLCanvasElement,
  src: CanvasImageSource & { width: number; height: number },
  slot: AspectSlot,
  p: CropParams,
  outW?: number,
) {
  const ratio = SLOT_RATIO[slot];
  const [W, H] = outW ? [outW, Math.round(outW / ratio)] : SLOT_SIZE[slot];
  canvas.width = W;
  canvas.height = H;
  const r = cropRect(src.width, src.height, ratio, p);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, W, H);
}

export async function renderCrop(src: ImageBitmap, slot: AspectSlot, p: CropParams): Promise<Blob> {
  const c = document.createElement('canvas');
  drawCrop(c, src, slot, p);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.92));
}

/** Grabs a frame from a video at `t` seconds. */
export async function grabFrame(file: Blob, t: number): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error('cannot decode video'));
    });
    v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.05));
    await new Promise<void>((res) => (v.onseeked = () => res()));
    return await createImageBitmap(v);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ─── Folder / JSON import ─────────────────────────────────────

const SLOT_HINTS: [RegExp, AspectSlot][] = [
  [/16[x×:_-]?9|landscape|horizontal|가로|youtube|yt/i, '16:9'],
  [/9[x×:_-]?16|vertical|portrait|세로|shorts|reels|tiktok/i, '9:16'],
  [/4[x×:_-]?5|feed|insta/i, '4:5'],
  [/1[x×:_-]?1|square|정사각/i, '1:1'],
];

function readText(f: File): Promise<string> {
  return f.text();
}

export function exportPackage(pkg: ContentPackage): PackageExport {
  return {
    $schema: 'content-publisher/package@1',
    name: pkg.name,
    title: pkg.title,
    description: pkg.description,
    hashtags: pkg.hashtags,
    tags: pkg.tags,
    aiGenerated: pkg.aiGenerated,
    madeForKids: pkg.madeForKids,
    youtubeFormat: pkg.youtubeFormat,
    aiDisclosureText: pkg.aiDisclosureText,
    schedule: pkg.schedule,
    targets: pkg.targets,
    overrides: pkg.overrides,
    files: {
      video: pkg.video?.name,
      covers: Object.fromEntries(Object.entries(pkg.covers).map(([k, v]) => [k, v?.name])) as Partial<Record<AspectSlot, string>>,
    },
  };
}

/** Applies a (possibly partial / hand-written) JSON to a package. */
export function applyJson(pkg: ContentPackage, raw: unknown): ContentPackage {
  if (!raw || typeof raw !== 'object') throw new Error('invalid json');
  const j = raw as Partial<PackageExport> & { hashtags?: string | string[]; tags?: string | string[] };
  return {
    ...pkg,
    name: j.name ?? pkg.name,
    title: j.title ?? pkg.title,
    description: j.description ?? pkg.description,
    hashtags: j.hashtags !== undefined ? parseHashtags(j.hashtags) : pkg.hashtags,
    tags: j.tags !== undefined ? parseTags(j.tags) : pkg.tags,
    aiGenerated: j.aiGenerated ?? pkg.aiGenerated,
    madeForKids: j.madeForKids ?? pkg.madeForKids,
    youtubeFormat: j.youtubeFormat ?? pkg.youtubeFormat,
    aiDisclosureText: j.aiDisclosureText ?? pkg.aiDisclosureText,
    schedule: j.schedule ?? pkg.schedule,
    targets: { ...pkg.targets, ...(j.targets ?? {}) },
    overrides: { ...pkg.overrides, ...(j.overrides ?? {}) },
  };
}

export interface FolderImportResult {
  pkg: ContentPackage;
  found: string[];
}

/** Imports a "work package folder" chosen via <input webkitdirectory>. */
export async function importFolder(pkg: ContentPackage, files: File[]): Promise<FolderImportResult> {
  const found: string[] = [];
  let next: ContentPackage = { ...pkg, covers: { ...pkg.covers } };
  const byName = (re: RegExp) => files.find((f) => re.test(f.name));

  // 1) metadata json
  const json = byName(/^(meta|package|content|publish)[^/]*\.json$/i) ?? files.find((f) => f.name.toLowerCase().endsWith('.json'));
  let jsonData: Partial<PackageExport> | undefined;
  if (json) {
    try {
      jsonData = JSON.parse(await readText(json));
      next = applyJson(next, jsonData);
      found.push(json.name);
    } catch {
      /* ignore broken json */
    }
  }
  // 2) loose text files
  const txt = async (re: RegExp, apply: (s: string) => void) => {
    const f = byName(re);
    if (f) {
      apply((await readText(f)).trim());
      found.push(f.name);
    }
  };
  await txt(/^title\.(txt|md)$/i, (s) => (next.title = s.split('\n')[0]));
  await txt(/^(description|desc|caption|body)\.(txt|md)$/i, (s) => (next.description = s));
  await txt(/^(hashtags?)\.(txt)$/i, (s) => (next.hashtags = parseHashtags(s)));
  await txt(/^tags\.(txt)$/i, (s) => (next.tags = parseTags(s)));

  // 3) video
  const videos = files.filter((f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name));
  const wantedVideo = jsonData?.files?.video;
  const video = videos.find((v) => v.name === wantedVideo) ?? videos.find((v) => /\.mp4$/i.test(v.name)) ?? videos[0];
  if (video) {
    next.video = await storeVideo(video);
    found.push(video.name);
    if (!next.name || next.name === pkg.name) next.name = video.name.replace(/\.[^.]+$/, '');
    if (!next.title) next.title = video.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  }

  // 4) images → slots (explicit json mapping > filename hint > measured ratio)
  const images = files.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name));
  const taken = new Set<AspectSlot>();
  const explicit = jsonData?.files?.covers ?? {};
  for (const [slot, name] of Object.entries(explicit) as [AspectSlot, string][]) {
    const img = images.find((i) => i.name === name);
    if (img) {
      next.covers[slot] = await storeImage(img, img.name);
      taken.add(slot);
      found.push(img.name);
    }
  }
  for (const img of images) {
    if (Object.values(explicit).includes(img.name)) continue;
    let slot = SLOT_HINTS.find(([re]) => re.test(img.name))?.[1];
    if (!slot) {
      try {
        const { width, height } = await probeImage(img);
        slot = nearestSlot(width, height);
      } catch {
        continue;
      }
    }
    if (taken.has(slot)) continue;
    next.covers[slot] = await storeImage(img, img.name);
    taken.add(slot);
    found.push(img.name);
  }
  return { pkg: next, found };
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtDuration(s?: number): string {
  if (s === undefined || !Number.isFinite(s)) return '-';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function download(name: string, data: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
