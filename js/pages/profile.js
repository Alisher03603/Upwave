
import { supabase } from "../services/supabase.js";
import { users } from "../services/demoData.js";

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

let ownProfileUser = null;
let currentUser = null;

let isEditing = false;
let viewingOwnProfile = true;
let profileRequestId = 0;
let profileWindowOpen = false;

/* ==============================
   ТЕКУЩИЙ ПОЛЬЗОВАТЕЛЬ
============================== */

export function setProfileUser(user) {
    if (!user?.id) {
        console.error("Не удалось установить профиль пользователя.");
        return;
    }

    ownProfileUser = {
        ...user,
        avatarImage: user.avatarImage || user.avatarUrl || "",
        avatarPath: user.avatarPath || ""
    };

    currentUser = { ...ownProfileUser };

    viewingOwnProfile = true;
}

/* ==============================
   ОБРАБОТКА ОШИБОК
============================== */

function getFriendlyErrorMessage(error, action = "profile") {
    const message = String(error?.message || "").toLowerCase();
    const code = String(error?.code || "");

    // Недостаточно прав на таблицу profiles.
    if (
        code === "42501" ||
        message.includes("permission denied for table profiles")
    ) {
        return "Недостаточно прав для изменения данных профиля. Обратитесь к администратору.";
    }

    // Проблемы с авторизацией.
    if (
        message.includes("jwt") ||
        message.includes("not authenticated") ||
        message.includes("invalid token")
    ) {
        return "Сессия завершена. Войдите в аккаунт повторно.";
    }

    // Ограничения доступа Supabase.
    if (message.includes("row-level security")) {
        return "Недостаточно прав для выполнения этой операции.";
    }

    // Проблемы с хранилищем.
    if (
        message.includes("bucket not found") ||
        message.includes("storage bucket not found")
    ) {
        return "Хранилище аватаров временно недоступно.";
    }

    if (message.includes("duplicate")) {
        return "Файл с таким именем уже существует. Попробуйте ещё раз.";
    }

    // Проблемы с интернетом.
    if (
        message.includes("network") ||
        message.includes("fetch")
    ) {
        return "Не удалось подключиться к серверу. Проверьте интернет.";
    }

    const defaultMessages = {
        avatarUpload: "Не удалось загрузить аватар. Попробуйте ещё раз.",
        avatarDelete: "Не удалось удалить аватар. Попробуйте ещё раз.",
        profile: "Не удалось сохранить изменения профиля."
    };

    return defaultMessages[action] || defaultMessages.profile;
}

/* ==============================
   АВТОРИЗОВАННЫЙ ПОЛЬЗОВАТЕЛЬ
============================== */

async function getAuthenticatedUserId() {
    const { data, error } = await supabase.auth.getUser();

    if (error) throw error;

    if (!data.user?.id) {
        throw new Error("Необходимо войти в аккаунт.");
    }

    return data.user.id;
}

/* ==============================
   ПРОВЕРКА ВЛАДЕЛЬЦА ПРОФИЛЯ
============================== */

async function verifyOwnProfile() {
    if (!ownProfileUser?.id) {
        throw new Error("Профиль пользователя не найден.");
    }

    if (!viewingOwnProfile || !profileWindowOpen) {
        throw new Error("Операция с профилем недоступна.");
    }

    if (
        !currentUser?.id ||
        String(currentUser.id) !== String(ownProfileUser.id)
    ) {
        throw new Error("Нельзя изменять чужой профиль.");
    }

    const authenticatedUserId = await getAuthenticatedUserId();

    if (
        String(authenticatedUserId) !==
        String(ownProfileUser.id)
    ) {
        throw new Error("Аккаунт не совпадает с профилем.");
    }

    return authenticatedUserId;
}

/* ==============================
   ОКНО ПРОФИЛЯ
============================== */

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

    profileWindowOpen = false;
    profileRequestId++;

    isEditing = false;
    viewingOwnProfile = true;

    currentUser = ownProfileUser
        ? { ...ownProfileUser }
        : null;
}

