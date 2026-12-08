// ============================================================================
// MODULE MULTI-IA UNIFIÉ — PetitGateauTrading (Node.js 22+, 0 dépendance npm)
// Supporte nativement :
//   - gemini            (Google AI Studio — gratuit recommandé)
//   - groq              (Groq Cloud — gratuit & ultra-rapide)
//   - mistral           (Mistral AI — français, tier gratuit disponible)
//   - openai            (OpenAI GPT-4.1-mini / GPT-4o)
//   - anthropic         (Anthropic Claude Sonnet / Haiku)
//   - openrouter        (OpenRouter — DeepSeek, Qwen, Claude, GPT...)
//   - openai_compatible (Toute API compatible OpenAI via AI_BASE_URL)
//   - none              (0 € / 0 IA : moteur quantitatif 100% déterministe)
// ============================================================================

export const SUPPORTED_PROVIDERS = [
  'auto',
  'gemini',
  'groq',
  'mistral',
  'openai',
  'anthropic',
  'openrouter',
  'openai_compatible',
  'none'
];

export const ENV_KEY_BY_PROVIDER = {
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  openai_compatible: 'AI_API_KEY'
};

const DEFAULT_MODELS = {
  gemini: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-flash-lite-latest'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  mistral: ['mistral-small-latest', 'mistral-medium-latest'],
  openai: ['gpt-4.1-mini', 'gpt-4o-mini'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
  openrouter: ['google/gemini-2.5-flash', 'deepseek/deepseek-chat-v3-0324:free'],
  openai_compatible: ['gpt-4o-mini']
};

const OPENAI_STYLE_ENDPOINTS = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions'
};

const TRANSIENT_COOLDOWN_MS = 15 * 60 * 1000; // 15 min de quarantaine si 503/surcharge

export function resolveAiConfig(env = process.env) {
  const rawProvider = String(env.AI_PROVIDER || 'auto').trim().toLowerCase();
  const customModel = String(env.AI_MODEL || '').trim();
  const customBaseUrl = String(env.AI_BASE_URL || '').trim().replace(/\/+$/, '');

  let provider = rawProvider;
  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    console.warn(`[AI] AI_PROVIDER="${rawProvider}" inconnu -> bascule sur "auto".`);
    provider = 'auto';
  }

  if (provider === 'none') {
    return { provider: 'none', apiKey: '', models: [], baseUrl: '', enabled: false };
  }

  const keys = Object.fromEntries(
    Object.entries(ENV_KEY_BY_PROVIDER).map(([p, envVar]) => [p, String(env[envVar] || '').trim()])
  );
  keys.generic = String(env.AI_API_KEY || '').trim();

  if (provider === 'auto') {
    if (keys.gemini) provider = 'gemini';
    else if (keys.groq) provider = 'groq';
    else if (keys.mistral) provider = 'mistral';
    else if (keys.openai) provider = 'openai';
    else if (keys.anthropic) provider = 'anthropic';
    else if (keys.openrouter) provider = 'openrouter';
    else if (customBaseUrl && keys.generic) provider = 'openai_compatible';
    else return { provider: 'none', apiKey: '', models: [], baseUrl: '', enabled: false };
  }

  const apiKey = keys[provider] || keys.generic || '';
  if (!apiKey) {
    return { provider, apiKey: '', models: [], baseUrl: customBaseUrl, enabled: false };
  }

  const baseModels = DEFAULT_MODELS[provider] || [];
  const models = customModel
    ? [customModel, ...baseModels.filter(m => m !== customModel)]
    : [...baseModels];

  let baseUrl = OPENAI_STYLE_ENDPOINTS[provider] || '';
  if (provider === 'openai_compatible') {
    if (!customBaseUrl) {
      return { provider, apiKey: '', models: [], baseUrl: '', enabled: false };
    }
    baseUrl = customBaseUrl.endsWith('/chat/completions')
      ? customBaseUrl
      : `${customBaseUrl}/chat/completions`;
  }

  return { provider, apiKey, models, baseUrl, enabled: true };
}

export function extractJsonObject(rawText) {
  const cleaned = String(rawText || '').replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  if (!cleaned) throw new Error('Réponse IA vide');
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error(`JSON introuvable dans la réponse IA: ${cleaned.slice(0, 120)}`);
  }
}

