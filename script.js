import { auth, db, googleProvider } from "./firebase-config.js";
import { signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged } from "firebase/auth";
import {
    collection,
    addDoc,
    getDocs,
    doc,
    updateDoc,
    deleteDoc,
    query,
    orderBy,
    serverTimestamp,
    limit
} from "firebase/firestore";
import {
    escapeHtml,
    renderMarkdown,
    normalizeUrl,
    extractReadableText,
    titleFromMessages,
    exportChatMarkdown
} from "./utils.js";
import {
    PROVIDERS,
    PROVIDER_IDS,
    getProvider,
    resolveSettings,
    buildRequest,
    parseResponse,
    friendlyError,
    loadSettings,
    saveSettings,
    maskKey
} from "./providers.js";

// ========== STATE ==========
let currentUser = null;
let currentChatId = null;
let chatMessages = [];
let urlContext = null; // { url, content, title }
let isSending = false;
let settings = loadSettings(localStorage);

const THEME_KEY = "ask_abraz_theme";
const LOCAL_CHAT_KEY = "ask_abraz_local_chat";

// ========== SETTINGS / BYOK ==========
function applySettingsToUI() {
    const { provider, model } = resolveSettings(settings);
    const label = document.getElementById("model-label");
    const dot = document.getElementById("model-dot");
    if (label) label.textContent = settings.apiKey ? `${provider.label} · ${model}` : "Set API key";
    if (dot) dot.classList.toggle("off", !settings.apiKey);
}

function openSettings() {
    const modal = document.getElementById("settings-modal");
    const providerSelect = document.getElementById("provider-select");
    const keyInput = document.getElementById("api-key-input");
    const modelSelect = document.getElementById("model-select");
    const modelCustom = document.getElementById("model-custom");
    const baseUrlField = document.getElementById("base-url-field");
    const baseUrlInput = document.getElementById("base-url-input");

    providerSelect.innerHTML = PROVIDER_IDS.map(
        (id) => `<option value="${id}">${escapeHtml(PROVIDERS[id].label)}</option>`
    ).join("");
    providerSelect.value = settings.provider;
    keyInput.value = settings.apiKey;
    baseUrlInput.value = settings.baseUrl || "";

    const syncProviderFields = () => {
        const p = getProvider(providerSelect.value);
        document.getElementById("provider-hint").textContent = p.hint || "";
        const linkHint = document.getElementById("key-link-hint");
        linkHint.innerHTML = p.keyUrl
            ? `Key yahan se lein: <a href="${escapeHtml(p.keyUrl)}" target="_blank" rel="noopener">${escapeHtml(p.keyUrl.replace(/^https?:\/\//, ""))}</a>`
            : "";
        baseUrlField.classList.toggle("hidden", p.id !== "custom");

        const models = p.models || [];
        if (models.length > 0) {
            modelSelect.classList.remove("hidden");
            modelCustom.classList.add("hidden");
            modelSelect.innerHTML = models
                .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
                .join("");
            const current = settings.model && models.includes(settings.model) ? settings.model : p.defaultModel;
            modelSelect.value = current;
        } else {
            modelSelect.classList.add("hidden");
            modelCustom.classList.remove("hidden");
            modelCustom.value = settings.model || "";
        }
    };

    providerSelect.onchange = syncProviderFields;
    syncProviderFields();

    document.getElementById("toggle-key-visibility").onclick = () => {
        const isPassword = keyInput.type === "password";
        keyInput.type = isPassword ? "text" : "password";
        document.getElementById("toggle-key-visibility").textContent = isPassword ? "Hide" : "Show";
    };

    document.getElementById("settings-save").onclick = () => {
        const p = getProvider(providerSelect.value);
        const model = p.models?.length ? modelSelect.value : modelCustom.value.trim();
        settings = saveSettings(localStorage, {
            provider: providerSelect.value,
            model,
            apiKey: keyInput.value.trim(),
            baseUrl: baseUrlInput.value.trim()
        });
        applySettingsToUI();
        closeSettings();
        showToast(settings.apiKey ? "Settings saved" : "Settings saved — key khali hai");
    };

    document.getElementById("settings-clear").onclick = () => {
        settings = saveSettings(localStorage, { provider: providerSelect.value, model: "", apiKey: "", baseUrl: "" });
        keyInput.value = "";
        applySettingsToUI();
        showToast("API key hata di gayi");
    };

    modal.classList.remove("hidden");
    keyInput.focus();
}

