import { supabase } from "./supabase.js";

const FUNCTION = "upwave-notifications";

function decodeKey(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

function supportMessage() {
    if (!window.isSecureContext) return "Для уведомлений нужен HTTPS.";
    if (!("Notification" in window)) return "Браузер не поддерживает уведомления.";
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        return "Push-уведомления не поддерживаются.";
    }
    return "";
}

async function registration() {
    const workerUrl = new URL("../../sw.js", import.meta.url);
    const scope = new URL("../../", import.meta.url).pathname;

    return navigator.serviceWorker.register(workerUrl, {
        scope,
        updateViaCache: "none"
    });
}

async function getCurrentSubscription() {
    const worker = await navigator.serviceWorker.getRegistration();
    return worker?.pushManager.getSubscription() || null;
}

async function callFunction(body) {
    const { data, error } = await supabase.functions.invoke(FUNCTION, { body });

    if (error) {
        let message = error.message || "Ошибка сервера.";

        try {
            const response = error.context?.clone
                ? await error.context.clone().json()
                : null;

            message = response?.error || message;
        } catch {}

        throw new Error(message);
    }

    if (!data?.success) {
        throw new Error(data?.error || "Не удалось выполнить действие.");
    }

    return data;
}

function createPanel(button) {
    document.getElementById("upwaveNotifyPanel")?.remove();
    document.getElementById("upwaveNotifyStyle")?.remove();

    const style = document.createElement("style");
    style.id = "upwaveNotifyStyle";

    style.textContent = `
        .upwave-notify-panel {
            position: fixed;
            z-index: 10001;
            width: 270px;
            max-width: calc(100vw - 24px);
            padding: 13px;
            border: 1px solid var(--border, #35434b);
            border-radius: 11px;
            background: var(--sidebar, #18232b);
            color: var(--text, #f4f7f8);
            box-shadow: 0 8px 26px #0003;
            font: inherit;
        }

        .upwave-notify-panel[hidden] {
            display: none !important;
        }

        .upwave-notify-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }

        .upwave-notify-title {
            font-size: 13px;
            font-weight: 650;
        }

        .upwave-notify-close {
            width: 25px;
            height: 25px;
            padding: 0;
            border: 0;
            border-radius: 6px;
            background: transparent;
            color: var(--text-secondary, #9aa8b0);
            font: inherit;
            font-size: 18px;
            cursor: pointer;
        }

        .upwave-notify-close:hover {
            background: var(--surface-hover, #ffffff12);
        }

        .upwave-notify-message {
            margin: 5px 0 0;
            color: var(--text-secondary, #9aa8b0);
            font-size: 12px;
            line-height: 1.4;
            overflow-wrap: anywhere;
        }

        .upwave-notify-actions {
            display: flex;
            justify-content: flex-end;
            gap: 7px;
            margin-top: 12px;
        }

        .upwave-notify-actions button {
            min-height: 30px;
            padding: 0 10px;
            border: 1px solid transparent;
            border-radius: 7px;
            font: inherit;
            font-size: 12px;
            cursor: pointer;
        }

        .upwave-notify-actions button:disabled {
            opacity: .55;
            cursor: default;
        }

        .upwave-notify-later {
            background: transparent;
            color: var(--text-secondary, #9aa8b0);
        }

        .upwave-notify-later:hover {
            background: var(--surface-hover, #ffffff12);
        }

        .upwave-notify-primary {
            background: var(--accent, #36c5d6);
            color: var(--accent-contrast, #102027);
        }

        .upwave-notify-primary:hover {
            background: var(--accent-hover, #27aebe);
        }

        .upwave-notify-panel .is-error {
            color: #df8179;
        }
    `;

    document.head.appendChild(style);

    const panel = document.createElement("section");
    panel.id = "upwaveNotifyPanel";
    panel.className = "upwave-notify-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Уведомления");

    panel.innerHTML = `
        <div class="upwave-notify-top">
            <strong class="upwave-notify-title"></strong>
            <button class="upwave-notify-close" type="button">×</button>
        </div>

        <p class="upwave-notify-message"></p>

        <div class="upwave-notify-actions">
            <button class="upwave-notify-later" type="button"></button>
            <button class="upwave-notify-primary" type="button"></button>
        </div>
    `;

    document.body.appendChild(panel);

    const title = panel.querySelector(".upwave-notify-title");
    const message = panel.querySelector(".upwave-notify-message");
    const close = panel.querySelector(".upwave-notify-close");
    const later = panel.querySelector(".upwave-notify-later");
    const primary = panel.querySelector(".upwave-notify-primary");

    let primaryAction = null;

    function position() {
        const rect = button.getBoundingClientRect();
        const width = Math.min(270, window.innerWidth - 24);

        const left = Math.max(
            12,
            Math.min(rect.left, window.innerWidth - width - 12)
        );

        const height = panel.offsetHeight || 105;
        let top = rect.bottom + 7;

        if (top + height > window.innerHeight - 12) {
            top = rect.top - height - 7;
        }

        panel.style.left = `${left}px`;
        panel.style.top = `${Math.max(12, top)}px`;
    }

    function hide() {
        panel.hidden = true;
        primaryAction = null;
    }

    function show(options) {
        title.textContent = options.title || "Уведомления";

        message.textContent = options.message || "";
        message.hidden = !options.message;
        message.classList.toggle("is-error", Boolean(options.error));

        primary.textContent = options.primaryLabel || "Готово";
        primary.hidden = !options.primaryLabel;

        later.textContent = options.laterLabel || "";
        later.hidden = !options.laterLabel;

        close.hidden = Boolean(options.hideClose);
        primaryAction = options.onPrimary || hide;

        panel.hidden = false;
        position();
    }

    function setBusy(value) {
        primary.disabled = value;
        later.disabled = value;
        close.disabled = value;
    }

    primary.addEventListener("click", () => primaryAction?.());
    later.addEventListener("click", hide);
    close.addEventListener("click", hide);

    document.addEventListener("click", event => {
        if (
            !panel.hidden &&
            !panel.contains(event.target) &&
            event.target !== button
        ) {
            hide();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !panel.hidden) hide();
    });

    window.addEventListener("resize", () => {
        if (!panel.hidden) position();
    });

    return { show, hide, setBusy };
}

