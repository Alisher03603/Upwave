import { supabase } from "../services/supabase.js";
import { users } from "../services/demoData.js";

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

let currentUser = null;
let isEditing = false;

/* ==============================
   ТЕКУЩИЙ ПОЛЬЗОВАТЕЛЬ
============================== */

export function setProfileUser(user) {
  currentUser = user;
}

/* ==============================
   АВТОРИЗОВАННЫЙ ПОЛЬЗОВАТЕЛЬ
============================== */

async function getAuthenticatedUserId() {
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    throw error;
  }

  if (!data.user?.id) {
    throw new Error("Необходимо войти в аккаунт.");
  }

  return data.user.id;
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

  overlay.addEventListener("click", (event) => {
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
    user: "Пользователь",
  };

  return roles[role] || "Пользователь";
}

/* ==============================
   ОТОБРАЖЕНИЕ ПРОФИЛЯ
============================== */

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

                <h2>${escapeHTML(currentUser.displayName)}</h2>

                <p class="profile-username">
                    @${escapeHTML(currentUser.username)}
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
                                      currentUser.createdAt,
                                    ).toLocaleDateString("ru-RU"),
                                  )
                                : "Не указана"
                            }
                        </strong>
                    </div>

                </div>

                <button class="profile-edit-button" id="profileEdit">
                    Редактировать профиль
                </button>

            </div>
        `;

    document
      .getElementById("profileClose")
      .addEventListener("click", closeProfile);

    document.getElementById("profileEdit").addEventListener("click", () => {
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

    document
      .getElementById("profileClose")
      .addEventListener("click", closeProfile);

    document.getElementById("profileCancel").addEventListener("click", () => {
      isEditing = false;
      renderProfile();
    });

    document
      .getElementById("profileForm")
      .addEventListener("submit", saveProfile);
  }

  overlay.hidden = false;
}

/* ==============================
   ЗАГРУЗКА АВАТАРА В STORAGE
============================== */

function initAvatarControls() {
  const fileInput = document.getElementById("avatarFileInput");
  const changeButton = document.getElementById("changeAvatarButton");
  const removeButton = document.getElementById("removeAvatarButton");

  changeButton.addEventListener("click", () => {
    fileInput.click();
  });

  fileInput.addEventListener("change", async (event) => {
    const file = event.target.files[0];

    if (!file) return;

    const error = document.getElementById("avatarError");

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

    changeButton.disabled = true;
    removeButton.disabled = true;
    changeButton.textContent = "Загрузка...";

    try {
      const userId = await getAuthenticatedUserId();

      const extensions = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };

      const extension = extensions[file.type];

      const filePath = `${userId}/avatar-${Date.now()}.${extension}`;

      const oldPath = currentUser.avatarPath;

      // Загружаем новый файл
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, {
          cacheControl: "3600",
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        throw uploadError;
      }

      // Получаем публичную ссылку
      const { data: publicData } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);

      const avatarUrl = publicData.publicUrl;

      // Сохраняем ссылку и путь в профиле
      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          avatar_url: avatarUrl,
          avatar_path: filePath,
        })
        .eq("id", userId);

      if (updateError) {
        await supabase.storage.from("avatars").remove([filePath]);

        throw updateError;
      }

      currentUser.avatarImage = avatarUrl;
      currentUser.avatarPath = filePath;

      updateUsersAvatar();
      updateVisibleAvatars();

      // Удаляем старый файл после успешного сохранения
      if (oldPath && oldPath !== filePath) {
        const { error: deleteError } = await supabase.storage
          .from("avatars")
          .remove([oldPath]);

        if (deleteError) {
          console.error("Не удалось удалить старый аватар:", deleteError);
        }
      }

      isEditing = false;
      renderProfile();
    } catch (uploadError) {
      console.error("Ошибка загрузки аватара:", uploadError);

      error.textContent = uploadError.message || "Не удалось загрузить аватар.";
    } finally {
      fileInput.value = "";
      changeButton.disabled = false;
      removeButton.disabled = false;
      changeButton.textContent = "Изменить фото";
    }
  });

  removeButton.addEventListener("click", async () => {
    const error = document.getElementById("avatarError");

    error.textContent = "";

    if (!currentUser.avatarPath) return;

    changeButton.disabled = true;
    removeButton.disabled = true;
    removeButton.textContent = "Удаление...";

    try {
      const userId = await getAuthenticatedUserId();
      const oldPath = currentUser.avatarPath;

      // Сначала очищаем данные профиля
      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          avatar_url: null,
          avatar_path: null,
        })
        .eq("id", userId);

      if (updateError) {
        throw updateError;
      }

      currentUser.avatarImage = "";
      currentUser.avatarPath = "";

      updateUsersAvatar();
      updateVisibleAvatars();

      // Затем удаляем файл из Storage
      const { error: deleteError } = await supabase.storage
        .from("avatars")
        .remove([oldPath]);

      if (deleteError) {
        console.error("Не удалось удалить файл аватара:", deleteError);

        error.textContent =
          "Фото удалено из профиля, но файл не удалось удалить из хранилища.";
      }

      renderProfile();
    } catch (deleteError) {
      console.error("Ошибка удаления аватара:", deleteError);

      error.textContent = deleteError.message || "Не удалось удалить аватар.";
    } finally {
      changeButton.disabled = false;
      removeButton.disabled = false;
      removeButton.textContent = "Удалить фото";
    }
  });
}

/* ==============================
   ОБНОВЛЕНИЕ АВАТАРОК
============================== */

function updateUsersAvatar() {
  if (!currentUser) return;

  users.forEach((user) => {
    if (user.id === currentUser.id) {
      user.avatarImage = currentUser.avatarImage || "";
    }
  });
}

function updateVisibleAvatars() {
  if (!currentUser) return;

  document.querySelectorAll("[data-current-user-avatar]").forEach((element) => {
    if (currentUser.avatarImage) {
      element.style.backgroundImage = `url("${currentUser.avatarImage}")`;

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
    error.textContent = "Юзернейм: 4–20 символов, латинские буквы, цифры и _.";
    return;
  }

  const usernameTaken = users.some(
    (user) =>
      user.id !== currentUser.id && user.username.toLowerCase() === username,
  );

  if (usernameTaken) {
    error.textContent = "Этот юзернейм уже занят.";
    return;
  }

  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Сохранение...";
  }

  try {
    const userId = await getAuthenticatedUserId();

    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        display_name: name,
        bio: bio,
      })
      .eq("id", userId);

    if (updateError) {
      throw updateError;
    }

    currentUser.displayName = name;
    currentUser.bio = bio;

    isEditing = false;
    renderProfile();
  } catch (saveError) {
    console.error("Ошибка сохранения профиля:", saveError);

    error.textContent = saveError.message || "Не удалось сохранить профиль.";

    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Сохранить";
    }
  }
}

/* ==============================
   ЗАГРУЗКА АВАТАРА ИЗ БАЗЫ
============================== */

async function loadSavedAvatar() {
  if (!currentUser) return;

  const userId = await getAuthenticatedUserId();

  const { data, error } = await supabase
    .from("profiles")
    .select("avatar_url, avatar_path")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  currentUser.avatarImage = data?.avatar_url || "";
  currentUser.avatarPath = data?.avatar_path || "";

  updateUsersAvatar();
  updateVisibleAvatars();
}

/* ==============================
   ЗАЩИТА HTML
============================== */

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character],
  );
}

/* ==============================
   ОТКРЫТИЕ ПРОФИЛЯ
============================== */

export async function openProfile() {
  if (!currentUser) return;

  isEditing = false;

  try {
    await loadSavedAvatar();
  } catch (error) {
    console.error("Ошибка загрузки данных аватара:", error);
  }

  renderProfile();
}

/* ==============================
   ЗАКРЫТИЕ ПО ESCAPE
============================== */

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeProfile();
  }
});