function closeSettings() {
    document.getElementById("settings-modal").classList.add("hidden");
}

// ========== WEB READER ==========
// Try our own serverless proxy first (no CORS limits), then public fallbacks.
async function fetchReadable(url) {
    const attempts = [
        async () => {
            const r = await fetch(`/api/read?url=${encodeURIComponent(url)}`);
            if (!r.ok) throw new Error(`proxy ${r.status}`);
            const data = await r.json();
            return { title: data.title || "", text: data.text || "" };
        },
        async () => {
            const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`);
            if (!r.ok) throw new Error(`allorigins ${r.status}`);
            return extractReadableText(await r.text(), 12000);
        },
        async () => {
            const r = await fetch(`https://r.jina.ai/${url}`);
            if (!r.ok) throw new Error(`jina ${r.status}`);
            const raw = await r.text();
            const titleMatch = raw.match(/^Title:\s*(.+)$/m);
            return { title: titleMatch ? titleMatch[1].trim() : "", text: raw.slice(0, 12000) };
        }
    ];
    let lastError;
    for (const attempt of attempts) {
        try {
            const result = await attempt();
            if (result.text && result.text.trim().length >= 60) return result;
        } catch (err) {
            lastError = err;
        }
    }
    throw lastError || new Error("Fetch failed");
}

async function fetchWebsiteContent(rawUrl) {
    const loadBtn = document.getElementById("load-url-btn");
    const url = normalizeUrl(rawUrl);
    if (!url) {
        updateUrlStatus("Invalid URL — example: example.com", "error");
        return null;
    }

    loadBtn.textContent = "⏳ Loading...";
    loadBtn.disabled = true;
    updateUrlStatus("Fetch ho raha hai...", "loading");

    try {
        const { title, text } = await fetchReadable(url);
        if (!text || text.length < 60) throw new Error("No content found");

        const host = new URL(url).hostname;
        const siteTitle = title || host;
        const favicon = `https://www.google.com/s2/favicons?domain=${host}&sz=64`;

        applyWebReaderTheme(siteTitle, url, favicon);
        urlContext = { url, content: text, title: siteTitle };

        updateUrlStatus("✅ Loaded!", "success");
        showToast("Website loaded!");

        document.getElementById("chat-container").classList.add("hidden");
        document.getElementById("web-reader-chat").classList.remove("hidden");

        const wrContainer = document.getElementById("wr-chat-container");
        wrContainer.innerHTML = "";
        const welcome = document.createElement("div");
        welcome.className = "message system-message";
        welcome.innerHTML = `
            <div class="avatar" style="background:#fff;padding:2px;">
                <img src="${escapeHtml(favicon)}" alt="" style="width:100%;border-radius:4px;">
            </div>
            <div class="content">
                <p><strong>${escapeHtml(siteTitle)}</strong> loaded! 🌐<br>
                Is website ke baray mein kuch bhi pucho.</p>
            </div>`;
        wrContainer.appendChild(welcome);
        closeSidebar();
        return text;
    } catch (error) {
        console.error("Fetch error:", error);
        updateUrlStatus("❌ Failed to load", "error");
        return null;
    } finally {
        loadBtn.innerHTML = "🔗 Load Website";
        loadBtn.disabled = false;
    }
}

function applyWebReaderTheme(title, url, favicon) {
    document.getElementById("wr-site-title").textContent = title;
    document.getElementById("wr-site-url").textContent = new URL(url).hostname;
    document.getElementById("wr-site-icon").src = favicon;

    document.getElementById("loaded-site-info").classList.remove("hidden");
    document.getElementById("site-name").textContent =
        title.length > 20 ? `${title.slice(0, 20)}…` : title;
    document.getElementById("site-favicon").src = favicon;
}

