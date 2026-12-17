// Server-side Web Reader proxy for Ask ABraz.
// Fetches a public page without browser CORS limits and returns clean text.
// Deployed automatically by Vercel as /api/read?url=...

const MAX_BYTES = 2_000_000;

function decodeEntities(s) {
    return String(s)
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

function extract(html, maxChars = 12000) {
    const source = String(html || "");
    const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : "";
    const cleaned = source
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
        .replace(/<(nav|footer|header|aside|iframe|svg)[\s\S]*?<\/\1>/gi, " ");
    const text = decodeEntities(cleaned.replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxChars);
    return { title, text };
}

export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    if (req.method === "OPTIONS") return res.status(204).end();

    const raw = req.query?.url;
    if (!raw) return res.status(400).json({ error: "Missing url parameter" });

    let target;
    try {
        target = new URL(String(raw));
        if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("bad protocol");
    } catch {
        return res.status(400).json({ error: "Invalid URL" });
    }

    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const upstream = await fetch(target.toString(), {
            signal: controller.signal,
            redirect: "follow",
            headers: {
                "User-Agent": "Mozilla/5.0 (compatible; AskABrazReader/1.0)",
                Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8"
            }
        });
        clearTimeout(timer);
        if (!upstream.ok) return res.status(502).json({ error: `Upstream returned ${upstream.status}` });

        const contentType = upstream.headers.get("content-type") || "";
        const buf = Buffer.from(await upstream.arrayBuffer());
        const html = buf.subarray(0, MAX_BYTES).toString("utf8");

        if (contentType.includes("text/plain") || contentType.includes("json")) {
            return res.status(200).json({
                title: target.hostname,
                text: html.replace(/\s+/g, " ").trim().slice(0, 12000),
                url: target.toString()
            });
        }

        const { title, text } = extract(html);
        if (text.length < 60) return res.status(422).json({ error: "No readable content found" });
        return res.status(200).json({ title: title || target.hostname, text, url: target.toString() });
    } catch (err) {
        return res.status(502).json({ error: err?.name === "AbortError" ? "Request timed out" : "Fetch failed" });
    }
}
