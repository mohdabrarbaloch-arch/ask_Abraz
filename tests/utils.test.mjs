import test from "node:test";
import assert from "node:assert/strict";
import {
    escapeHtml,
    renderMarkdown,
    titleFromMessages,
    buildPrompt,
    exportChatMarkdown,
    formatTime
} from "../utils.js";

test("escapeHtml neutralises script tags", () => {
    assert.equal(escapeHtml('<script>alert("x")</script>'), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
});

test("escapeHtml handles null and undefined", () => {
    assert.equal(escapeHtml(null), "");
    assert.equal(escapeHtml(undefined), "");
});

test("renderMarkdown escapes raw HTML from the model", () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)>');
    assert.ok(!html.includes("<img"));
    assert.ok(html.includes("&lt;img"));
});

test("renderMarkdown renders bold, italics and inline code", () => {
    const html = renderMarkdown("**bold** and *italic* and `code`");
    assert.ok(html.includes("<strong>bold</strong>"));
    assert.ok(html.includes("<em>italic</em>"));
    assert.ok(html.includes("<code>code</code>"));
});

test("renderMarkdown renders bullet lists", () => {
    const html = renderMarkdown("- one\n- two\n- three");
    assert.equal((html.match(/<li>/g) || []).length, 3);
    assert.ok(html.includes("<ul>") && html.includes("</ul>"));
});

test("renderMarkdown renders headings as bold paragraphs", () => {
    const html = renderMarkdown("## Action Plan");
    assert.ok(html.includes("md-heading"));
    assert.ok(html.includes("Action Plan"));
});

test("titleFromMessages uses the first user message", () => {
    const title = titleFromMessages([
        { type: "ai", content: "welcome" },
        { type: "user", content: "Coding mein masla hai" }
    ]);
    assert.equal(title, "Coding mein masla hai");
});

test("titleFromMessages truncates long titles", () => {
    const title = titleFromMessages([{ type: "user", content: "x".repeat(100) }], 20);
    assert.equal(title.length, 20);
    assert.ok(title.endsWith("…"));
});

test("titleFromMessages falls back to New Chat", () => {
    assert.equal(titleFromMessages([]), "New Chat");
});

test("buildPrompt includes the user query and recent history", () => {
    const prompt = buildPrompt({
        userQuery: "Aaj kya karun?",
        messages: [
            { type: "user", content: "Salam" },
            { type: "ai", content: "Walaikum salam" }
        ]
    });
    assert.ok(prompt.includes("Aaj kya karun?"));
    assert.ok(prompt.includes("User: Salam"));
    assert.ok(prompt.includes("ABraz: Walaikum salam"));
});

test("exportChatMarkdown produces a readable transcript", () => {
    const md = exportChatMarkdown(
        [
            { type: "user", content: "Hi" },
            { type: "ai", content: "<b>Hello</b>" }
        ],
        "Test Chat"
    );
    assert.ok(md.startsWith("# Test Chat"));
    assert.ok(md.includes("**You**"));
    assert.ok(md.includes("**Ask ABraz**"));
    assert.ok(md.includes("Hello"));
    assert.ok(!md.includes("<b>"));
});

test("formatTime returns empty string for invalid input", () => {
    assert.equal(formatTime("not-a-date"), "");
    assert.equal(formatTime(null), "");
});
