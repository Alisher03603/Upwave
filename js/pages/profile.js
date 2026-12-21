import {
    loadProfile, downloadBanner, saveProfile, validateImage, warmBanner, clearBannerCache
} from "../services/profileService.js";
import { watchActivity } from "../services/activity.js";

const byId = id => document.getElementById(id);
const panel = byId("profileOverlay");
let owner;
let writeTo;
let view;
let returning = false;
let prepared;

export function setProfileUser(user, onWrite) {
    if (owner?.id !== user?.id) {
        closeProfile();
        prepared = null;
        clearBannerCache();
    }
    owner = user;
    writeTo = onWrite;
    warmBanner(user);
}

function dispose() {
    if (!view) return;
    byId("profileBanner").removeAttribute("src");
    view.stopActivity?.();
    for (const url of view.urls) URL.revokeObjectURL(url);
    view = null;
    byId("profileEditor").replaceChildren();
    byId("profileAction").replaceChildren();
    byId("profileContent").hidden = true;
}

function closeProfile(back = false) {
    if (!panel.open) return;
    dispose();
    panel.close();
    if (!back && history.state?.upwaveProfile) {
        returning = true;
        history.back();
    }
}

export function handleProfileBack() {
    if (returning) {
        returning = false;
        return true;
    }
    if (!panel.open) return false;
    closeProfile(true);
    return true;
}

byId("profileClose").onclick = () => closeProfile();
panel.addEventListener("cancel", event => {
    event.preventDefault();
    closeProfile();
});
panel.addEventListener("click", event => {
    if (event.target === panel) closeProfile();
});

function showPhoto(id, url) {
    const image = byId(id);
    image.hidden = !url;
    if (!url) image.removeAttribute("src");
    else if (image.src !== url) image.src = url;
}

function preview(state, blob) {
    const url = URL.createObjectURL(blob);
    state.urls.add(url);
    return url;
}

function canEdit(state) {
    return state === view && state.own && state.profile.id === owner?.id;
}

function render(state) {
    state.editingBanner = false;
    const profile = state.profile;
    byId("profileTitle").textContent = state.own ? "Мой профиль" : "Профиль";
    byId("profileDisplayName").textContent = profile.displayName || profile.username;
    byId("profileHandle").textContent = "@" + profile.username;
    byId("profileInitial").textContent = Array.from(profile.displayName || profile.username || "?")[0].toUpperCase();
    byId("profileDescription").textContent = profile.bio || "Описание пока не добавлено";
    byId("profileRole").textContent = ({
        owner: "Владелец Upwave", moderator: "Модератор"
    })[profile.role] || "Пользователь";
    byId("profileSince").textContent = profile.createdAt
        ? new Date(profile.createdAt).toLocaleDateString("ru-RU", {
            day: "numeric", month: "long", year: "numeric"
        }) : "Не указано";
    showPhoto("profilePhoto", profile.avatarUrl);
    showPhoto("profileBanner", state.banner);
    byId("profilePhoto").onerror = event => { event.target.hidden = true; };
    byId("profileEditor").replaceChildren();
    byId("profileDetails").hidden = false;
    byId("profileError").textContent = "";
    const action = document.createElement("button");
    action.type = "button";
    if (canEdit(state)) {
        action.id = "profileEdit";
        action.textContent = "Редактировать";
        action.onclick = () => edit(state);
    } else {
        action.id = "profileWrite";
        action.textContent = "Написать";
        action.onclick = async () => {
            if (state !== view || action.disabled) return;
            action.disabled = true;
            byId("profileError").textContent = "";
            try {
                await writeTo(profile.id, () => view === state);
                if (state === view) closeProfile();
            } catch {
                if (state === view) byId("profileError").textContent = "Не удалось открыть диалог. Попробуйте снова.";
            } finally {
                action.disabled = false;
            }
        };
    }
    byId("profileAction").replaceChildren(action);
    byId("profileContent").hidden = false;
    panel.scrollTop = 0;
}

