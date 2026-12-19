import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const MAX_TRANSCRIPT_CHARS = 12000;
const FETCH_TIMEOUT_MS = 10000;

const CONFIGURED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function resolveCorsOrigin(req: Request): string {
  const origin = req.headers.get("Origin") || "";
  if (!origin) return CONFIGURED_ORIGINS[0] || "null";
  if (CONFIGURED_ORIGINS.length > 0) {
    return CONFIGURED_ORIGINS.includes(origin) ? origin : "null";
  }
  try {
    const parsed = new URL(origin);
    if (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      (parsed.protocol === "https:" && parsed.hostname.endsWith(".github.io"))
    ) {
      return origin;
    }
  } catch {
    // invalid origin
  }
  return "null";
}

function buildCorsHeaders(req: Request) {
  return {
    "Access-Control-Allow-Origin": resolveCorsOrigin(req),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function jsonResp(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...buildCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function extractVideoId(input: string): string | null {
  const trimmed = String(input || "").trim();
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    let candidate = "";
    if (host === "youtu.be") {
      candidate = u.pathname.split("/").filter(Boolean)[0] || "";
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (u.pathname === "/watch") {
        candidate = u.searchParams.get("v") || "";
      } else {
        const parts = u.pathname.split("/").filter(Boolean);
        if (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live" || parts[0] === "v") {
          candidate = parts[1] || "";
        }
      }
    }
    return VIDEO_ID_RE.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanCueLine(raw: string): string {
  const cleaned = decodeHtmlEntities(raw.replace(/\n+/g, " "));
  if (!cleaned) return "";
  // Skip standalone non-speech cues like [Music], [Applause], (laughter)
  if (/^[\[(](?:music|applause|laughter|cheering|silence|sound)[\])]\.?$/i.test(cleaned)) {
    return "";
  }
  return cleaned;
}

function parseJson3Events(payload: unknown): string[] {
  const events = (payload as { events?: { segs?: { utf8?: string }[] }[] })?.events;
  if (!Array.isArray(events)) return [];
  const lines: string[] = [];
  let prev = "";
  for (const ev of events) {
    if (!Array.isArray(ev?.segs)) continue;
    const raw = ev.segs.map((s) => s.utf8 || "").join("");
    const cleaned = cleanCueLine(raw);
    if (!cleaned || cleaned === prev) continue;
    lines.push(cleaned);
    prev = cleaned;
  }
  return lines;
}

function parseXmlTranscript(xml: string): string[] {
  const lines: string[] = [];
  let prev = "";
  // Support both <timedtext format="3"> (<p><s>word</s>...</p>) and legacy (<text>...</text>)
  const isFormat3 = /<p\b[^>]*>/.test(xml);
  const re = isFormat3 ? /<p\b[^>]*>([\s\S]*?)<\/p>/g : /<text\b[^>]*>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const inner = match[1].replace(/<[^>]+>/g, "");
    const cleaned = cleanCueLine(inner);
    if (!cleaned || cleaned === prev) continue;
    lines.push(cleaned);
    prev = cleaned;
  }
  return lines;
}

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

function pickBestTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  if (!tracks.length) return null;
  const score = (t: CaptionTrack): number => {
    const lang = (t.languageCode || "").toLowerCase();
    const isAuto = t.kind === "asr";
    if (lang === "en" && !isAuto) return 100;
    if (lang.startsWith("en") && !isAuto) return 90;
    if (lang === "en" && isAuto) return 75;
    if (lang.startsWith("en") && isAuto) return 70;
    if (!isAuto) return 40;
    return 20;
  };
  const valid = tracks.filter(
    (t) => typeof t.baseUrl === "string" && t.baseUrl.startsWith("https://www.youtube.com/api/timedtext")
  );
  if (!valid.length) return null;
  valid.sort((a, b) => score(b) - score(a));
  return valid[0];
}

async function fetchOEmbedTitle(canonicalUrl: string): Promise<string> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetchWithTimeout(oembedUrl, { method: "GET" }, 5000);
    if (!res.ok) return "";
    const data = (await res.json()) as { title?: string };
    return typeof data.title === "string" ? data.title.trim().slice(0, 160) : "";
  } catch {
    return "";
  }
}

async function fetchCaptionTracks(videoId: string): Promise<{
  tracks: CaptionTrack[];
  title: string;
  status: "ok" | "no_captions" | "blocked" | "unavailable";
}> {
  try {
    const playerRes = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": "en-US,en;q=0.9",
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "ANDROID",
            clientVersion: "20.10.38",
            hl: "en",
            gl: "US",
          },
        },
        videoId,
      }),
    });

    if (playerRes.status === 429 || playerRes.status === 403) {
      return { tracks: [], title: "", status: "blocked" };
    }
    if (!playerRes.ok) {
      return { tracks: [], title: "", status: "unavailable" };
    }

    const data = (await playerRes.json()) as {
      playabilityStatus?: { status?: string };
      videoDetails?: { title?: string };
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
    };

    const playStatus = String(data?.playabilityStatus?.status || "").toUpperCase();
    const title = typeof data?.videoDetails?.title === "string" ? data.videoDetails.title.trim().slice(0, 160) : "";
    const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;

    if (Array.isArray(tracks) && tracks.length > 0) {
      return { tracks, title, status: "ok" };
    }
    if (playStatus === "LOGIN_REQUIRED") {
      return { tracks: [], title, status: "blocked" };
    }
    if (playStatus === "ERROR" || playStatus === "UNPLAYABLE") {
      return { tracks: [], title, status: "unavailable" };
    }
    return { tracks: [], title, status: "no_captions" };
  } catch {
    return { tracks: [], title: "", status: "unavailable" };
  }
}

