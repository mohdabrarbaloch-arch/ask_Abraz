import { GoogleGenerativeAI } from "@google/generative-ai";
import { auth, db, googleProvider } from "./firebase-config.js";
import { signInWithPopup, signOut, onAuthStateChanged } from "firebase/auth";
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
    buildPrompt,
    exportChatMarkdown,
    formatTime
} from "./utils.js";

// ========== GEMINI API SETUP ==========
// The key comes from the environment only. Never hardcode secrets in source.
const API_KEY = (import.meta?.env?.VITE_API_KEY || "").trim();
const MODEL_NAME = (import.meta?.env?.VITE_MODEL || "gemini-2.5-flash").trim();

let genAI = null;
let model = null;
if (API_KEY) {
    try {
        genAI = new GoogleGenerativeAI(API_KEY);
        model = genAI.getGenerativeModel({ model: MODEL_NAME });
    } catch (e) {
        console.error("Failed to initialize Gemini:", e);
    }
}

// ========== GLOBAL STATE ==========
let currentUser = null;
let currentChatId = null;
let chatMessages = [];
let urlContext = null; // { url, content, title, theme }
let isSending = false;
let lastUserQuery = null;

const THEME_KEY = "ask_abraz_theme";
const LOCAL_CHAT_KEY = "ask_abraz_local_chat";
const LOCAL_CHATS_KEY = "ask_abraz_local_chats";

// ========== SIDEBAR TABS ==========
function initSidebarTabs() {
    document.querySelectorAll(".sidebar-tab").forEach((tab) => {
        tab.addEventListener("click", () => switchSidebarTab(tab.dataset.tab));
    });
}

