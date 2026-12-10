// ───────────────────────────────────────────────────────────────
// Platform-aware text transformation.
// Turns one "master" description into YouTube long-form, X 280,
// IG/TikTok hashtag-centric captions and Threads posts.
// Pure functions — unit tested in tests/textTransform.test.ts
// ───────────────────────────────────────────────────────────────
import { PLATFORMS, type CountMethod } from './platforms';
import type { AspectSlot, ContentPackage, PlatformId, StoredFileRef } from './types';

const HASHTAG_RE = /(^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_]+)/gu;
const URL_RE = /https?:\/\/[^\s]+/g;

/** "#Hello World!" → "HelloWorld" (letters, numbers, underscore only). */
export function normalizeHashtag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}_]/gu, '');
}

/** Parses "a, #b  c" or arrays into unique normalized hashtags (case-insensitive unique). */
export function parseHashtags(input: string | string[]): string[] {
  const parts = Array.isArray(input) ? input : input.split(/[\s,，、]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const n = normalizeHashtag(p);
    if (!n) continue;
    const key = n.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(n);
  }
  return out;
}

/** Parses comma separated YouTube tags (spaces allowed inside a tag). */
export function parseTags(input: string | string[]): string[] {
  const parts = Array.isArray(input) ? input : input.split(/[,，\n]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim().replace(/^#/, '');
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

export function extractHashtags(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(HASHTAG_RE)) out.push(m[2]);
  return parseHashtags(out);
}

export function stripHashtags(text: string): string {
  return text
    .replace(HASHTAG_RE, (_m, pre: string) => pre)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// ─── Length counting ───────────────────────────────────────────

function isLightCodePoint(cp: number): boolean {
  // twitter-text v3 config: these ranges weigh 1, everything else (CJK, emoji…) weighs 2
  return (
    (cp >= 0 && cp <= 4351) ||
    (cp >= 8192 && cp <= 8205) ||
    (cp >= 8208 && cp <= 8223) ||
    (cp >= 8242 && cp <= 8247)
  );
}

/** Weighted length as counted by X (URLs = 23, CJK/emoji = 2). Max 280. */
export function twitterLength(text: string): number {
  let len = 0;
  const withoutUrls = text.replace(URL_RE, () => {
    len += 23;
    return '';
  });
  // Count grapheme-ish: treat emoji ZWJ sequences roughly by code points.
  for (const ch of withoutUrls) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f)) continue; // ZWJ / variation selectors
    len += isLightCodePoint(cp) ? 1 : 2;
  }
  return len;
}

export function countText(text: string, method: CountMethod): number {
  return method === 'twitter' ? twitterLength(text) : [...text].length;
}

// ─── Summarization (extractive, rule-based, offline) ───────────

