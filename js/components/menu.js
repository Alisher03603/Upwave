

import { openProfile } from "../pages/profile.js";

function updateProfileAvatar(profile) {
    const avatar = document.getElementById("menuProfileAvatar");
    if (!avatar) return;

    const card = profile?.card || {};
    const shape = ["soft", "circle", "leaf"].includes(card.shape) ? card.shape : "soft";
    avatar.dataset.shape = shape;
    const accent = /^#[0-9a-f]{3,8}$/i.test(card.accent || "") ? card.accent : "var(--accent)";
    avatar.style.setProperty("--avatar-accent", accent);
    const request = (avatar._profileAvatarRequest || 0) + 1;
    avatar._profileAvatarRequest = request;
    avatar.replaceChildren();

    const fallback = String(profile?.displayName || profile?.username || "?").trim().charAt(0).toUpperCase() || "?";
    if (!profile?.avatarUrl) {
        avatar.textContent = fallback;
        return;
    }

    const image = new Image();
    image.alt = "";
    image.src = profile.avatarUrl;
    image.addEventListener("error", () => {
        if (avatar._profileAvatarRequest !== request) return;
        avatar.replaceChildren();
        avatar.textContent = fallback;
    }, { once: true });
    avatar.append(image);
}

export function initMenu(currentUser) {
    const button = document.getElementById("menuButton");
    const popup = document.getElementById("menuPopup");
    const profileButton = document.getElementById("profileButton");

    // Меню доступно всем пользователям
    button.hidden = false;
    updateProfileAvatar(currentUser);

    document.addEventListener("upwave:profile-user", event => {
        updateProfileAvatar(event.detail || null);
    });
    document.addEventListener("upwave:profile-saved", event => {
        updateProfileAvatar(event.detail || currentUser);
    });



    function closeMenu() {
        popup.hidden = true;
        button.setAttribute("aria-expanded", "false");
    }

    // Открытие и закрытие меню
    button.addEventListener("click", event => {
        event.stopPropagation();

        popup.hidden = !popup.hidden;

        button.setAttribute(
            "aria-expanded",
            String(!popup.hidden)
        );
    });

    // Клики внутри меню не закрывают его
    popup.addEventListener("click", event => {
        event.stopPropagation();
    });

    // Закрытие при клике вне меню
    document.addEventListener("click", closeMenu);

    // Закрытие клавишей Escape
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeMenu();
        }
    });

    // Профиль доступен всем
    profileButton.addEventListener("click", () => {
        closeMenu();
        openProfile();
    });
}
