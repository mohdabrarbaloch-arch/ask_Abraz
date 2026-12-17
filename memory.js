// Self-learning memory for Ask ABraz.
// Pure functions only (no DOM, no network) so they can be unit-tested in Node.
// Memories live in the user's browser (localStorage) and are injected into the
// system prompt so the assistant can use them in later answers.

export const MEMORY_KEY = "ask_abraz_memory";
export const MAX_MEMORIES = 50;

function makeId() {
    return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function cleanText(text) {
    return String(text ?? "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** Read the saved memory list from a Storage-like object. */
export function loadMemories(storage) {
    try {
        const raw = storage?.getItem(MEMORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((m) => m && typeof m.text === "string" && m.text.trim())
            .map((m) => ({
                id: String(m.id || makeId()),
                text: cleanText(m.text).slice(0, 300),
                createdAt: m.createdAt || new Date().toISOString()
            }));
    } catch {
        return [];
    }
}

/** Persist the memory list. */
export function saveMemories(storage, memories) {
    const clean = (Array.isArray(memories) ? memories : [])
        .filter((m) => m && m.text)
        .slice(0, MAX_MEMORIES);
    storage?.setItem(MEMORY_KEY, JSON.stringify(clean));
    return clean;
}

/** Add a memory (deduplicated, case-insensitive). Returns the updated list. */
export function addMemory(storage, text) {
    const clean = cleanText(text).slice(0, 300);
    if (!clean) return loadMemories(storage);
    const list = loadMemories(storage);
    const exists = list.some((m) => m.text.toLowerCase() === clean.toLowerCase());
    if (exists) return list;
    const next = [{ id: makeId(), text: clean, createdAt: new Date().toISOString() }, ...list].slice(
        0,
        MAX_MEMORIES
    );
    return saveMemories(storage, next);
}

/** Delete one memory by id. Returns the updated list. */
export function deleteMemory(storage, id) {
    const list = loadMemories(storage).filter((m) => m.id !== id);
    return saveMemories(storage, list);
}

/** Remove every memory. */
export function clearMemories(storage) {
    return saveMemories(storage, []);
}

/**
 * Heuristically pull durable facts/preferences out of a user message.
 * Returns an array of short memory strings (may be empty).
 * Works for Roman Urdu and English.
 */
export function extractMemoryCandidates(text) {
    const raw = cleanText(text);
    if (!raw) return [];
    const out = [];
    const push = (s) => {
        const v = cleanText(s).replace(/[.!?]+$/, "").trim();
        if (v && v.length >= 3 && v.length <= 200) out.push(v);
    };

    // Explicit "remember ..." / "yaad rakho ..."
    const explicit = raw.match(/(?:^|\b)(?:remember(?:\s+that)?|yaad\s+rakho|yaad\s+rakhna)\s*[:\-]?\s*(.+)$/i);
    if (explicit) push(explicit[1]);

    // Name
    const name = raw.match(/\b(?:mera\s+naam|my\s+name\s+is|main)\s+([A-Za-z\u0600-\u06FF][\w\u0600-\u06FF .'-]{1,40}?)\s+(?:hai|hoon|hain)\b/i);
    if (name && !/^(student|teacher|developer|engineer|doctor|freelancer)$/i.test(name[1].trim())) {
        push(`User ka naam ${name[1].trim()} hai`);
    }

    // Likes / dislikes
    const like = raw.match(/\b(?:mujhe|mujhay|i\s+like|i\s+love|i\s+prefer)\s+(.+?)\s+(?:pasand\s+hai|pasand\s+hain|chahiye|chahiya)\b/i);
    if (like) push(`User ko ${like[1].trim()} pasand hai`);
    const likeEn = raw.match(/\b(?:i\s+like|i\s+love|i\s+prefer)\s+(.+)$/i);
    if (likeEn && !like) push(`User ko ${likeEn[1].trim()} pasand hai`);
    const dislike = raw.match(/\b(?:mujhe|mujhay|i\s+hate|i\s+dislike)\s+(.+?)\s+(?:pasand\s+nahi|pasand\s+nahin|nafrat)\b/i);
    if (dislike) push(`User ko ${dislike[1].trim()} pasand nahi`);

    // Location
    const city = raw.match(/\b(?:main|mein|i\s+live\s+in|i\s+am\s+from)\s+([A-Za-z\u0600-\u06FF][\w\u0600-\u06FF .'-]{1,30}?)\s+(?:se\s+hoon|se\s+hun|mein\s+rehta|mein\s+rehti|me\s+rehta)\b/i);
    if (city) push(`User ${city[1].trim()} se hai`);
    const liveEn = raw.match(/\b(?:i\s+live\s+in|i\s+am\s+from)\s+([A-Za-z][\w .'-]{1,30})$/i);
    if (liveEn) push(`User ${liveEn[1].trim()} se hai`);

    // Occupation / role
    const role = raw.match(/\b(?:main|mein|i\s+am|i'm)\s+(?:ek|a|an)?\s*(student|teacher|developer|engineer|doctor|freelancer|designer|founder|entrepreneur)\s+(?:hoon|hun|am)\b/i);
    if (role) push(`User ${role[1].toLowerCase()} hai`);

    // Age
    const age = raw.match(/\b(?:meri\s+umar|meri\s+age|my\s+age\s+is|i\s+am|i'm)\s+(\d{1,2})\s*(?:saal|years?|yrs?)?\b/i);
    if (age) push(`User ki age ${age[1]} saal hai`);

    // Favourite
    const fav = raw.match(/\b(?:mera\s+favourite|meri\s+favourite|my\s+favou?rite)\s+(.+?)\s+(?:hai|hain|is)\s+(.+)$/i);
    if (fav) push(`User ka favourite ${fav[1].trim()} ${fav[2].trim()} hai`);

    // Dedupe within this message
    return [...new Set(out)];
}

/** Build the memory block injected into the system prompt. */
export function buildMemoryPrompt(memories = []) {
    const list = (Array.isArray(memories) ? memories : [])
        .map((m) => (typeof m === "string" ? m : m?.text))
        .map((t) => cleanText(t))
        .filter(Boolean)
        .slice(0, MAX_MEMORIES);
    if (list.length === 0) return "";
    return [
        "Things you remember about this user (use them naturally when relevant, do not repeat them mechanically):",
        ...list.map((t) => `- ${t}`)
    ].join("\n");
}
