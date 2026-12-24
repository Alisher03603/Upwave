import { zoomablePhoto } from "./photoZoom.js";
import { acceptedFiles, checkFile } from "../services/chatActions.js";
import { button, byId, el } from "./chatDetails.js";

import { enablePush, pushLabel } from "../services/notifications.js";
import { inboxAction } from "../services/inbox.js";
import { groupAction } from "../services/groups.js";
import { openMediaEditor } from "./mediaEditor.js";

const icons = {
    bell:"M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 2 4 0",
    copy: "M9 9h11v12H9z M15 6V3H4v12h2",
    forward: "M4 19c0-7 3-11 10-11V4l7 7-7 7v-4c-4 0-7 1-10 5Z",
    pin: "m14 3 7 7-3 1-5 5-1 4-8-8 4-1 5-5z M8 16l-5 5",
    trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    block: "M5 5l14 14 M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0",
    group: "M3 20a6 6 0 0 1 12 0M9 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8M16 4a4 4 0 0 1 0 7m1 3q4 2 4 6",
    photo: "M3 4h18v16H3z M3 15l5-5 6 6 3-3 4 4 M16 8h.1",
    file: "M6 3h8l4 4v14H6zM14 3v5h5",
    camera: "M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
    poll: "M5 20V10m7 10V4m7 16v-7"
};

