import { supabase } from "./supabase.js";
import { checkMedia, extensions, isVideoPath, prepareMedia } from "./profileMedia.js";

const buckets = { avatar: "avatars", banner: "upwave-banners" };

export async function sharedItems(id, section, cursor) {
    const {data,error} = await supabase.rpc("upwave_portrait", {
        p_user:id, p_section:section, p_before:cursor?.created_at ?? null, p_id:cursor?.id ?? null
    });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
}

export async function loadProfile(id, own) {
    const fields = "id, username, display_name, bio, avatar_url, role, created_at"
        + (own ? ", avatar_path" : "");
    const query = columns => supabase.from("profiles").select(columns).eq("id", id).single();
    const [primary, details, portrait] = await Promise.all([
        query(fields + ", banner_path"),
        supabase.rpc("upwave_profile_details", { p_user: id }),
        supabase.rpc("upwave_portrait", { p_user: id })
    ]);
    let result = primary;
    // Старые установки продолжают показывать профиль до применения миграции.
    const supportsBanner = !["42703", "PGRST204", "42501"].includes(result.error?.code);
    if (!supportsBanner) result = await query(fields);
    if (result.error) throw result.error;
    const row = result.data;
    const settings = details.data || {};
    const card = portrait.data || {};
    return {
        extended: Boolean(portrait.data && details.data && !portrait.error && !details.error),
        legacyFrame: settings.frameColor || "#ffffff",
        card: { accent:"#e6a17b", shape:"soft", motif:"swell", x:50, y:50, zoom:100,
            interests:"", shareStatus:true, shareInterests:true, shareGroups:true, shareMedia:true,
            ...card, status:card.status || "" },
        id: row.id, username: row.username, displayName: row.display_name,
        bio: row.bio || "", role: row.role, createdAt: row.created_at,
        avatarUrl: row.avatar_url, avatarPath: row.avatar_path,
        bannerPath: row.banner_path, supportsBanner,
        supportsSettings: !details.error && Boolean(details.data),
        birthDate: own ? settings.birthDate || "" : "",
        birthday: settings.birthday || "",
        country: settings.country || "",
        showCountry: Boolean(settings.showCountry),
        showBirthday: Boolean(settings.showBirthday)
    };
}

// Путь меняется при каждой замене. Держим до шести обложек, суммарно до 32 МБ.
const banners = new Map();

export function clearBannerCache() {
    for (const path of banners.keys()) forgetBanner(path);
}

function forgetBanner(path) {
    banners.get(path)?.request.then(media => URL.revokeObjectURL(media.url), () => {});
    banners.delete(path);
}

function rememberBanner(path, request) {
    const entry = { request, size: 0 };
    banners.set(path, entry);
    if (banners.size > 6) forgetBanner(banners.keys().next().value);
    request.then(media => {
        if (banners.get(path) !== entry) return;
        entry.size = media.file.size;
        let bytes = 0;
        for (const [key, item] of [...banners].reverse()) {
            bytes += item.size;
            if (bytes > 32 * 1024 * 1024) forgetBanner(key);
        }
    }, () => {
        if (banners.get(path) === entry) banners.delete(path);
    });
    return request;
}

export function downloadBanner(path) {
    const cached = banners.get(path);
    if (cached) {
        banners.delete(path);
        banners.set(path, cached);
        return cached.request;
    }
    const request = supabase.storage.from(buckets.banner).download(path)
        .then(({ data, error }) => {
            if (error) throw error;
            return prepareMedia("banner", data);
        });
    return rememberBanner(path, request);
}

export function warmBanner(profile) {
    if (navigator.connection?.saveData || isVideoPath(profile?.bannerPath)) return;
    if (profile?.bannerPath?.startsWith(profile.id + "/")) {
        // При ошибке повторим запрос, когда пользователь откроет профиль.
        downloadBanner(profile.bannerPath).catch(() => {});
    }
}

async function removeFiles(files) {
    await Promise.allSettled(files.map(({ kind, path }) =>
        supabase.storage.from(buckets[kind]).remove([path])
    ));
}

export async function saveProfile(profile, fields, images, stillOwner) {
    const { data, error } = await supabase.auth.getUser();
    if (error || data.user?.id !== profile.id || !stillOwner()) {
        throw new Error("Войдите в свой аккаунт повторно.");
    }
    const changes = { display_name: fields.displayName, bio: fields.bio };
    if (fields.username !== profile.username) changes.username = fields.username;
    const uploaded = [];
    const obsolete = [];
    const media = {};
    let submitted = false;
    try {
        for (const [kind, selection] of Object.entries(images)) {
            const file = selection?.file;
            const bucket = supabase.storage.from(buckets[kind]);
            const previous = profile[kind + "Path"];
            let path = null;
            if (file) {
                checkMedia(kind, file, profile.supportsSettings);
                const suffix = crypto.getRandomValues(new Uint32Array(3)).join("-");
                path = profile.id + "/" + kind + "-" + suffix + "." + extensions[file.type];
                const { error } = await bucket.upload(path, file, {
                    contentType: file.type, upsert: false
                });
                if (error) throw new Error("Не удалось загрузить файл. Проверьте соединение и ограничения хранилища.");
                uploaded.push({ kind, path });
            }
            if (previous?.startsWith(profile.id + "/")) obsolete.push({ kind, path: previous });
            changes[kind + "_path"] = path;
            media[kind + "Path"] = path;
            if (kind === "avatar") {
                media.avatarUrl = changes.avatar_url = path ? bucket.getPublicUrl(path).data.publicUrl : null;
            }
        }
        if (!stillOwner()) throw new Error("Профиль закрыт.");
        submitted = true;
        const result = profile.supportsSettings
            ? await supabase.rpc(profile.extended ? "upwave_portrait_save" : "upwave_save_profile", {
                ...(profile.extended ? { p_card:fields.card } : {}),
                p_user: profile.id, p_changes: changes,
                p_settings: profile.extended ? fields.settings : {...fields.settings, frameColor:profile.legacyFrame}
            })
            : await supabase.from("profiles").update(changes).eq("id", profile.id)
                .select("id, username, display_name, bio").single();
        if (result.error) {
            // При потере ответа неизвестно, зафиксирована ли запись.
            if (result.status >= 400 && result.status < 500) await removeFiles(uploaded);
            if (result.error.code === "23505") throw new Error("Этот юзернейм уже занят.");
            throw new Error("Не удалось сохранить профиль. Проверьте соединение и права доступа.");
        }
        const saved = result.data;
        if (profile.extended) media.card = { ...fields.card, expires:saved.expires };
        if ("banner" in images && stillOwner()) {
            forgetBanner(profile.bannerPath);
            if (images.banner) {
                media.banner = { ...images.banner, url: URL.createObjectURL(images.banner.file) };
                rememberBanner(media.bannerPath, Promise.resolve(media.banner));
            }
        }
        void removeFiles(obsolete);
        return { ...media, ...fields.settings, displayName: saved.display_name, username: saved.username, bio: saved.bio };
    } catch (error) {
        if (!submitted) await removeFiles(uploaded);
        throw error;
    }
}