/* ==============================
   АВАТАР
============================== */

function getAvatarHTML() {
    if (currentUser.avatarImage) {
        return `
            <img
                class="profile-avatar-image"
                src="${escapeHTML(currentUser.avatarImage)}"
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

/* ==============================
   ОТОБРАЖЕНИЕ ПРОФИЛЯ
============================== */

function renderProfile() {
    if (!currentUser || !profileWindowOpen) return;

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

                ${viewingOwnProfile ? `
                    <div class="profile-avatar-controls">

                        <input
                            type="file"
                            id="avatarFileInput"
                            accept="image/jpeg,image/png,image/webp"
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
                ` : ""}

                <h2>${escapeHTML(currentUser.displayName || "Пользователь")}</h2>

                <p class="profile-username">
                    @${escapeHTML(currentUser.username || "")}
                </p>

                <div class="profile-info">

                    <div class="profile-info-item">
                        <span>Роль</span>
                        <strong>
                            ${escapeHTML(getRoleName(currentUser.role))}
                        </strong>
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
                            ${
                                currentUser.createdAt
                                    ? escapeHTML(
                                        new Date(
                                            currentUser.createdAt
                                        ).toLocaleDateString("ru-RU")
                                    )
                                    : "Не указана"
                            }
                        </strong>
                    </div>

                </div>

                ${viewingOwnProfile ? `
                    <button class="profile-edit-button" id="profileEdit">
                        Редактировать профиль
                    </button>
                ` : ""}

            </div>
        `;

        document.getElementById("profileClose")
            .addEventListener("click", closeProfile);

        if (viewingOwnProfile) {
            document.getElementById("profileEdit")
                .addEventListener("click", () => {
                    if (!isOwnProfile()) return;

                    isEditing = true;
                    renderProfile();
                });

            initAvatarControls();
        }

    } else {
        if (!isOwnProfile()) {
            isEditing = false;
            return;
        }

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
                if (!isOwnProfile()) return;

                isEditing = false;
                currentUser = { ...ownProfileUser };

                renderProfile();
            });

        document.getElementById("profileForm")
            .addEventListener("submit", saveProfile);
    }

    overlay.hidden = false;
}

/* ==============================
   ПРОВЕРКА СОБСТВЕННОГО ПРОФИЛЯ
============================== */

function isOwnProfile() {
    return Boolean(
        profileWindowOpen &&
        viewingOwnProfile &&
        ownProfileUser?.id &&
        currentUser?.id &&
        String(currentUser.id) === String(ownProfileUser.id)
    );
}

/* ==============================
   ПРОСМОТР ЧУЖОГО ПРОФИЛЯ
============================== */

export async function openUserProfile(userId) {
    if (!userId) return;

    if (
        ownProfileUser?.id &&
        String(userId) === String(ownProfileUser.id)
    ) {
        await openProfile();
        return;
    }

    const requestId = ++profileRequestId;

    isEditing = false;
    viewingOwnProfile = false;
    profileWindowOpen = true;

    currentUser = null;

    const overlay = createProfileWindow();

    overlay.innerHTML = `
        <div class="profile-modal">
            <p>Загрузка профиля...</p>
        </div>
    `;

    overlay.hidden = false;

    try {
        const { data, error } = await supabase
            .from("profiles")
            .select(`
                id,
                username,
                display_name,
                avatar_url,
                bio,
                created_at
            `)
            .eq("id", userId)
            .maybeSingle();

        if (
            requestId !== profileRequestId ||
            !profileWindowOpen ||
            viewingOwnProfile
        ) {
            return;
        }

        if (error) throw error;

        if (!data) {
            overlay.innerHTML = `
                <div class="profile-modal">

                    <button class="profile-close" id="profileClose">
                        &times;
                    </button>

                    <p>Профиль не найден.</p>

                </div>
            `;

            document.getElementById("profileClose")
                .addEventListener("click", closeProfile);

            return;
        }

        currentUser = {
            id: data.id,
            username: data.username || "",
            displayName: data.display_name || data.username || "Пользователь",
            avatar: (
                data.display_name ||
                data.username ||
                "?"
            ).charAt(0).toUpperCase(),
            avatarImage: data.avatar_url || "",
            bio: data.bio || "",
            role: "user",
            createdAt: data.created_at || ""
        };

        renderProfile();

    } catch (error) {
        console.error("Ошибка загрузки чужого профиля:", error);

        if (
            requestId !== profileRequestId ||
            !profileWindowOpen
        ) {
            return;
        }

        overlay.innerHTML = `
            <div class="profile-modal">

                <button class="profile-close" id="profileClose">
                    &times;
                </button>

                <p>Не удалось загрузить профиль.</p>

            </div>
        `;

        document.getElementById("profileClose")
            .addEventListener("click", closeProfile);
    }
}

