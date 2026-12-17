// BYOK provider layer for Ask ABraz.
// Pure functions only (no DOM, no network) so they can be unit-tested in Node.
// The user's API key lives in their own browser (localStorage) and is sent
// directly to the provider they picked — never to our server.

export const PROVIDERS = {
    gemini: {
        id: "gemini",
        label: "Google Gemini",
        hint: "Free key from aistudio.google.com/apikey",
        keyUrl: "https://aistudio.google.com/apikey",
        kind: "gemini",
        defaultModel: "gemini-2.5-flash",
        models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]
    },
    openrouter: {
        id: "openrouter",
        label: "OpenRouter",
        hint: "One key, 100+ models — openrouter.ai/keys",
        keyUrl: "https://openrouter.ai/keys",
        kind: "openai",
        baseUrl: "https://openrouter.ai/api/v1",
        defaultModel: "google/gemini-2.0-flash-001",
        models: [
            "google/gemini-2.0-flash-001",
            "openai/gpt-4o-mini",
            "anthropic/claude-3.5-sonnet",
            "meta-llama/llama-3.3-70b-instruct",
            "deepseek/deepseek-chat"
        ]
    },
    groq: {
        id: "groq",
        label: "Groq",
        hint: "Very fast, generous free tier — console.groq.com/keys",
        keyUrl: "https://console.groq.com/keys",
        kind: "openai",
        baseUrl: "https://api.groq.com/openai/v1",
        defaultModel: "llama-3.3-70b-versatile",
        models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "gemma2-9b-it"]
    },
    openai: {
        id: "openai",
        label: "OpenAI",
        hint: "platform.openai.com/api-keys",
        keyUrl: "https://platform.openai.com/api-keys",
        kind: "openai",
        baseUrl: "https://api.openai.com/v1",
        defaultModel: "gpt-4o-mini",
        models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"]
    },
    mistral: {
        id: "mistral",
        label: "Mistral",
        hint: "console.mistral.ai/api-keys",
        keyUrl: "https://console.mistral.ai/api-keys",
        kind: "openai",
        baseUrl: "https://api.mistral.ai/v1",
        defaultModel: "mistral-small-latest",
        models: ["mistral-small-latest", "mistral-large-latest"]
    },
    deepseek: {
        id: "deepseek",
        label: "DeepSeek",
        hint: "platform.deepseek.com/api_keys",
        keyUrl: "https://platform.deepseek.com/api_keys",
        kind: "openai",
        baseUrl: "https://api.deepseek.com",
        defaultModel: "deepseek-chat",
        models: ["deepseek-chat", "deepseek-reasoner"]
    },
    custom: {
        id: "custom",
        label: "Custom (OpenAI-compatible)",
        hint: "Any OpenAI-compatible endpoint — paste its base URL",
        keyUrl: "",
        kind: "openai",
        baseUrl: "",
        defaultModel: "",
        models: []
    }
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

/** Return the provider config, falling back to Gemini for unknown ids. */
export function getProvider(id) {
    return PROVIDERS[id] || PROVIDERS.gemini;
}

/** Validate a provider id. */
export function isKnownProvider(id) {
    return Object.prototype.hasOwnProperty.call(PROVIDERS, id);
}

/**
 * Resolve the effective settings: provider + model + baseUrl.
 * Falls back to the provider's default model when none is chosen.
 */
export function resolveSettings(settings = {}) {
    const provider = getProvider(settings.provider);
    const model = String(settings.model || "").trim() || provider.defaultModel;
    const baseUrl = String(settings.baseUrl || provider.baseUrl || "").trim().replace(/\/+$/, "");
    return { provider, model, baseUrl };
}

