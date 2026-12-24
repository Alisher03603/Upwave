import { icons, role, decorate, shared, viewMedia } from "./portrait.js";
import {
    loadProfile, downloadBanner, warmBanner, clearBannerCache
} from "../services/profileService.js";
import { watchActivity } from "../services/activity.js";
import { mountEditor, countryName } from "./profileEditor.js";

const byId = id => document.getElementById(id);
const panel = byId("profileOverlay");
const menu = byId("profileMenu");
const more = byId("profileMore");
const video = byId("profileVideo");
const playback = byId("profilePlayback");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
icons(panel);
let openGroup;
let owner;
video.addEventListener("viewerclosed", updatePlayback);
window.addEventListener("beforeunload", e=>{
    if (view?.editor?.dirty) { e.preventDefault(); e.returnValue=""; }
});
let writeTo;
let view;
let returning = false;
let prepared;
let feedbackTimer;

export function setProfileUser(user, onWrite, onGroup) {
    openGroup = onGroup;
    if (owner?.id !== user?.id) {
        closeProfile();
        prepared = null;
        clearBannerCache();
    }
    owner = user;
    writeTo = onWrite;
    warmBanner(user);
    document.dispatchEvent(new CustomEvent("upwave:profile-user", { detail: user }));
}

function feedback(text) {
    clearTimeout(feedbackTimer);
    const output = byId("profileFeedback");
    output.textContent = text;
    if (text) feedbackTimer = setTimeout(() => { output.textContent = ""; }, 2800);
}

function toggleMenu(open) {
    menu.hidden = !open;
    more.setAttribute("aria-expanded", String(open));
    if (open) byId("profileCopy").focus();
}

// Measure the common black margins of several frames of the local blob.
let margins;
function resetCrop() {
    margins = null;
    video.style.removeProperty("--video-height");
    video.style.removeProperty("--video-top");
}

function measureCrop() {
    if (video.readyState < 2 || margins?.count >= 3 || !video.src.startsWith("blob:")) return;
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 120;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, 96, 120);
    const pixels = ctx.getImageData(0, 0, 96, 120).data;
    function dark(y) {
        let lit = 0;
        for (let i = y * 384; i < (y + 1) * 384; i += 4) {
            if (Math.max(pixels[i], pixels[i+1], pixels[i+2]) > 18 && ++lit > 4) return false;
        }
        return true;
    }
    let top = 0, bottom = 0;
    while (top < 120 && dark(top)) top++;
    while (bottom < 120 && dark(119 - bottom)) bottom++;
    if (top + bottom > 96) return;
    margins ??= { top, bottom, count: 0 };
    margins.top = Math.min(margins.top, top);
    margins.bottom = Math.min(margins.bottom, bottom);
    margins.count++;
    top = margins.top >= 4 ? margins.top : 0;
    bottom = margins.bottom >= 4 ? margins.bottom : 0;
    const visible = 120 - top - bottom;
    video.style.setProperty("--video-height", 12000 / visible + "%");
    video.style.setProperty("--video-top", -100 * top / visible + "%");
}
video.addEventListener("loadeddata", measureCrop);
video.addEventListener("timeupdate", measureCrop);

function releaseVideo() {
    resetCrop();
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.hidden = playback.hidden = true;
}

function updatePlayback() {
    if (video.hidden || !view) return;
    const playing = !view.paused && !document.hidden && !byId("profileViewer").open;
    playback.textContent = view.paused ? "Воспроизвести" : "Пауза";
    if (!playing) {
        video.pause();
        return;
    }
    const state = view;
    video.play().catch(error => {
        if (state !== view || video.hidden || error.name === "AbortError") return;
        state.paused = true;
        playback.textContent = "Воспроизвести";
    });
}

playback.onclick = () => {
    view.paused = !view.paused;
    updatePlayback();
};
document.addEventListener("visibilitychange", updatePlayback);
reducedMotion.addEventListener("change", () => {
    if (view && reducedMotion.matches) {
        view.paused = true;
        updatePlayback();
    }
});

function showPhoto(id, url) {
    const image = byId(id);
    image.hidden = !url;
    if (!url) image.removeAttribute("src");
    else if (image.src !== url) image.src = url;
}

