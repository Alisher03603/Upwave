
import { supabase } from "../services/supabase.js";

let ownerId = null;
let removePanel;

export function updateInviteManager(user) {
    const nextOwner = user?.role === "owner" ? user.id : null;
    if (nextOwner === ownerId) return;

    removePanel?.();
    removePanel = null;
    ownerId = nextOwner;
    if (!ownerId) return;

    const panel = document.getElementById("inviteManagerTemplate").content.cloneNode(true);
    const menuButton = panel.getElementById("inviteManagerButton");
    const overlay = panel.getElementById("inviteManagerOverlay");
    document.getElementById("notificationsButton").after(menuButton);
    document.body.append(overlay);
    removePanel = () => {
        menuButton.remove();
        overlay.remove();
    };

    const closeButton = document.getElementById("closeInviteManager");
    const createButton = document.getElementById("createInviteButton");
    const copyButton = document.getElementById("copyInviteButton");
    const codeElement = document.getElementById("inviteCode");
    const messageElement = document.getElementById("inviteManagerMessage");
    const inviteList = document.getElementById("inviteList");

    menuButton.hidden = false;

    function showMessage(message, isError = false) {
        messageElement.textContent = message;
        messageElement.classList.toggle("error", isError);
    }

    function openModal() {
        if (!menuButton.isConnected) return;
        document.getElementById("menuPopup").hidden = true;
        document.getElementById("menuButton").setAttribute("aria-expanded", "false");
        overlay.hidden = false;
        showMessage("");
        loadInvites();
    }

    function closeModal() {
        overlay.hidden = true;
    }

    menuButton.addEventListener("click", openModal);
    closeButton.addEventListener("click", closeModal);

    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
            closeModal();
        }
    });

    function getStatus(status) {
        const statuses = {
            active: "Активно",
            used: "Использовано",
            expired: "Истекло",
            revoked: "Отозвано"
        };

        return statuses[status] || "Неизвестно";
    }

    function createElement(tag, className, text = "") {
        const element = document.createElement(tag);

        if (className) {
            element.className = className;
        }

        element.textContent = text;

        return element;
    }

    function renderInvites(invites) {
        inviteList.replaceChildren();

        if (!invites.length) {
            inviteList.append(
                createElement(
                    "p",
                    "invite-empty",
                    "Приглашений пока нет."
                )
            );

            return;
        }

        invites.forEach(invite => {
            const item = createElement("div", "invite-item");
            const info = createElement("div", "invite-info");

            const identifier = createElement(
                "div",
                "invite-code-hint",
                `ID: ${invite.id.slice(0, 8)}`
            );

            const date = invite.createdAt
                ? new Date(invite.createdAt).toLocaleString("ru-RU")
                : "Дата неизвестна";

            const created = createElement(
                "div",
                "invite-date",
                `Создано: ${date}`
            );

            const usage = createElement(
                "div",
                "invite-usage",
                `Использований: ${invite.usesCount}/${invite.maxUses}`
            );

            const status = createElement(
                "div",
                `invite-status invite-status-${invite.status}`,
                getStatus(invite.status)
            );

            info.append(identifier, created, usage, status);
            item.append(info);

            if (invite.status === "active") {
                const revokeButton = createElement(
                    "button",
                    "invite-revoke-button",
                    "Отозвать"
                );

                revokeButton.type = "button";

                revokeButton.addEventListener("click", () => {
                    revokeInvite(invite.id, revokeButton);
                });

                item.append(revokeButton);
            }

            inviteList.append(item);
        });
    }

    async function loadInvites() {
        if (!overlay.isConnected) return;
        inviteList.replaceChildren(
            createElement("p", "invite-loading", "Загрузка приглашений...")
        );

        try {
            const { data, error } = await supabase.functions.invoke(
                "bright-api",
                {
                    body: {
                        action: "list-invites"
                    }
                }
            );

            if (error) {
                throw error;
            }

            if (!data?.success || !Array.isArray(data.invites)) {
                throw new Error(
                    data?.error || "Не удалось загрузить приглашения."
                );
            }

            renderInvites(data.invites);
        } catch (error) {
            console.error("Invite loading error:", error);

            inviteList.replaceChildren(
                createElement(
                    "p",
                    "invite-error",
                    error.message || "Ошибка загрузки приглашений."
                )
            );
        }
    }

    async function revokeInvite(inviteId, button) {
        if (!overlay.isConnected) return;
        const confirmed = confirm(
            "Ты действительно хочешь отозвать это приглашение?"
        );

        if (!confirmed) {
            return;
        }

        button.disabled = true;
        button.textContent = "Отзыв...";

        try {
            const { data, error } = await supabase.functions.invoke(
                "bright-api",
                {
                    body: {
                        action: "revoke-invite",
                        inviteId
                    }
                }
            );

            if (error) {
                throw error;
            }

            if (!data?.success) {
                throw new Error(
                    data?.error || "Не удалось отозвать приглашение."
                );
            }

            showMessage("Приглашение отозвано.");
            await loadInvites();
        } catch (error) {
            console.error("Invite revoke error:", error);

            showMessage(
                error.message || "Ошибка при отзыве приглашения.",
                true
            );

            button.disabled = false;
            button.textContent = "Отозвать";
        }
    }

    createButton.addEventListener("click", async () => {
        if (!overlay.isConnected) return;
        createButton.disabled = true;
        createButton.textContent = "Создание...";
        codeElement.value = "";
        showMessage("");

        try {
            const { data, error } = await supabase.functions.invoke(
                "bright-api",
                {
                    body: {
                        action: "create-invite"
                    }
                }
            );

            if (error) {
                throw error;
            }

            if (!data?.success || !data?.inviteCode) {
                throw new Error(
                    data?.error || "Не удалось создать приглашение."
                );
            }

            codeElement.value = data.inviteCode;
            showMessage("Приглашение успешно создано.");

            await loadInvites();
        } catch (error) {
            console.error("Invite creation error:", error);

            showMessage(
                error.message || "Ошибка при создании приглашения.",
                true
            );
        } finally {
            createButton.disabled = false;
            createButton.textContent = "Создать приглашение";
        }
    });

    copyButton.addEventListener("click", async () => {
        const code = codeElement.value;

        if (!code) {
            showMessage("Сначала создай приглашение.", true);
            return;
        }

        try {
            await navigator.clipboard.writeText(code);
            showMessage("Код скопирован.");
        } catch {
            codeElement.select();
            showMessage("Выдели код и скопируй его вручную.");
        }
    });
}
