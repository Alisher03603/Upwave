
import { renderChatList } from "./components/chatList.js";
import { initMenu } from "./components/menu.js";
import { initNewChat } from "./components/newChat.js";
import { initInviteManager } from "./components/inviteManager.js";

import { openChat, renderMessages } from "./pages/chat.js";
import { setProfileUser } from "./pages/profile.js";

import { initTheme } from "./theme.js";
import { initNavigation } from "./navigation.js";

import { supabase } from "./services/supabase.js";
import {
    loadUserChats,
    loadChatMessages,
    sendChatMessage
} from "./services/chatService.js";

import { initAuth } from "./auth.js";

let activeChat = null;
let currentUser = null;
let userChats = [];
let appInitialized = false;
let chatLoadRequest = 0;

let mobileHistoryActive = false;
let ignoreNextPopState = false;

const MESSAGE_CACHE_TIME = 15000;

/* ==============================
   ПОКАЗ ПРИЛОЖЕНИЯ
============================== */

async function showMessenger(authUser) {
    // Загружаем профиль и чаты одновременно.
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

    if (!profileResponse || profileResponse.error || !profileResponse.data) {
        console.error(
            "Ошибка загрузки профиля:",
            profileResponse?.error || profileResult.reason
        );

        document.getElementById("authScreen").hidden = false;
        document.getElementById("app").hidden = true;
        document.body.classList.add("app-ready");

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

    setProfileUser(currentUser);

    document.getElementById("authScreen").hidden = true;
    document.getElementById("app").hidden = false;

    // Если загрузка чатов не удалась,
    // приложение всё равно открывается.
    if (chatsResult.status === "fulfilled") {
        userChats = chatsResult.value;
    } else {
        console.error("Ошибка загрузки чатов:", chatsResult.reason);
        userChats = [];
    }

    // Показываем интерфейс без дополнительного ожидания.
    document.body.classList.add("app-ready");

    if (!appInitialized) {
        appInitialized = true;
        initApp();
    }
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

async function selectChat(chat) {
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

    const messagesArea = document.getElementById("messagesArea");
    const input = document.getElementById("messageInput");
    const sendButton = document.querySelector(".send-button");

    const hasCache = Array.isArray(chat.messages)
        && chat.messagesLoadedAt;

    const cacheIsFresh = hasCache
        && Date.now() - chat.messagesLoadedAt < MESSAGE_CACHE_TIME;

    openChat(chat);

    document.querySelector(".app").classList.add("chat-open");

    if (isMobileView() && !wasChatOpen) {
        history.pushState({ upwaveChat: true }, "");
    }

    // Свежая история уже находится в памяти.
    if (cacheIsFresh) {
        input.disabled = false;
        sendButton.disabled = false;

        messagesArea.scrollTop = messagesArea.scrollHeight;
        return;
    }

    // При устаревшем кэше сразу показываем старую историю,
    // а затем обновляем её с сервера.
    input.disabled = !hasCache;
    sendButton.disabled = !hasCache;

    try {
        const messages = await loadChatMessages(
            chat.id,
            currentUser.id
        );

        if (
            requestId !== chatLoadRequest ||
            activeChat?.id !== chat.id
        ) {
            return;
        }

        chat.messages = messages;
        chat.messagesLoadedAt = Date.now();

        if (messages.length > 0) {
            const lastMessage = messages[messages.length - 1];

            chat.lastMessage = lastMessage.text;
            chat.time = lastMessage.time;
        }

        renderMessages(chat);

        messagesArea.scrollTop = messagesArea.scrollHeight;

    } catch (error) {
        console.error(error);

        if (requestId === chatLoadRequest) {
            if (!hasCache) {
                const messagesList = document.getElementById("messagesList");
                messagesList.textContent =
                    "Не удалось загрузить сообщения.";
            }
        }

    } finally {
        if (
            requestId === chatLoadRequest &&
            activeChat?.id === chat.id
        ) {
            input.disabled = false;
            sendButton.disabled = false;
        }
    }
}

/* ==============================
   СПИСОК ЧАТОВ
============================== */

function updateChatList(filteredChats = userChats) {
    renderChatList(filteredChats, selectChat);

    document.getElementById("chatCount").textContent =
        filteredChats.length;
}

/* ==============================
   СОЗДАНИЕ И ОТКРЫТИЕ ЧАТА
============================== */

async function handleChatCreated({ id }) {
    const updatedChats = await loadUserChats(currentUser.id);

    userChats.splice(0, userChats.length, ...updatedChats);

    updateChatList();

    const chat = userChats.find(item => item.id === id);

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

        // Создаём временное сообщение для мгновенного отображения.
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

        // Очищаем поле и показываем сообщение сразу.
        input.value = "";

        if (activeChat?.id === selectedChat.id) {
            renderMessages(selectedChat);

            const messagesArea = document.getElementById("messagesArea");
            messagesArea.scrollTop = messagesArea.scrollHeight;
        }

        updateChatList();

        try {
            const savedMessage = await sendChatMessage(
                selectedChat.id,
                currentUser.id,
                text
            );

            // Заменяем временное сообщение подтверждённым.
            const messageIndex = selectedChat.messages.findIndex(
                message => message.id === temporaryId
            );

            if (messageIndex !== -1) {
                selectedChat.messages[messageIndex] = savedMessage;
            }

            selectedChat.messagesLoadedAt = Date.now();

            selectedChat.lastMessage = savedMessage.text;
            selectedChat.time = savedMessage.time;

            if (activeChat?.id === selectedChat.id) {
                renderMessages(selectedChat);

                const messagesArea = document.getElementById("messagesArea");
                messagesArea.scrollTop = messagesArea.scrollHeight;
            }

            updateChatList();

        } catch (error) {
            console.error("Ошибка отправки сообщения:", error);

            // Удаляем неподтверждённое сообщение.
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
                renderMessages(selectedChat);

                // Возвращаем текст, если поле ещё пустое.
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

    // Список чатов уже загружен параллельно с профилем.
    updateChatList();

    initNavigation(userChats, (chat, filteredChats) => {
        if (chat) {
            selectChat(chat);
            return;
        }

        updateChatList(filteredChats);
    });

    initNewChat(currentUser, handleChatCreated);

    initMessages();
}

/* ==============================
   ПРОВЕРКА СУЩЕСТВУЮЩЕЙ СЕССИИ
============================== */

async function checkSession() {
    const { data, error } = await supabase.auth.getSession();

    if (error) {
        console.error("Ошибка проверки сессии:", error);

        document.getElementById("authScreen").hidden = false;
        document.getElementById("app").hidden = true;
        document.body.classList.add("app-ready");

        return;
    }

    if (!data.session) {
        document.getElementById("authScreen").hidden = false;
        document.getElementById("app").hidden = true;
        document.body.classList.add("app-ready");

        return;
    }

    await showMessenger(data.session.user);
}

/* ==============================
   ЗАПУСК ПРИЛОЖЕНИЯ
============================== */

initAuth(showMessenger);
checkSession();
