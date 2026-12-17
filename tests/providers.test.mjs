import test from "node:test";
import assert from "node:assert/strict";
import {
    PROVIDERS,
    PROVIDER_IDS,
    getProvider,
    isKnownProvider,
    resolveSettings,
    buildSystemPrompt,
    toOpenAIMessages,
    toGeminiContents,
    buildRequest,
    parseResponse,
    friendlyError,
    loadSettings,
    saveSettings,
    maskKey,
    buildModelsRequest,
    parseModelsResponse,
    SETTINGS_KEY
} from "../providers.js";

function fakeStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k)
    };
}

test("provider registry includes gemini, openrouter, groq and custom", () => {
    for (const id of ["gemini", "openrouter", "groq", "openai", "mistral", "deepseek", "custom"]) {
        assert.ok(PROVIDER_IDS.includes(id), `missing ${id}`);
        assert.ok(PROVIDERS[id].label);
    }
});

test("getProvider falls back to gemini for unknown ids", () => {
    assert.equal(getProvider("nope").id, "gemini");
    assert.equal(isKnownProvider("nope"), false);
    assert.equal(isKnownProvider("groq"), true);
});

test("resolveSettings uses provider default model when none chosen", () => {
    const r = resolveSettings({ provider: "groq", model: "" });
    assert.equal(r.model, "llama-3.3-70b-versatile");
    assert.equal(r.baseUrl, "https://api.groq.com/openai/v1");
});

test("resolveSettings strips trailing slashes from baseUrl", () => {
    const r = resolveSettings({ provider: "custom", model: "x", baseUrl: "https://api.example.com/v1///" });
    assert.equal(r.baseUrl, "https://api.example.com/v1");
});

test("buildRequest throws MISSING_KEY without a key", () => {
    assert.throws(() => buildRequest({ settings: { provider: "gemini" }, apiKey: "", userQuery: "hi" }), /MISSING_KEY/);
});

test("buildRequest builds a Gemini generateContent request", () => {
    const req = buildRequest({
        settings: { provider: "gemini", model: "gemini-2.5-flash" },
        apiKey: "test-key",
        userQuery: "Salam",
        messages: [{ type: "user", content: "hi" }, { type: "ai", content: "hello" }]
    });
    assert.ok(req.url.includes("generativelanguage.googleapis.com"));
    assert.ok(req.url.includes("gemini-2.5-flash"));
    assert.ok(req.url.includes("key=test-key"));
    assert.equal(req.body.contents.at(-1).parts[0].text, "Salam");
    assert.equal(req.body.contents[0].role, "user");
    assert.equal(req.body.contents[1].role, "model");
});