export function initNotificationsButton(button) {
    if (!button) return;

    let busy = false;

    const label = button.querySelector("span");
    const panel = createPanel(button);

    function setLabel(value) {
        if (label) label.textContent = value;
        else button.textContent = value;
    }

    function updateButton(enabled) {
        button.dataset.enabled = String(enabled);
        button.setAttribute("aria-pressed", String(enabled));

        setLabel(
            enabled
                ? "Отключить уведомления"
                : "Включить уведомления"
        );
    }

    async function refresh() {
        const unsupported = supportMessage();

        if (unsupported) {
            setLabel("Уведомления недоступны");
            button.disabled = true;
            button.title = unsupported;
            return;
        }

        button.disabled = false;
        button.title = "Уведомления о новых личных сообщениях";

        try {
            if (Notification.permission === "granted") {
                await registration();
            }

            const subscription = await getCurrentSubscription();

            updateButton(Boolean(subscription));

            if (subscription) {
                callFunction({
                    action: "subscribe",
                    subscription: subscription.toJSON()
                }).catch(error => {
                    console.warn("Ошибка обновления подписки:", error);
                });
            }
        } catch (error) {
            console.warn("Ошибка проверки уведомлений:", error);
            updateButton(false);
        }
    }

    function showBlocked() {
        panel.show({
            title: "Уведомления заблокированы",
            message: "Разреши их в настройках сайта браузера.",
            primaryLabel: "Понятно"
        });
    }

    async function enableNotifications() {
        if (busy) return;

        busy = true;
        panel.setBusy(true);

        try {
            let permission = Notification.permission;

            if (permission === "default") {
                permission = await Notification.requestPermission();
            }

            if (permission !== "granted") {
                busy = false;
                panel.setBusy(false);
                showBlocked();
                return;
            }

            let subscription = await getCurrentSubscription();

            if (!subscription) {
                const { publicKey } = await callFunction({
                    action: "public-key"
                });

                await registration();

                const worker = await navigator.serviceWorker.ready;

                subscription = await worker.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: decodeKey(publicKey)
                });
            }

            await callFunction({
                action: "subscribe",
                subscription: subscription.toJSON()
            });

            updateButton(true);
            panel.setBusy(false);

            panel.show({
                title: "Уведомления включены",
                primaryLabel: "Готово"
            });

        } catch (error) {
            console.error("Ошибка настройки уведомлений:", error);

            busy = false;
            panel.setBusy(false);

            panel.show({
                title: "Не удалось включить",
                message: error.message || "Попробуй ещё раз.",
                error: true,
                primaryLabel: "Повторить",
                laterLabel: "Закрыть",
                onPrimary: enableNotifications
            });

            return;
        }

        busy = false;
        await refresh();
    }

    async function disableNotifications() {
        if (busy) return;

        busy = true;
        panel.setBusy(true);

        try {
            const subscription = await getCurrentSubscription();

            if (subscription) {
                await callFunction({
                    action: "unsubscribe",
                    endpoint: subscription.endpoint
                });

                await subscription.unsubscribe();
            }

            updateButton(false);
            panel.setBusy(false);

            panel.show({
                title: "Уведомления отключены",
                primaryLabel: "Готово"
            });

        } catch (error) {
            console.error("Ошибка отключения:", error);

            busy = false;
            panel.setBusy(false);

            panel.show({
                title: "Не удалось отключить",
                message: error.message || "Попробуй ещё раз.",
                error: true,
                primaryLabel: "Повторить",
                laterLabel: "Закрыть",
                onPrimary: disableNotifications
            });

            return;
        }

        busy = false;
        await refresh();
    }

    function handleButtonClick() {
        if (busy) return;

        const unsupported = supportMessage();

        if (unsupported) {
            panel.show({
                title: "Уведомления недоступны",
                message: unsupported,
                primaryLabel: "Понятно"
            });
            return;
        }

        if (button.dataset.enabled === "true") {
            panel.show({
                title: "Отключить уведомления?",
                message: "Новые сообщения больше не будут приходить.",
                primaryLabel: "Отключить",
                laterLabel: "Отмена",
                onPrimary: disableNotifications
            });
        } else if (Notification.permission === "denied") {
            showBlocked();
        } else {
            panel.show({
                title: "Уведомления",
                message: "Новые личные сообщения",
                primaryLabel: "Включить",
                laterLabel: "Позже",
                onPrimary: enableNotifications
            });
        }
    }

    button.onclick = handleButtonClick;
    refresh();
}