function showBanner(item) {
    byId("profileFullBanner").hidden = !item;
    byId("coverTap").disabled=!item && !panel.classList.contains("editing");
    showPhoto("profileBanner", item && !item.video ? item.url : null);
    if (!item?.video) {
        if (!video.hidden) releaseVideo();
        return;
    }
    if (video.src !== item.url) {
        resetCrop();
        video.muted = true;
        video.src = item.url;
        view.paused = reducedMotion.matches || Boolean(navigator.connection?.saveData);
    }
    video.hidden = playback.hidden = false;
    updatePlayback();
}

function dispose() {
    if (!view) return;
    panel.style.removeProperty("--scale");
    panel.style.removeProperty("--focus");
    panel.style.removeProperty("--pigment");
    panel.removeAttribute("data-shape");
    byId("profileViewer").close();
    clearInterval(view.expiration);
    byId("shared").hidden=true;
    byId("sharedList").replaceChildren();
    byId("portraitInfo").hidden=true;
    view.editor?.dispose();
    view.stopActivity?.();
    view = null;
    toggleMenu(false);
    feedback("");
    showBanner(null);
    showPhoto("profilePhoto", null);
    panel.classList.remove("editing");
    more.hidden = true;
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

function leaveEditor(state, back = false) {
    state.editor.dispose();
    state.editor = null;
    panel.classList.remove("editing");
    if (!back && history.state?.upwaveEditor) {
        returning = true;
        history.back();
    }
    render(state);
    byId("profileEdit").focus({ preventScroll: true });
}

function goBack(back = false) {
    if (!view) return;
    if (byId("profileViewer").open) {
        byId("profileViewer").close();
        if (back) history.pushState(view.editor ? {upwaveEditor:true} : {upwaveProfile:true}, "");
    } else if (!back && !menu.hidden) {
        toggleMenu(false);
        more.focus();
    } else if (view.editor) {
        if (view.editor.busy || (view.editor.dirty && !confirm("Отменить изменения профиля?"))) {
            if (back) history.pushState({ upwaveEditor: true }, "");
            return;
        }
        leaveEditor(view, back);
    } else if (view.asGuest) {
        if (back) history.pushState({ upwaveProfile: true }, "");
        view.asGuest = false;
        render(view);
    } else {
        closeProfile(back);
    }
}

export function handleProfileBack() {
    if (returning) {
        returning = false;
        return true;
    }
    if (!panel.open) return false;
    goBack(true);
    return true;
}

byId("profileClose").onclick = () => goBack();
panel.addEventListener("cancel", event => {
    event.preventDefault();
    goBack();
});
panel.addEventListener("click", event => {
    if (!menu.hidden && !more.contains(event.target)) toggleMenu(false);
    else if (event.target === panel) goBack();
});
more.onclick = () => toggleMenu(menu.hidden);
byId("profileCopy").onclick = async () => {
    const state = view;
    try {
        await navigator.clipboard.writeText("@" + state.profile.username);
        if (view === state) feedback("Юзернейм скопирован");
    } catch {
        if (view === state) feedback("Скопируйте вручную: @" + state.profile.username);
    }
    more.focus();
};
byId("profileViewAs").onclick = () => {
    if (!view.own) return;
    view.asGuest = true;
    render(view);
};
byId("profileFullBanner").onclick = () => viewMedia(view.banner?.url,view.banner?.video,true);
byId("coverTap").onclick = () => view.editor ? byId("changeBannerButton").click() : byId("profileFullBanner").click();
byId("avatarTap").onclick = () => view.editor ? byId("changeAvatarButton").click() : viewMedia(view.profile.avatarUrl);
byId("profileHandle").onclick = () => { if(!view.editor) byId("profileCopy").click(); };

function canEdit(state) {
    return state === view && state.own && !state.asGuest && state.profile.id === owner?.id;
}

function profileFacts(state,p=state.profile,guest=state.asGuest) {
    const privateView = state.own && !guest;
    decorate(p.card,guest);
    byId("profileDisplayName").textContent=p.displayName || p.username;
    byId("profileHandle").textContent="@"+p.username;
    byId("profileInitial").textContent=Array.from(p.displayName || p.username || "?")[0].toUpperCase();
    const birthday = state.own
        ? (privateView || p.showBirthday) && p.birthDate?.slice(5)
        : p.birthday;
    const country = countryName(!state.own || privateView || p.showCountry ? p.country : null);
    byId("profileBirthdayRow").hidden = !birthday;
    byId("profileCountryRow").hidden = !country;
    byId("profileCountryValue").textContent = country;
    const format = { day: "numeric", month: "long", timeZone: "UTC" };
    if (privateView) format.year = "numeric";
    byId("profileBirthdayValue").textContent = birthday
        ? new Date((privateView ? p.birthDate : "2000-" + birthday) + "T00:00:00Z")
            .toLocaleDateString("ru-RU", format) : "";
    byId("profileDescription").textContent = p.bio || "Описание пока не добавлено";
    role(p.role);
    byId("profileSince").textContent = p.createdAt
        ? new Date(p.createdAt).toLocaleDateString("ru-RU", {
            day: "numeric", month: "long", year: "numeric"
        }) : "Не указано";
}

function render(state) {
    const profile = state.profile;
    toggleMenu(false);
    more.hidden = Boolean(state.asGuest);
    byId("profileViewAs").hidden = !canEdit(state);
    byId("profileTitle").textContent = state.asGuest ? "Вид для собеседников"
        : state.own ? "Мой профиль" : "Профиль";
    profileFacts(state);
    byId("portraitInfo").hidden=false;
    byId("avatarTap").disabled=!profile.avatarUrl;
    clearInterval(state.expiration);
    if(profile.card.expires) state.expiration=setInterval(()=>{
        if(!state.editor && Date.parse(profile.card.expires)<=Date.now()){
            byId("portraitStatus").hidden=true;
            clearInterval(state.expiration);
        }
    },1000);
    if (!state.own && profile.extended) shared(profile,async id=>{
        await openGroup(id,()=>view===state);
        if(view===state) closeProfile();
    },()=>view===state);
    showPhoto("profilePhoto", profile.avatarUrl);
    byId("profilePhoto").onerror = event => { event.target.hidden = true; };
    showBanner(state.banner);
    byId("profileError").textContent = state.bannerFailed ? "Не удалось загрузить обложку." : "";
    const action = document.createElement("button");
    action.type = "button";
    if (state.asGuest) {
        action.textContent = "Вернуться к себе";
        action.onclick = () => goBack();
    } else if (canEdit(state)) {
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
    action.dataset.icon=state.asGuest?"back":state.own?"edit":"send";
    byId("profileAction").replaceChildren(action);
    icons(byId("profileAction"));
    byId("profileContent").hidden = false;
    panel.scrollTop = 0;
}

function edit(state) {
    if (!canEdit(state) || state.editor) return;
    toggleMenu(false);
    more.hidden = true;
    if (history.state?.upwaveProfile) history.pushState({ upwaveEditor: true }, "");
    panel.classList.add("editing");
    byId("profileTitle").textContent = "Настройки профиля";
    byId("avatarTap").disabled=false;
    byId("coverTap").disabled=!state.profile.supportsBanner;
    byId("profileAction").replaceChildren();
    state.editor = mountEditor({
        profile: state.profile,
        preview:(draft,guest)=>profileFacts(state,draft,guest),
        showBanner, updatePlayback,
        showAvatar: url => showPhoto("profilePhoto", url),
        stillOwner: () => canEdit(state),
        onSaved({ banner, ...saved }) {
            if ("bannerPath" in saved) {
                state.banner = banner || null;
                state.bannerFailed = false;
            }
            Object.assign(state.profile, saved);
            Object.assign(owner, saved);
            document.dispatchEvent(new CustomEvent("upwave:profile-saved", { detail: owner }));
            leaveEditor(state);
            feedback("Профиль сохранён");
        }
    });
    panel.scrollTop = 0;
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
        const media = await downloadBanner(state.profile.bannerPath);
        if (view !== state || state.banner !== undefined) return;
        state.banner = media;
        if (!state.editor?.changedBanner) showBanner(media);
    } catch {
        if (view !== state || state.banner !== undefined) return;
        state.bannerFailed = true;
        byId("profileError").textContent = "Не удалось загрузить обложку.";
    }
}

export async function openUserProfile(userId) {
    if (!userId || !owner) return;
    dispose();
    const state = { own: owner.id === userId };
    view = state;
    byId("profileTitle").textContent = "Профиль";
    const notice = byId("profileNotice");
    byId("profileContent").hidden=false;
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
            // Не блокируем кнопки профиля долгим скачиванием файла.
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
    } catch {
        if (view === state) notice.textContent = "Не удалось загрузить профиль. Проверьте соединение.";
    }
}
