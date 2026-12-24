
import { initGroups } from "./components/groupSpace.js";
import { initPush, clearChatPush } from "./services/notifications.js";
import { initTyping, clearTyping, stopComposing } from "./services/typing.js";
import { groupIndex } from "./services/groups.js";
import { initChatTools } from "./components/chatTools.js";
import { renderChatList } from "./components/chatList.js";
import { resetInboxActivity } from "./components/inboxActivity.js";
import {initInboxMenu,quiet} from "./components/inboxMenu.js";
import { markRead, refreshInbox, setPreview } from "./services/inbox.js";
import { updateInviteManager } from "./components/inviteManager.js";
import { updateShieldPanel } from "./components/shieldPanel.js";
import { initNavigator } from "./components/navigator.js";
import { initMenu } from "./components/menu.js";
import { initNewChat } from "./components/newChat.js";

import {
    openChat,
    prependMessages,
    renderMessages,
    scrollMessagesToBottom
} from "./pages/chat.js";

import { setProfileUser, handleProfileBack } from "./pages/profile.js";
import { trackActivity } from "./services/activity.js";
import { loadProfile } from "./services/profileService.js";

import { initTheme } from "./theme.js";
import { initNavigation } from "./navigation.js";

import { supabase } from "./services/supabase.js";

import {
    loadUserChats,
    createDirectChat,
    loadChatMessages,
    sendChatMessage
} from "./services/chatService.js";

import { subscribeToMessages } from "./services/realtimeService.js";

import { initAuth } from "./auth.js";

import {
    getMaintenanceStatus
} from "./services/maintenanceService.js";

import {
    showMaintenanceScreen,
    hideMaintenanceScreen
} from "./components/maintenanceScreen.js";

let activeChat = null;
let currentUser = null;
let pendingNotificationChatId = null;
let restoringChatFromUrl = false;
// Не отправляем черновики на сервер и не записываем их на диск.
const chatDrafts = new Map();
let userChats = [];
let appInitialized = false;
let chatLoadRequest = 0;

let mobileHistoryActive = false;
let ignoreNextPopState = false;

let connectionScreen = null;
let sessionCheckPromise = null;


// Состояние главного поиска.
let displayedChats = [];
let displayedSearchMessages = [];

const MESSAGE_CACHE_TIME = 15000;

// Realtime.
let stopRealtimeMessages = null;
let receiveMessage;

/* ==============================
   ПРОВЕРКА СЕТЕВЫХ ОШИБОК
============================== */

function isNetworkError(error) {
    if (!navigator.onLine) return true;

    const message = String(
        error?.message || error || ""
    ).toLowerCase();

    return (
        error?.name === "TypeError" ||
        message.includes("failed to fetch") ||
        message.includes("fetch failed") ||
        message.includes("networkerror") ||
        message.includes("network request failed") ||
        message.includes("load failed") ||
        message.includes("connection refused") ||
        message.includes("internet disconnected") ||
        message.includes("offline")
    );
}

/* ==============================
   ЭКРАН ОТСУТСТВИЯ СОЕДИНЕНИЯ
============================== */

function createConnectionScreen() {
    if (connectionScreen) return connectionScreen;

    const style = document.createElement("style");

    style.textContent = `
        .connection-screen {
            position: fixed;
            inset: 0;
            z-index: 99999;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            background: var(--bg-color, #101820);
            color: var(--text-color, #f1f5f7);
            font-family: inherit;
        }

        .connection-card {
            width: 100%;
            max-width: 380px;
            padding: 32px 24px;
            border-radius: 16px;
            text-align: center;
            background: var(--surface-color, #1b2933);
            border: 1px solid var(--border-color, #293944);
        }

        .connection-icon {
            width: 58px;
            height: 58px;
            margin: 0 auto 20px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 18px;
            background: rgba(54, 197, 214, 0.12);
            color: #36c5d6;
        }

        .connection-icon svg {
            width: 29px;
            height: 29px;
        }

        .connection-card h2 {
            margin: 0 0 10px;
            font-size: 22px;
            font-weight: 700;
        }

        .connection-card p {
            margin: 0;
            color: var(--secondary-text, #91a1ab);
            font-size: 14px;
            line-height: 1.6;
        }

        .connection-retry {
            width: 100%;
            min-height: 46px;
            margin-top: 24px;
            border: none;
            border-radius: 10px;
            background: #36c5d6;
            color: #101820;
            font-size: 14px;
            font-weight: 700;
            cursor: pointer;
            transition: background 0.2s, opacity 0.2s;
        }

        .connection-retry:hover {
            background: #28aabb;
        }

        .connection-retry:disabled {
            opacity: 0.6;
            cursor: wait;
        }

        .connection-status {
            min-height: 20px;
            margin-top: 14px !important;
            font-size: 12px !important;
        }

        .connection-screen[hidden] {
            display: none !important;
        }

        @media (max-width: 480px) {
            .connection-card {
                padding: 28px 20px;
            }
        }
    `;

    document.head.appendChild(style);

    connectionScreen = document.createElement("section");
    connectionScreen.className = "connection-screen";
    connectionScreen.id = "connectionScreen";
    connectionScreen.hidden = true;

    connectionScreen.innerHTML = `
        <div class="connection-card">

            <div class="connection-icon">
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                >
                    <path d="M2 8.5a15 15 0 0 1 20 0"/>
                    <path d="M5 12a10 10 0 0 1 14 0"/>
                    <path d="M8.5 15.5a5 5 0 0 1 7 0"/>
                    <path d="M12 20h.01"/>
                    <path d="m3 3 18 18"/>
                </svg>
            </div>

            <h2>Нет подключения</h2>

            <p id="connectionDescription">
                Не удалось подключиться к серверам Upwave.
                Проверь интернет-соединение и попробуй снова.
            </p>

            <button
                class="connection-retry"
                id="connectionRetryButton"
                type="button"
            >
                Повторить попытку
            </button>

            <p
                class="connection-status"
                id="connectionStatus"
                aria-live="polite"
            ></p>

        </div>
    `;

    document.body.appendChild(connectionScreen);

    document
        .getElementById("connectionRetryButton")
        .addEventListener("click", async () => {
            await checkSession();
        });

    return connectionScreen;
}

/* ==============================
   УПРАВЛЕНИЕ ЭКРАНАМИ
============================== */