function edit(state) {
    if (!canEdit(state)) return;
    const profile = state.profile;
    const changes = {};
    const editor = byId("profileEditor");
    editor.replaceChildren(byId("profileEditTemplate").content.cloneNode(true));
    byId("profileTitle").textContent = "Редактирование";
    byId("profileDetails").hidden = true;
    byId("profileAction").replaceChildren();
    byId("profileName").value = profile.displayName || "";
    byId("profileUsername").value = profile.username;
    byId("profileBio").value = profile.bio;
    const form = byId("profileForm");
    const fieldset = form.querySelector("fieldset");
    const fileError = byId("profileFileError");

    function bindImage(kind, imageId, exists) {
        const input = byId(kind + "FileInput");
        const label = kind === "avatar" ? "Avatar" : "Banner";
        const change = byId("change" + label + "Button");
        const remove = byId("remove" + label + "Button");
        remove.hidden = !exists;
        change.onclick = () => input.click();
        let draft;
        function replace(file, url) {
            if (kind === "banner") state.editingBanner = true;
            if (draft) {
                URL.revokeObjectURL(draft);
                state.urls.delete(draft);
            }
            draft = url;
            changes[kind] = file;
            showPhoto(imageId, url);
            remove.hidden = !file;
            fileError.textContent = "";
        }
        remove.onclick = () => replace(null, null);
        input.onchange = async () => {
            const file = input.files[0];
            input.value = "";
            if (!file || !canEdit(state)) return;
            fileError.textContent = validateImage(kind, file);
            if (fileError.textContent) return;
            const url = preview(state, file);
            const image = new Image();
            image.src = url;
            fieldset.disabled = true;
            try {
                await image.decode();
                if (canEdit(state) && form.isConnected) replace(file, url);
            } catch {
                fileError.textContent = "Не удалось прочитать изображение.";
            } finally {
                fieldset.disabled = false;
            }
        };
    }
    bindImage("avatar", "profilePhoto", profile.avatarUrl);
    bindImage("banner", "profileBanner", profile.bannerPath);
    if (!profile.supportsBanner) {
        byId("changeBannerButton").disabled = true;
        byId("changeBannerButton").textContent = "Баннеры пока недоступны";
    }
    byId("profileCancel").onclick = () => {
        render(state);
        byId("profileEdit").focus({ preventScroll: true });
    };
    form.onsubmit = async event => {
        event.preventDefault();
        if (!canEdit(state) || fieldset.disabled) return;
        const displayName = byId("profileName").value.trim();
        const username = byId("profileUsername").value.trim().toLowerCase();
        const bio = byId("profileBio").value.trim();
        const error = byId("profileError");
        if (!displayName) {
            error.textContent = "Введите имя.";
            byId("profileName").focus();
            return;
        }
        error.textContent = "";
        fieldset.disabled = true;
        const submit = byId("profileSave");
        submit.textContent = "Сохранение…";
        try {
            const saved = await saveProfile(profile, { displayName, username, bio },
                changes, () => canEdit(state));
            if (owner?.id === profile.id) Object.assign(owner, saved);
            if (!canEdit(state)) return;
            Object.assign(profile, saved);
            if ("banner" in changes) state.banner = changes.banner ? byId("profileBanner").src : null;
            render(state);
            byId("profileEdit").focus({ preventScroll: true });
        } catch (failure) {
            if (state !== view) return;
            error.textContent = failure.message;
            error.scrollIntoView({ block: "nearest" });
        } finally {
            fieldset.disabled = false;
            submit.textContent = "Сохранить";
        }
    };
    byId("changeAvatarButton").focus({ preventScroll: true });
}

export function openProfile() {
    return openUserProfile(owner?.id);
}

export function prepareProfile(userId) {
    if (!owner || !userId || owner.id === userId || navigator.connection?.saveData) return;
    if (prepared?.id === userId && performance.now() < prepared.until) return;
    const entry = { id: userId, until: performance.now() + 5000 };
    prepared = entry;
    entry.request = loadProfile(userId, false).then(profile => {
        if (prepared === entry) warmBanner(profile);
        return profile;
    }).catch(() => null);
}

async function prepareBanner(state) {
    try {
        const url = await downloadBanner(state.profile.bannerPath);
        if (view !== state || state.banner !== undefined) return;
        state.banner = url;
        if (!state.editingBanner) showPhoto("profileBanner", url);
    } catch {
        if (view !== state || state.banner !== undefined) return;
        state.bannerFailed = true;
        if (!byId("profileContent").hidden && !state.editingBanner) {
            byId("profileError").textContent = "Не удалось загрузить баннер.";
        }
    }
}

export async function openUserProfile(userId) {
    if (!userId || !owner) return;
    dispose();
    const state = { own: owner.id === userId, urls: new Set() };
    view = state;
    byId("profileTitle").textContent = "Профиль";
    const notice = byId("profileNotice");
    notice.textContent = "Загрузка профиля…";
    if (!panel.open) {
        if (window.matchMedia("(max-width: 700px)").matches) {
            history.pushState({ upwaveProfile: true }, "");
        }
        panel.showModal();
    }
    try {
        const ready = prepared?.id === userId && performance.now() < prepared.until
            ? prepared.request : null;
        prepared = null;
        const profile = (await ready) ?? await loadProfile(userId, state.own);
        if (view !== state || profile.id !== userId) return;
        state.profile = profile;
        if (state.own) Object.assign(owner, profile);
        if (profile.bannerPath?.startsWith(userId + "/")) {
            // Не блокируем кнопки профиля долгим скачиванием фотографии.
            await Promise.race([prepareBanner(state), new Promise(resolve => setTimeout(resolve, 350))]);
            if (view !== state) return;
        }
        notice.textContent = "";
        const badge = byId("profileActivity");
        badge.classList.remove("online");
        badge.textContent = "…";
        badge.removeAttribute("aria-label");
        badge.removeAttribute("title");
        render(state);
        state.stopActivity = watchActivity(userId, badge);
        if (state.bannerFailed) byId("profileError").textContent = "Не удалось загрузить баннер.";
    } catch {
        if (view === state) notice.textContent = "Не удалось загрузить профиль. Проверьте соединение.";
    }
}
