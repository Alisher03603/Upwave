import { supabase } from "../services/supabase.js";
import { users } from "../services/demoData.js";

const AVATAR_STORAGE_KEY = "upwave_user_avatar";
const MAX_FILE_SIZE = 2 * 1024 * 1024;

let currentUser = null;
let isEditing = false;

export function setProfileUser(user) {
    currentUser = user;
}

function createProfileWindow() {
    let overlay = document.getElementById("profileOverlay");

    if (overlay) return overlay;

    overlay = document.createElement("div");
    overlay.id = "profileOverlay";
    overlay.className = "profile-overlay";
    overlay.hidden = true;

    document.body.append(overlay);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) {
            closeProfile();
        }
    });

    return overlay;
}

function closeProfile() {
    const overlay = document.getElementById("profileOverlay");

    if (overlay) {
        overlay.hidden = true;
    }

    isEditing = false;
}

function getAvatarHTML() {
    if (currentUser.avatarImage) {
        return `
            <img
                class="profile-avatar-image"
                src="${currentUser.avatarImage}"
                alt="Аватар пользователя"
            >
        `;
    }

    return escapeHTML(currentUser.avatar || "?");
}

function getRoleName(role) {
    const roles = {
        owner: "Владелец Upwave",
        moderator: "Модератор",
        user: "Пользователь"
    };

    return roles[role] || "Пользователь";
}

function renderProfile() {
    if (!currentUser) return;

    const overlay = createProfileWindow();

    if (!isEditing) {
        overlay.innerHTML = `
            <div class="profile-modal">

                <button class="profile-close" id="profileClose">
                    &times;
                </button>

                <div class="profile-avatar" id="profileAvatar">
                    ${getAvatarHTML()}
                </div>

                <div class="profile-avatar-controls">

                    <input
                        type="file"
                        id="avatarFileInput"
                        accept="image/*"
                        hidden
                    >

                    <button
                        type="button"
                        class="profile-change-avatar"
                        id="changeAvatarButton"
                    >
                        Изменить фото
                    </button>

                    <button
                        type="button"
                        class="profile-remove-avatar"
                        id="removeAvatarButton"
                        ${currentUser.avatarImage ? "" : "hidden"}
                    >
                        Удалить фото
                    </button>

                    <p class="profile-avatar-error" id="avatarError"></p>

                </div>

                <h2>${escapeHTML(currentUser.displayName)}</h2>

                <p class="profile-username">
                    @${escapeHTML(currentUser.username)}
                </p>

                <div class="profile-info">

                    <div class="profile-info-item">
                        <span>Роль</span>
                        <strong>${escapeHTML(getRoleName(currentUser.role))}</strong>
                    </div>

                    <div class="profile-info-item">
                        <span>О себе</span>
                        <strong>
                            ${escapeHTML(currentUser.bio || "Ничего не указано")}
                        </strong>
                    </div>

                    <div class="profile-info-item">
                        <span>Дата регистрации</span>
                        <strong>
                            ${currentUser.createdAt
                                ? escapeHTML(new Date(currentUser.createdAt).toLocaleDateString("ru-RU"))
                                : "Не указана"}
                        </strong>
                    </div>

                </div>

                <button class="profile-edit-button" id="profileEdit">
                    Редактировать профиль
                </button>

            </div>
        `;

        document.getElementById("profileClose")
            .addEventListener("click", closeProfile);

        document.getElementById("profileEdit")
            .addEventListener("click", () => {
                isEditing = true;
                renderProfile();
            });

        initAvatarControls();

    } else {
        overlay.innerHTML = `
            <div class="profile-modal">

                <button class="profile-close" id="profileClose">
                    &times;
                </button>

                <h2>Редактирование профиля</h2>

                <form id="profileForm">

                    <label>
                        Имя
                        <input
                            type="text"
                            id="profileName"
                            maxlength="50"
                            required
                            value="${escapeHTML(currentUser.displayName)}"
                        >
                    </label>

                    <label>
                        Юзернейм
                        <div class="username-input">
                            <span>@</span>
                            <input
                                type="text"
                                id="profileUsername"
                                maxlength="20"
                                minlength="4"
                                required
                                value="${escapeHTML(currentUser.username)}"
                            >
                        </div>
                    </label>

                    <label>
                        О себе
                        <textarea
                            id="profileBio"
                            maxlength="160"
                            placeholder="Расскажи немного о себе..."
                        >${escapeHTML(currentUser.bio || "")}</textarea>
                    </label>

                    <p class="profile-error" id="profileError"></p>

                    <div class="profile-form-actions">

                        <button
                            type="button"
                            class="profile-cancel-button"
                            id="profileCancel"
                        >
                            Отмена
                        </button>

                        <button
                            type="submit"
                            class="profile-edit-button"
                        >
                            Сохранить
                        </button>

                    </div>

                </form>

            </div>
        `;

        document.getElementById("profileClose")
            .addEventListener("click", closeProfile);

        document.getElementById("profileCancel")
            .addEventListener("click", () => {
                isEditing = false;
                renderProfile();
            });

        document.getElementById("profileForm")
            .addEventListener("submit", saveProfile);
    }

    overlay.hidden = false;
}