function showConnectionScreen(message) {
    const authScreen = document.getElementById("authScreen");
    const app = document.getElementById("app");

    const screen = createConnectionScreen();

    authScreen.hidden = true;
    authScreen.style.display = "none";

    app.hidden = true;
    app.style.display = "none";

    screen.hidden = false;
    screen.style.display = "flex";

    document.getElementById("connectionDescription").textContent =
        message || "Не удалось подключиться к серверам Upwave. Проверь интернет-соединение и попробуй снова.";

    document.getElementById("connectionStatus").textContent = "";

    document.body.classList.add("app-ready");
}

function showAuthScreen() {
    const authScreen = document.getElementById("authScreen");
    const app = document.getElementById("app");

    authScreen.hidden = false;
    authScreen.style.display = "";

    app.hidden = true;
    app.style.display = "none";

    if (connectionScreen) {
        connectionScreen.hidden = true;
        connectionScreen.style.display = "none";
    }

    document.body.classList.add("app-ready");
}

function hideConnectionScreen() {
    if (!connectionScreen) return;

    connectionScreen.hidden = true;
    connectionScreen.style.display = "none";
}

/* ==============================
   ПРОВЕРКА РЕЖИМА ОБСЛУЖИВАНИЯ
============================== */

async function checkMaintenanceAccess(authUser = null) {



    const status = await getMaintenanceStatus(
        authUser?.id || null
    );

    if (status.active) {
        const authScreen = document.getElementById("authScreen");
        const app = document.getElementById("app");

        authScreen.hidden = true;
        authScreen.style.display = "none";

        app.hidden = true;
        app.style.display = "none";

        hideConnectionScreen();

        showMaintenanceScreen(
            status.endsAt,

            () => {
                checkSession();
            },
        );

        document.body.classList.add("app-ready");

        return true;
    }

    hideMaintenanceScreen();

    return false;
}

/* ==============================
   REALTIME — ОСТАНОВКА ПОДПИСКИ
============================== */

let realtimeVersion = 0;
let syncTimer;

function stopRealtimeSubscription() {
    realtimeVersion++;
    clearTimeout(syncTimer);
    if (!stopRealtimeMessages) return;

    stopRealtimeMessages();
    stopRealtimeMessages = null;
}

/* ==============================
   REALTIME — НОВЫЕ СООБЩЕНИЯ
============================== */

async function syncOpenChat(version, chat, requestId, attempt = 0) {
    const valid = () => version === realtimeVersion
        && activeChat === chat && requestId === chatLoadRequest;
    if (!valid()) return;

    const retry = delay => {
        if (valid() && attempt < 5) {
            syncTimer = setTimeout(() => {
                syncOpenChat(version, chat, requestId, attempt + 1);
            }, delay);
        }
    };
    if (document.getElementById("messageInput").disabled || chat.loadingOlder) {
        retry(1000);
        return;
    }

    try {
        const boundary = chat.oldest;
        const previous = new Set(chat.messages);
        const pages = [];
        let page;
        do {
            page = await loadChatMessages(chat.id, currentUser.id, page?.messages[0]);
            if (!valid()) return;
            pages.push(page.messages);
        } while (boundary && page.hasOlder &&
            !page.messages.some(item => String(item.id) === String(boundary.id)) &&
            page.messages[0].createdAt >= boundary.createdAt);

        if (chat.loadingOlder || chat.oldest !== boundary) {
            retry(500);
            return;
        }
        const loaded = pages.reverse().flat();
        const start = boundary
            ? loaded.findIndex(item => String(item.id) === String(boundary.id))
            : -1;
        const history = start > 0 ? loaded.slice(start) : loaded;
        const ids = new Set(history.map(item => String(item.id)));
        const extra = chat.messages.filter(item =>
            (item.pending || !previous.has(item)) && !ids.has(String(item.id))
        );
        chat.messages = history.concat(extra).sort((a, b) =>
            Date.parse(a.createdAt) - Date.parse(b.createdAt)
        );
        chat.oldest = history[0];
        chat.hasOlder = start > 0 || page.hasOlder;
        chat.messagesLoadedAt = Date.now();
        chat.needsSync = false;
        const last = chat.messages.at(-1);
        setPreview(chat, last);
        renderMessages(chat);
        updateChatList();
    } catch (error) {
        if (valid()) {
            console.warn("Не удалось обновить историю чата.", error);
            retry(1000 * 2 ** attempt);
        }
    }
}

