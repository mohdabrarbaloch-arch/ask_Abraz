// Local chat history store for signed-out users.
// Pure functions only (no DOM, no network) so they can be unit-tested in Node.
// Signed-in users keep their history in Firestore; guests keep it here so
// recent chats survive a page reload.

export const LOCAL_CHATS_KEY = "ask_abraz_local_chats";
export const LAST_CHAT_KEY = "ask_abraz_last_chat";
export const MAX_LOCAL_CHATS = 50;

export function newChatId() {
    return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeChat(chat) {
    if (!chat || typeof chat !== "object") return null;
    const messages = Array.isArray(chat.messages)
        ? chat.messages
              .filter((m) => m && typeof m.content === "string")
              .map((m) => ({
                  type: m.type === "user" ? "user" : "ai",
                  content: m.content,
                  time: m.time || new Date().toISOString()
              }))
        : [];
    if (messages.length === 0) return null;
    return {
        id: String(chat.id || newChatId()),
        title: String(chat.title || "New Chat").slice(0, 120),
        messages,
        updatedAt: chat.updatedAt || new Date().toISOString()
    };
}

/** Read all saved local chats, newest first. */
export function loadLocalChats(storage) {
    try {
        const raw = storage?.getItem(LOCAL_CHATS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map(normalizeChat)
            .filter(Boolean)
            .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    } catch {
        return [];
    }
}

/** Persist the local chat list. */
export function saveLocalChats(storage, chats) {
    const clean = (Array.isArray(chats) ? chats : [])
        .map(normalizeChat)
        .filter(Boolean)
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, MAX_LOCAL_CHATS);
    storage?.setItem(LOCAL_CHATS_KEY, JSON.stringify(clean));
    return clean;
}

/** Insert or update a chat. Returns the saved chat. */
export function upsertLocalChat(storage, chat) {
    const normalized = normalizeChat(chat);
    if (!normalized) return null;
    const list = loadLocalChats(storage).filter((c) => c.id !== normalized.id);
    list.unshift(normalized);
    saveLocalChats(storage, list);
    return normalized;
}

/** Delete a chat by id. Returns the remaining list. */
export function deleteLocalChat(storage, id) {
    const list = loadLocalChats(storage).filter((c) => c.id !== id);
    return saveLocalChats(storage, list);
}

/** Find one chat by id. */
export function getLocalChat(storage, id) {
    return loadLocalChats(storage).find((c) => c.id === id) || null;
}

/** Remember which chat was open so it can be restored on reload. */
export function setLastChatId(storage, id) {
    if (id) storage?.setItem(LAST_CHAT_KEY, String(id));
    else storage?.removeItem?.(LAST_CHAT_KEY);
}

export function getLastChatId(storage) {
    try {
        return storage?.getItem(LAST_CHAT_KEY) || null;
    } catch {
        return null;
    }
}
