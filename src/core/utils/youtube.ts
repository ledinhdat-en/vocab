const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts and strictly validates an 11-character YouTube video ID from
 * common YouTube URL formats (watch, youtu.be, shorts, embed, live, mobile).
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) return trimmed;

  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    let candidate = '';

    if (host === 'youtu.be') {
      candidate = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (url.pathname === '/watch') {
        candidate = url.searchParams.get('v') || '';
      } else {
        const parts = url.pathname.split('/').filter(Boolean);
        if (
          parts[0] === 'shorts' ||
          parts[0] === 'embed' ||
          parts[0] === 'live' ||
          parts[0] === 'v'
        ) {
          candidate = parts[1] || '';
        }
      }
    }

    return YOUTUBE_VIDEO_ID_RE.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function toCanonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}