function closeWebReaderMode() {
    urlContext = null;
    document.getElementById("web-reader-chat").classList.add("hidden");
    document.getElementById("chat-container").classList.remove("hidden");
    document.getElementById("loaded-site-info").classList.add("hidden");
    document.getElementById("url-input").value = "";
    updateUrlStatus("", "");
}

function updateUrlStatus(message, type) {
    const status = document.getElementById("url-status");
    if (!status) return;
    status.textContent = message;
    status.className = `url-status ${message ? "show" : ""} ${type || ""}`.trim();
}

// ========== THEME ==========
function loadTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark") {
        document.body.classList.add("dark-mode");
        return true;
    }
    if (saved === "light") return false;
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        document.body.classList.add("dark-mode");
        return true;
    }
    return false;
}

function toggleTheme() {
    const isDark = document.body.classList.toggle("dark-mode");
    localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
    updateThemeIcon(isDark);
}

function updateThemeIcon(isDark) {
    const btn = document.getElementById("theme-toggle");
    if (btn) btn.textContent = isDark ? "☀️" : "🌙";
}

// ========== VOICE INPUT ==========
let recognition = null;
let isRecording = false;

function initVoiceInput() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;
    recognition = new SR();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "ur-PK";
    recognition.onresult = (e) => {
        document.getElementById("user-input").value = e.results[0][0].transcript;
        autoResizeInput();
        stopRecording();
    };
    recognition.onerror = () => stopRecording();
    recognition.onend = () => stopRecording();
    return true;
}

function startRecording() {
    if (!recognition) {
        showToast("Voice input is not supported in this browser");
        return;
    }
    if (isRecording) return;
    recognition.start();
    isRecording = true;
    const btn = document.getElementById("voice-btn");
    btn.classList.add("recording");
    btn.textContent = "🔴";
}

function stopRecording() {
    if (!isRecording) return;
    try {
        recognition?.stop();
    } catch {
        /* ignore */
    }
    isRecording = false;
    const btn = document.getElementById("voice-btn");
    btn?.classList.remove("recording");
    if (btn) btn.textContent = "🎤";
}

// ========== TEXT-TO-SPEECH ==========
function speakText(text) {
    const clean = String(text ?? "").replace(/<[^>]*>/g, "").replace(/•/g, "").trim();
    if (!("speechSynthesis" in window)) {
        showToast("Speech is not supported in this browser");
        return;
    }
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = "hi-IN";
    utterance.rate = 0.9;
    speechSynthesis.speak(utterance);
}

function stopSpeaking() {
    window.speechSynthesis?.cancel();
}

// ========== CLIPBOARD ==========
function copyToClipboard(text, button) {
    const clean = String(text ?? "").replace(/<[^>]*>/g, "").trim();
    navigator.clipboard
        .writeText(clean)
        .then(() => {
            button.classList.add("copied");
            button.innerHTML = "✓ Copied!";
            showToast("Copied!");
            setTimeout(() => {
                button.classList.remove("copied");
                button.innerHTML = "📋 Copy";
            }, 2000);
        })
        .catch(() => showToast("Copy failed"));
}

// ========== TOAST ==========
function showToast(message) {
    document.querySelector(".toast")?.remove();
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2500);
}

// ========== AUTH ==========
function authErrorMessage(error) {
    const code = error?.code || "";
    if (code === "auth/popup-blocked") return "Popup block ho gaya — redirect se sign in kar rahe hain...";
    if (code === "auth/popup-closed-by-user") return "Sign in cancel ho gaya.";
    if (code === "auth/unauthorized-domain") return "Ye domain Firebase me authorized nahi. Firebase Console → Authentication → Settings → Authorized domains me ask-abraz.vercel.app add karein.";
    if (code === "auth/operation-not-allowed") return "Google sign-in Firebase Console me enable nahi hai. Authentication → Sign-in method → Google → Enable.";
    if (code === "auth/invalid-api-key" || code === "auth/api-key-not-valid.-please-pass-a-valid-api-key.") return "Firebase API key galat hai — firebase-config.js check karein.";
    if (code === "auth/network-request-failed") return "Network error — internet check karein.";
    return "Sign in failed: " + (error?.message || "unknown error");
}