async function callSingleModel({ provider, apiKey, baseUrl, model, prompt, systemInstruction, historyTurns, temperature, jsonMode, maxTokens, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const contents = Array.isArray(historyTurns) && historyTurns.length > 0
        ? [
            ...historyTurns.map(t => ({
              role: t.role === 'model' || t.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: String(t.text || '') }]
            })),
            { role: 'user', parts: [{ text: String(prompt || '') }] }
          ]
        : [{ parts: [{ text: String(prompt || '') }] }];

      const generationConfig = { temperature };
      if (jsonMode) generationConfig.responseMimeType = 'application/json';
      const payload = { contents, generationConfig };
      if (systemInstruction) {
        payload.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        const err = new Error(`HTTP ${res.status} (gemini/${model}): ${txt.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.filter(p => !p.thought && p.text).map(p => p.text).join('').trim();
      return { text, model: `gemini/${model}` };
    }

    if (provider === 'anthropic') {
      const url = 'https://api.anthropic.com/v1/messages';
      const messages = [];
      if (Array.isArray(historyTurns) && historyTurns.length > 0) {
        for (const t of historyTurns) {
          messages.push({
            role: t.role === 'model' || t.role === 'assistant' ? 'assistant' : 'user',
            content: String(t.text || '')
          });
        }
      }
      const userPrompt = jsonMode
        ? `${prompt}\n\nIMPORTANT: Réponds UNIQUEMENT par un objet JSON valide, sans texte autour ni balises markdown.`
        : String(prompt || '');
      messages.push({ role: 'user', content: userPrompt });

      const payload = {
        model,
        max_tokens: maxTokens || (jsonMode ? 2500 : 1200),
        temperature,
        messages
      };
      if (systemInstruction) payload.system = String(systemInstruction);

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        const err = new Error(`HTTP ${res.status} (anthropic/${model}): ${txt.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      const data = await res.json();
      const text = (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
      return { text, model: `anthropic/${model}` };
    }

    // OpenAI / Groq / Mistral / OpenRouter / OpenAI-compatible
    const messages = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: String(systemInstruction) });
    }
    if (Array.isArray(historyTurns) && historyTurns.length > 0) {
      for (const t of historyTurns) {
        messages.push({
          role: t.role === 'model' || t.role === 'assistant' ? 'assistant' : 'user',
          content: String(t.text || '')
        });
      }
    }
    messages.push({ role: 'user', content: String(prompt || '') });

    const payload = { model, messages, temperature };
    if (maxTokens) payload.max_tokens = maxTokens;
    if (jsonMode && provider !== 'openrouter') {
      payload.response_format = { type: 'json_object' };
    }

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    };
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://github.com/PetitGateauTrading';
      headers['X-Title'] = 'PetitGateauTrading';
    }

    const res = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status} (${provider}/${model}): ${txt.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    return { text, model: `${provider}/${model}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateDecisionJson({ prompt, quotaCtx = null, tag = 'BOT', timeoutMs = 20000, env = process.env }) {
  const cfg = resolveAiConfig(env);
  if (!cfg.enabled || cfg.models.length === 0) {
    return { ok: false, reason: 'AI_DISABLED', provider: cfg.provider };
  }

  const exhausted = quotaCtx?.state?.exhausted || {};
  if (quotaCtx?.state && !quotaCtx.state.transient503) quotaCtx.state.transient503 = {};
  const transient503 = quotaCtx?.state?.transient503 || {};

  for (const model of cfg.models) {
    const key = `${cfg.provider}:${model}`;
    if (exhausted[key] || exhausted[model]) {
      console.log(`[${tag}] Skip ${key} (quota 429 déjà atteint)`);
      continue;
    }
    const last503 = Number(transient503[key] || transient503[model] || 0);
    if (last503 > 0 && (Date.now() - last503) < TRANSIENT_COOLDOWN_MS) {
      console.log(`[${tag}] Skip ${key} (surcharge 503 récente < 15 min)`);
      continue;
    }
    try {
      const { text, model: usedModel } = await callSingleModel({
        provider: cfg.provider,
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        model,
        prompt,
        systemInstruction: 'Tu es un gérant de portefeuille quantitatif discipliné. Réponds exclusivement en JSON valide.',
        temperature: 0.1,
        jsonMode: true,
        timeoutMs
      });
      const parsed = extractJsonObject(text);
      if (quotaCtx?.state?.transient503?.[key]) {
        delete quotaCtx.state.transient503[key];
        quotaCtx.dirty = true;
      }
      console.log(`[${tag}] Décision IA obtenue via ${usedModel}`);
      return { ok: true, data: parsed, model: usedModel, provider: cfg.provider };
    } catch (e) {
      console.warn(`[${tag}] Échec ${key}: ${e.message}`);
      const msg = String(e.message || '');
      const isQuota = e.status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate_limit/i.test(msg);
      const isOverload = e.status === 503 || e.status === 529 || /503|529|UNAVAILABLE|overloaded|aborted/i.test(msg);
      if (quotaCtx?.state) {
        if (isQuota) {
          quotaCtx.state.exhausted[key] = new Date().toISOString();
          quotaCtx.dirty = true;
        } else if (isOverload) {
          quotaCtx.state.transient503[key] = Date.now();
          quotaCtx.dirty = true;
        }
      }
    }
  }
  return { ok: false, reason: 'ALL_MODELS_FAILED', provider: cfg.provider };
}

export async function generateText({
  prompt,
  systemInstruction = '',
  historyTurns = [],
  temperature = 0.4,
  maxTokens = null,
  quotaCtx = null,
  tag = 'AI',
  timeoutMs = 30000,
  env = process.env
}) {
  const cfg = resolveAiConfig(env);
  if (!cfg.enabled || cfg.models.length === 0) {
    return { ok: false, text: '', model: 'none', provider: cfg.provider };
  }

  const exhausted = quotaCtx?.state?.exhausted || {};
  for (const model of cfg.models) {
    const key = `${cfg.provider}:${model}`;
    if (exhausted[key] || exhausted[model]) continue;
    try {
      const { text, model: usedModel } = await callSingleModel({
        provider: cfg.provider,
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        model,
        prompt,
        systemInstruction,
        historyTurns,
        temperature,
        jsonMode: false,
        maxTokens,
        timeoutMs
      });
      if (text && text.length > 0) {
        return { ok: true, text, model: usedModel, provider: cfg.provider };
      }
    } catch (e) {
      console.warn(`[${tag}] Échec texte ${key}: ${e.message}`);
      const msg = String(e.message || '');
      if (quotaCtx?.state && (e.status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate_limit/i.test(msg))) {
        quotaCtx.state.exhausted[key] = new Date().toISOString();
        quotaCtx.dirty = true;
      }
    }
  }
  return { ok: false, text: '', model: 'fallback', provider: cfg.provider };
}
