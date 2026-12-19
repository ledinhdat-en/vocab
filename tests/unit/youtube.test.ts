import { describe, expect, it } from 'vitest';
import { extractYouTubeVideoId, toCanonicalYouTubeUrl } from '@/core/utils/youtube';

describe('youtube url helper', () => {
  it('extracts valid 11-char IDs from standard YouTube URL formats', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=UF8uR6Z6KLc&t=42s&list=PL123')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('https://youtu.be/UF8uR6Z6KLc?si=abc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('https://m.youtube.com/watch?v=UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('youtube.com/watch?v=UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
    expect(extractYouTubeVideoId('UF8uR6Z6KLc')).toBe('UF8uR6Z6KLc');
  });

  it('rejects non-YouTube URLs and invalid video IDs', () => {
    expect(extractYouTubeVideoId('https://evil.example/watch?v=UF8uR6Z6KLc')).toBeNull();
    expect(extractYouTubeVideoId('https://youtube.com/watch?v=short')).toBeNull();
    expect(extractYouTubeVideoId('https://www.youtube.com/@TED')).toBeNull();
    expect(extractYouTubeVideoId('')).toBeNull();
    expect(extractYouTubeVideoId('not a url')).toBeNull();
  });

  it('builds canonical watch URLs cleanly', () => {
    expect(toCanonicalYouTubeUrl('UF8uR6Z6KLc')).toBe('https://www.youtube.com/watch?v=UF8uR6Z6KLc');
  });
});
