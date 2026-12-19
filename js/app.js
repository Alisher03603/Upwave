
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
let isSending = false;
let chatLoadRequest = 0;

/* ==============================
   ПОКАЗ ПРИЛОЖЕНИЯ
============================== */

async function showMessenger(authUser) {
    const { data: profile, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, bio, avatar_url, created_at, role")
        .eq("id", authUser.id)
        .single();

    if (error) {
        console.error("Ошибка загрузки профиля:", error);

        document.getElementById("authScreen").hidden = false;
        document.getElementById("app").hidden = true;
        document.body.classList.add("app-ready");

        return;
    }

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

    if (!appInitialized) {
        await initApp();
        appInitialized = true;
    }

    document.body.classList.add("app-ready");
}

/* ==============================
   ВЫБОР ЧАТА
============================== */

async function selectChat(chat) {
    if (!chat) return;

    activeChat = chat;

    const requestId = ++chatLoadRequest;

    document.querySelectorAll(".chat-item").forEach(item => {
        item.classList.toggle(
            "active",
            item.dataset.id === String(chat.id)
        );
    });

    chat.messages = [];

    openChat(chat);

    document.getElementById("messageInput").disabled = true;
    document.querySelector(".send-button").disabled = true;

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

        if (messages.length > 0) {
            const lastMessage = messages[messages.length - 1];

            chat.lastMessage = lastMessage.text;
            chat.time = lastMessage.time;
        }

        renderMessages(chat);

        const messagesArea = document.getElementById("messagesArea");
        messagesArea.scrollTop = messagesArea.scrollHeight;

    } catch (error) {
        console.error(error);

        if (requestId === chatLoadRequest) {
            const messagesList = document.getElementById("messagesList");
            messagesList.textContent = "Не удалось загрузить сообщения.";
        }

    } finally {
        if (
            requestId === chatLoadRequest &&
            activeChat?.id === chat.id
        ) {
            document.getElementById("messageInput").disabled = false;
            document.querySelector(".send-button").disabled = false;
        }
    }

    document.querySelector(".app").classList.add("chat-open");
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
    const sendButton = document.querySelector(".send-button");

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const text = input.value.trim();

        if (!text || !activeChat || isSending) return;

        const selectedChat = activeChat;

        isSending = true;
        input.disabled = true;
        sendButton.disabled = true;

        try {
            const newMessage = await sendChatMessage(
                selectedChat.id,
                currentUser.id,
                text
            );

            selectedChat.messages.push(newMessage);

            selectedChat.lastMessage = text;
            selectedChat.time = newMessage.time;

            if (activeChat?.id === selectedChat.id) {
                renderMessages(selectedChat);

                const messagesArea = document.getElementById("messagesArea");
                messagesArea.scrollTop = messagesArea.scrollHeight;
            }

            updateChatList();

            input.value = "";

        } catch (error) {
            console.error(error);
            alert(error.message || "Не удалось отправить сообщение.");

        } finally {
            isSending = false;

            if (activeChat) {
                input.disabled = false;
                sendButton.disabled = false;
            }
        }

        input.focus();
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

async function initApp() {
    initTheme();

    // Меню доступно только владельцу
    initMenu(currentUser);

    // Управление приглашениями (только для владельца)
    initInviteManager(currentUser);

    try {
        userChats = await loadUserChats(currentUser.id);
        updateChatList();

    } catch (error) {
        console.error(error);

        const chatList = document.getElementById("chatList");
        chatList.textContent = "Не удалось загрузить чаты.";

        document.getElementById("chatCount").textContent = "0";
    }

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
