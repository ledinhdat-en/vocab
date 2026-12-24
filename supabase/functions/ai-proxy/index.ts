// Supabase Edge Function: Hardened AI Proxy (PRD §29–30)
// Deploy with: supabase functions deploy ai-proxy --no-verify-jwt=false
// Required secrets (set via `supabase secrets set`):
//   GEMINI_API_KEY
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY (server-side only, strictly for ai_usage_logs inserts)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const DAILY_REQUEST_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') || '40');
const MAX_PROMPT_CHARS = 16000;
const ALLOWED_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' });

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json(401, { ok: false, error: 'Missing Authorization header' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const geminiKey = Deno.env.get('GEMINI_API_KEY') || '';

  if (!supabaseUrl || !anonKey || !geminiKey) {
    return json(503, { ok: false, error: 'AI proxy is not configured on the server.' });
  }

  // Verify user JWT strictly
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return json(401, { ok: false, error: 'Invalid or expired authentication token.' });
  }
  const userId = userData.user.id;

  // Validate JSON body & payload bounds
  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(400, { ok: false, error: 'Invalid JSON request body.' });
  }

  const prompt = String(payload.prompt || '').trim();
  const system = String(payload.system || '').trim();
  const requestedModel = String(payload.model || 'gemini-3.8-flash');
  const taskType = String(payload.task_type || 'general').slice(0, 60);
  const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : 'gemini-3.8-flash';

  if (!prompt || prompt.length > MAX_PROMPT_CHARS || system.length > 12000) {
    return json(400, { ok: false, error: 'Prompt missing or exceeds server size limit.' });
  }

  // Enforce server-side daily quota via ai_usage_logs
  const adminClient = serviceKey ? createClient(supabaseUrl, serviceKey) : null;
  if (adminClient) {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const { count } = await adminClient
      .from('ai_usage_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'success')
      .gte('created_at', startOfDay.toISOString());

    if ((count || 0) >= DAILY_REQUEST_LIMIT) {
      await adminClient.from('ai_usage_logs').insert({
        user_id: userId,
        provider: 'pool_gemini',
        model,
        task_type: taskType,
        status: 'rate_limited',
      });
      return json(429, { ok: false, error: 'Bạn đã đạt giới hạn yêu cầu AI trong ngày.' });
    }
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiKey,
      },
      body: JSON.stringify({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 4000,
        },
      }),
    });

    if (!res.ok) {
      if (adminClient) {
        await adminClient.from('ai_usage_logs').insert({
          user_id: userId,
          provider: 'pool_gemini',
          model,
          task_type: taskType,
          status: 'error',
        });
      }
      return json(res.status === 429 ? 429 : 502, {
        ok: false,
        error: `Upstream AI provider error (HTTP ${res.status}).`,
      });
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p: { text?: string }) => p.text || '').join('').trim();
    const um = data?.usageMetadata || {};

    if (adminClient) {
      await adminClient.from('ai_usage_logs').insert({
        user_id: userId,
        provider: 'pool_gemini',
        model,
        task_type: taskType,
        input_tokens: um.promptTokenCount ?? null,
        output_tokens: um.candidatesTokenCount ?? null,
        status: 'success',
      });
    }

    return json(200, { ok: true, model, text });
  } catch {
    return json(502, { ok: false, error: 'Failed to reach upstream AI provider.' });
  }
});