/* ==============================
   УПРАВЛЕНИЕ АВАТАРОМ
============================== */

function initAvatarControls() {
    const fileInput = document.getElementById("avatarFileInput");
    const changeButton = document.getElementById("changeAvatarButton");
    const removeButton = document.getElementById("removeAvatarButton");

    if (!fileInput || !changeButton || !removeButton) return;

    changeButton.addEventListener("click", () => {
        if (!isOwnProfile()) return;

        fileInput.click();
    });

    fileInput.addEventListener("change", async event => {
        const file = event.target.files[0];

        if (!file) return;

        const error = document.getElementById("avatarError");

        if (!error) return;

        error.textContent = "";

        if (!ALLOWED_TYPES.includes(file.type)) {
            error.textContent = "Поддерживаются только JPG, PNG и WebP.";
            fileInput.value = "";
            return;
        }

        if (file.size > MAX_FILE_SIZE) {
            error.textContent = "Размер изображения не должен превышать 2 МБ.";
            fileInput.value = "";
            return;
        }

        const requestId = profileRequestId;

        changeButton.disabled = true;
        removeButton.disabled = true;
        changeButton.textContent = "Загрузка...";

        try {
            const userId = await verifyOwnProfile();

            if (requestId !== profileRequestId || !isOwnProfile()) return;

            const extensions = {
                "image/jpeg": "jpg",
                "image/png": "png",
                "image/webp": "webp"
            };

            const extension = extensions[file.type];
            const filePath = `${userId}/avatar-${Date.now()}.${extension}`;
            const oldPath = ownProfileUser.avatarPath;

            const { error: uploadError } = await supabase.storage
                .from("avatars")
                .upload(filePath, file, {
                    cacheControl: "3600",
                    contentType: file.type,
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { data: publicData } = supabase.storage
                .from("avatars")
                .getPublicUrl(filePath);

            const avatarUrl = publicData.publicUrl;

            const { error: updateError } = await supabase
                .from("profiles")
                .update({
                    avatar_url: avatarUrl,
                    avatar_path: filePath
                })
                .eq("id", userId);

            if (updateError) {
                await supabase.storage.from("avatars").remove([filePath]);
                throw updateError;
            }

            ownProfileUser.avatarImage = avatarUrl;
            ownProfileUser.avatarUrl = avatarUrl;
            ownProfileUser.avatarPath = filePath;

            if (isOwnProfile()) {
                currentUser = { ...ownProfileUser };
            }

            updateUsersAvatar();
            updateVisibleAvatars();

            if (oldPath && oldPath !== filePath) {
                const { error: deleteError } = await supabase.storage
                    .from("avatars")
                    .remove([oldPath]);

                if (deleteError) {
                    console.error("Не удалось удалить старый аватар:", deleteError);
                }
            }

            if (
                requestId === profileRequestId &&
                isOwnProfile()
            ) {
                renderProfile();
            }

        } catch (uploadError) {
            console.error("Ошибка загрузки аватара:", uploadError);

            const currentError = document.getElementById("avatarError");

            if (currentError && requestId === profileRequestId) {
                currentError.textContent =
                    getFriendlyErrorMessage(uploadError, "avatarUpload");
            }

        } finally {
            fileInput.value = "";

            if (requestId === profileRequestId) {
                const currentChangeButton =
                    document.getElementById("changeAvatarButton");

                const currentRemoveButton =
                    document.getElementById("removeAvatarButton");

                if (currentChangeButton) {
                    currentChangeButton.disabled = false;
                    currentChangeButton.textContent = "Изменить фото";
                }

                if (currentRemoveButton) {
                    currentRemoveButton.disabled = false;
                }
            }
        }
    });

    removeButton.addEventListener("click", async () => {
        if (!isOwnProfile()) return;
        if (!ownProfileUser.avatarPath) return;

        const requestId = profileRequestId;

        changeButton.disabled = true;
        removeButton.disabled = true;
        removeButton.textContent = "Удаление...";

        const error = document.getElementById("avatarError");

        if (error) error.textContent = "";

        try {
            const userId = await verifyOwnProfile();

            if (requestId !== profileRequestId || !isOwnProfile()) return;

            const oldPath = ownProfileUser.avatarPath;

            const { error: updateError } = await supabase
                .from("profiles")
                .update({
                    avatar_url: null,
                    avatar_path: null
                })
                .eq("id", userId);

            if (updateError) throw updateError;

            ownProfileUser.avatarImage = "";
            ownProfileUser.avatarUrl = "";
            ownProfileUser.avatarPath = "";

            currentUser = { ...ownProfileUser };

            updateUsersAvatar();
            updateVisibleAvatars();

            const { error: deleteError } = await supabase.storage
                .from("avatars")
                .remove([oldPath]);

            if (deleteError) {
                console.error("Не удалось удалить файл аватара:", deleteError);

                const currentError = document.getElementById("avatarError");

                if (currentError && requestId === profileRequestId) {
                    currentError.textContent =
                        "Фото удалено из профиля, но файл не удалось удалить из хранилища.";
                }
            }

            if (
                requestId === profileRequestId &&
                isOwnProfile()
            ) {
                renderProfile();
            }

        } catch (deleteError) {
            console.error("Ошибка удаления аватара:", deleteError);

            const currentError = document.getElementById("avatarError");

            if (currentError && requestId === profileRequestId) {
                currentError.textContent =
                    getFriendlyErrorMessage(deleteError, "avatarDelete");
            }

        } finally {
            if (requestId === profileRequestId) {
                const currentChangeButton =
                    document.getElementById("changeAvatarButton");

                const currentRemoveButton =
                    document.getElementById("removeAvatarButton");

                if (currentChangeButton) {
                    currentChangeButton.disabled = false;
                }

                if (currentRemoveButton) {
                    currentRemoveButton.disabled = false;
                    currentRemoveButton.textContent = "Удалить фото";
                }
            }
        }
    });
}

/* ==============================
   ОБНОВЛЕНИЕ АВАТАРОК
============================== */

function updateUsersAvatar() {
    if (!ownProfileUser) return;

    users.forEach(user => {
        if (String(user.id) === String(ownProfileUser.id)) {
            user.avatarImage = ownProfileUser.avatarImage || "";
        }
    });
}

function updateVisibleAvatars() {
    if (!ownProfileUser) return;

    document.querySelectorAll("[data-current-user-avatar]").forEach(element => {
        if (ownProfileUser.avatarImage) {
            element.style.backgroundImage =
                `url("${ownProfileUser.avatarImage}")`;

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

    if (!isOwnProfile()) return;

    const requestId = profileRequestId;

    const name = document.getElementById("profileName").value.trim();

    const username = document
        .getElementById("profileUsername")
        .value.trim()
        .replace(/^@/, "")
        .toLowerCase();

    const bio = document.getElementById("profileBio").value.trim();

    const error = document.getElementById("profileError");
    const submitButton = event.submitter;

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
        String(user.id) !== String(ownProfileUser.id) &&
        user.username?.toLowerCase() === username
    );

    if (usernameTaken) {
        error.textContent = "Этот юзернейм уже занят.";
        return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Сохранение...";

    try {
        const userId = await verifyOwnProfile();

        if (requestId !== profileRequestId || !isOwnProfile()) return;

        const { error: updateError } = await supabase
            .from("profiles")
            .update({
                display_name: name,
                bio: bio
            })
            .eq("id", userId);

        if (updateError) throw updateError;

        if (requestId !== profileRequestId || !isOwnProfile()) return;

        ownProfileUser.displayName = name;
        ownProfileUser.bio = bio;

        currentUser = { ...ownProfileUser };

        isEditing = false;
        renderProfile();

    } catch (saveError) {
        console.error("Ошибка сохранения профиля:", saveError);

        if (requestId !== profileRequestId) return;

        const currentError = document.getElementById("profileError");

        if (currentError) {
            currentError.textContent =
                getFriendlyErrorMessage(saveError, "profile");
        }

        const currentSubmitButton =
            document.querySelector("#profileForm button[type='submit']");

        if (currentSubmitButton) {
            currentSubmitButton.disabled = false;
            currentSubmitButton.textContent = "Сохранить";
        }
    }
}

/* ==============================
   ЗАГРУЗКА АВАТАРА ИЗ БАЗЫ
============================== */

async function loadSavedAvatar(requestId) {
    if (!ownProfileUser) return;

    const userId = await verifyOwnProfile();

    if (
        requestId !== profileRequestId ||
        !isOwnProfile()
    ) {
        return;
    }

    const { data, error } = await supabase
        .from("profiles")
        .select("avatar_url, avatar_path")
        .eq("id", userId)
        .maybeSingle();

    if (error) throw error;

    if (
        requestId !== profileRequestId ||
        !isOwnProfile()
    ) {
        return;
    }

    ownProfileUser.avatarImage = data?.avatar_url || "";
    ownProfileUser.avatarUrl = data?.avatar_url || "";
    ownProfileUser.avatarPath = data?.avatar_path || "";

    currentUser = { ...ownProfileUser };

    updateUsersAvatar();
    updateVisibleAvatars();
}

/* ==============================
   ЗАЩИТА HTML
============================== */

function escapeHTML(value) {
    return String(value ?? "").replace(
        /[&<>"']/g,
        character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[character]
    );
}

/* ==============================
   ОТКРЫТИЕ СВОЕГО ПРОФИЛЯ
============================== */

export async function openProfile() {
    if (!ownProfileUser?.id) {
        console.error("Собственный профиль ещё не загружен.");
        return;
    }

    const requestId = ++profileRequestId;

    isEditing = false;
    viewingOwnProfile = true;
    profileWindowOpen = true;

    currentUser = { ...ownProfileUser };

    const overlay = createProfileWindow();

    overlay.innerHTML = `
        <div class="profile-modal">
            <p>Загрузка профиля...</p>
        </div>
    `;

    overlay.hidden = false;

    try {
        await loadSavedAvatar(requestId);
    } catch (error) {
        console.error("Ошибка загрузки данных аватара:", error);
    }

    if (
        requestId !== profileRequestId ||
        !profileWindowOpen ||
        !viewingOwnProfile
    ) {
        return;
    }

    currentUser = { ...ownProfileUser };

    renderProfile();
}

/* ==============================
   ЗАКРЫТИЕ ПО ESCAPE
============================== */

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        const overlay = document.getElementById("profileOverlay");

        if (overlay && !overlay.hidden) {
            closeProfile();
        }
    }
});