test("buildRequest builds an OpenAI-compatible request for Groq", () => {
    const req = buildRequest({
        settings: { provider: "groq", model: "llama-3.3-70b-versatile" },
        apiKey: "gsk_test",
        userQuery: "Hello",
        messages: []
    });
    assert.equal(req.url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(req.headers.Authorization, "Bearer gsk_test");
    assert.equal(req.body.model, "llama-3.3-70b-versatile");
    assert.equal(req.body.messages[0].role, "system");
    assert.equal(req.body.messages.at(-1).content, "Hello");
});

test("buildRequest adds OpenRouter attribution headers", () => {
    const req = buildRequest({
        settings: { provider: "openrouter", model: "openai/gpt-4o-mini" },
        apiKey: "sk-or-test",
        userQuery: "hi"
    });
    assert.equal(req.headers["X-Title"], "Ask ABraz");
    assert.ok(req.headers["HTTP-Referer"]);
});

test("buildRequest rejects custom provider without baseUrl", () => {
    assert.throws(
        () => buildRequest({ settings: { provider: "custom", model: "m", baseUrl: "" }, apiKey: "k", userQuery: "hi" }),
        /MISSING_BASE_URL/
    );
});

test("buildSystemPrompt describes the Ask ABraz persona", () => {
    const p = buildSystemPrompt();
    assert.ok(p.includes("Ask ABraz"));
    assert.ok(p.includes("Roman Urdu"));
});

test("toOpenAIMessages maps ai messages to assistant role", () => {
    const msgs = toOpenAIMessages({
        userQuery: "q",
        messages: [{ type: "user", content: "a" }, { type: "ai", content: "b" }]
    });
    assert.deepEqual(msgs.map((m) => m.role), ["system", "user", "assistant", "user"]);
});

test("toGeminiContents maps ai messages to model role", () => {
    const c = toGeminiContents({ userQuery: "q", messages: [{ type: "ai", content: "b" }] });
    assert.equal(c[0].role, "model");
    assert.equal(c.at(-1).role, "user");
});

test("parseResponse extracts Gemini text", () => {
    const text = parseResponse("gemini", { candidates: [{ content: { parts: [{ text: "Salam!" }] } }] });
    assert.equal(text, "Salam!");
});

test("parseResponse extracts OpenAI-compatible text", () => {
    const text = parseResponse("groq", { choices: [{ message: { content: "Hi there" } }] });
    assert.equal(text, "Hi there");
});

test("parseResponse throws on empty response", () => {
    assert.throws(() => parseResponse("gemini", { candidates: [] }), /EMPTY_RESPONSE/);
    assert.throws(() => parseResponse("groq", { choices: [] }), /EMPTY_RESPONSE/);
});

test("friendlyError maps status codes to Roman Urdu messages", () => {
    assert.match(friendlyError(401), /API key/);
    assert.match(friendlyError(429), /rate limit|quota/i);
    assert.match(friendlyError(404), /model/);
    assert.match(friendlyError(500), /server error/i);
    assert.match(friendlyError(0, "MISSING_KEY"), /API key/);
});

test("settings round-trip through storage", () => {
    const s = fakeStorage();
    saveSettings(s, { provider: "groq", model: "llama-3.1-8b-instant", apiKey: "gsk_abc", baseUrl: "" });
    const loaded = loadSettings(s);
    assert.equal(loaded.provider, "groq");
    assert.equal(loaded.model, "llama-3.1-8b-instant");
    assert.equal(loaded.apiKey, "gsk_abc");
});

test("loadSettings returns defaults on corrupt data", () => {
    const s = fakeStorage();
    s.setItem(SETTINGS_KEY, "{not json");
    const loaded = loadSettings(s);
    assert.equal(loaded.provider, "gemini");
    assert.equal(loaded.apiKey, "");
});

test("loadSettings falls back to gemini for unknown provider", () => {
    const s = fakeStorage();
    s.setItem(SETTINGS_KEY, JSON.stringify({ provider: "evil", apiKey: "k" }));
    assert.equal(loadSettings(s).provider, "gemini");
});

test("maskKey hides the middle of a key", () => {
    assert.equal(maskKey("sk-1234567890abcd"), "sk-1…abcd");
    assert.equal(maskKey(""), "");
    assert.equal(maskKey("short"), "•••••");
});

test("buildRequest does not double /chat/completions when baseUrl already ends with it", () => {
    const req = buildRequest({
        settings: { provider: "custom", model: "m", baseUrl: "https://api.example.com/v1/chat/completions" },
        apiKey: "k",
        userQuery: "hi"
    });
    assert.equal(req.url, "https://api.example.com/v1/chat/completions");
});

test("parseResponse handles array content parts", () => {
    const text = parseResponse("openai", {
        choices: [{ message: { content: [{ type: "text", text: "Salam " }, { type: "text", text: "jani" }] } }]
    });
    assert.equal(text, "Salam jani");
});

test("parseResponse handles legacy choices[0].text", () => {
    assert.equal(parseResponse("openai", { choices: [{ text: "Legacy reply" }] }), "Legacy reply");
});

test("friendlyError explains 400 model errors and 402 credit errors", () => {
    assert.match(friendlyError(400, "model not found"), /model/i);
    assert.match(friendlyError(402, "insufficient credit"), /credit|balance/i);
});

test("buildModelsRequest builds Gemini and OpenAI-compatible model list requests", () => {
    const g = buildModelsRequest({ settings: { provider: "gemini" }, apiKey: "k" });
    assert.ok(g.url.includes("generativelanguage.googleapis.com/v1beta/models"));
    assert.ok(g.url.includes("key=k"));
    const o = buildModelsRequest({ settings: { provider: "groq" }, apiKey: "gsk" });
    assert.equal(o.url, "https://api.groq.com/openai/v1/models");
    assert.equal(o.headers.Authorization, "Bearer gsk");
    assert.throws(() => buildModelsRequest({ settings: { provider: "groq" }, apiKey: "" }), /MISSING_KEY/);
});

test("parseModelsResponse extracts model ids for both provider kinds", () => {
    const g = parseModelsResponse("gemini", {
        models: [
            { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
            { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] }
        ]
    });
    assert.deepEqual(g, ["gemini-2.5-flash"]);
    const o = parseModelsResponse("groq", { data: [{ id: "llama-3.3-70b-versatile" }, { id: "gemma2-9b-it" }] });
    assert.deepEqual(o, ["llama-3.3-70b-versatile", "gemma2-9b-it"]);
});
