
import { renderChatList } from "./components/chatList.js";
import { initMenu } from "./components/menu.js";
import { initNewChat } from "./components/newChat.js";
import { initInviteManager } from "./components/inviteManager.js";

import {
    openChat,
    renderMessages,
    scrollMessagesToBottom
} from "./pages/chat.js";

import { setProfileUser } from "./pages/profile.js";

import { initTheme } from "./theme.js";
import { initNavigation } from "./navigation.js";

import { supabase } from "./services/supabase.js";

import {
    loadUserChats,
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
let userChats = [];
let appInitialized = false;
let chatLoadRequest = 0;

let mobileHistoryActive = false;
let ignoreNextPopState = false;

let connectionScreen = null;
let sessionCheckPromise = null;

// Состояние административного доступа к Upwave.
let maintenanceAdminUnlocked = false;

// Состояние главного поиска.
let displayedChats = [];
let displayedSearchMessages = [];

const MESSAGE_CACHE_TIME = 15000;

// Realtime.
let stopRealtimeMessages = null;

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

    if (maintenanceAdminUnlocked) {
        hideMaintenanceScreen();
        return false;
    }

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

            () => {
                maintenanceAdminUnlocked = true;
                checkSession();
            }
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

function stopRealtimeSubscription() {
    if (!stopRealtimeMessages) return;

    stopRealtimeMessages();
    stopRealtimeMessages = null;
}

/* ==============================
   REALTIME — НОВЫЕ СООБЩЕНИЯ
============================== */

function startRealtimeMessages() {
    stopRealtimeSubscription();

    stopRealtimeMessages = subscribeToMessages(
        message => {
            if (!currentUser || !message) return;

            const chat = userChats.find(
                item => String(item.id) === String(message.chat_id)
            );

            // Обрабатываем только чаты текущего пользователя.
            if (!chat) return;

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

            if (hasLoadedMessages) {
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

                chat.messagesLoadedAt = Date.now();
            }

            // Обновляем последнее сообщение.
            chat.lastMessage = message.content;
            chat.time = formattedTime;
            chat.lastMessageAt = createdAt;

            // Перемещаем чат вверх по времени последнего сообщения.
            userChats.sort((a, b) => {
                const dateA = new Date(
                    a.lastMessageAt || a.created_at || 0
                ).getTime();

                const dateB = new Date(
                    b.lastMessageAt || b.created_at || 0
                ).getTime();

                return dateB - dateA;
            });

            // Если чат открыт — отображаем новое сообщение.
            if (
                activeChat
                && String(activeChat.id) === String(chat.id)
                && hasLoadedMessages
            ) {
                renderMessages(chat);
            }

            updateChatList();
        },

        status => {
            console.log("Upwave Realtime:", status);
        }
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
        supabase
            .from("profiles")
            .select("id, username, display_name, bio, avatar_url, created_at, role")
            .eq("id", authUser.id)
            .single(),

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

    if (!profileResponse || profileResponse.error || !profileResponse.data) {
        const profileError = profileResponse?.error
            || profileResult.reason;

        console.error(
            "Ошибка загрузки профиля:",
            profileError
        );

        showConnectionScreen(
            "Не удалось загрузить профиль. Возможно, сервер временно недоступен. Попробуй подключиться снова."
        );

        return;
    }

    const profile = profileResponse.data;

    currentUser = {
        id: profile.id,
        username: profile.username,
        displayName: profile.display_name,
        bio: profile.bio || "",
        avatarUrl: profile.avatar_url || "",
        createdAt: profile.created_at,
        role: profile.role
    };

    console.log("OWN PROFILE FROM DATABASE:", {
        id: currentUser.id,
        username: currentUser.username,
        displayName: currentUser.displayName,
        authUserId: authUser.id
    });

    setProfileUser(currentUser);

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
    startRealtimeMessages();
}

/* ==============================
   МОБИЛЬНАЯ НАВИГАЦИЯ
============================== */

function isMobileView() {
    return window.matchMedia("(max-width: 700px)").matches;
}

function initMobileNavigation() {
    const backButton = document.getElementById("backToChatsButton");

    if (!backButton || mobileHistoryActive) return;

    mobileHistoryActive = true;

    backButton.addEventListener("click", () => {
        closeChat(true);
    });

    window.addEventListener("popstate", () => {
        if (ignoreNextPopState) {
            ignoreNextPopState = false;
            return;
        }

        if (activeChat) {
            closeChat(false);
        }
    });
}

function closeChat(updateHistory = true) {
    if (!activeChat) return;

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

    document.getElementById("messageInput").value = "";
    document.getElementById("messageInput").disabled = true;
    document.querySelector(".send-button").disabled = true;

    updateChatList();

    if (updateHistory && isMobileView()) {
        if (mobileHistoryActive) {
            ignoreNextPopState = true;
            history.back();
        }
    }
}

/* ==============================
   ВЫБОР ЧАТА
============================== */

async function selectChat(chat, targetMessageId = null) {
    if (!chat) return;

    const wasChatOpen = Boolean(activeChat);

    activeChat = chat;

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
        && Date.now() - chat.messagesLoadedAt < MESSAGE_CACHE_TIME;

    const targetInCache = targetMessageId
        && hasCache
        && chat.messages.some(
            message => String(message.id) === String(targetMessageId)
        );

    openChat(chat);

    document.querySelector(".app").classList.add("chat-open");

    if (isMobileView() && !wasChatOpen) {
        history.pushState({ upwaveChat: true }, "");
    }

    if (
        cacheIsFresh
        || (targetMessageId && targetInCache)
    ) {
        renderMessages(chat, {
            forceBottom: !targetMessageId
        });

        input.disabled = false;
        sendButton.disabled = false;

        if (targetMessageId) {
            scrollToSearchMessage(targetMessageId);
        } else {
            scrollMessagesToBottom();
        }

        return;
    }

    input.disabled = true;
    sendButton.disabled = true;

    try {
        const messages = await loadChatMessages(
            chat.id,
            currentUser.id
        );

        if (
            requestId !== chatLoadRequest
            || String(activeChat?.id) !== String(chat.id)
        ) {
            return;
        }

        // Не теряем сообщения, пришедшие через Realtime
        // во время загрузки истории.
        const realtimeMessages = chat.messages || [];

        const mergedMessages = [
            ...messages
        ];

        realtimeMessages.forEach(realtimeMessage => {
            const exists = mergedMessages.some(
                item => String(item.id) === String(realtimeMessage.id)
            );

            if (!exists) {
                mergedMessages.push(realtimeMessage);
            }
        });

        mergedMessages.sort((a, b) =>
            new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
        );

        chat.messages = mergedMessages;
        chat.messagesLoadedAt = Date.now();

        if (mergedMessages.length > 0) {
            const lastMessage = mergedMessages[mergedMessages.length - 1];

            chat.lastMessage = lastMessage.text;
            chat.time = lastMessage.time;
        }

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
            behavior: "smooth"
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

    renderChatList(
        displayedChats,
        selectChat,
        displayedSearchMessages,
        selectSearchMessage,
        userChats
    );

    const chatCount = document.getElementById("chatCount");

    if (chatCount) {
        chatCount.textContent = displayedChats.length;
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

async function handleChatCreated({ id }) {
    const updatedChats = await loadUserChats(currentUser.id);

    userChats.splice(0, userChats.length, ...updatedChats);

    const searchInput = document.getElementById("searchInput");

    if (searchInput) {
        searchInput.value = "";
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

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const text = input.value.trim();

        if (!text || !activeChat) return;

        const selectedChat = activeChat;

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

        selectedChat.lastMessage = text;
        selectedChat.time = temporaryMessage.time;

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
                text
            );

            const messageIndex = selectedChat.messages.findIndex(
                message => message.id === temporaryId
            );

            if (messageIndex !== -1) {
                selectedChat.messages[messageIndex] = savedMessage;
            }

            selectedChat.messagesLoadedAt = Date.now();

            selectedChat.lastMessage = savedMessage.text;
            selectedChat.time = savedMessage.time;
            selectedChat.lastMessageAt = savedMessage.createdAt;

            if (activeChat?.id === selectedChat.id) {
                renderMessages(selectedChat, {
                    forceBottom: true
                });
            }

            updateChatList();

        } catch (error) {
            console.error("Ошибка отправки сообщения:", error);

            selectedChat.messages = selectedChat.messages.filter(
                message => message.id !== temporaryId
            );

            selectedChat.messagesLoadedAt = Date.now();

            const lastMessage = selectedChat.messages[
                selectedChat.messages.length - 1
            ];

            selectedChat.lastMessage = lastMessage?.text || "";
            selectedChat.time = lastMessage?.time || "";

            if (activeChat?.id === selectedChat.id) {
                renderMessages(selectedChat, {
                    forceBottom: true
                });

                if (!input.value.trim()) {
                    input.value = text;
                }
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

function initApp() {
    initTheme();

    initMenu(currentUser);
    initInviteManager(currentUser);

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
        stopRealtimeSubscription();

        activeChat = null;
        currentUser = null;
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

initAuth(showMessenger);
checkSession();
