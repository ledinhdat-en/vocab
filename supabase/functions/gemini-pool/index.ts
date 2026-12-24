import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_MODEL = "gemini-3.8-flash";
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const ALLOWED_MODELS = new Set([DEFAULT_MODEL, ...FALLBACK_MODELS]);
const MAX_INPUT_CHARS = 16000;
const MAX_SYSTEM_CHARS = 12000;
const MAX_KEY_ATTEMPTS = 2;
const UPSTREAM_TIMEOUT_MS = 25000;
const UPSTREAM_VIDEO_TIMEOUT_MS = 35000;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const DAILY_REQUEST_LIMIT = Math.max(1, Number(Deno.env.get("AI_DAILY_LIMIT") || "40"));

function normalizeYouTubeUrl(raw: unknown): string | null {
  const input = String(raw || "").trim();
  if (!input) return null;
  if (YOUTUBE_ID_RE.test(input)) return `https://www.youtube.com/watch?v=${input}`;
  try {
    const u = new URL(input);
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    let id = "";
    if (host === "youtu.be") {
      id = u.pathname.split("/").filter(Boolean)[0] || "";
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
      else {
        const parts = u.pathname.split("/").filter(Boolean);
        if (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live" || parts[0] === "v") {
          id = parts[1] || "";
        }
      }
    }
    return YOUTUBE_ID_RE.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
  } catch {
    return null;
  }
}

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

function getLAToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getNextLAMidnightISO(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
}