function startRealtimeMessages() {
    stopRealtimeSubscription();
    const version = realtimeVersion;
    let discovering = false;
    async function discoverChats() {
        if (discovering) return;
        discovering = true;
        try {
            const chats = await loadUserChats(currentUser.id);
            if (version !== realtimeVersion) return;
            const known = new Set(userChats.map(chat => chat.id));
            userChats.push(...chats.filter(chat => !known.has(chat.id)));
            syncGroups();
            refreshChatSummaries(true);
            updateChatList();
        } catch (error) {
            console.warn("Не удалось обновить список чатов", error);
        } finally {
            discovering = false;
        }
    }

    receiveMessage = message => {
        if (version !== realtimeVersion || !currentUser || !message) return;

        const chat = userChats.find(
            item => String(item.id) === String(message.chat_id)
        );

        if (!chat) {
            discoverChats();
            return;
        }

        const senderId = message.sender_id;
        const isOwn = String(senderId) === String(currentUser.id);

        const member = chat.members?.find(
            item => String(item.id) === String(senderId)
        );

        const author = isOwn
            ? (
                currentUser.displayName
                || currentUser.username
                || "Пользователь"
            )
            : (
                member?.display_name
                || member?.username
                || chat.name
                || "Пользователь"
            );

        const createdAt = message.created_at;

        const formattedTime = new Date(
            createdAt
        ).toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit"
        });

        const newMessage = {
            id: message.id,
            author,
            text: message.content,
            time: formattedTime,
            own: isOwn,
            senderId,
            createdAt
        };

        if (!Array.isArray(chat.messages)) {
            chat.messages = [];
        }

        // Защита от дубликатов.
        const existingIndex = chat.messages.findIndex(
            item => String(item.id) === String(message.id)
        );

        if (existingIndex !== -1) return;

        const hasLoadedMessages =
            typeof chat.messagesLoadedAt === "number";

        if (hasLoadedMessages || chat === activeChat) {
            // Если собственное сообщение уже отображается
            // как отправляющееся, заменяем его.
            const pendingIndex = chat.messages.findIndex(
                item =>
                    item.pending
                    && String(item.senderId) === String(senderId)
                    && item.text === message.content
            );

            if (pendingIndex !== -1) {
                chat.messages[pendingIndex] = newMessage;
            } else {
                chat.messages.push(newMessage);
            }

            if (hasLoadedMessages) chat.messagesLoadedAt = Date.now();
        }

        // Обновляем последнее сообщение.
        if (!isOwn && String(chat.lastMessageId) !== String(message.id)) {
            chat.unread++;
            announceGroup(chat, newMessage);
        }
        if(!isOwn) clearTyping(chat.id);
        setPreview(chat, newMessage);

        // Если чат открыт — отображаем новое сообщение.
        if (
            activeChat
            && String(activeChat.id) === String(chat.id)
            && hasLoadedMessages
            && !document.getElementById("messageInput").disabled
        ) {
            renderMessages(chat);
        }

        updateChatList();
    };

    let checking = false;
    async function checkLatest() {
        const chat = activeChat;
        const request = chatLoadRequest;
        if (checking || !chat || !currentUser || chat.loadingOlder ||
            document.getElementById("messageInput").disabled) return;
        checking = true;
        try {
            // Compare with rendered history, not the sidebar preview which updates independently.
            const { data, error } = await supabase.from("messages").select("id")
                .eq("chat_id", chat.id).order("created_at", {ascending:false})
                .order("id", {ascending:false}).limit(1);
            if (error || version !== realtimeVersion || activeChat !== chat || request !== chatLoadRequest) return;
            const last = chat.messages.findLast(m => !m.pending && !m.failed);
            if (data[0]?.id !== last?.id || chat.needsSync) {
                await syncOpenChat(version, chat, request);
            }
        } finally {
            checking = false;
        }
    }

    stopRealtimeMessages = subscribeToMessages(
        receiveMessage,

        status => {
            if (version !== realtimeVersion || !currentUser) return;
            clearTimeout(syncTimer);
            for (const chat of userChats) chat.needsSync = true;
            if (status === "SUBSCRIBED") refreshChatSummaries(true);
            if (status === "SUBSCRIBED" && activeChat) {
                syncOpenChat(version, activeChat, chatLoadRequest);
            }
        },
        event => {
            if (version === realtimeVersion && currentUser) {
                if(event?.kind==="inbox") return refreshChatSummaries(true);
                chatTools.changed(event);
                if (event?.kind === "group") syncGroups();
            }
        },
        checkLatest
    );
}

/* ==============================
   ПОКАЗ ПРИЛОЖЕНИЯ
============================== */

async function showMessenger(authUser) {
    if (!navigator.onLine) {
        showConnectionScreen(
            "Нет подключения к интернету. Твоя сохранённая авторизация не сброшена. Подключись к сети и повтори попытку."
        );

        return;
    }

    try {
        const maintenanceActive = await checkMaintenanceAccess(
            authUser
        );

        if (maintenanceActive) {
            stopRealtimeSubscription();
            return;
        }
    } catch (error) {
        console.error(
            "Ошибка проверки технического обслуживания:",
            error
        );

        showConnectionScreen(
            "Не удалось проверить состояние серверов Upwave. Попробуй повторить попытку."
        );

        return;
    }

    const [profileResult, chatsResult] = await Promise.allSettled([
        loadProfile(authUser.id, true),

        loadUserChats(authUser.id)
    ]);

    const profileResponse = profileResult.status === "fulfilled"
        ? profileResult.value
        : null;

    if (!navigator.onLine) {
        showConnectionScreen(
            "Соединение с интернетом было потеряно во время загрузки Upwave. Восстанови подключение и повтори попытку."
        );

        return;
    }

    if (!profileResponse) {
        console.error(
            "Ошибка загрузки профиля:",
            profileResult.reason
        );

        showConnectionScreen(
            "Не удалось загрузить профиль. Возможно, сервер временно недоступен. Попробуй подключиться снова."
        );

        return;
    }

    if (currentUser?.id !== profileResponse.id) {
        if (groups.opened()) groups.close();
        groupNotice.hidden = true;
        chatDrafts.clear();
        document.getElementById("messageInput").value = "";
    }
    currentUser = profileResponse;
    initPush(currentUser.id);
    initTyping(currentUser.id,()=>activeChat,()=>userChats);
    updateInviteManager(currentUser);
    updateShieldPanel(currentUser);

    setProfileUser(currentUser, writeFromProfile, async (id, stillOpen) => {
        const group = userChats.find(chat => String(chat.id) === String(id));
        if (group) await selectChat(group);
        else await handleChatCreated({id}, stillOpen);
    });
    trackActivity(currentUser.id);

    if (chatsResult.status === "fulfilled") {
        userChats = chatsResult.value;
    } else {
        console.error(
            "Ошибка загрузки чатов:",
            chatsResult.reason
        );

        userChats = [];
    }

    displayedChats = userChats;
    displayedSearchMessages = [];

    if (!navigator.onLine) {
        showConnectionScreen(
            "Соединение с интернетом было потеряно. Восстанови его, чтобы продолжить работу с Upwave."
        );

        return;
    }

    hideConnectionScreen();

    document.getElementById("authScreen").hidden = true;
    document.getElementById("authScreen").style.display = "none";

    document.getElementById("app").hidden = false;
    document.getElementById("app").style.display = "";

    document.body.classList.add("app-ready");

    if (!appInitialized) {
        appInitialized = true;
        initApp();
    } else {
        updateChatList(userChats, []);
    }

    // Запускаем подписку после загрузки чатов.
    refreshChatSummaries();
    startRealtimeMessages();
    syncGroups();
    groups.fromLink();

    // Открываем диалог, указанный в push-уведомлении.
    const requestedChatId =
        new URLSearchParams(location.search).get("openChat") ||
        pendingNotificationChatId ||
        chatIdFromUrl();

    pendingNotificationChatId = null;

    if (requestedChatId) {
        history.replaceState(
            null,
            "",
            location.pathname + location.hash
        );

        const requestedChat = userChats.find(
            chat => String(chat.id) === String(requestedChatId)
        );

        if (requestedChat) {
            restoringChatFromUrl = true;
            await selectChat(requestedChat);
            restoringChatFromUrl = false;
        }
    }
}

/* ==============================
   МОБИЛЬНАЯ НАВИГАЦИЯ
============================== */