function option(icon, text, handler, danger = false) {
    const row = button(text, handler, "chat-action" + (danger ? " danger" : ""));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(svg.namespaceURI, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", icons[icon]);
    svg.append(path);
    row.prepend(svg);
    return row;
}

function field(label, maxLength) {
    const node = el("input");
    node.placeholder = label;
    node.setAttribute("aria-label", label);
    node.maxLength = maxLength;
    return node;
}

export function initChatMenus({ current, chats, jump, run, notify, showGroup }) {
    const dialog = byId("chatDialog");
    const body = byId("chatDialogBody");
    const error = byId("chatActionError");
    const closeButton = byId("closeChatDialog");
    let editor;
    const recentMedia = [];
    const mobile = matchMedia("(max-width: 700px), (pointer: coarse) and (max-height: 540px)");
    const urls = new Set();
    let camera;
    function rememberMedia(file) {
        const index = recentMedia.findIndex(item =>
            item.name === file.name && item.size === file.size && item.lastModified === file.lastModified);
        if (index >= 0) recentMedia.splice(index, 1);
        recentMedia.unshift(file);
        recentMedia.splice(9);
    }

    function release() {
        body.querySelector(".media-picker")?.dispose?.();
        camera?.close();
        for (const url of urls) URL.revokeObjectURL(url);
        urls.clear();
        editor?.close();
        editor = null;
        body.replaceChildren();
        dialog.classList.remove("attachment-picker");
        dialog.style.removeProperty("left");
        dialog.style.removeProperty("top");
    }

    function placeAttachmentPicker() {
        if (!dialog.classList.contains("attachment-picker")) return;
        if (mobile.matches) {
            dialog.style.removeProperty("left");
            dialog.style.removeProperty("top");
            return;
        }
        const anchor = byId("chatAttach").getBoundingClientRect();
        const box = dialog.getBoundingClientRect();
        const gap = 10;
        let left = anchor.left;
        let top = anchor.top - box.height - gap;
        if (top < 10) top = anchor.bottom + gap;
        left = Math.max(10, Math.min(left, innerWidth - box.width - 10));
        top = Math.max(10, Math.min(top, innerHeight - box.height - 10));
        dialog.style.left = String(Math.round(left)) + "px";
        dialog.style.top = String(Math.round(top)) + "px";
    }

    function close() {
        dialog.close();
        release();
    }

    function busy(value) {
        dialog.toggleAttribute("aria-busy", value);
        body.inert = value;
        closeButton.disabled = value;
        error.textContent = value ? "Сохраняем…" : "";
    }

    window.addEventListener("resize", placeAttachmentPicker, { passive: true });

    function show(title, ...children) {
        release();
        byId("chatDialogTitle").textContent = title;
        busy(false);
        body.append(...children);
        if (body.querySelector(".media-picker")) dialog.classList.add("attachment-picker");
        if (!dialog.open) dialog.showModal();
        placeAttachmentPicker();
        body.scrollTop = 0;
    }

    closeButton.onclick = close;
    dialog.addEventListener("cancel", event => {
        if (body.inert) event.preventDefault();
    });
    dialog.addEventListener("close", () => {
        if (!dialog.open) release();
    });
    dialog.onclick = event => {
        if (body.inert || event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) close();
    };

    function confirm(title, text, label, action, danger = false) {
        show(title, el("p", "", text),
            button(label, action, danger ? "chat-primary destructive" : "chat-primary"),
            button("Отмена", close, "chat-secondary"));
    }

    function block() {
        const chat = current();
        if (chat.blocked) return run("unblock");
        confirm("Заблокировать?", "Вы и " + chat.name +
            " не сможете писать друг другу в личных чатах. Общие группы останутся доступны.",
            "Заблокировать", () => run("block"), true);
    }

    function pins() {
        const chat = current();
        show("Закреплённые сообщения", ...chat.pins.map(pin =>
            button(pin.text, () => {
                close();
                jump(chat, pin.id);
            }, "chat-action")));
    }

    byId("chatMore").onclick = () => {
        if (byId("messageInput").disabled) return;
        const chat = current();
        if (!chat) return;
        show("Действия чата");
        if (!chat.saved) {
            const muted=Date.parse(chat.quietUntil)>Date.now() || chat.alerts==="silent";
            const toggle=async()=>{
                busy(true);
                try {
                    if(muted && chat.type==="group" && chat.alerts==="silent"){
                        await groupAction(chat.id,"notify",{alerts:"all"});
                        chat.alerts="all";
                    }
                    await inboxAction(chat,"quiet",muted?0:"forever");
                    chat.quietUntil=muted?null:"9999-12-31";
                    document.dispatchEvent(new Event("upwave:alerts"));
                    close();
                    notify(muted?"Уведомления включены":"Уведомления отключены");
                } catch {busy(false);error.textContent="Не удалось изменить уведомления.";}
            };
            body.append(option("bell",muted?"Включить уведомления":"Отключить уведомления",toggle));
            if(!("Notification" in window) || Notification.permission!=="granted" || !document.documentElement.hasAttribute("data-push-ready")){
                body.append(option("bell",pushLabel(),async()=>{
                    busy(true);
                    try{await enablePush();close();notify("Устройство подключено");}
                    catch(e){busy(false);error.textContent=e.message;}
                }));
            }
        }
        if (chat.pins?.length) body.append(option("pin", "Закреплённые сообщения", pins));
        if (!chat.saved && chat.type !== "group") {
            body.append(option("block", chat.blocked ? "Разблокировать" : "Заблокировать", block));
        }
        body.append(option("trash", "Очистить чат", () => confirm("Очистить чат?",
            "Вся история исчезнет только у вас на всех устройствах. Вернуть её не получится.",
            "Очистить у меня", () => run("clear"), true), true));
    };

    function forward(id, details) {
        const targets = chats().filter(chat => chat !== current() && (!chat.removed || chat.lastMessageId)).sort((a,b)=>Number(!!b.saved)-Number(!!a.saved));
        const filter = field("Найти чат", 100);
        const list = el("div", "chat-targets");
        function update() {
            const term = filter.value.trim().toLocaleLowerCase("ru-RU");
            const matches = targets.filter(chat => chat.name.toLocaleLowerCase("ru-RU").includes(term));
            list.replaceChildren(...matches.map(chat => button(chat.name,
                () => run("forward", { id, to: chat.id }, "Переслано в «" + chat.name + "»"), "chat-action")));
            if (!matches.length) list.append(el("p", "", term ? "Чат не найден" : "Пока нет других чатов"));
        }
        filter.oninput = update;
        update();
        show("Переслать в чат", filter, list);
        if (details.kind === "poll") filter.before(el("p", "", "В новом чате голосование начнётся заново."));
        filter.focus();
    }

    function message(item, details = {}) {
        const chat = current();
        const id = String(item.id);
        const allowed = chat.canSend !== false;
        show("Сообщение", el("p", "chat-quote", item.text));
        if (allowed) {
            const reactions = el("div", "chat-reactions");
            for (const reaction of ["👍", "❤️", "😂", "🔥", "😮", "😢"]) {
                const choice = button(reaction, () => run("react", { id, reaction }));
                choice.setAttribute("aria-pressed", String(details.mine === reaction));
                reactions.append(choice);
            }
            body.append(reactions);
        }
        body.append(option("copy", "Копировать", async () => {
            const text = [item.text, ...(details.options || [])].join("\n");
            try {
                await navigator.clipboard.writeText(text);
                close();
                notify("Скопировано");
            } catch {
                const area = el("textarea", "", text);
                area.readOnly = true;
                show("Скопируйте выделенный текст", area);
                area.select();
            }
        }));
        if (chat.forwarding !== false) body.append(option("forward", "Переслать", () => forward(id, details)));
        if (allowed && (!chat.rights || chat.rights.includes("pin"))) body.append(option("pin", details.pinned ? "Открепить" : "Закрепить",
            () => run(details.pinned ? "unpin" : "pin", { id })));
        body.append(option("trash", "Удалить", () => {
            show("Удалить сообщение?", el("p", "chat-quote", item.text),
                button("Удалить у меня", () => run("hide", { id }), "chat-secondary"));
            if (!item.own && chat.rights?.includes("moderate")) body.append(button("Удалить для всех как модератор",
                () => run("remove_message", {id}), "chat-primary destructive"));
            if (item.own) body.append(button("Удалить у всех", () => run("delete", { id }), "chat-primary destructive"));
            body.append(button("Отмена", close, "chat-secondary"));
        }, true));
    }

    function createPoll() {
        const question = field("Задайте вопрос", 200);
        const choices = el("div", "chat-choices");
        const add = button("+ Добавить вариант", append, "chat-secondary");
        const submit = button("Опубликовать опрос", () => {
            const text = question.value.trim();
            const options = [...choices.querySelectorAll("input")].map(input => input.value.trim());
            if (!text || options.some(value => !value)) {
                error.textContent = "Заполните вопрос и все варианты ответа.";
                return;
            }
            if (new Set(options.map(value => value.toLowerCase())).size !== options.length) {
                error.textContent = "Варианты ответа должны отличаться.";
                return;
            }
            run("poll", { text, options });
        }, "chat-primary");
        function update() {
            add.hidden = choices.children.length >= 6;
            [...choices.children].forEach((row, index) => {
                const label = "Вариант " + (index + 1);
                row.firstChild.placeholder = label;
                row.firstChild.setAttribute("aria-label", label);
                row.lastChild.hidden = choices.children.length <= 2;
                row.lastChild.setAttribute("aria-label", "Удалить вариант " + (index + 1));
            });
        }
        function append() {
            const row = el("div");
            row.append(field("Ответ", 80), button("×", () => {
                row.remove();
                update();
            }));
            choices.append(row);
            update();
            row.firstChild.focus();
        }
        append();
        append();
        show("Новый опрос", question, el("p", "", "От 2 до 6 вариантов · Один голос на человека"),
            choices, add, submit);
        question.focus();
    }

    function preview(file) {
        if (!file) return;
        error.textContent = checkFile(file);
        if (error.textContent) return;
        if (file.type.startsWith("image/") || file.type.startsWith("video/")) {
            rememberMedia(file);
        }
        if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
            if (!/\.(txt|pdf|zip)$/i.test(file.name) || file.name.length>180) {
                error.textContent="Проверьте имя и расширение документа.";
                return;
            }
            show("Отправить файл", el("p","chat-quote",file.name),
                el("p","",Math.ceil(file.size / 1024)+" КБ"),
                button("Отправить",()=>run("media",{file,text:""}),"chat-primary"));
            return;
        }
        const target=current();
        editor=openMediaEditor(file,{
            async done(output,text){
                if(current()!==target || !editor?.open || !dialog.open)throw Error("Чат закрыт");
                if(!await run("media",{file:output,text}))throw Error("Не удалось отправить. Проверьте связь и повторите.");
            }
        });
    }

    function takePhoto(onPhoto, fallback) {
        const panel = el("dialog", "up-camera");
        camera = panel;
        panel.setAttribute("aria-label", "Камера");
        const video = el("video");
        video.muted = video.playsInline = true;
        const status = el("span", "", "Открываем камеру…");
        const exit = button("Закрыть", () => panel.close());
        const shot = button("", capture, "shutter");
        shot.setAttribute("aria-label", "Сделать снимок");
        shot.disabled = true;
        const controls = el("div");
        controls.append(exit, shot);
        panel.append(video, status, controls);
        document.body.append(panel);
        panel.showModal();
        function stop() {
            video.srcObject?.getTracks().forEach(track => track.stop());
            video.srcObject = null;
        }
        function hide() { if (document.hidden) panel.close(); }
        document.addEventListener("visibilitychange", hide);
        panel.onclose = () => {
            stop();
            document.removeEventListener("visibilitychange", hide);
            panel.remove();
            if (camera === panel) camera = null;
        };
        async function start() {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: {facingMode:{ideal:"environment"}, width:{ideal:1920}}, audio:false
                });
                if (!panel.open) return stream.getTracks().forEach(track=>track.stop());
                video.srcObject = stream;
                await video.play();
                status.hidden = true;
                shot.disabled = false;
            } catch {
                stop();
                status.textContent = "Нет доступа к камере. Проверьте разрешение или откройте камеру устройства.";
                shot.classList.remove("shutter");
                shot.removeAttribute("aria-label");
                shot.textContent = "Камера устройства";
                shot.disabled = false;
                shot.onclick = () => { panel.close(); fallback(); };
            }
        }
        function capture() {
            if (!video.videoWidth || !video.videoHeight) return;
            shot.disabled = true;
            const canvas = el("canvas");
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext("2d").drawImage(video,0,0);
            canvas.toBlob(blob => {
                if (!panel.open) return;
                if (!blob) {
                    status.hidden = false;
                    status.textContent = "Не удалось сохранить снимок";
                    shot.disabled = false;
                    return;
                }
                stop();
                panel.close();
                onPhoto(new File([blob], "Upwave-"+Date.now()+".jpg", {type:"image/jpeg"}));
            }, "image/jpeg", .94);
        }
        start();
    }

    byId("chatAttach").onclick = () => {
        const chat = current();
        if (!chat || chat.canSend === false || byId("messageInput").disabled) return;
        const allowed = key => !chat.rights || chat.rights.includes(key);
        if (!allowed("media") && !allowed("poll")) return;
        const wrap = el("div", "media-picker");
        const grid = el("div", "attach-grid");
        function renderGrid() {
            for (const url of urls) URL.revokeObjectURL(url);
            urls.clear();
            const cameraTile = option("camera", "Камера", () => {
                if (navigator.mediaDevices?.getUserMedia) takePhoto(selected, () => pick("camera"));
                else pick("camera");
            });
            cameraTile.classList.add("attach-camera");
            grid.replaceChildren(cameraTile);
            for (const file of recentMedia) {
                const item = button("", () => selected(file), "attach-thumb");
                item.setAttribute("aria-label", file.name);
                const video = file.type.startsWith("video/");
                const media = el(video ? "video" : "img");
                const url = URL.createObjectURL(file);
                urls.add(url);
                if (video) {
                    media.muted = media.playsInline = true;
                    media.preload = "metadata";
                    item.append(el("span", "", "Видео"));
                } else media.alt = "";
                media.src = url + (video ? "#t=0.01" : "");
                item.append(media);
                grid.append(item);
            }
            if (!recentMedia.length) {
                const gallery = option("photo", "Выбрать из галереи", () => pick("media"));
                gallery.classList.add("attach-empty");
                grid.append(gallery);
            }
        }
        function selected(file) {
            if (!file || !wrap.isConnected || current() !== chat || !allowed("media")) return;
            preview(file);
            if (wrap.isConnected && mobile.matches) renderGrid();
            placeAttachmentPicker();
        }
        function pick(kind) {
            const input = el("input");
            input.type = "file";
            input.accept = acceptedFiles.split(",").filter(t => /^(image|video)\//.test(t) === (kind !== "file")).join(",");
            if (kind === "camera") {
                input.accept = "image/*";
                input.setAttribute("capture","environment");
            }
            input.onchange = () => selected(input.files[0]);
            input.click();
        }
        if (allowed("media")) {
            const actions = el("div","attach-actions");
            const gallery = option("photo","Фото или видео",()=>pick("media"));
            const files = option("file","Файл",()=>pick("file"));
            actions.append(gallery,files);
            wrap.append(actions,grid);
            const layout = () => {
                if (mobile.matches) {
                    gallery.lastChild.textContent = "Галерея";
                    renderGrid();
                } else {
                    gallery.lastChild.textContent = "Фото или видео";
                    for (const url of urls) URL.revokeObjectURL(url);
                    urls.clear();
                    grid.replaceChildren();
                }
            };
            layout();
            mobile.addEventListener("change",layout);
            wrap.dispose = () => mobile.removeEventListener("change",layout);
        }
        if (allowed("poll")) wrap.append(option("poll","Опрос",createPoll));
        show("Вложения",wrap);
    };

    function view(url) {
        const image = el("img", "chat-preview full");
        image.alt = "Фото из чата";
        image.src = url;
        show("Фото", zoomablePhoto(image));
    }
    return { close, message, block, busy, pins, view };
}
