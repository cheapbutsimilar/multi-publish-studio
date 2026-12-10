import { describe, expect, it } from 'vitest';
import {
  buildPlatformText,
  extractHashtags,
  fitYoutubeTags,
  isShortVideo,
  parseHashtags,
  pickCover,
  stripHashtags,
  summarize,
  truncate,
  twitterLength,
} from '../src/shared/textTransform';
import type { ContentPackage } from '../src/shared/types';

function pkg(p: Partial<ContentPackage> = {}): ContentPackage {
  return {
    id: 'p',
    name: 'test',
    createdAt: 0,
    updatedAt: 0,
    covers: {},
    title: '제주도 3박 4일 여행 브이로그',
    description:
      '이번 영상에서는 제주도 동쪽 해안을 따라 여행했습니다. 성산일출봉에서 해돋이를 보고, 우도에서 땅콩 아이스크림을 먹었어요! ' +
      '마지막 날에는 비자림을 산책하며 여행을 마무리했습니다.\n\n촬영 장비: Sony A7C, DJI Mini 4 Pro\n음악: Epidemic Sound #제주여행',
    hashtags: ['제주', '여행', '브이로그', 'vlog', 'travel', 'korea', 'jeju'],
    tags: ['제주도', '제주 여행', 'jeju vlog'],
    aiGenerated: false,
    madeForKids: false,
    youtubeFormat: 'auto',
    aiDisclosureText: true,
    schedule: { enabled: false, datetime: '' },
    targets: { youtube: true, x: true, instagram: true, tiktok: true, threads: true },
    overrides: {},
    ...p,
  };
}

describe('hashtags', () => {
  it('parses and dedupes', () => {
    expect(parseHashtags('#Hello, hello  #월드 #a-b')).toEqual(['Hello', '월드', 'ab']);
  });
  it('extracts from text and ignores urls / anchors', () => {
    expect(extractHashtags('see https://x.com/a#frag and #태그1 #tag_2')).toEqual(['태그1', 'tag_2']);
  });
  it('strips hashtags from body', () => {
    expect(stripHashtags('hello #a world #b\n#c')).toBe('hello world');
  });
});

describe('counting', () => {
  it('weights CJK as 2 and URLs as 23 on X', () => {
    expect(twitterLength('abc')).toBe(3);
    expect(twitterLength('한글')).toBe(4);
    expect(twitterLength('go https://example.com/very/long/path')).toBe(3 + 23);
  });
  it('truncates with ellipsis within the budget', () => {
    const out = truncate('가'.repeat(200), 280, 'twitter');
    expect(twitterLength(out)).toBeLessThanOrEqual(280);
    expect(out.endsWith('…')).toBe(true);
  });
  it('summarize keeps whole sentences', () => {
    const s = summarize('First sentence. Second sentence! Third one?', 35);
    expect(s).toBe('First sentence. Second sentence!');
  });
});

describe('platform builders', () => {
  it('X fits 280 weighted chars and keeps hashtags inline', () => {
    const b = buildPlatformText(pkg(), 'x', { lang: 'ko' });
    expect(b.length).toBeLessThanOrEqual(280);
    expect(twitterLength(b.text)).toBe(b.length);
    expect(b.hashtags.length).toBeLessThanOrEqual(3);
    for (const h of b.hashtags) expect(b.text).toContain(`#${h}`);
  });

  it('Threads keeps a single topic tag within 500 chars', () => {
    const b = buildPlatformText(pkg(), 'threads', { lang: 'ko' });
    expect(b.hashtags).toHaveLength(1);
    expect(b.length).toBeLessThanOrEqual(500);
  });

  it('Instagram uses ≤5 hashtags and starts with the hook (title)', () => {
    const b = buildPlatformText(pkg(), 'instagram', { lang: 'ko' });
    expect(b.hashtags.length).toBeLessThanOrEqual(5);
    expect(b.text.startsWith('제주도 3박 4일')).toBe(true);
  });

  it('YouTube keeps the long description, merges body hashtags, fits tags', () => {
    const b = buildPlatformText(pkg(), 'youtube', { lang: 'ko' });
    expect(b.text).toContain('촬영 장비');
    expect(b.text).toContain('#제주여행');
    expect(b.title).toBe('제주도 3박 4일 여행 브이로그');
    expect(b.tags).toEqual(['제주도', '제주 여행', 'jeju vlog']);
  });

  it('adds #Shorts for vertical short videos', () => {
    const p = pkg({ video: { id: 'v', name: 'v.mp4', type: 'video/mp4', size: 1, width: 1080, height: 1920, duration: 45 } });
    expect(isShortVideo(p)).toBe(true);
    const b = buildPlatformText(p, 'youtube', { lang: 'ko' });
    expect(b.hashtags[0]).toBe('Shorts');
    expect(b.isShort).toBe(true);
  });

  it('adds an AI disclosure only where no native label exists', () => {
    const p = pkg({ aiGenerated: true });
    expect(buildPlatformText(p, 'x', { lang: 'ko' }).text).toContain('AI');
    expect(buildPlatformText(p, 'threads', { lang: 'en' }).text).toContain('Made with AI');
    expect(buildPlatformText(p, 'youtube', { lang: 'ko' }).text).not.toContain('🤖');
    expect(buildPlatformText(p, 'tiktok', { lang: 'ko' }).text).not.toContain('🤖');
  });

  it('respects custom text and flags it when over the limit', () => {
    const p = pkg({ overrides: { x: { mode: 'custom', customText: 'a'.repeat(300) } } });
    const b = buildPlatformText(p, 'x', { lang: 'ko' });
    expect(b.text).toHaveLength(300);
    expect(b.warnings).toContain('overLimit');
  });

  it('truncates long titles to 100 chars', () => {
    const b = buildPlatformText(pkg({ title: 'x'.repeat(150) }), 'youtube', { lang: 'ko' });
    expect([...b.title].length).toBeLessThanOrEqual(100);
    expect(b.warnings).toContain('titleTruncated');
  });
});

describe('tags & covers', () => {
  it('fits YouTube tags into 500 chars', () => {
    const tags = Array.from({ length: 100 }, (_, i) => `tag number ${i}`);
    const out = fitYoutubeTags(tags);
    const cost = out.reduce((a, t, i) => a + t.length + 2 + (i ? 1 : 0), 0);
    expect(cost).toBeLessThanOrEqual(500);
    expect(out.length).toBeLessThan(tags.length);
  });

  it('picks the platform cover slot with fallbacks', () => {
    const f = (n: string) => ({ id: n, name: n, type: 'image/jpeg', size: 1 });
    const p = pkg({ covers: { '16:9': f('h'), '9:16': f('v') } });
    expect(pickCover(p, 'youtube')?.slot).toBe('16:9');
    expect(pickCover(p, 'instagram')?.slot).toBe('9:16');
    expect(pickCover(p, 'x')).toBeUndefined();
    expect(pickCover({ ...p, overrides: { instagram: { mode: 'auto', coverSlot: '16:9' } } }, 'instagram')?.slot).toBe('16:9');
  });
});