function isMobileView() {
    return window.matchMedia("(max-width: 700px)").matches;
}

function chatIdFromUrl() {
    if (!location.hash.startsWith("#chat=")) return null;
    return decodeURIComponent(location.hash.slice(6));
}

function updateChatUrl(chat, replace = false) {
    const url = location.pathname + location.search + "#chat=" + encodeURIComponent(chat.id);
    history[replace || restoringChatFromUrl ? "replaceState" : "pushState"]({ upwaveChat: true, chatId: String(chat.id) }, "", url);
}

function clearChatUrl() {
    if (location.hash.startsWith("#chat=")) {
        history.replaceState(history.state, "", location.pathname + location.search);
    }
}

function initMobileNavigation() {
    const backButton = document.getElementById("backToChatsButton");

    if (!backButton || mobileHistoryActive) return;

    mobileHistoryActive = true;

    backButton.addEventListener("click", () => {
        closeChat(true);
    });

    window.addEventListener("popstate", () => {
        // Профиль — верхний экран навигации. Обрабатываем его до hash чата,
        // иначе первый свайп проходит в историю чата, а следующий — в браузер.
        if (handleProfileBack()) return;

        const requestedChatId = chatIdFromUrl();
        if (requestedChatId) {
            const requestedChat = userChats.find(chat => String(chat.id) === requestedChatId);
            if (requestedChat) {
                selectChat(requestedChat);
                return;
            }
        }
        if (groups.opened()) {
            groups.close();
            if (activeChat && isMobileView()) history.pushState({ upwaveChat: true }, "");
            return;
        }
        if (ignoreNextPopState) {
            ignoreNextPopState = false;
            return;
        }

        if (activeChat) {
            closeChat(false);
        }
    });
}

function switchDraft(nextChat) {
    const input = document.getElementById("messageInput");
    const changed = chatDrafts.has(nextChat?.id) || Boolean(activeChat && input.value.trim());
    if (activeChat) {
        if (input.value.trim()) chatDrafts.set(activeChat.id, input.value);
        else chatDrafts.delete(activeChat.id);
    }
    input.value = nextChat ? chatDrafts.get(nextChat.id) || "" : "";
    if (nextChat) chatDrafts.delete(nextChat.id);
    return changed;
}

function closeChat(updateHistory = true) {
    if (!activeChat) return;

    chatTools.close();
    switchDraft(null);
    stopComposing();
    activeChat = null;
    chatLoadRequest++;

    document.querySelector(".app").classList.remove("chat-open");

    document.querySelectorAll(".chat-item").forEach(item => {
        item.classList.remove("active");
    });

    document.getElementById("chatHeader").hidden = true;
    document.getElementById("messagesList").hidden = true;
    document.getElementById("messageFooter").hidden = true;
    document.getElementById("welcomeScreen").hidden = false;

    document.getElementById("messageInput").disabled = true;
    document.querySelector(".send-button").disabled = true;

    updateChatList();

    if (updateHistory && isMobileView()) {
        if (mobileHistoryActive) {
            ignoreNextPopState = true;
            history.back();
        }
    } else if (updateHistory) {
        clearChatUrl();
    }
}

/* ==============================
   ВЫБОР ЧАТА
============================== */

const historyList = document.getElementById("messagesList");

historyList.addEventListener("click", async event => {
    const button = event.target.closest(".history-button");
    const chat = activeChat;
    if (!button || !chat?.hasOlder || chat.loadingOlder) return;

    const requestId = chatLoadRequest;
    chat.loadingOlder = true;
    button.disabled = true;
    button.textContent = "Загрузка…";
    try {
        const page = await loadChatMessages(chat.id, currentUser.id, chat.oldest);
        if (requestId !== chatLoadRequest || activeChat !== chat) return;
        chat.loadingOlder = false;
        chat.hasOlder = page.hasOlder;
        chat.oldest = page.messages[0];
        const ids = new Set(chat.messages.map(item => String(item.id)));
        const older = page.messages.filter(item => !ids.has(String(item.id)));
        chat.messages.unshift(...older);
        prependMessages(chat, older);
    } catch (error) {
        if (requestId !== chatLoadRequest || activeChat !== chat) return;
        chat.loadingOlder = false;
        const retry = historyList.querySelector(".history-button");
        if (retry) {
            retry.disabled = false;
            retry.textContent = "Не удалось загрузить. Повторить";
        }
    }
});

async function selectChat(chat, targetMessageId = null) {
    if (!chat) return;

    // Only an explicit visit consumes a reminder set on another device.
    chat.consumeReminder = Boolean(chat.marked);
    const wasChatOpen = Boolean(activeChat);

    const hasDraftChange = switchDraft(chat);
    stopComposing();
    activeChat = chat;
    clearChatPush(chat.id);
    if (hasDraftChange) updateChatList();
    chat.loadingOlder = false;

    const requestId = ++chatLoadRequest;

    document.querySelectorAll(".chat-item").forEach(item => {
        item.classList.toggle(
            "active",
            item.dataset.id === String(chat.id)
        );
    });

    const input = document.getElementById("messageInput");
    const sendButton = document.querySelector(".send-button");

    const hasCache =
        Array.isArray(chat.messages)
        && typeof chat.messagesLoadedAt === "number";

    const cacheIsFresh = hasCache
        && !chat.needsSync
        && Date.now() - chat.messagesLoadedAt < MESSAGE_CACHE_TIME;

    const targetInCache = targetMessageId
        && hasCache
        && chat.messages.some(
            message => String(message.id) === String(targetMessageId)
        );

    renderHeader(chat);
    chatTools.open(chat);

    document.querySelector(".app").classList.add("chat-open");

    if (!wasChatOpen || chatIdFromUrl() !== String(chat.id)) updateChatUrl(chat);

    if (
        (cacheIsFresh && !targetMessageId)
        || (targetMessageId && targetInCache && !chat.needsSync)
    ) {
        renderMessages(chat, {
            forceBottom: !targetMessageId
        });

        input.disabled = false;
        sendButton.disabled = false;

        scheduleReadCheck();
        if (targetMessageId) {
            scrollToSearchMessage(targetMessageId);
        } else {
            scrollMessagesToBottom();
        }

        return;
    }

    input.disabled = true;
    sendButton.disabled = true;
    historyList.textContent = "Загрузка…";
    const previous = new Set(chat.messages);
    const userId = currentUser.id;

    try {
        let page = await loadChatMessages(chat.id, userId);
        if (requestId !== chatLoadRequest || activeChat !== chat) return;
        const pages = [page.messages];
        while (targetMessageId && page.hasOlder &&
            !page.messages.some(item => String(item.id) === String(targetMessageId))) {
            page = await loadChatMessages(chat.id, userId, page.messages[0]);
            if (requestId !== chatLoadRequest || activeChat !== chat) return;
            pages.push(page.messages);
        }

        const mergedMessages = pages.reverse().flat();
        chat.oldest = mergedMessages[0];
        chat.hasOlder = page.hasOlder;
        const ids = new Set(mergedMessages.map(item => String(item.id)));
        for (const item of chat.messages) {
            if ((item.pending || !previous.has(item)) && !ids.has(String(item.id))) {
                mergedMessages.push(item);
            }
        }
        chat.messages = mergedMessages;
        chat.needsSync = false;
        chat.messagesLoadedAt = Date.now();

        setPreview(chat, mergedMessages.at(-1));

        renderMessages(chat, {
            forceBottom: !targetMessageId
        });

        if (targetMessageId) {
            scrollToSearchMessage(targetMessageId);
        } else {
            scrollMessagesToBottom();
        }

        updateChatList();

    } catch (error) {
        console.error(error);

        if (requestId === chatLoadRequest) {
            const messagesList = document.getElementById("messagesList");

            if (messagesList) {
                messagesList.textContent =
                    "Не удалось загрузить сообщения.";
            }
        }

    } finally {
        if (
            requestId === chatLoadRequest
            && String(activeChat?.id) === String(chat.id)
        ) {
            input.disabled = false;
            sendButton.disabled = false;
        }
    }
}

