import { APP_CONFIG } from '@/app/app-config';
import { getSupabaseClient } from '@/infrastructure/database/remote/supabase';
import { extractYouTubeVideoId, toCanonicalYouTubeUrl } from '@/core/utils/youtube';

export type YouTubeTranscriptErrorCode =
  | 'INVALID_URL'
  | 'AUTH_REQUIRED'
  | 'NO_CAPTIONS'
  | 'BLOCKED'
  | 'UNAVAILABLE'
  | 'EMPTY_CAPTIONS'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR';

export interface YouTubeTranscriptSuccess {
  ok: true;
  videoId: string;
  canonicalUrl: string;
  title: string;
  language: string;
  isAuto: boolean;
  lineCount: number;
  truncated: boolean;
  text: string;
}

export interface YouTubeTranscriptFailure {
  ok: false;
  code: YouTubeTranscriptErrorCode;
  videoId?: string;
  canonicalUrl?: string;
  title?: string;
  error: string;
}

export type YouTubeTranscriptResult = YouTubeTranscriptSuccess | YouTubeTranscriptFailure;

export async function fetchYouTubeTranscript(rawUrl: string): Promise<YouTubeTranscriptResult> {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) {
    return {
      ok: false,
      code: 'INVALID_URL',
      error: 'Invalid YouTube URL.',
    };
  }

  const canonicalUrl = toCanonicalYouTubeUrl(videoId);
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      videoId,
      canonicalUrl,
      error: 'Supabase is not configured.',
    };
  }

  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      videoId,
      canonicalUrl,
      error: 'Please sign in to fetch YouTube captions.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(APP_CONFIG.youtubeTranscriptUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: APP_CONFIG.supabasePublishableKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ video_id: videoId, url: canonicalUrl }),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      code?: YouTubeTranscriptErrorCode;
      video_id?: string;
      canonical_url?: string;
      title?: string;
      language?: string;
      is_auto?: boolean;
      line_count?: number;
      truncated?: boolean;
      text?: string;
      error?: string;
    } | null;

    if (!res.ok || !data || !data.ok || !data.text) {
      return {
        ok: false,
        code: data?.code || (res.status === 401 ? 'AUTH_REQUIRED' : 'SERVER_ERROR'),
        videoId: data?.video_id || videoId,
        canonicalUrl: data?.canonical_url || canonicalUrl,
        title: data?.title,
        error: data?.error || `HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      videoId: data.video_id || videoId,
      canonicalUrl: data.canonical_url || canonicalUrl,
      title: data.title || `YouTube (${videoId})`,
      language: data.language || 'unknown',
      isAuto: Boolean(data.is_auto),
      lineCount: data.line_count || 0,
      truncated: Boolean(data.truncated),
      text: data.text,
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      videoId,
      canonicalUrl,
      error: 'Could not reach transcript service.',
    };
  } finally {
    clearTimeout(timer);
  }
}
