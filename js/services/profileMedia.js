const images = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const videos = { "video/mp4": "mp4", "video/webm": "webm" };

export const extensions = { ...images, ...videos };
export const isVideoPath = path => /\.(mp4|webm)$/i.test(path || "");

export function checkMedia(kind, file, extended = true) {
    const video = kind === "banner" && extended && Object.hasOwn(videos, file.type);
    if (!video && !Object.hasOwn(images, file.type)) {
        throw new Error(kind === "banner" && extended
            ? "Выберите JPG, PNG, WebP, MP4 или WebM."
            : "Выберите JPG, PNG или WebP.");
    }
    const limit = kind === "avatar" ? 2 : extended ? 20 : 5;
    if (!file.size || file.size > limit * 1024 * 1024) {
        throw new Error("Выберите непустой файл до " + limit + " МБ.");
    }
    return video;
}

function checkVideo(url) {
    return new Promise((resolve, reject) => {
        const player = document.createElement("video");
        player.muted = true;
        player.playsInline = true;
        player.preload = "auto";
        const timeout = setTimeout(() => finish("Видео не удалось открыть."), 12000);
        function finish(message) {
            clearTimeout(timeout);
            player.onloadeddata = player.onerror = player.onseeked = null;
            player.removeAttribute("src");
            player.load();
            if (message) reject(new Error(message));
            else resolve();
        }
        function validate() {
            if (!player.videoWidth || !player.videoHeight) return finish("В файле нет видео.");
            const seconds = player.duration;
            if (!Number.isFinite(seconds) || seconds < 2 || seconds > 4) {
                return finish("Выберите видео длительностью от 2 до 4 секунд.");
            }
            finish();
        }
        player.onloadeddata = () => {
            if (player.duration === Infinity) {
                // Записи WebM иногда содержат длительность только в последнем кадре.
                player.onseeked = validate;
                player.currentTime = 1e9;
            } else {
                validate();
            }
        };
        player.onerror = () => finish("Браузер не смог воспроизвести файл. Попробуйте MP4 или WebM с другим кодеком.");
        player.src = url;
    });
}

// Validate both local previews and downloaded covers before using them.
export async function prepareMedia(kind, file, extended = true) {
    const video = checkMedia(kind, file, extended);
    const url = URL.createObjectURL(file);
    try {
        if (video) {
            await checkVideo(url);
        } else {
            const image = new Image();
            image.src = url;
            await image.decode();
        }
        return { file, url, video };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw video ? error : new Error("Не удалось открыть изображение.");
    }
}