/* ==============================
   ПЕРЕХОД К НАЙДЕННОМУ СООБЩЕНИЮ
============================== */

function scrollToSearchMessage(messageId) {
    requestAnimationFrame(() => {
        const messagesArea = document.getElementById("messagesArea");

        if (!messagesArea) return;

        const target = document.querySelector(
            `#messagesList [data-message-id="${CSS.escape(String(messageId))}"]`
        );

        if (!target) {
            console.warn(
                "Найденное сообщение не отображается в чате:",
                messageId
            );

            return;
        }

        const areaRect = messagesArea.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();

        const targetPosition =
            messagesArea.scrollTop
            + targetRect.top
            - areaRect.top
            - (messagesArea.clientHeight - targetRect.height) / 2;

        messagesArea.scrollTo({
            top: Math.max(0, targetPosition),
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });

        target.classList.add("search-message-highlight");

        setTimeout(() => {
            target.classList.remove("search-message-highlight");
        }, 1800);
    });
}

/* ==============================
   ВЫБОР РЕЗУЛЬТАТА ПОИСКА
============================== */

function selectSearchMessage(message) {
    const chat = userChats.find(
        item => String(item.id) === String(message.chatId)
    );

    if (!chat) {
        console.error(
            "Чат найденного сообщения отсутствует:",
            message.chatId
        );

        return;
    }

    selectChat(chat, message.id);
}

/* ==============================
   ОБНОВЛЕНИЕ СПИСКА ЧАТОВ
============================== */

document.addEventListener("upwave:profile-saved", () => {
    const saved = userChats.find(chat => chat.saved);
    if (!saved || !currentUser) return;
    saved.avatarUrl = currentUser.avatarUrl;
    if (activeChat === saved) renderHeader(saved);
    updateChatList();
});
const inboxMenu=initInboxMenu({
    chats:()=>userChats, jump:selectChat, redraw:()=>updateChatList(),
    async changed(chat, action){
        if(action==="leave") return removeGroup(chat.id);
        if(["remove","unread","clear","archive"].includes(action) && activeChat===chat)closeChat();
        if(action==="remove"||action==="clear"){
            chat.messages=[];
            chat.messagesLoadedAt=null;
            chat.needsSync=true;
            setPreview(chat,null);
            displayedSearchMessages=displayedSearchMessages.filter(m=>m.chatId!==chat.id);
            if(action==="remove")chat.removed=true;
        }
        await refreshChatSummaries(true);
    }
});
function refreshChatSummaries(refreshLatest = false) {
    const owner = currentUser;
    if (!owner) return;
    const savedAvatar=activeChat?.avatarUrl;
    const open=activeChat;
    const cleared=open?.cleared;
    return refreshInbox(userChats, owner.id, () => {
        if (currentUser !== owner) return;
        if(open && activeChat===open){
            if(open.saved && savedAvatar!==open.avatarUrl)renderHeader(open);
            if(open.cleared && cleared!==open.cleared){
                if(open.removed && !open.lastMessageId)closeChat();
                else selectChat(open);
            }
        }
        displayedSearchMessages=displayedSearchMessages.filter(m=>{
            const c=userChats.find(c=>c.id===m.chatId);
            return c && (!c.cleared || Date.parse(m.createdAt)>Date.parse(c.cleared));
        });
        updateChatList();
    }, refreshLatest).catch(error => console.warn("Ошибка обновления диалогов", error));
}

const readingArea = document.getElementById("messagesArea");
let readFrame;
function scheduleReadCheck() {
    if (readFrame) return;
    readFrame = requestAnimationFrame(() => {
        readFrame = null;
        const chat = activeChat;
        if (!chat || document.hidden || !document.hasFocus() || document.getElementById("profileOverlay").open || !readingArea.clientHeight ||
            document.getElementById("messageInput").disabled) return;
        const last = historyList.lastElementChild;
        if (!last && chat.marked && !chat.lastMessageId) {
            if (markRead(chat)) updateChatList();
            return;
        }
        if (!last || last.dataset.messageId !== String(chat.lastMessageId)) return;
        if (readingArea.scrollHeight - readingArea.scrollTop - readingArea.clientHeight > 4) return;
        if (document.querySelector("dialog[open]") || groups.opened()) return;
        chatTools.read(chat);
        if (markRead(chat)) updateChatList();
    });
}
readingArea.addEventListener("scroll", scheduleReadCheck, { passive: true });
document.addEventListener("visibilitychange", scheduleReadCheck);
document.getElementById("profileOverlay").addEventListener("close", scheduleReadCheck);
window.addEventListener("resize", scheduleReadCheck);
window.addEventListener("focus", scheduleReadCheck);

