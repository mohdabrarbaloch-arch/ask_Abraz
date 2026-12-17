import test from "node:test";
import assert from "node:assert/strict";
import {
    loadLocalChats,
    saveLocalChats,
    upsertLocalChat,
    deleteLocalChat,
    getLocalChat,
    setLastChatId,
    getLastChatId,
    newChatId,
    LOCAL_CHATS_KEY,
    MAX_LOCAL_CHATS
} from "../chats.js";

function fakeStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k)
    };
}

test("loadLocalChats returns empty list on missing or corrupt data", () => {
    const s = fakeStorage();
    assert.deepEqual(loadLocalChats(s), []);
    s.setItem(LOCAL_CHATS_KEY, "not json");
    assert.deepEqual(loadLocalChats(s), []);
});

test("upsertLocalChat saves a chat and it can be read back", () => {
    const s = fakeStorage();
    const id = newChatId();
    upsertLocalChat(s, {
        id,
        title: "Coding help",
        messages: [{ type: "user", content: "hi" }, { type: "ai", content: "hello" }],
        updatedAt: "2026-01-01T00:00:00.000Z"
    });
    const list = loadLocalChats(s);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, id);
    assert.equal(list[0].title, "Coding help");
    assert.equal(list[0].messages.length, 2);
    assert.equal(getLocalChat(s, id).title, "Coding help");
});

test("upsertLocalChat updates an existing chat instead of duplicating", () => {
    const s = fakeStorage();
    const id = newChatId();
    upsertLocalChat(s, { id, title: "A", messages: [{ type: "user", content: "one" }] });
    upsertLocalChat(s, {
        id,
        title: "A2",
        messages: [{ type: "user", content: "one" }, { type: "ai", content: "two" }]
    });
    const list = loadLocalChats(s);
    assert.equal(list.length, 1);
    assert.equal(list[0].title, "A2");
    assert.equal(list[0].messages.length, 2);
});

test("loadLocalChats sorts newest first", () => {
    const s = fakeStorage();
    upsertLocalChat(s, { id: "a", title: "old", messages: [{ type: "user", content: "x" }], updatedAt: "2026-01-01T00:00:00.000Z" });
    upsertLocalChat(s, { id: "b", title: "new", messages: [{ type: "user", content: "y" }], updatedAt: "2026-02-01T00:00:00.000Z" });
    assert.deepEqual(loadLocalChats(s).map((c) => c.id), ["b", "a"]);
});

test("upsertLocalChat ignores chats with no messages", () => {
    const s = fakeStorage();
    assert.equal(upsertLocalChat(s, { id: "x", title: "empty", messages: [] }), null);
    assert.equal(loadLocalChats(s).length, 0);
});

test("deleteLocalChat removes the chat", () => {
    const s = fakeStorage();
    upsertLocalChat(s, { id: "a", title: "A", messages: [{ type: "user", content: "x" }] });
    upsertLocalChat(s, { id: "b", title: "B", messages: [{ type: "user", content: "y" }] });
    const left = deleteLocalChat(s, "a");
    assert.equal(left.length, 1);
    assert.equal(left[0].id, "b");
});

test("saveLocalChats caps the number of stored chats", () => {
    const s = fakeStorage();
    const many = [];
    for (let i = 0; i < MAX_LOCAL_CHATS + 5; i++) {
        many.push({ id: `c${i}`, title: `t${i}`, messages: [{ type: "user", content: "x" }], updatedAt: `2026-01-01T00:00:${String(i).padStart(2, "0")}.000Z` });
    }
    saveLocalChats(s, many);
    assert.equal(loadLocalChats(s).length, MAX_LOCAL_CHATS);
});

test("last chat id round-trips and clears", () => {
    const s = fakeStorage();
    assert.equal(getLastChatId(s), null);
    setLastChatId(s, "abc");
    assert.equal(getLastChatId(s), "abc");
    setLastChatId(s, null);
    assert.equal(getLastChatId(s), null);
});