function switchSidebarTab(tabName) {
    document.querySelectorAll(".sidebar-tab").forEach((t) => {
        t.classList.toggle("active", t.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
    document
        .getElementById(tabName === "chats" ? "chats-content" : "webreader-content")
        ?.classList.add("active");
}

// ========== WEB READER ==========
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
        const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
        const response = await fetch(proxyUrl);
        if (!response.ok) throw new Error("Fetch failed");

        const html = await response.text();
        const { title, text } = extractReadableText(html, 8000);
        if (text.length < 100) throw new Error("No content found");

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
async function signInWithGoogle() {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        showToast(`Welcome, ${result.user.displayName}!`);
    } catch (error) {
        console.error("Sign in error:", error);
        showToast("Sign in failed. Please try again.");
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

async function loadConversationList() {
    if (!currentUser) return;
    const list = document.getElementById("conversation-list");
    list.innerHTML = '<div class="list-empty">Loading...</div>';

    try {
        const q = query(
            collection(db, "users", currentUser.uid, "chats"),
            orderBy("updatedAt", "desc"),
            limit(20)
        );
        const snapshot = await getDocs(q);
        list.innerHTML = "";
        if (snapshot.empty) {
            list.innerHTML = '<div class="list-empty">No conversations yet</div>';
            return;
        }
        snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            list.appendChild(buildConversationItem(docSnap.id, data.title || "Chat", () => {
                loadConversation(docSnap.id, data);
            }, async () => {
                await deleteDoc(doc(db, "users", currentUser.uid, "chats", docSnap.id));
                if (currentChatId === docSnap.id) startNewChat();
                loadConversationList();
                showToast("Chat deleted");
            }));
        });
    } catch (error) {
        console.error("Error loading conversations:", error);
        list.innerHTML = '<div class="list-empty error">Error loading</div>';
    }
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
    addWelcomeMessage();
    chatMessages.forEach((msg) => renderMessage(msg.content, msg.type));

    document.querySelectorAll(".conversation-item").forEach((el) => {
        el.classList.toggle("active", el.dataset.id === chatId);
    });
    closeSidebar();
}

function startNewChat() {
    currentChatId = null;
    chatMessages = [];
    lastUserQuery = null;
    const container = document.getElementById("chat-container");
    container.innerHTML = "";
    addWelcomeMessage();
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
    document.getElementById("sidebar").classList.toggle("open");
    document.getElementById("sidebar-overlay").classList.toggle("show");
}

function closeSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebar-overlay").classList.remove("show");
}

// ========== UI HELPERS ==========
function addWelcomeMessage() {
    const container = document.getElementById("chat-container");
    const div = document.createElement("div");
    div.className = "message system-message welcome-msg";
    div.innerHTML = `
        <div class="avatar">🧠</div>
        <div class="content">
            <p>Assalam o Alaikum Jan 👋<br>
                Main hoon <strong>Ask ABraz 🧠</strong>, 'Har Maslay Ka Hal' AI.<br>
                Bas apna masla likho… main solution de deta hun ⭐</p>
        </div>`;
    container.appendChild(div);
}

function renderMessage(content, type) {
    const isWebReader = urlContext !== null;
    const container = document.getElementById(isWebReader ? "wr-chat-container" : "chat-container");

    const div = document.createElement("div");
    div.className = `message ${type === "user" ? "user-message" : "system-message"}`;

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = type === "user" ? "👤" : "🧠";

    const body = document.createElement("div");
    body.className = "content";

    if (type === "user") {
        // User text is always escaped — never interpreted as HTML.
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
    const isWebReader = urlContext !== null;
    const container = document.getElementById(isWebReader ? "wr-chat-container" : "chat-container");
    const id = `loading-${Date.now()}`;
    const div = document.createElement("div");
    div.id = id;
    div.className = "message system-message";
    div.innerHTML = `
        <div class="avatar">🧠</div>
        <div class="content" style="padding:14px 18px;">
            <div class="typing-dots"><span></span><span></span><span></span></div>
        </div>`;
    container.appendChild(div);
    return id;
}

function removeLoading(id) {
    document.getElementById(id)?.remove();
}

function scrollToBottom() {
    const isWebReader = urlContext !== null;
    const container = document.getElementById(isWebReader ? "wr-chat-container" : "chat-container");
    container.scrollTop = container.scrollHeight;
}

// ========== GEMINI ==========
async function generateGeminiResponse(userQuery) {
    if (!model) {
        throw new Error("API key missing. Set VITE_API_KEY in your environment.");
    }
    const prompt = buildPrompt({ userQuery, messages: chatMessages, urlContext });
    const result = await model.generateContent(prompt);
    return (await result.response).text();
}

// ========== SEND ==========
async function handleSend() {
    if (isSending) return;
    const input = document.getElementById("user-input");
    const text = input.value.trim();
    if (!text) return;

    stopSpeaking();
    isSending = true;
    lastUserQuery = text;
    setSendingState(true);

    chatMessages.push({ type: "user", content: text, time: new Date().toISOString() });
    renderMessage(text, "user");
    input.value = "";

    const loadingId = showLoading();
    scrollToBottom();

    try {
        const response = await generateGeminiResponse(text);
        removeLoading(loadingId);
        chatMessages.push({ type: "ai", content: response, time: new Date().toISOString() });
        renderMessage(response, "ai");
        if (currentUser) saveConversation();
        else saveLocalChat();
    } catch (error) {
        console.error("Gemini Error:", error);
        removeLoading(loadingId);

        let friendly = "Maaf kijiye, kuch masla aa gaya. Dobara try karein.";
        const msg = String(error?.message || "");
        if (msg.includes("429")) {
            friendly = "Abhi bohat heavy traffic hai (Quota Exceeded). Thora wait karein aur phir try karein.";
        } else if (msg.includes("400") || msg.includes("API key")) {
            friendly = "API Key ka masla hai. Please key check karein.";
        }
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
                addWelcomeMessage();
                localMessages.forEach((msg) => renderMessage(msg.content, msg.type));
            }
        }
    });

    document.getElementById("send-btn").addEventListener("click", handleSend);
    document.getElementById("user-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    });

    document.getElementById("theme-toggle")?.addEventListener("click", toggleTheme);
    document.getElementById("google-signin-btn")?.addEventListener("click", signInWithGoogle);
    document.getElementById("logout-btn")?.addEventListener("click", logOut);
    document.getElementById("new-chat-btn")?.addEventListener("click", startNewChat);
    document.getElementById("menu-toggle")?.addEventListener("click", toggleSidebar);
    document.getElementById("sidebar-overlay")?.addEventListener("click", closeSidebar);
    document.getElementById("export-chat-btn")?.addEventListener("click", exportCurrentChat);

    document.getElementById("clear-chat-btn")?.addEventListener("click", () => {
        if (confirm("Clear this chat?")) startNewChat();
    });

    document.getElementById("voice-btn")?.addEventListener("click", () => {
        isRecording ? stopRecording() : startRecording();
    });

    document.getElementById("quick-suggestions")?.addEventListener("click", (e) => {
        const chip = e.target.closest(".suggestion-chip");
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

    initSidebarTabs();
    document.getElementById("user-input").focus();
});