function jsonResp(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...buildCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function callGemini(
  apiKey: string,
  model: string,
  prompt: string,
  systemInstruction?: string,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  youtubeUrl?: string,
  jsonMode = true
): Promise<Response> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const parts: Record<string, unknown>[] = [];
  if (youtubeUrl) {
    parts.push({ fileData: { mimeType: "video/*", fileUri: youtubeUrl } });
  }
  parts.push({ text: prompt });
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts }],
    ...(jsonMode
      ? { generationConfig: { responseMimeType: "application/json", maxOutputTokens: 8192 } }
      : {}),
  };
  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: buildCorsHeaders(req) });
  if (req.method !== "POST") return jsonResp(req, { ok: false, error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResp(req, { ok: false, error: "Vui lòng đăng nhập để sử dụng Pool Gemini." }, 401);
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return jsonResp(req, { ok: false, error: "Phiên đăng nhập không hợp lệ." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey);

  // Strict server-side user authentication check
  const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return jsonResp(req, { ok: false, error: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ." }, 401);
  }
  const userId = userData.user.id;

  try {
    const payload = await req.json();
    const action = payload.action || "generate";

    // --- 1. NHẬN KEY HIẾN TẶNG (authenticated only) ---
    if (action === "donate") {
      const apiKey = String(payload.api_key || "").trim();
      const donorName = String(payload.donor_name || "anonymous").trim().slice(0, 40) || "anonymous";
      if (apiKey.length < 20 || apiKey.length > 256) {
        return jsonResp(req, { ok: false, error: "API key không hợp lệ." }, 400);
      }

      let verified = false;
      let lastStatus = 0;
      for (const testModel of [DEFAULT_MODEL, ...FALLBACK_MODELS]) {
        try {
          const testRes = await callGemini(apiKey, testModel, 'Return {"ok":true}', undefined, 8000);
          if (testRes.ok) {
            verified = true;
            break;
          }
          lastStatus = testRes.status;
          if (testRes.status === 401 || testRes.status === 403 || testRes.status === 400) break;
        } catch {
          lastStatus = 504;
        }
      }
      if (!verified) {
        return jsonResp(req, { ok: false, error: `Key không hoạt động hoặc tạm quá tải (HTTP ${lastStatus || 504}).` }, 400);
      }

      const { error } = await supabase
        .from("shared_gemini_keys")
        .insert({ api_key: apiKey, donor_name: donorName, is_active: true });

      if (error) {
        if (error.code === "23505") return jsonResp(req, { ok: false, error: "Key này đã có trong pool rồi." }, 409);
        return jsonResp(req, { ok: false, error: "Không thể lưu key vào pool lúc này." }, 500);
      }
      return jsonResp(req, { ok: true, message: "Cảm ơn bạn! Key đã được thêm vào pool chung." });
    }

    // --- 2. GỌI AI QUA POOL CHUNG (authenticated + per-user daily quota) ---
    const prompt = String(payload.prompt || "").trim();
    const system = payload.system ? String(payload.system).trim() : undefined;
    const requestedRaw = String(payload.model || DEFAULT_MODEL).trim();
    const requestedModel = ALLOWED_MODELS.has(requestedRaw) ? requestedRaw : DEFAULT_MODEL;
    const taskType = String(payload.task_type || "general").slice(0, 60);
    const jsonMode =
      payload.json_mode !== false &&
      taskType !== "explain_word" &&
      taskType !== "explain_mistake";
    const hasRawYoutube = payload.youtube_url !== undefined && payload.youtube_url !== null && String(payload.youtube_url).trim() !== "";
    const youtubeUrl = hasRawYoutube ? normalizeYouTubeUrl(payload.youtube_url) : undefined;
    if (hasRawYoutube && !youtubeUrl) {
      return jsonResp(req, { ok: false, error: "Link video YouTube không hợp lệ." }, 400);
    }

    if (!prompt) return jsonResp(req, { ok: false, error: "Thiếu nội dung prompt." }, 400);
    if (prompt.length > MAX_INPUT_CHARS) {
      return jsonResp(req, { ok: false, error: `Nội dung quá dài (tối đa ${MAX_INPUT_CHARS} ký tự).` }, 400);
    }
    if (system && system.length > MAX_SYSTEM_CHARS) {
      return jsonResp(req, { ok: false, error: `System prompt quá dài (tối đa ${MAX_SYSTEM_CHARS} ký tự).` }, 400);
    }

    // Check per-user daily quota in ai_usage_logs
    const startOfDayUTC = new Date();
    startOfDayUTC.setUTCHours(0, 0, 0, 0);
    const { count: usedToday } = await supabase
      .from("ai_usage_logs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "success")
      .gte("created_at", startOfDayUTC.toISOString());

    if ((usedToday || 0) >= DAILY_REQUEST_LIMIT) {
      await supabase.from("ai_usage_logs").insert({
        user_id: userId,
        provider: "pool_gemini",
        model: requestedModel,
        task_type: taskType,
        status: "rate_limited",
      });
      return jsonResp(req, { ok: false, error: `Bạn đã đạt giới hạn ${DAILY_REQUEST_LIMIT} lượt AI/ngày.` }, 429);
    }

    const todayLA = getLAToday();
    const nowISO = new Date().toISOString();

    const { data: keys, error: fetchErr } = await supabase
      .from("shared_gemini_keys")
      .select("*")
      .eq("is_active", true);

    if (fetchErr) return jsonResp(req, { ok: false, error: "Không thể truy cập pool key." }, 500);
    if (!keys || keys.length === 0) {
      return jsonResp(req, { ok: false, error: "Pool hiện chưa có key nào hoạt động." }, 503);
    }

    const available = keys
      .map((k) => ({
        ...k,
        eff_requests: k.quota_date === todayLA ? (k.requests_today || 0) : 0,
      }))
      .filter((k) => !k.cooldown_until || k.cooldown_until <= nowISO)
      .sort((a, b) => {
        if (a.eff_requests !== b.eff_requests) return a.eff_requests - b.eff_requests;
        return String(a.last_used_at || "").localeCompare(String(b.last_used_at || ""));
      });

    if (available.length === 0) {
      return jsonResp(req, { ok: false, error: "Tất cả key trong pool đang nghỉ hoặc hết lượt hôm nay. Thử lại sau nhé." }, 429);
    }

    const modelChain = [
      requestedModel,
      ...FALLBACK_MODELS.filter((m) => m !== requestedModel),
    ];

    let lastError = "Không thể kết nối Gemini.";
    const candidates = available.slice(0, MAX_KEY_ATTEMPTS);

    for (const modelToTry of modelChain) {
      let skipModelOnHighDemand = false;

      for (const keyRow of candidates) {
        let res: Response;
        try {
          res = await callGemini(
            keyRow.api_key,
            modelToTry,
            prompt,
            system,
            youtubeUrl ? UPSTREAM_VIDEO_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS,
            youtubeUrl || undefined,
            jsonMode
          );
        } catch (err) {
          const isTimeout = err instanceof Error && err.name === "AbortError";
          lastError = isTimeout ? `Timeout (${modelToTry})` : "Network error";
          await supabase
            .from("shared_gemini_keys")
            .update({ last_error: lastError })
            .eq("id", keyRow.id);
          if (isTimeout) {
            skipModelOnHighDemand = true;
            break;
          }
          continue;
        }

        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
          const um = data?.usageMetadata || {};
          await Promise.all([
            supabase
              .from("shared_gemini_keys")
              .update({
                requests_today: keyRow.eff_requests + 1,
                quota_date: todayLA,
                last_used_at: nowISO,
                cooldown_until: null,
                rpm_strikes: 0,
                last_error: null,
              })
              .eq("id", keyRow.id),
            supabase.from("ai_usage_logs").insert({
              user_id: userId,
              provider: "pool_gemini",
              model: modelToTry,
              task_type: taskType,
              input_tokens: um.promptTokenCount ?? null,
              output_tokens: um.candidatesTokenCount ?? null,
              status: "success",
            }),
          ]);

          return jsonResp(req, {
            ok: true,
            text,
            model: modelToTry,
            ...(modelToTry !== requestedModel ? { fallback_from: requestedModel } : {}),
          });
        }

        const errText = (await res.text()).slice(0, 300);
        lastError = `HTTP ${res.status} (${modelToTry})`;

        if (res.status === 401 || res.status === 403) {
          await supabase
            .from("shared_gemini_keys")
            .update({ is_active: false, last_error: `Auth ${res.status}: ${errText}` })
            .eq("id", keyRow.id);
        } else if (res.status === 429) {
          const isDaily = /day|daily|rpd|per_day/i.test(errText);
          const strikes = (keyRow.rpm_strikes || 0) + 1;
          const cooldownMs = strikes >= 3 ? 15 * 60 * 1000 : 65 * 1000;
          const cooldownUntil = isDaily
            ? getNextLAMidnightISO()
            : new Date(Date.now() + cooldownMs).toISOString();

          await supabase
            .from("shared_gemini_keys")
            .update({
              cooldown_until: cooldownUntil,
              rpm_strikes: isDaily ? 0 : strikes,
              last_error: `429: ${errText}`,
            })
            .eq("id", keyRow.id);
        } else if (res.status === 503 || res.status === 504 || res.status === 500 || res.status === 404) {
          await supabase
            .from("shared_gemini_keys")
            .update({ last_error: `HTTP ${res.status}: ${errText}` })
            .eq("id", keyRow.id);
          skipModelOnHighDemand = true;
          break;
        } else if (res.status === 400 && youtubeUrl) {
          // Model may not support YouTube fileData; try next fallback model
          await supabase
            .from("shared_gemini_keys")
            .update({ last_error: `HTTP 400 (video): ${errText}` })
            .eq("id", keyRow.id);
          skipModelOnHighDemand = true;
          break;
        } else {
          await supabase
            .from("shared_gemini_keys")
            .update({ last_error: `HTTP ${res.status}: ${errText}` })
            .eq("id", keyRow.id);
        }
      }

      if (skipModelOnHighDemand) continue;
    }

    await supabase.from("ai_usage_logs").insert({
      user_id: userId,
      provider: "pool_gemini",
      model: requestedModel,
      task_type: taskType,
      status: "error",
    });

    return jsonResp(req, { ok: false, error: `Pool tạm bận (${lastError}). Vui lòng thử lại sau.` }, 502);
  } catch {
    return jsonResp(req, { ok: false, error: "Yêu cầu không hợp lệ hoặc lỗi máy chủ." }, 500);
  }
});
