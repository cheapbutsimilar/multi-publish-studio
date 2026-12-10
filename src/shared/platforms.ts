import type { AspectSlot, PlatformId, StepId } from './types';

export type CountMethod = 'chars' | 'twitter';

export interface PlatformRules {
  /** Max characters of the main text (caption / description / post). */
  textLimit: number;
  /** How characters are counted. */
  countMethod: CountMethod;
  /** Max title length (YouTube only). */
  titleLimit?: number;
  /** Max number of hashtags that are honored / allowed. */
  hashtagLimit: number;
  /** Recommended hashtag count used by auto mode. */
  hashtagRecommended: number;
  /** Where hashtags go in auto mode. */
  hashtagPlacement: 'end' | 'inline-end' | 'top' | 'none';
  /** Style of the auto-generated text. */
  style: 'long' | 'short' | 'hashtag-heavy' | 'conversational';
  /** Total characters for the YouTube tags field. */
  tagsTotalLimit?: number;
}

export interface PlatformInfo {
  id: PlatformId;
  name: string;
  /** Short label for compact UI. */
  short: string;
  color: string;
  uploadUrl: string;
  /** Hostnames that belong to the platform (for tab matching). */
  hosts: string[];
  /** URL prefixes considered "the upload page" when reusing tabs. */
  uploadUrlPrefixes: string[];
  /** Cookie used for login detection. */
  loginCookies: { url: string; names: string[] }[];
  rules: PlatformRules;
  /** Default cover slot for this platform. */
  defaultCover: AspectSlot;
  /** Steps that this platform supports natively (others are skipped / manual). */
  supports: Partial<Record<StepId, 'auto' | 'manual' | 'na'>>;
}

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  youtube: {
    id: 'youtube',
    name: 'YouTube Studio',
    short: 'YouTube',
    color: '#ff0033',
    uploadUrl: 'https://www.youtube.com/upload',
    hosts: ['studio.youtube.com', 'www.youtube.com'],
    uploadUrlPrefixes: ['https://studio.youtube.com/', 'https://www.youtube.com/upload'],
    loginCookies: [{ url: 'https://www.youtube.com', names: ['SAPISID', '__Secure-3PAPISID', 'LOGIN_INFO'] }],
    rules: {
      textLimit: 5000,
      countMethod: 'chars',
      titleLimit: 100,
      hashtagLimit: 15, // >15 hashtags → YouTube ignores all of them
      hashtagRecommended: 3, // first 3 are shown above the title
      hashtagPlacement: 'end',
      style: 'long',
      tagsTotalLimit: 500,
    },
    defaultCover: '16:9',
    supports: { video: 'auto', title: 'auto', body: 'auto', tags: 'auto', cover: 'auto', ai: 'auto', schedule: 'manual' },
  },
  x: {
    id: 'x',
    name: 'X (Twitter)',
    short: 'X',
    color: '#111111',
    uploadUrl: 'https://x.com/compose/post',
    hosts: ['x.com', 'twitter.com'],
    uploadUrlPrefixes: ['https://x.com/', 'https://twitter.com/'],
    loginCookies: [
      { url: 'https://x.com', names: ['auth_token'] },
      { url: 'https://twitter.com', names: ['auth_token'] },
    ],
    rules: {
      textLimit: 280,
      countMethod: 'twitter',
      hashtagLimit: 3,
      hashtagRecommended: 2,
      hashtagPlacement: 'inline-end',
      style: 'short',
    },
    defaultCover: '16:9',
    supports: { video: 'auto', title: 'na', body: 'auto', tags: 'auto', cover: 'na', ai: 'manual', schedule: 'manual' },
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram Reels',
    short: 'Instagram',
    color: '#d62976',
    uploadUrl: 'https://www.instagram.com/',
    hosts: ['www.instagram.com', 'instagram.com'],
    uploadUrlPrefixes: ['https://www.instagram.com/'],
    loginCookies: [{ url: 'https://www.instagram.com', names: ['sessionid', 'ds_user_id'] }],
    rules: {
      textLimit: 2200,
      countMethod: 'chars',
      hashtagLimit: 5, // Instagram limited posts to 5 hashtags (Dec 2025)
      hashtagRecommended: 5,
      hashtagPlacement: 'end',
      style: 'hashtag-heavy',
    },
    defaultCover: '9:16',
    supports: { video: 'auto', title: 'na', body: 'auto', tags: 'auto', cover: 'auto', ai: 'auto', schedule: 'manual' },
  },
  tiktok: {
    id: 'tiktok',
    name: 'TikTok Studio',
    short: 'TikTok',
    color: '#25f4ee',
    uploadUrl: 'https://www.tiktok.com/tiktokstudio/upload?from=webapp',
    hosts: ['www.tiktok.com'],
    uploadUrlPrefixes: ['https://www.tiktok.com/tiktokstudio/upload', 'https://www.tiktok.com/upload'],
    loginCookies: [{ url: 'https://www.tiktok.com', names: ['sessionid', 'sid_tt', 'sessionid_ss'] }],
    rules: {
      textLimit: 4000,
      countMethod: 'chars',
      hashtagLimit: 10,
      hashtagRecommended: 5,
      hashtagPlacement: 'end',
      style: 'hashtag-heavy',
    },
    defaultCover: '9:16',
    supports: { video: 'auto', title: 'na', body: 'auto', tags: 'auto', cover: 'manual', ai: 'auto', schedule: 'manual' },
  },
  threads: {
    id: 'threads',
    name: 'Threads',
    short: 'Threads',
    color: '#7a7a7a',
    uploadUrl: 'https://www.threads.com/',
    hosts: ['www.threads.com', 'www.threads.net', 'threads.com', 'threads.net'],
    uploadUrlPrefixes: ['https://www.threads.com/', 'https://www.threads.net/'],
    loginCookies: [
      { url: 'https://www.threads.com', names: ['sessionid'] },
      { url: 'https://www.threads.net', names: ['sessionid'] },
    ],
    rules: {
      textLimit: 500,
      countMethod: 'chars',
      hashtagLimit: 1, // Threads supports a single topic tag per post
      hashtagRecommended: 1,
      hashtagPlacement: 'inline-end',
      style: 'conversational',
    },
    defaultCover: '4:5',
    supports: { video: 'auto', title: 'na', body: 'auto', tags: 'auto', cover: 'na', ai: 'manual', schedule: 'manual' },
  },
};

export function platformForUrl(url: string | undefined): PlatformId | undefined {
  if (!url) return undefined;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return undefined;
  }
  for (const p of Object.values(PLATFORMS)) {
    if (p.hosts.some((h) => host === h || host.endsWith('.' + h))) return p.id;
  }
  return undefined;
}

/**
 * Words that identify a FINAL publish action. The content script refuses to click
 * any element whose label matches — the human always presses publish.
 */
export const PUBLISH_BUTTON_PATTERN =
  /^(post|post all|publish|share|schedule|save|upload|tweet|reply|게시|게시하기|모두 게시|공유|공유하기|게시물 올리기|발행|예약|저장|업로드|트윗|올리기|发布|公開|投稿)$/i;
