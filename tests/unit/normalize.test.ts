import { describe, expect, it } from 'vitest';
import {
  canonicalSpellingKey,
  isValidHttpUrl,
  normalizeAnswer,
  normalizeVietnamese,
  slugify,
  usernameToEmail,
} from '@/core/utils/normalize';
import { parseTranscriptText } from '@/core/utils/transcript';

describe('normalize utils', () => {
  it('normalizes answers accurately matching v1 behavior', () => {
    expect(normalizeAnswer('  Bear   the Brunt! ')).toBe('bear the brunt');
    expect(normalizeAnswer('don’t')).toBe("don't");
    expect(normalizeAnswer('well-known.')).toBe('well-known');
  });

  it('normalizes Vietnamese diacritics for bidirectional search', () => {
    expect(normalizeVietnamese('Giảm nhẹ')).toBe('giam nhe');
    expect(normalizeVietnamese('Đô thị hóa')).toBe('do thi hoa');
  });

  it('slugifies English terms cleanly', () => {
    expect(slugify('Bear the Brunt of')).toBe('bear_the_brunt_of');
    expect(slugify('!!!')).toMatch(/^item_/);
  });

  it('detects US/UK spelling variants canonically', () => {
    expect(canonicalSpellingKey('organize')).toBe(canonicalSpellingKey('organise'));
    expect(canonicalSpellingKey('scrutinize')).toBe(canonicalSpellingKey('scrutinise'));
    expect(canonicalSpellingKey('favourable')).toBe(canonicalSpellingKey('favorable'));
  });

  it('converts usernames to emails safely', () => {
    expect(usernameToEmail('Alice_01')).toBe('alice_01@lexiflow.local');
    expect(usernameToEmail('user@example.com')).toBe('user@example.com');
    expect(usernameToEmail('ab')).toBe('');
    expect(usernameToEmail('bad@@email')).toBe('');
  });

  it('validates only http/https URLs', () => {
    expect(isValidHttpUrl('https://ielts.org/reading')).toBe(true);
    expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isValidHttpUrl('ftp://example.com')).toBe(false);
  });
});

describe('parseTranscriptText', () => {
  it('strips SRT indices, timestamps, and duplicate lines', () => {
    const srt = `1
00:00:01,000 --> 00:00:04,000
Governments must mitigate risks.

2
00:00:04,000 --> 00:00:07,000
Governments must mitigate risks.

3
00:00:07,000 --> 00:00:10,000
<i>Urbanization</i> accelerates quickly.`;
    const parsed = parseTranscriptText(srt, 'lecture.srt');
    expect(parsed.format).toBe('srt');
    expect(parsed.text).toBe('Governments must mitigate risks. Urbanization accelerates quickly.');
  });

  it('strips WEBVTT headers and inline tags', () => {
    const vtt = `WEBVTT

00:00:00.000 --> 00:00:03.000
<c>Climate policy</c> requires action.`;
    const parsed = parseTranscriptText(vtt, 'video.vtt');
    expect(parsed.format).toBe('vtt');
    expect(parsed.text).toBe('Climate policy requires action.');
  });
});
