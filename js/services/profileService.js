import { supabase } from "./supabase.js";

const buckets = { avatar: "avatars", banner: "upwave-banners" };
const formats = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function loadProfile(id, own) {
    const fields = "id, username, display_name, bio, avatar_url, role, created_at"
        + (own ? ", avatar_path" : "");
    const query = columns => supabase.from("profiles").select(columns).eq("id", id).single();
    let result = await query(fields + ", banner_path");
    // Старые установки продолжают показывать профиль до применения миграции.
    const supportsBanner = !["42703", "PGRST204", "42501"].includes(result.error?.code);
    if (!supportsBanner) result = await query(fields);
    if (result.error) throw result.error;
    const row = result.data;
    return {
        id: row.id, username: row.username, displayName: row.display_name,
        bio: row.bio || "", role: row.role, createdAt: row.created_at,
        avatarUrl: row.avatar_url, avatarPath: row.avatar_path,
        bannerPath: row.banner_path, supportsBanner
    };
}

// Путь меняется при каждой замене фото. В памяти держим до шести файлов,
// включая текущие запросы, чтобы повторное открытие не дублировало загрузку.
const banners = new Map();

export function clearBannerCache() {
    for (const path of banners.keys()) forgetBanner(path);
}

function forgetBanner(path) {
    banners.get(path)?.then(url => URL.revokeObjectURL(url), () => {});
    banners.delete(path);
}

function rememberBanner(path, request) {
    banners.delete(path);
    banners.set(path, request);
    if (banners.size > 6) forgetBanner(banners.keys().next().value);
    return request;
}

export function downloadBanner(path) {
    const cached = banners.get(path);
    if (cached) return rememberBanner(path, cached);
    const request = supabase.storage.from(buckets.banner).download(path)
        .then(async ({ data, error }) => {
            if (error) throw error;
            const url = URL.createObjectURL(data);
            const image = new Image();
            image.src = url;
            try {
                await image.decode();
                return url;
            } catch (failure) {
                URL.revokeObjectURL(url);
                throw failure;
            }
        }).catch(error => {
            if (banners.get(path) === request) banners.delete(path);
            throw error;
        });
    return rememberBanner(path, request);
}

export function warmBanner(profile) {
    if (profile?.bannerPath?.startsWith(profile.id + "/")) {
        // При ошибке повторим запрос, когда пользователь откроет профиль.
        downloadBanner(profile.bannerPath).catch(() => {});
    }
}

export function validateImage(kind, file) {
    if (!Object.hasOwn(formats, file.type)) return "Выберите JPG, PNG или WebP.";
    const limit = kind === "avatar" ? 2 : 5;
    if (file.size > limit * 1024 * 1024) return "Размер файла не должен превышать " + limit + " МБ.";
    return "";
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
        for (const [kind, file] of Object.entries(images)) {
            const bucket = supabase.storage.from(buckets[kind]);
            const previous = profile[kind + "Path"];
            let path = null;
            if (file) {
                const invalid = validateImage(kind, file);
                if (invalid) throw new Error(invalid);
                const suffix = crypto.getRandomValues(new Uint32Array(3)).join("-");
                path = profile.id + "/" + kind + "-" + suffix + "." + formats[file.type];
                const { error } = await bucket.upload(path, file, {
                    contentType: file.type, upsert: false
                });
                if (error) throw new Error("Не удалось загрузить фотографию. Проверьте формат и доступ к хранилищу.");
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
        const result = await supabase.from("profiles").update(changes).eq("id", profile.id)
            .select("id, username, display_name, bio").single();
        if (result.error) {
            // При потере ответа неизвестно, зафиксирована ли запись.
            if (result.status >= 400 && result.status < 500) await removeFiles(uploaded);
            if (result.error.code === "23505") throw new Error("Этот юзернейм уже занят.");
            throw new Error("Не удалось сохранить профиль. Проверьте соединение и права доступа.");
        }
        const saved = result.data;
        if ("banner" in images && stillOwner()) {
            forgetBanner(profile.bannerPath);
            if (images.banner) {
                rememberBanner(media.bannerPath, Promise.resolve(URL.createObjectURL(images.banner)));
            }
        }
        void removeFiles(obsolete);
        return { ...media, displayName: saved.display_name, username: saved.username, bio: saved.bio };
    } catch (error) {
        if (!submitted) await removeFiles(uploaded);
        throw error;
    }
}