function updateChatList(
    filteredChats = displayedChats,
    searchMessages = displayedSearchMessages
) {
    displayedChats = Array.isArray(filteredChats)
        ? filteredChats
        : userChats;

    displayedSearchMessages = Array.isArray(searchMessages)
        ? searchMessages
        : [];

    scheduleReadCheck();
    userChats.sort((a, b) =>
        Date.parse(b.lastMessageAt || b.created_at) - Date.parse(a.lastMessageAt || a.created_at)
    );
    inboxMenu.closeMissing();
    const {rows,messages,empty}=inboxMenu.filter(displayedChats,displayedSearchMessages);
    renderChatList(
        rows,
        selectChat,
        messages,
        selectSearchMessage,
        userChats,
        chatDrafts,
        currentUser?.id
    );

    if (!rows.length && !messages.length) {
        const hint = document.createElement("p");
        hint.className = "ib-empty";
        hint.textContent = empty;
        document.getElementById("chatList").append(hint);
    }

    if (activeChat) {
        const activeItem = document.querySelector(
            `.chat-item[data-id="${CSS.escape(String(activeChat.id))}"]`
        );

        activeItem?.classList.add("active");
    }
}

/* ==============================
   СОЗДАНИЕ И ОТКРЫТИЕ ЧАТА
============================== */

async function writeFromProfile(userId, stillOpen) {
    if (!currentUser || currentUser.id === userId) return;
    const existing = userChats.find(chat => chat.userId === userId);
    if (existing === activeChat) {
        scrollMessagesToBottom();
        return;
    }
    if (existing) return selectChat(existing);
    const id = await createDirectChat(userId);
    if (stillOpen()) await handleChatCreated({ id }, stillOpen);
}

async function handleChatCreated({ id }, stillOpen = () => true) {
    const updatedChats = await loadUserChats(currentUser.id);
    syncVersion++;
    if (!stillOpen()) return;

    userChats.splice(0, userChats.length, ...updatedChats);
    syncGroups();
    refreshChatSummaries();

    const searchInput = document.getElementById("searchInput");

    if (searchInput) {
        searchInput.value = "";
        searchInput.dispatchEvent(new Event("input"));
    }

    updateChatList(userChats, []);

    const chat = userChats.find(
        item => String(item.id) === String(id)
    );

    if (!chat) {
        throw new Error("Чат создан, но не найден в списке.");
    }

    await selectChat(chat);
}

/* ==============================
   ОТПРАВКА СООБЩЕНИЙ
============================== */

function initMessages() {
    const form = document.getElementById("messageForm");
    const input = document.getElementById("messageInput");
    const sendButton = form.querySelector(".send-button");

    // Keep the input focused when the send button is tapped on touch devices.
    // Moving focus to the button is what makes the virtual keyboard disappear.
    sendButton?.addEventListener("pointerdown", event => {
        if (isMobileView()) {
            event.preventDefault();
            input.focus({ preventScroll: true });
        }
    });

    const face = sendButton.querySelector(".send-face");
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    function stopSendMotion() {
        face?.getAnimations?.({ subtree: true }).forEach(animation => animation.cancel());
    }
    reduceMotion.addEventListener?.("change", stopSendMotion);
    function animateSend() {
        if (!face?.animate || reduceMotion.matches) return;
        const glyph = face.querySelector("svg");
        stopSendMotion();
        face.animate([
            { transform: "translateY(2px) scale(.88)", backgroundColor: "var(--accent)", color: "var(--accent-contrast)" },
            { transform: "translateY(-1px) scale(1.055)", offset: .52 },
            { transform: "none" }
        ], { duration: 245, easing: "ease-out" });
        glyph.animate([
            { transform: "translate(-2px,2px)" },
            { transform: "translate(3px,-3px)", offset: .48 },
            { transform: "none" }
        ], { duration: 255, easing: "ease-out" });
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const text = input.value.trim();

        if (!text || !activeChat || input.disabled || activeChat.canSend === false) return;

        animateSend();
        if (isMobileView()) input.focus({ preventScroll: true });

        const selectedChat = activeChat;
        const senderId = currentUser.id;

        const temporaryId =
            `local-${Date.now()}-${Math.random()}`;

        const now = new Date();

        const temporaryMessage = {
            id: temporaryId,
            author: currentUser.displayName
                || currentUser.username
                || "Пользователь",
            text,
            time: now.toLocaleTimeString("ru-RU", {
                hour: "2-digit",
                minute: "2-digit"
            }),
            own: true,
            senderId: currentUser.id,
            createdAt: now.toISOString(),
            pending: true
        };

        if (!Array.isArray(selectedChat.messages)) {
            selectedChat.messages = [];
        }

        selectedChat.messages.push(temporaryMessage);
        selectedChat.messagesLoadedAt = Date.now();

        setPreview(selectedChat, temporaryMessage);

        stopComposing();
        input.value = "";

        if (activeChat?.id === selectedChat.id) {
            renderMessages(selectedChat, {
                forceBottom: true
            });
        }

        updateChatList();

        try {
            const savedMessage = await sendChatMessage(
                selectedChat.id,
                currentUser.id,
                text,
                !selectedChat.saved
            );

            const messageIndex = selectedChat.messages.findIndex(
                message => message.id === temporaryId
            );

            if (messageIndex !== -1) {
                if (selectedChat.messages.some(m => m.id === savedMessage.id)) {
                    selectedChat.messages.splice(messageIndex, 1);
                } else {
                    selectedChat.messages[messageIndex] = savedMessage;
                }
            }

            selectedChat.messagesLoadedAt = Date.now();

            if (selectedChat.lastMessageId === temporaryId) setPreview(selectedChat, savedMessage);

            if (activeChat?.id === selectedChat.id) {
                renderMessages(selectedChat, {
                    forceBottom: true
                });
            }

            updateChatList();

        } catch (error) {
            console.error("Ошибка отправки сообщения:", error);
            if (currentUser?.id !== senderId) return;

            selectedChat.messages = selectedChat.messages.filter(
                message => message.id !== temporaryId
            );

            selectedChat.messagesLoadedAt = Date.now();

            const lastMessage = selectedChat.messages[
                selectedChat.messages.length - 1
            ];

            setPreview(selectedChat, lastMessage);

            if (activeChat?.id === selectedChat.id) {
                renderMessages(selectedChat, {
                    forceBottom: true
                });

                if (!input.value.trim()) {
                    input.value = text;
                }
            } else if (!chatDrafts.has(selectedChat.id)) {
                chatDrafts.set(selectedChat.id, text);
            }

            updateChatList();

            alert(
                error.message || "Не удалось отправить сообщение."
            );
        }

        if (activeChat?.id === selectedChat.id) {
            input.focus();
        }
    });

    input.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            form.requestSubmit();
        }
    });
}