async function signInWithGoogle() {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        showToast(`Welcome, ${result.user.displayName}!`);
    } catch (error) {
        console.error("Sign in error:", error);
        const code = error?.code || "";
        if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment" || code === "auth/cancelled-popup-request") {
            try {
                await signInWithRedirect(auth, googleProvider);
                return;
            } catch (redirectError) {
                console.error("Redirect sign in error:", redirectError);
                showToast(authErrorMessage(redirectError));
                return;
            }
        }
        showToast(authErrorMessage(error));
    }
}

async function logOut() {
    try {
        await signOut(auth);
        showToast("Logged out successfully");
        currentChatId = null;
        chatMessages = [];
    } catch (error) {
        console.error("Logout error:", error);
    }
}

function updateAuthUI(user) {
    const signInBtn = document.getElementById("google-signin-btn");
    const userProfile = document.getElementById("user-profile");
    const userAvatar = document.getElementById("user-avatar");
    const userName = document.getElementById("user-name");

    if (user) {
        signInBtn.classList.add("hidden");
        userProfile.classList.remove("hidden");
        userAvatar.src =
            user.photoURL ||
            `https://ui-avatars.com/api/?name=${encodeURIComponent(user.displayName || "User")}`;
        userName.textContent = user.displayName || "User";
    } else {
        signInBtn.classList.remove("hidden");
        userProfile.classList.add("hidden");
    }
}