export function splitSentences(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const out: string[] = [];
  for (const para of normalized.split(/\n+/)) {
    const pieces = para.match(/[^.!?。！？…]+(?:[.!?。！？…]+["'”’)\]]*|$)/g) ?? [para];
    for (const s of pieces) {
      const t = s.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

/** Hard-truncate to `limit` units, preferring a word boundary, adding an ellipsis. */
export function truncate(text: string, limit: number, method: CountMethod = 'chars'): string {
  if (countText(text, method) <= limit) return text;
  const ell = '…';
  const budget = limit - countText(ell, method);
  if (budget <= 0) return '';
  let out = '';
  for (const ch of text) {
    if (countText(out + ch, method) > budget) break;
    out += ch;
  }
  const lastSpace = out.lastIndexOf(' ');
  if (lastSpace > out.length * 0.6) out = out.slice(0, lastSpace);
  return out.replace(/[\s,.;:–-]+$/u, '') + ell;
}

/**
 * Greedy extractive summary: keeps whole sentences from the start until the budget
 * is used. Falls back to truncation when the first sentence alone is too long.
 */
export function summarize(text: string, limit: number, method: CountMethod = 'chars', maxSentences = Infinity): string {
  const clean = text.trim();
  if (!clean) return '';
  if (countText(clean, method) <= limit && splitSentences(clean).length <= maxSentences) return clean;
  const sentences = splitSentences(clean);
  let out = '';
  let used = 0;
  for (const s of sentences) {
    if (used >= maxSentences) break;
    const candidate = out ? `${out} ${s}` : s;
    if (countText(candidate, method) > limit) break;
    out = candidate;
    used++;
  }
  if (!out) return truncate(sentences[0] ?? clean, limit, method);
  return out;
}

// ─── Platform text builder ─────────────────────────────────────

export interface BuiltText {
  platform: PlatformId;
  title: string;
  text: string;
  hashtags: string[];
  tags: string[];
  length: number;
  limit: number;
  titleLength?: number;
  titleLimit?: number;
  warnings: string[];
  isShort: boolean;
}

export interface BuildOptions {
  lang: 'ko' | 'en';
}

const DISCLOSURE: Record<'ko' | 'en', string> = {
  ko: '🤖 AI로 생성된 콘텐츠입니다.',
  en: '🤖 Made with AI.',
};

export function isShortVideo(pkg: Pick<ContentPackage, 'youtubeFormat' | 'video'>): boolean {
  if (pkg.youtubeFormat === 'shorts') return true;
  if (pkg.youtubeFormat === 'long') return false;
  const v = pkg.video;
  if (!v?.width || !v.height) return false;
  const vertical = v.height >= v.width;
  return vertical && (v.duration === undefined || v.duration <= 180);
}

/** YouTube tags field: max 500 chars, tags with spaces count +2 (quotes), commas count. */
export function fitYoutubeTags(tags: string[], limit = 500): string[] {
  const out: string[] = [];
  let total = 0;
  for (const t of tags) {
    const cost = [...t].length + (t.includes(' ') ? 2 : 0) + (out.length ? 1 : 0);
    if (total + cost > limit) break;
    total += cost;
    out.push(t);
  }
  return out;
}

function hashtagLine(tags: string[]): string {
  return tags.map((t) => `#${t}`).join(' ');
}

function joinBlocks(...blocks: (string | undefined | false)[]): string {
  return blocks.filter((b): b is string => !!b && !!b.trim()).join('\n\n');
}

export function buildPlatformText(pkg: ContentPackage, platform: PlatformId, opts: BuildOptions): BuiltText {
  const info = PLATFORMS[platform];
  const rules = info.rules;
  const method = rules.countMethod;
  const override = pkg.overrides[platform];
  const warnings: string[] = [];
  const short = isShortVideo(pkg);

  const bodyHashtags = extractHashtags(pkg.description);
  let allTags = parseHashtags([...pkg.hashtags, ...bodyHashtags]);
  if (platform === 'youtube' && short && !allTags.some((t) => t.toLowerCase() === 'shorts')) {
    allTags = ['Shorts', ...allTags];
  }
  const body = stripHashtags(pkg.description);
  const baseTitle = (override?.customTitle?.trim() || pkg.title).trim();

  const nativeAi = info.supports.ai === 'auto';
  const disclosure = pkg.aiGenerated && pkg.aiDisclosureText && !nativeAi ? DISCLOSURE[opts.lang] : '';

  const titleLimit = rules.titleLimit;
  const title = titleLimit ? truncate(baseTitle, titleLimit) : '';
  if (titleLimit && [...baseTitle].length > titleLimit) warnings.push('titleTruncated');

  const ytTags = platform === 'youtube' ? fitYoutubeTags(parseTags(pkg.tags), rules.tagsTotalLimit) : [];
  if (platform === 'youtube' && ytTags.length < parseTags(pkg.tags).length) warnings.push('tagsTrimmed');

  let text: string;
  let used: string[];

  const mode = override?.mode ?? 'auto';
  if (mode === 'custom') {
    text = override?.customText ?? '';
    used = extractHashtags(text);
  } else if (mode === 'original') {
    used = allTags.slice(0, rules.hashtagLimit);
    const lead = platform === 'youtube' ? '' : baseTitle !== body.split('\n')[0] ? baseTitle : '';
    text = joinBlocks(lead, body, disclosure, hashtagLine(used));
  } else {
    used = allTags.slice(0, Math.min(rules.hashtagRecommended, rules.hashtagLimit));
    const tagStr = hashtagLine(used);
    switch (rules.style) {
      case 'long': {
        text = joinBlocks(body, disclosure, hashtagLine(allTags.slice(0, rules.hashtagLimit)));
        used = allTags.slice(0, rules.hashtagLimit);
        break;
      }
      case 'short': {
        // X: title line, the opening paragraph squeezed into what is left, hashtags last.
        const suffix = [disclosure, tagStr].filter(Boolean).join('\n');
        const suffixCost = suffix ? countText('\n\n' + suffix, method) : 0;
        const titleCost = baseTitle && body ? countText(baseTitle + '\n\n', method) : 0;
        const firstPara = body.split(/\n\s*\n/)[0] ?? '';
        const room = rules.textLimit - suffixCost - titleCost;
        const lead = body ? summarize(firstPara, room, method) : '';
        text = joinBlocks(baseTitle && countText(baseTitle, method) <= rules.textLimit - suffixCost ? baseTitle : '', lead, suffix);
        break;
      }
      case 'hashtag-heavy': {
        // IG / TikTok: hook line, compact body, hashtag block.
        const hook = baseTitle;
        const room = rules.textLimit - countText(joinBlocks(hook, disclosure, tagStr), method) - 4;
        const compact = summarize(body, Math.min(room, 400), method, 3);
        text = joinBlocks(hook, compact !== hook ? compact : '', disclosure, tagStr);
        break;
      }
      case 'conversational':
      default: {
        // Threads: conversational text, single topic tag at the end.
        const suffix = [disclosure, tagStr].filter(Boolean).join('\n');
        const budget = rules.textLimit - (suffix ? countText('\n\n' + suffix, method) : 0);
        const source = body ? (baseTitle && !body.startsWith(baseTitle) ? `${baseTitle}\n${body}` : body) : baseTitle;
        const lead = summarize(source, budget, method);
        text = joinBlocks(lead, suffix);
        break;
      }
    }
  }

  if (mode !== 'custom' && used.length < allTags.length) warnings.push('hashtagsTrimmed');

  let length = countText(text, method);
  if (length > rules.textLimit) {
    if (mode === 'custom') {
      warnings.push('overLimit');
    } else {
      text = truncate(text, rules.textLimit, method);
      length = countText(text, method);
      warnings.push('textTruncated');
    }
  }
  if (used.length > rules.hashtagLimit) warnings.push('tooManyHashtags');

  return {
    platform,
    title,
    text,
    hashtags: used,
    tags: ytTags,
    length,
    limit: rules.textLimit,
    titleLength: titleLimit ? [...title].length : undefined,
    titleLimit,
    warnings,
    isShort: short,
  };
}

/** Pick the best available cover for a platform. */
export function pickCover(pkg: ContentPackage, platform: PlatformId): { slot: AspectSlot; file: StoredFileRef } | undefined {
  const info = PLATFORMS[platform];
  if (info.supports.cover === 'na') return undefined;
  // YouTube Studio does not accept custom thumbnails for Shorts on the web upload flow.
  if (platform === 'youtube' && isShortVideo(pkg)) return undefined;
  const wanted = pkg.overrides[platform]?.coverSlot ?? info.defaultCover;
  const order: AspectSlot[] = [wanted, ...(['16:9', '9:16', '4:5', '1:1'] as AspectSlot[]).filter((s) => s !== wanted)];
  for (const slot of order) {
    const f = pkg.covers[slot];
    if (f) return { slot, file: f };
  }
  return undefined;
}
