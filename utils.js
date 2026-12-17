// Pure, testable helpers for Ask ABraz.
// No DOM, no network, no Firebase — safe to unit test in Node.

/** Escape HTML special characters so untrusted text can never inject markup. */
export function escapeHtml(input) {
    return String(input ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Convert a small, safe subset of Markdown to HTML.
 * Input is escaped first, so raw HTML from the model or the user is neutralised.
 */
export function renderMarkdown(text) {
    const escaped = escapeHtml(text ?? "");
    const lines = escaped.split(/\r?\n/);
    const out = [];
    let inList = false;

    const inline = (s) =>
        s
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
            .replace(/`([^`]+)`/g, "<code>$1</code>");

    const closeList = () => {
        if (inList) {
            out.push("</ul>");
            inList = false;
        }
    };

    for (const raw of lines) {
        const line = raw.trim();
        if (!line) {
            closeList();
            continue;
        }
        const bullet = line.match(/^[-*•]\s+(.*)$/);
        if (bullet) {
            if (!inList) {
                out.push("<ul>");
                inList = true;
            }
            out.push(`<li>${inline(bullet[1])}</li>`);
            continue;
        }
        closeList();
        const heading = line.match(/^#{1,3}\s+(.*)$/);
        if (heading) {
            out.push(`<p class="md-heading"><strong>${inline(heading[1])}</strong></p>`);
            continue;
        }
        out.push(`<p>${inline(line)}</p>`);
    }
    closeList();
    return out.join("");
}

/** Normalise a user-typed URL: add https:// when missing, reject non-http(s). */
export function normalizeUrl(raw) {
    const value = String(raw ?? "").trim();
    if (!value) return null;
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
    try {
        const url = new URL(candidate);
        if (url.protocol !== "http:" && url.protocol !== "https:") return null;
        if (!url.hostname.includes(".")) return null;
        return url.toString();
    } catch {
        return null;
    }
}

/** Pull readable text out of an HTML string (used by the Web Reader). */
export function extractReadableText(html, maxChars = 8000) {
    const source = String(html ?? "");
    const withoutNoise = source
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
        .replace(/<(nav|footer|header|aside|iframe)[\s\S]*?<\/\1>/gi, " ");
    const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : "";
    const text = decodeEntities(withoutNoise.replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxChars);
    return { title, text };
}

function decodeEntities(s) {
    return String(s)
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

/** Build a short conversation title from the first user message. */
export function titleFromMessages(messages, maxLen = 48) {
    const first = (messages || []).find((m) => m && m.type === "user");
    const raw = first ? String(first.content ?? "") : "";
    const clean = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (!clean) return "New Chat";
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/** Build the prompt sent to Gemini, including recent history and optional page context. */
export function buildPrompt({ userQuery, messages = [], urlContext = null }) {
    const recent = messages.slice(-6);
    let context = "";
    if (recent.length > 0) {
        context = "Previous conversation:\n";
        for (const msg of recent) {
            const clean = String(msg.content ?? "")
                .replace(/<[^>]*>/g, " ")
                .replace(/\s+/g, " ")
                .slice(0, 200);
            context += `${msg.type === "user" ? "User" : "ABraz"}: ${clean}\n`;
        }
        context += "\n";
    }

    let websiteContext = "";
    if (urlContext && urlContext.content) {
        websiteContext = `
        IMPORTANT: The user has loaded a website. Answer based on this website's content.
        Website URL: ${urlContext.url}
        Website Content:
        ---
        ${String(urlContext.content).slice(0, 6000)}
        ---
        If the question is not related to the website, politely say the website mein ye information nahi hai.
        `;
    }

    return `You are "Ask ABraz", a helpful, friendly, and motivational AI assistant for Pakistani students and youth.
Your persona:
- You speak in "Roman Urdu" mixed with English.
- You are polite, encouraging, and solution-oriented.
- You NEVER mention you are from Google. You are "Ask ABraz".
- You remember previous context and refer to it naturally.

${websiteContext}
${context}
Current User Query: "${userQuery}"

Answer in clean Markdown (headings, short paragraphs, bullet lists). Do not output raw HTML.
Keep it practical: a direct answer, then an action plan, then a couple of tips.`;
}

/** Export a conversation as a Markdown document. */
export function exportChatMarkdown(messages, title = "Ask ABraz Chat") {
    const header = `# ${title}\n\n_Exported from Ask ABraz on ${new Date().toISOString()}_\n\n`;
    const body = (messages || [])
        .map((m) => {
            const who = m.type === "user" ? "**You**" : "**Ask ABraz**";
            const text = String(m.content ?? "").replace(/<[^>]*>/g, "").trim();
            return `${who}\n\n${text}`;
        })
        .join("\n\n---\n\n");
    return header + body + "\n";
}

/** Format an ISO timestamp as a short local time string. */
export function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