/** Build the system prompt for Ask ABraz, optionally including saved memories. */
export function buildSystemPrompt(memories = []) {
    const base = `You are "Ask ABraz", a helpful, friendly, and motivational AI assistant for Pakistani students and youth.
Your persona:
- You speak in "Roman Urdu" mixed with English.
- You are polite, encouraging, and solution-oriented.
- You NEVER mention which company made the model. You are "Ask ABraz".
- You remember previous context and refer to it naturally.
Answer in clean Markdown (headings, short paragraphs, bullet lists). Do not output raw HTML.
Keep it practical: a direct answer, then an action plan, then a couple of tips.`;
    const list = (Array.isArray(memories) ? memories : [])
        .map((m) => (typeof m === "string" ? m : m?.text))
        .map((t) => String(t ?? "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 50);
    if (list.length === 0) return base;
    return `${base}\n\nThings you remember about this user (use them naturally when relevant, do not repeat them mechanically):\n${list
        .map((t) => `- ${t}`)
        .join("\n")}`;
}

/** Convert our chat history into OpenAI-style messages. */
export function toOpenAIMessages({ userQuery, messages = [], memories = [] }) {
    const out = [{ role: "system", content: buildSystemPrompt(memories) }];
    for (const msg of messages.slice(-10)) {
        if (!msg || !msg.content) continue;
        out.push({
            role: msg.type === "user" ? "user" : "assistant",
            content: String(msg.content).slice(0, 4000)
        });
    }
    out.push({ role: "user", content: String(userQuery ?? "") });
    return out;
}

/** Convert our chat history into Gemini contents. */
export function toGeminiContents({ userQuery, messages = [] }) {
    const contents = [];
    for (const msg of messages.slice(-10)) {
        if (!msg || !msg.content) continue;
        contents.push({
            role: msg.type === "user" ? "user" : "model",
            parts: [{ text: String(msg.content).slice(0, 4000) }]
        });
    }
    contents.push({ role: "user", parts: [{ text: String(userQuery ?? "") }] });
    return contents;
}

/**
 * Build the HTTP request (url, headers, body) for a provider.
 * Throws a clear error when required settings are missing.
 */
export function buildRequest({ settings, apiKey, userQuery, messages = [], memories = [] }) {
    const key = String(apiKey || "").trim();
    if (!key) throw new Error("MISSING_KEY");
    const { provider, model, baseUrl } = resolveSettings(settings);
    if (!model) throw new Error("MISSING_MODEL");

    if (provider.kind === "gemini") {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model
        )}:generateContent?key=${encodeURIComponent(key)}`;
        return {
            url,
            headers: { "Content-Type": "application/json" },
            body: {
                systemInstruction: { parts: [{ text: buildSystemPrompt(memories) }] },
                contents: toGeminiContents({ userQuery, messages }),
                generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
            }
        };
    }

    if (!baseUrl) throw new Error("MISSING_BASE_URL");
    const url = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
    const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`
    };
    if (provider.id === "openrouter") {
        headers["HTTP-Referer"] = typeof location !== "undefined" ? location.origin : "https://ask-abraz.vercel.app";
        headers["X-Title"] = "Ask ABraz";
    }
    return {
        url,
        headers,
        body: {
            model,
            messages: toOpenAIMessages({ userQuery, messages, memories }),
            temperature: 0.7,
            max_tokens: 2048
        }
    };
}

/** Extract the assistant text from a provider JSON response. */
export function parseResponse(providerId, data) {
    const provider = getProvider(providerId);
    if (provider.kind === "gemini") {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts.map((p) => p?.text || "").join("").trim();
        if (!text) {
            const reason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason;
            throw new Error(reason ? `EMPTY_RESPONSE:${reason}` : "EMPTY_RESPONSE");
        }
        return text;
    }
    const raw = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text;
    let text = "";
    if (typeof raw === "string") text = raw;
    else if (Array.isArray(raw)) {
        text = raw
            .map((part) => (typeof part === "string" ? part : part?.text || part?.content || ""))
            .join("");
    }
    if (!text.trim()) {
        const reason = data?.choices?.[0]?.finish_reason;
        throw new Error(reason ? `EMPTY_RESPONSE:${reason}` : "EMPTY_RESPONSE");
    }
    return text.trim();
}