/* ==============================
   ЗАПУСК МЕССЕНДЖЕРА
============================== */

const navigatorPage = initNavigator({
    user: () => currentUser,
    chats: () => userChats,
    share: async (chat, text) => {
        const sender = currentUser.id;
        const sent = await sendChatMessage(chat.id, sender, text, !chat.saved);
        if (currentUser?.id === sender) receiveMessage?.({
            id: sent.id, chat_id: chat.id, sender_id: sender, content: sent.text, created_at: sent.createdAt
        });
    }
});

function initApp() {
    initTheme();

    initMenu(currentUser);

    initMobileNavigation();

    updateChatList(userChats, []);

    initNavigation(() => userChats, (
        chat,
        filteredChats,
        searchMessages,
        searchError
    ) => {
        if (chat) {
            selectChat(chat);
            return;
        }

        updateChatList(
            filteredChats || userChats,
            searchMessages || []
        );

        if (searchError) {
            console.error(
                "Ошибка поиска:",
                searchError
            );
        }
    });

    initNewChat(currentUser, handleChatCreated);

    initMessages();
}

/* ==============================
   ПРОВЕРКА СУЩЕСТВУЮЩЕЙ СЕССИИ
============================== */

async function checkSession() {
    if (sessionCheckPromise) {
        return sessionCheckPromise;
    }

    sessionCheckPromise = (async () => {
        const retryButton = document.getElementById(
            "connectionRetryButton"
        );

        const connectionStatus = document.getElementById(
            "connectionStatus"
        );

        if (retryButton) {
            retryButton.disabled = true;
            retryButton.textContent = "Проверка...";
        }

        if (connectionStatus) {
            connectionStatus.textContent = "Проверяем соединение...";
        }

        try {
            if (!navigator.onLine) {
                showConnectionScreen(
                    "Нет подключения к интернету. Твоя сохранённая авторизация не сброшена. Подключись к сети и повтори попытку."
                );

                return;
            }

            const { data, error } = await supabase.auth.getSession();

            if (error) {
                console.error("Ошибка проверки сессии:", error);

                showConnectionScreen(
                    "Не удалось проверить сохранённую сессию. Попробуй повторить попытку."
                );

                return;
            }

            if (!navigator.onLine) {
                showConnectionScreen(
                    "Соединение с интернетом было потеряно. Восстанови его и повтори попытку."
                );

                return;
            }

            if (!data.session) {
                stopRealtimeSubscription();

                try {
                    const maintenanceActive = await checkMaintenanceAccess();

                    if (maintenanceActive) {
                        return;
                    }
                } catch (error) {
                    console.error(
                        "Ошибка проверки технического обслуживания:",
                        error
                    );

                    showConnectionScreen(
                        "Не удалось проверить состояние серверов Upwave. Попробуй повторить попытку."
                    );

                    return;
                }

                showAuthScreen();
                return;
            }

            await showMessenger(data.session.user);

        } catch (error) {
            console.error("Ошибка запуска Upwave:", error);

            showConnectionScreen(
                "Не удалось подключиться к Upwave. Проверь интернет-соединение и попробуй снова."
            );

        } finally {
            if (retryButton) {
                retryButton.disabled = false;
                retryButton.textContent = "Повторить попытку";
            }
        }
    })();

    try {
        await sessionCheckPromise;
    } finally {
        sessionCheckPromise = null;
    }
}

/* ==============================
   ОТСЛЕЖИВАНИЕ СОЕДИНЕНИЯ
============================== */

window.addEventListener("online", () => {
    if (
        connectionScreen &&
        !connectionScreen.hidden
    ) {
        checkSession();
    } else if (currentUser && stopRealtimeMessages) {
        startRealtimeMessages();
    }
});

window.addEventListener("offline", () => {
    const authScreen = document.getElementById("authScreen");

    if (
        !currentUser &&
        authScreen &&
        !authScreen.hidden
    ) {
        showConnectionScreen(
            "Подключение к интернету отсутствует. Вход и регистрация временно недоступны."
        );
    }
});

/* ==============================
   ОТКЛЮЧЕНИЕ REALTIME ПРИ ВЫХОДЕ
============================== */

supabase.auth.onAuthStateChange(event => {
    if (event === "SIGNED_OUT") {
        if (currentUser) {
            document.body.style.display = "none";
            history.replaceState(null, "", location.pathname + location.search);
            location.reload();
        }
        navigatorPage.close();
        updateInviteManager(null);
        updateShieldPanel(null);
        groups.close();
        groupNotice.hidden = true;
        chatTools.close();
        historyList.replaceChildren();
        chatDrafts.clear();
        document.getElementById("messageInput").value = "";
        trackActivity(null);
        resetInboxActivity();
        setProfileUser(null);
        stopRealtimeSubscription();

        activeChat = null;
        inboxMenu.reset();
        initTyping(null);
        initPush(null);
        currentUser = null;
        pendingNotificationChatId = null;
        userChats = [];

        displayedChats = [];
        displayedSearchMessages = [];

        appInitialized = false;
        chatLoadRequest++;
    }
});

/* ==============================
   ЗАПУСК ПРИЛОЖЕНИЯ
============================== */

const chatTools = initChatTools({
    current: () => activeChat,
    chats: () => userChats,
    user: () => currentUser,
    jump: selectChat,
    showGroup: chat => groups.show(chat),
    receive: row => receiveMessage?.(row),
    scheduleReadCheck,
    invalidate(chat) {
        displayedSearchMessages = displayedSearchMessages.filter(hit => hit.chatId !== chat.id);
        if (chat !== activeChat) chat.needsSync = true;
        const search = document.getElementById("searchInput");
        if (search?.value.trim()) search.dispatchEvent(new Event("input"));
        updateChatList();
        refreshChatSummaries(true);
    },
    removeMissing(chat, missing) {
        if (chat.loadingOlder) {
            chatLoadRequest++;
            chat.loadingOlder = false;
        }
        chat.messages = chat.messages.filter(item => !missing.has(String(item.id)));
        chat.oldest = chat.messages[0];
        if (!chat.messages.length && chat.hasOlder) {
            chat.needsSync = true;
            selectChat(chat);
            return;
        }
        const last = chat.messages.at(-1);
        if (!last) chat.unread = 0;
        setPreview(chat, last);
        renderMessages(chat);
        updateChatList();
    }
});
document.getElementById("chatDialog").addEventListener("close", scheduleReadCheck);