/* ==============================
   ЗАГРУЗКА АВАТАРКИ
============================== */

function initAvatarControls() {
    const fileInput = document.getElementById("avatarFileInput");
    const changeButton = document.getElementById("changeAvatarButton");
    const removeButton = document.getElementById("removeAvatarButton");

    changeButton.addEventListener("click", () => {
        fileInput.click();
    });

    fileInput.addEventListener("change", event => {
        const file = event.target.files[0];

        if (!file) return;

        const error = document.getElementById("avatarError");

        if (!file.type.startsWith("image/")) {
            error.textContent = "Выбери изображение.";
            fileInput.value = "";
            return;
        }

        if (file.size > MAX_FILE_SIZE) {
            error.textContent = "Размер изображения не должен превышать 2 МБ.";
            fileInput.value = "";
            return;
        }

        const reader = new FileReader();

        reader.onload = () => {
            if (typeof reader.result !== "string") {
                error.textContent = "Не удалось прочитать изображение.";
                return;
            }

            const image = reader.result;

            try {
                localStorage.setItem(AVATAR_STORAGE_KEY, image);
            } catch (storageError) {
                error.textContent =
                    "Не удалось сохранить фото. Выбери изображение меньшего размера.";
                fileInput.value = "";
                return;
            }

            currentUser.avatarImage = image;

            updateUsersAvatar();
            updateVisibleAvatars();

            isEditing = false;
            renderProfile();
        };

        reader.onerror = () => {
            error.textContent = "Ошибка при загрузке изображения.";
        };

        reader.readAsDataURL(file);
    });

    removeButton.addEventListener("click", () => {
        localStorage.removeItem(AVATAR_STORAGE_KEY);

        currentUser.avatarImage = "";

        updateUsersAvatar();
        updateVisibleAvatars();

        renderProfile();
    });
}

/* ==============================
   ОБНОВЛЕНИЕ АВАТАРОК
============================== */

function updateUsersAvatar() {
    users.forEach(user => {
        if (user.id === currentUser.id) {
            user.avatarImage = currentUser.avatarImage || "";
        }
    });
}

function updateVisibleAvatars() {
    document.querySelectorAll("[data-current-user-avatar]").forEach(element => {
        if (currentUser.avatarImage) {
            element.style.backgroundImage =
                `url("${currentUser.avatarImage}")`;

            element.classList.add("has-image");
        } else {
            element.style.backgroundImage = "";
            element.classList.remove("has-image");
        }
    });
}

/* ==============================
   СОХРАНЕНИЕ ПРОФИЛЯ
============================== */

async function saveProfile(event) {
    event.preventDefault();

    const name = document.getElementById("profileName").value.trim();

    const username = document.getElementById("profileUsername")
        .value.trim().replace(/^@/, "").toLowerCase();

    const bio = document.getElementById("profileBio").value.trim();

    const error = document.getElementById("profileError");

    if (!name) {
        error.textContent = "Введите имя.";
        return;
    }

    if (!/^[a-zA-Z0-9_]{4,20}$/.test(username)) {
        error.textContent =
            "Юзернейм: 4–20 символов, латинские буквы, цифры и _.";
        return;
    }

    const usernameTaken = users.some(user =>
        user.id !== currentUser.id &&
        user.username.toLowerCase() === username
    );

    if (usernameTaken) {
        error.textContent = "Этот юзернейм уже занят.";
        return;
    }

    const { error: updateError } = await supabase
        .from("profiles")
        .update({
            display_name: name,
            bio: bio
        })
        .eq("id", currentUser.id);

    if (updateError) {
        console.error("Ошибка сохранения профиля:", updateError);
        error.textContent = "Не удалось сохранить профиль.";
        return;
    }

    currentUser.displayName = name;
    currentUser.bio = bio;

    isEditing = false;
    renderProfile();
}

/* ==============================
   ЗАГРУЗКА СОХРАНЁННОЙ АВАТАРКИ
============================== */

function loadSavedAvatar() {
    if (!currentUser) return;

    const savedAvatar = localStorage.getItem(AVATAR_STORAGE_KEY);

    currentUser.avatarImage = savedAvatar || "";

    updateUsersAvatar();
    updateVisibleAvatars();
}

/* ==============================
   ЗАЩИТА HTML
============================== */

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

/* ==============================
   ОТКРЫТИЕ ПРОФИЛЯ
============================== */

export function openProfile() {
    if (!currentUser) return;

    loadSavedAvatar();

    isEditing = false;
    renderProfile();
}

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeProfile();
    }
});