async function downloadTrackText(baseUrl: string): Promise<string[]> {
  const parsed = new URL(baseUrl);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "www.youtube.com" ||
    !parsed.pathname.startsWith("/api/timedtext")
  ) {
    return [];
  }

  // Try raw track URL first (supports timedtext format=3 XML directly)
  try {
    const res = await fetchWithTimeout(parsed.toString(), { method: "GET" }, 8000);
    if (res.ok) {
      const body = await res.text();
      if (body.trim().startsWith("{")) {
        const lines = parseJson3Events(JSON.parse(body));
        if (lines.length > 0) return lines;
      } else if (body.includes("<p") || body.includes("<text")) {
        const lines = parseXmlTranscript(body);
        if (lines.length > 0) return lines;
      }
    }
  } catch {
    // fall back to json3 query param
  }

  try {
    const jsonUrl = new URL(parsed.toString());
    jsonUrl.searchParams.set("fmt", "json3");
    const res = await fetchWithTimeout(jsonUrl.toString(), { method: "GET" }, 8000);
    if (res.ok) {
      const body = await res.text();
      if (body.trim().startsWith("{")) {
        return parseJson3Events(JSON.parse(body));
      }
      if (body.includes("<p") || body.includes("<text")) {
        return parseXmlTranscript(body);
      }
    }
  } catch {
    // ignored
  }
  return [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: buildCorsHeaders(req) });
  if (req.method !== "POST") return jsonResp(req, { ok: false, error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResp(req, { ok: false, code: "AUTH_REQUIRED", error: "Vui lòng đăng nhập để tải phụ đề YouTube." }, 401);
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return jsonResp(req, { ok: false, code: "AUTH_REQUIRED", error: "Phiên đăng nhập không hợp lệ." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey);

  const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return jsonResp(req, { ok: false, code: "AUTH_REQUIRED", error: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ." }, 401);
  }

  try {
    const payload = await req.json();
    const videoId = extractVideoId(String(payload?.video_id || payload?.url || ""));
    if (!videoId) {
      return jsonResp(req, { ok: false, code: "INVALID_URL", error: "Link hoặc mã video YouTube không hợp lệ." }, 400);
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const [oembedTitle, captionResult] = await Promise.all([
      fetchOEmbedTitle(canonicalUrl),
      fetchCaptionTracks(videoId),
    ]);
    const title = captionResult.title || oembedTitle || `YouTube (${videoId})`;

    const bestTrack = pickBestTrack(captionResult.tracks);
    if (!bestTrack || !bestTrack.baseUrl) {
      const code =
        captionResult.status === "blocked"
          ? "BLOCKED"
          : captionResult.status === "unavailable"
            ? "UNAVAILABLE"
            : "NO_CAPTIONS";
      const message =
        code === "BLOCKED"
          ? "YouTube hạn chế truy cập phụ đề tự động cho video này từ máy chủ."
          : code === "UNAVAILABLE"
            ? "Không thể truy cập video hoặc video không công khai."
            : "Video này chưa có phụ đề công khai.";
      return jsonResp(req, { ok: false, code, video_id: videoId, canonical_url: canonicalUrl, title, error: message }, 422);
    }

    const lines = await downloadTrackText(bestTrack.baseUrl);
    if (lines.length === 0) {
      return jsonResp(
        req,
        {
          ok: false,
          code: "EMPTY_CAPTIONS",
          video_id: videoId,
          canonical_url: canonicalUrl,
          title,
          error: "Không đọc được nội dung phụ đề từ YouTube.",
        },
        422
      );
    }

    const fullText = lines.join(" ").replace(/\s+([.,!?;:])/g, "$1").trim();
    const truncated = fullText.length > MAX_TRANSCRIPT_CHARS;
    const text = truncated ? fullText.slice(0, MAX_TRANSCRIPT_CHARS) : fullText;

    return jsonResp(req, {
      ok: true,
      video_id: videoId,
      canonical_url: canonicalUrl,
      title,
      language: bestTrack.languageCode || "unknown",
      is_auto: bestTrack.kind === "asr",
      line_count: lines.length,
      truncated,
      text,
    });
  } catch {
    return jsonResp(req, { ok: false, code: "SERVER_ERROR", error: "Yêu cầu không hợp lệ hoặc lỗi máy chủ." }, 500);
  }
});