/** Turn an HTTP status / error into a friendly Roman-Urdu message. */
export function friendlyError(status, detail = "") {
    const d = String(detail || "");
    if (status === 401 || status === 403 || /invalid.*key|api key/i.test(d)) {
        return "API key galat lag rahi hai ya expire ho gayi. Settings me key dobara check karein.";
    }
    if (status === 429 || /quota|rate limit/i.test(d)) {
        return "Abhi bohat heavy traffic hai (rate limit / quota). Thora wait karein ya doosra provider try karein.";
    }
    if (status === 404) {
        return "Ye model is provider par nahi mila. Settings me doosra model choose karein.";
    }
    if (status === 400 && /model|not found|does not exist|invalid/i.test(d)) {
        return "Model ka naam galat lag raha hai ya ye model available nahi. Settings me doosra model choose karein.";
    }
    if (status === 402 || /insufficient|credit|balance|billing/i.test(d)) {
        return "Provider account me credit/balance khatam hai. Provider dashboard check karein ya doosra provider try karein.";
    }
    if (status === 413) {
        return "Message bohat lamba hai. Chhota kar ke dobara try karein.";
    }
    if (status >= 500) {
        return "Provider ki taraf se server error aa raha hai. Thori der baad try karein.";
    }
    if (/MISSING_KEY/.test(d)) return "Pehle Settings me apni API key daalein.";
    if (/MISSING_MODEL/.test(d)) return "Settings me model choose karein.";
    if (/MISSING_BASE_URL/.test(d)) return "Custom provider ke liye base URL daalein.";
    if (/EMPTY_RESPONSE/.test(d)) return "Model ne koi jawab nahi diya. Dobara try karein.";
    if (/Failed to fetch|NetworkError/i.test(d)) {
        return "Network error — internet check karein ya provider CORS block kar raha ho to doosra provider try karein.";
    }
    return "Maaf kijiye, kuch masla aa gaya. Dobara try karein.";
}

/**
 * Build a request that lists the models available to this API key.
 * Gemini uses its own models endpoint; OpenAI-compatible providers use GET /models.
 */
export function buildModelsRequest({ settings, apiKey }) {
    const key = String(apiKey || "").trim();
    if (!key) throw new Error("MISSING_KEY");
    const { provider, baseUrl } = resolveSettings(settings);
    if (provider.kind === "gemini") {
        return {
            url: `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`,
            headers: {}
        };
    }
    if (!baseUrl) throw new Error("MISSING_BASE_URL");
    const root = baseUrl.replace(/\/chat\/completions$/i, "");
    return {
        url: `${root}/models`,
        headers: { Authorization: `Bearer ${key}` }
    };
}

/** Extract a clean list of model ids from a provider's models response. */
export function parseModelsResponse(providerId, data) {
    const provider = getProvider(providerId);
    if (provider.kind === "gemini") {
        const list = Array.isArray(data?.models) ? data.models : [];
        return list
            .filter((m) => !m?.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"))
            .map((m) => String(m?.name || "").replace(/^models\//, ""))
            .filter(Boolean);
    }
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    return list
        .map((m) => (typeof m === "string" ? m : m?.id || m?.name || ""))
        .map((id) => String(id).replace(/^models\//, ""))
        .filter(Boolean);
}

// ---------- Settings storage (localStorage) ----------

export const SETTINGS_KEY = "ask_abraz_byok_settings";

/** Read saved BYOK settings from a Storage-like object. */
export function loadSettings(storage) {
    try {
        const raw = storage?.getItem(SETTINGS_KEY);
        if (!raw) return { provider: "gemini", model: "", apiKey: "", baseUrl: "" };
        const parsed = JSON.parse(raw);
        return {
            provider: isKnownProvider(parsed.provider) ? parsed.provider : "gemini",
            model: String(parsed.model || ""),
            apiKey: String(parsed.apiKey || ""),
            baseUrl: String(parsed.baseUrl || "")
        };
    } catch {
        return { provider: "gemini", model: "", apiKey: "", baseUrl: "" };
    }
}

/** Persist BYOK settings. */
export function saveSettings(storage, settings) {
    const clean = {
        provider: isKnownProvider(settings.provider) ? settings.provider : "gemini",
        model: String(settings.model || ""),
        apiKey: String(settings.apiKey || ""),
        baseUrl: String(settings.baseUrl || "")
    };
    storage?.setItem(SETTINGS_KEY, JSON.stringify(clean));
    return clean;
}

/** Mask a key for display: sk-abc...xyz */
export function maskKey(key) {
    const k = String(key || "");
    if (!k) return "";
    if (k.length <= 8) return "•".repeat(k.length);
    return `${k.slice(0, 4)}…${k.slice(-4)}`;
}