// ========== FIRESTORE ==========
async function saveConversation() {
    if (!currentUser || chatMessages.length === 0) return;
    const title = titleFromMessages(chatMessages);
    try {
        if (currentChatId) {
            await updateDoc(doc(db, "users", currentUser.uid, "chats", currentChatId), {
                messages: chatMessages,
                title,
                updatedAt: serverTimestamp()
            });
        } else {
            const ref = await addDoc(collection(db, "users", currentUser.uid, "chats"), {
                title,
                messages: chatMessages,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
            currentChatId = ref.id;
            loadConversationList();
        }
    } catch (error) {
        console.error("Error saving conversation:", error);
    }
}

let cachedConversations = [];

async function loadConversationList() {
    if (!currentUser) return;
    const list = document.getElementById("conversation-list");
    list.innerHTML = '<div class="list-empty">Loading...</div>';

    try {
        const q = query(
            collection(db, "users", currentUser.uid, "chats"),
            orderBy("updatedAt", "desc"),
            limit(30)
        );
        const snapshot = await getDocs(q);
        cachedConversations = [];
        snapshot.forEach((docSnap) => {
            cachedConversations.push({ id: docSnap.id, ...docSnap.data() });
        });
        renderConversationList();
    } catch (error) {
        console.error("Error loading conversations:", error);
        list.innerHTML = '<div class="list-empty error">Error loading</div>';
    }
}

function renderConversationList() {
    const list = document.getElementById("conversation-list");
    const term = (document.getElementById("chat-search")?.value || "").toLowerCase().trim();
    list.innerHTML = "";
    const items = cachedConversations.filter(
        (c) => !term || String(c.title || "Chat").toLowerCase().includes(term)
    );
    if (items.length === 0) {
        list.innerHTML = `<div class="list-empty">${term ? "Koi chat nahi mili" : "No conversations yet"}</div>`;
        return;
    }
    items.forEach((data) => {
        list.appendChild(
            buildConversationItem(
                data.id,
                data.title || "Chat",
                () => loadConversation(data.id, data),
                async () => {
                    await deleteDoc(doc(db, "users", currentUser.uid, "chats", data.id));
                    if (currentChatId === data.id) startNewChat();
                    loadConversationList();
                    showToast("Chat deleted");
                }
            )
        );
    });
}

function buildConversationItem(id, title, onOpen, onDelete) {
    const item = document.createElement("div");
    item.className = "conversation-item" + (id === currentChatId ? " active" : "");
    item.dataset.id = id;

    const icon = document.createElement("span");
    icon.className = "icon";
    icon.textContent = "💬";

    const label = document.createElement("span");
    label.className = "title";
    label.textContent = title;

    const del = document.createElement("button");
    del.className = "conv-delete";
    del.title = "Delete chat";
    del.textContent = "✕";
    del.addEventListener("click", (e) => {
        e.stopPropagation();
        if (confirm("Delete this chat?")) onDelete();
    });

    item.append(icon, label, del);
    item.addEventListener("click", onOpen);
    return item;
}

async function loadConversation(chatId, data) {
    currentChatId = chatId;
    chatMessages = data.messages || [];

    const container = document.getElementById("chat-container");
    container.innerHTML = "";
    container.appendChild(buildChatInner());
    chatMessages.forEach((msg) => renderMessage(msg.content, msg.type));

    document.querySelectorAll(".conversation-item").forEach((el) => {
        el.classList.toggle("active", el.dataset.id === chatId);
    });
    closeSidebar();
}

function startNewChat() {
    currentChatId = null;
    chatMessages = [];
    const container = document.getElementById("chat-container");
    container.innerHTML = "";
    container.appendChild(buildWelcome());
    document.querySelectorAll(".conversation-item").forEach((el) => el.classList.remove("active"));
    closeSidebar();
    showToast("New chat started!");
}

// ========== LOCAL STORAGE (anonymous users) ==========
function saveLocalChat() {
    if (currentUser) return;
    localStorage.setItem(LOCAL_CHAT_KEY, JSON.stringify(chatMessages));
}

function loadLocalChat() {
    try {
        const saved = localStorage.getItem(LOCAL_CHAT_KEY);
        return saved ? JSON.parse(saved) : [];
    } catch {
        return [];
    }
}

// ========== SIDEBAR ==========
function toggleSidebar() {
    const sidebar = document.getElementById("sidebar");
    if (window.innerWidth <= 860) {
        sidebar.classList.toggle("open");
        document.getElementById("sidebar-overlay").classList.toggle("show");
    } else {
        sidebar.classList.toggle("collapsed");
    }
}

function closeSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebar-overlay").classList.remove("show");
}

// ========== UI HELPERS ==========
function buildWelcome() {
    const wrap = document.createElement("div");
    wrap.className = "welcome";
    wrap.id = "welcome";
    wrap.innerHTML = `
        <h2>Assalam o Alaikum, <span class="grad">kya madad karun?</span></h2>
        <p>Main hoon Ask ABraz — coding, padhai, career ya kisi bhi maslay ka hal. Apni API key Settings me daalein aur shuru karein.</p>
        <div class="suggestion-grid" id="quick-suggestions">
            <button class="suggestion-card" data-query="Coding mein masla hai — ek bug debug karne mein madad karo">
                <strong>💻 Coding help</strong><span>Bug debug karo ya code samjhao</span>
            </button>
            <button class="suggestion-card" data-query="Career advice chahiye — Pakistan mein tech job kaise shuru karun?">
                <strong>🎯 Career advice</strong><span>Tech career ka roadmap banao</span>
            </button>
            <button class="suggestion-card" data-query="Study tips batao — exams ki tayari behtar kaise karun?">
                <strong>📚 Study tips</strong><span>Exam prep ka plan banao</span>
            </button>
            <button class="suggestion-card" data-query="Motivation chahiye — aaj ka din productive kaise banau?">
                <strong>🔥 Motivation</strong><span>Aaj ka din productive banao</span>
            </button>
        </div>`;
    return wrap;
}

function buildChatInner() {
    const inner = document.createElement("div");
    inner.className = "chat-inner";
    inner.id = "chat-inner";
    return inner;
}

function getMessageContainer() {
    if (urlContext !== null) return document.getElementById("wr-chat-container");
    let inner = document.getElementById("chat-inner");
    if (!inner) {
        const container = document.getElementById("chat-container");
        container.innerHTML = "";
        inner = buildChatInner();
        container.appendChild(inner);
    }
    return inner;
}

function renderMessage(content, type) {
    const container = getMessageContainer();

    const div = document.createElement("div");
    div.className = `message ${type === "user" ? "user-message" : "system-message"}`;

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = type === "user" ? "👤" : "A";

    const body = document.createElement("div");
    body.className = "content";

    if (type === "user") {
        body.textContent = String(content ?? "");
    } else {
        body.innerHTML = renderMarkdown(content);
        const actions = document.createElement("div");
        actions.className = "message-actions";

        const copyBtn = document.createElement("button");
        copyBtn.className = "action-btn";
        copyBtn.innerHTML = "📋 Copy";
        copyBtn.addEventListener("click", () => copyToClipboard(content, copyBtn));

        const speakBtn = document.createElement("button");
        speakBtn.className = "action-btn";
        speakBtn.innerHTML = "🔊 Sunein";
        speakBtn.addEventListener("click", () => {
            if (speechSynthesis.speaking) {
                stopSpeaking();
                speakBtn.innerHTML = "🔊 Sunein";
            } else {
                speakText(content);
                speakBtn.innerHTML = "⏹️ Stop";
            }
        });

        actions.append(copyBtn, speakBtn);
        body.appendChild(actions);
    }

    div.append(avatar, body);
    container.appendChild(div);
}

function showLoading() {
    const container = getMessageContainer();
    const id = `loading-${Date.now()}`;
    const div = document.createElement("div");
    div.id = id;
    div.className = "message system-message";
    div.innerHTML = `
        <div class="avatar">A</div>
        <div class="content" style="padding:8px 0;">
            <div class="typing-dots"><span></span><span></span><span></span></div>
        </div>`;
    container.appendChild(div);
    return id;
}

function removeLoading(id) {
    document.getElementById(id)?.remove();
}

function scrollToBottom() {
    const container = urlContext !== null
        ? document.getElementById("wr-chat-container")
        : document.getElementById("chat-container");
    container.scrollTop = container.scrollHeight;
}

// ========== PROVIDER CALL ==========
async function generateResponse(userQuery) {
    const req = buildRequest({
        settings,
        apiKey: settings.apiKey,
        userQuery,
        messages: chatMessages,
        urlContext
    });
    const response = await fetch(req.url, {
        method: "POST",
        headers: req.headers,
        body: JSON.stringify(req.body)
    });
    if (!response.ok) {
        let detail = "";
        try {
            const errJson = await response.json();
            detail = errJson?.error?.message || errJson?.message || JSON.stringify(errJson);
        } catch {
            detail = await response.text().catch(() => "");
        }
        const err = new Error(detail || `HTTP ${response.status}`);
        err.status = response.status;
        throw err;
    }
    const data = await response.json();
    return parseResponse(settings.provider, data);
}

// ========== SEND ==========
async function handleSend() {
    if (isSending) return;
    const input = document.getElementById("user-input");
    const text = input.value.trim();
    if (!text) return;

    if (!settings.apiKey) {
        showToast("Pehle Settings me apni API key daalein");
        openSettings();
        return;
    }

    stopSpeaking();
    isSending = true;
    setSendingState(true);

    // Remove welcome screen on first message
    document.getElementById("welcome")?.remove();

    chatMessages.push({ type: "user", content: text, time: new Date().toISOString() });
    renderMessage(text, "user");
    input.value = "";
    autoResizeInput();

    const loadingId = showLoading();
    scrollToBottom();

    try {
        const response = await generateResponse(text);
        removeLoading(loadingId);
        chatMessages.push({ type: "ai", content: response, time: new Date().toISOString() });
        renderMessage(response, "ai");
        if (currentUser) saveConversation();
        else saveLocalChat();
    } catch (error) {
        console.error("Provider Error:", error);
        removeLoading(loadingId);
        const friendly = friendlyError(error?.status || 0, error?.message || "");
        renderMessage(`**Error:** ${friendly}`, "ai");
    } finally {
        isSending = false;
        setSendingState(false);
        scrollToBottom();
    }
}

function setSendingState(sending) {
    const sendBtn = document.getElementById("send-btn");
    if (sendBtn) sendBtn.disabled = sending;
    const input = document.getElementById("user-input");
    if (input) input.disabled = sending;
}

function autoResizeInput() {
    const input = document.getElementById("user-input");
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
}

// ========== EXPORT ==========
function exportCurrentChat() {
    if (chatMessages.length === 0) {
        showToast("Nothing to export yet");
        return;
    }
    const md = exportChatMarkdown(chatMessages, titleFromMessages(chatMessages));
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ask-abraz-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Chat exported");
}

// ========== INIT ==========
document.addEventListener("DOMContentLoaded", () => {
    const isDark = loadTheme();
    updateThemeIcon(isDark);
    initVoiceInput();
    applySettingsToUI();

    getRedirectResult(auth)
        .then((result) => {
            if (result?.user) showToast(`Welcome, ${result.user.displayName}!`);
        })
        .catch((error) => {
            console.error("Redirect result error:", error);
            showToast(authErrorMessage(error));
        });

    onAuthStateChanged(auth, (user) => {
        currentUser = user;
        updateAuthUI(user);
        if (user) {
            loadConversationList();
        } else {
            const localMessages = loadLocalChat();
            if (localMessages.length > 0) {
                chatMessages = localMessages;
                const container = document.getElementById("chat-container");
                container.innerHTML = "";
                container.appendChild(buildChatInner());
                localMessages.forEach((msg) => renderMessage(msg.content, msg.type));
            }
        }
    });

    document.getElementById("send-btn").addEventListener("click", handleSend);
    const input = document.getElementById("user-input");
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    });
    input.addEventListener("input", autoResizeInput);

    document.getElementById("theme-toggle")?.addEventListener("click", toggleTheme);
    document.getElementById("google-signin-btn")?.addEventListener("click", signInWithGoogle);
    document.getElementById("logout-btn")?.addEventListener("click", logOut);
    document.getElementById("new-chat-btn")?.addEventListener("click", startNewChat);
    document.getElementById("menu-toggle")?.addEventListener("click", toggleSidebar);
    document.getElementById("sidebar-close")?.addEventListener("click", closeSidebar);
    document.getElementById("sidebar-overlay")?.addEventListener("click", closeSidebar);
    document.getElementById("export-chat-btn")?.addEventListener("click", exportCurrentChat);

    document.getElementById("clear-chat-btn")?.addEventListener("click", () => {
        if (confirm("Clear this chat?")) startNewChat();
    });

    document.getElementById("voice-btn")?.addEventListener("click", () => {
        isRecording ? stopRecording() : startRecording();
    });

    document.getElementById("chat-search")?.addEventListener("input", renderConversationList);

    document.getElementById("settings-btn")?.addEventListener("click", openSettings);
    document.getElementById("model-pill")?.addEventListener("click", openSettings);
    document.getElementById("settings-close")?.addEventListener("click", closeSettings);
    document.getElementById("settings-modal")?.addEventListener("click", (e) => {
        if (e.target.id === "settings-modal") closeSettings();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeSettings();
    });

    document.getElementById("chat-container")?.addEventListener("click", (e) => {
        const chip = e.target.closest(".suggestion-card");
        if (!chip) return;
        document.getElementById("user-input").value = chip.dataset.query;
        handleSend();
    });

    document.getElementById("load-url-btn")?.addEventListener("click", () => {
        const url = document.getElementById("url-input").value.trim();
        if (url) fetchWebsiteContent(url);
        else showToast("Please enter a URL");
    });

    document.getElementById("url-input")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") document.getElementById("load-url-btn").click();
    });

    document.getElementById("clear-url-btn")?.addEventListener("click", closeWebReaderMode);
    document.getElementById("exit-web-reader")?.addEventListener("click", closeWebReaderMode);

    input.focus();
});
