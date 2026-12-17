import test from "node:test";
import assert from "node:assert/strict";
import {
    loadMemories,
    saveMemories,
    addMemory,
    deleteMemory,
    clearMemories,
    extractMemoryCandidates,
    buildMemoryPrompt,
    MEMORY_KEY,
    MAX_MEMORIES
} from "../memory.js";

function fakeStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k)
    };
}

test("loadMemories returns empty list on missing or corrupt data", () => {
    const s = fakeStorage();
    assert.deepEqual(loadMemories(s), []);
    s.setItem(MEMORY_KEY, "{bad json");
    assert.deepEqual(loadMemories(s), []);
    s.setItem(MEMORY_KEY, JSON.stringify({ not: "array" }));
    assert.deepEqual(loadMemories(s), []);
});

test("addMemory stores, dedupes and persists", () => {
    const s = fakeStorage();
    addMemory(s, "Mera naam Ali hai");
    addMemory(s, "mera naam ali hai");
    const list = loadMemories(s);
    assert.equal(list.length, 1);
    assert.equal(list[0].text, "Mera naam Ali hai");
    assert.ok(list[0].id);
});

test("addMemory ignores empty text", () => {
    const s = fakeStorage();
    addMemory(s, "   ");
    assert.equal(loadMemories(s).length, 0);
});

test("addMemory caps the list at MAX_MEMORIES", () => {
    const s = fakeStorage();
    for (let i = 0; i < MAX_MEMORIES + 10; i++) addMemory(s, `fact number ${i}`);
    assert.equal(loadMemories(s).length, MAX_MEMORIES);
});

test("deleteMemory removes only the matching id", () => {
    const s = fakeStorage();
    addMemory(s, "one");
    addMemory(s, "two");
    const list = loadMemories(s);
    const remaining = deleteMemory(s, list[0].id);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].text, "one");
});

test("clearMemories empties the store", () => {
    const s = fakeStorage();
    addMemory(s, "one");
    clearMemories(s);
    assert.equal(loadMemories(s).length, 0);
});

test("extractMemoryCandidates picks up explicit remember requests", () => {
    const c = extractMemoryCandidates("Remember that mujhe cricket pasand hai");
    assert.ok(c.some((x) => /cricket/i.test(x)));
    const c2 = extractMemoryCandidates("yaad rakho mera favourite color blue hai");
    assert.ok(c2.length > 0);
});

test("extractMemoryCandidates picks up name, likes, city and role", () => {
    assert.ok(extractMemoryCandidates("Mera naam Ali hai").some((x) => /Ali/.test(x)));
    assert.ok(extractMemoryCandidates("Mujhe biryani pasand hai").some((x) => /biryani/i.test(x)));
    assert.ok(extractMemoryCandidates("Main Karachi se hoon").some((x) => /Karachi/.test(x)));
    assert.ok(extractMemoryCandidates("Main ek student hoon").some((x) => /student/i.test(x)));
});

test("extractMemoryCandidates returns nothing for ordinary questions", () => {
    assert.deepEqual(extractMemoryCandidates("Aaj mausam kaisa hai?"), []);
    assert.deepEqual(extractMemoryCandidates(""), []);
});

test("buildMemoryPrompt returns empty string with no memories", () => {
    assert.equal(buildMemoryPrompt([]), "");
    assert.equal(buildMemoryPrompt(null), "");
});

test("buildMemoryPrompt lists memories", () => {
    const p = buildMemoryPrompt([{ text: "User ka naam Ali hai" }, "User ko biryani pasand hai"]);
    assert.ok(p.includes("User ka naam Ali hai"));
    assert.ok(p.includes("User ko biryani pasand hai"));
    assert.ok(p.includes("- "));
});