const groups = initGroups({
    user: () => currentUser,
    current: () => activeChat,
    created: handleChatCreated,
    jump: selectChat,
    remove: removeGroup,
    sync: syncGroups
});
document.getElementById("groupSpace").addEventListener("close",scheduleReadCheck);
const groupNotice = document.getElementById("groupNotice");
let groupTimer;
let syncVersion = 0;

function removeGroup(id) {
    if (groups.group()?.id === id) groups.close();
    if (activeChat?.id === id) {
        closeChat();
        historyList.replaceChildren();
    }
    chatDrafts.delete(id);
    userChats = userChats.filter(c => c.id !== id);
    updateChatList(displayedChats.filter(c => c.id !== id), displayedSearchMessages.filter(m => m.chatId !== id));
    if (!document.getElementById("searchInput").value) updateChatList(userChats, []);
    groupNotice.hidden = true;
}

// Refresh membership even when Realtime no longer permits the removed member to receive events.
async function syncGroups() {
    const user = currentUser;
    if (!user || document.hidden || document.getElementById("app").hidden) return;
    const version = ++syncVersion;
    const known = Object.fromEntries(userChats.filter(c => c.groupRevision).map(c => [c.id,c.groupRevision]));
    try {
        const index = await groupIndex(known);
        if (user !== currentUser || version !== syncVersion) return;
        const ids = new Set(index.map(g => g.id));
        const changed = index.some(g => !userChats.some(c => c.id === g.id) || (known[g.id] && known[g.id] !== g.revision));
        const fresh = changed ? await loadUserChats(user.id).catch(() => []) : [];
        if (user !== currentUser || version !== syncVersion) return;
        for (const c of userChats) {
            if (c.type === "group" && !ids.has(c.id)) removeGroup(c.id);
        }
        let redraw = false;
        for (const g of index) {
            let c = userChats.find(c => c.id === g.id);
            const latest = fresh.find(c => c.id === g.id);
            if (!c && latest) { c = latest; userChats.push(c); }
            if (!c) continue;
            if (latest) c.members = latest.members;
            if (c.groupRevision === g.revision && c.alerts === g.alerts &&
                JSON.stringify(c.rights) === JSON.stringify(g.rights)) continue;
            Object.assign(c, {groupRevision:g.revision, alerts:g.alerts, rights:g.rights,
                forwarding:g.forwarding, groupCount:g.count, name:g.name, accent:g.accent, requests:g.requests, mutedUntil:g.muted});
            if ("avatar" in g) c.avatarUrl = g.avatar;
            if (activeChat === c) {
                renderHeader(c);
                chatTools.refresh();
            }
            redraw = true;
        }
        if (redraw) {
            refreshChatSummaries();
            if (!document.getElementById("searchInput").value.trim()) updateChatList(userChats,[]);
            else updateChatList();
        }
    } catch (e) {
        console.warn("Не удалось обновить группы", e.code || e.message);
    }
}
document.addEventListener("upwave:alerts",()=>{updateChatList();refreshChatSummaries();syncGroups();});
function announceGroup(chat, message) {
    if (chat.saved || quiet(chat) || chat === activeChat || (chat.type==="group" && (!chat.alerts || chat.alerts==="silent")) || document.hidden) return;
    if (chat.alerts === "mentions" && !message.text.toLowerCase().split(/[^@a-z0-9_]+/).includes("@"+currentUser.username.toLowerCase())) return;
    groupNotice.textContent = chat.name + " · " + message.author + ": " + message.text.slice(0,100);
    groupNotice.hidden = false;
    groupNotice.onclick = () => {
        groupNotice.hidden = true;
        if (userChats.includes(chat)) selectChat(chat,message.id);
    };
    clearTimeout(groupTimer);
    groupTimer = setTimeout(() => { groupNotice.hidden = true; },5000);
}
function renderHeader(chat) {
    openChat(chat, () => chat.saved ? inboxMenu.collection(chat) : groups.show(chat));
    if (chat.canSend === false) document.getElementById("messageFooter").hidden = true;
}
document.addEventListener("visibilitychange",syncGroups);
window.addEventListener("online",syncGroups);
setInterval(syncGroups,30000);
document.addEventListener("keydown", event => {
    if (!currentUser || event.defaultPrevented || document.querySelector("dialog[open]") ||
        !document.getElementById("newChatOverlay").hidden) return;
    if ((event.ctrlKey || event.metaKey) && event.code === "KeyK") {
        event.preventDefault();
        if (isMobileView() && activeChat) closeChat();
        document.getElementById("searchInput").focus();
    } else if (event.key === "Escape" && activeChat && !document.getElementById("chatSearch").hidden) {
        document.getElementById("closeChatSearch").click();
        document.getElementById("messageInput").focus();
    }
});

setInterval(()=>{
    if(currentUser && !document.hidden && navigator.onLine) refreshChatSummaries(true);
},30000);
if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", event => {
        if (
            event.data?.type !== "UPWAVE_OPEN_CHAT" ||
            !event.data.chatId
        ) return;

        const chatId = String(event.data.chatId);

        const chat = currentUser
            ? userChats.find(
                item => String(item.id) === chatId
            )
            : null;

        if (chat) {
            selectChat(chat);
        } else if(currentUser && appInitialized){
            const owner=currentUser;
            handleChatCreated({id:chatId},()=>currentUser===owner).catch(()=>{pendingNotificationChatId=chatId;});
        } else {
            // Если приложение ещё загружает аккаунт и список чатов,
            // сохраняем ID до завершения загрузки.
            pendingNotificationChatId = chatId;
        }
    });
}

// Keep browser zoom shortcuts from changing the site scale. Ctrl+0 remains available.
window.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) event.preventDefault();
}, {passive:false});
window.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && ["+", "=", "-", "_"].includes(event.key)) event.preventDefault();
});
document.addEventListener("gesturestart", event => event.preventDefault(), {passive:false});

initAuth(showMessenger);
checkSession();
