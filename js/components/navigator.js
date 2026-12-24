import { supabase } from "../services/supabase.js";
import { createMap } from "./navigatorMap.js";

const kinds = {base:"Базы",build:"Постройки",farm:"Фермы",portal:"Порталы",city:"Города",other:"Другое"};
const worlds = {overworld:"Обычный мир",nether:"Нижний мир",end:"Энд"};
const paths = {
    back:"M20 12H4m7-7-7 7 7 7", close:"M6 6l12 12M6 18 18 6",
    plus:"M5 12h14M12 5v14", minus:"M5 12h14",
    fit:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
    sort:"M7 4v16m-4-4 4 4 4-4m2-10h8m-8 5h6m-6 5h4",
    save:"M6 5q0-2 2-2h8q2 0 2 2v16l-6-4-6 4Z",
    copy:"M9 9h11v12H9zM15 5V3H4v12h2",
    share:"m3 11 18-8-7 18-3-7-8-3zm8 3L21 3",
    base:"M2 11 12 3l10 8m-17-2v12h5v-7h4v7h5V9",
    build:"M2 8 12 3l10 5H2zm3 3v7m5-7v7m4-7v7m5-7v7M3 21h18",
    farm:"M12 21v-9M12 16Q2 16 3 6q9 0 9 10Zm0-4Q12 3 21 3q0 9-9 9Z",
    portal:"M4 21V10a8 8 0 0 1 16 0v11H4Zm4 0V10a4 4 0 0 1 8 0v11",
    city:"M3 21h18M4 21V9h6v12m0-16 9-2v18M14 8h1m-1 4h1m-1 4h1",
    other:"M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    expand:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const tool = (cls,key,name) => `<button type="button" class="at-${cls}" title="${name}" aria-label="${name}">${icon(key)}</button>`;
const options = entries => Object.entries(entries).map(([v,t])=>`<option value="${v}">${t}</option>`).join("");
const coords = p => [p.x,p.y,p.z].join(" ");
const escape = value => String(value ?? "").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

export function initNavigator({user, chats, share}) {
    const root = document.createElement("dialog");
    root.className = "atlas";
    root.setAttribute("aria-label","Навигатор");
    root.innerHTML = `
        <header class="at-top">
            <div>${tool("back","back","Вернуться к чатам")}<h1>Навигатор</h1></div>
            <nav aria-label="Измерение">${Object.entries(worlds).map(([id,title])=>`<button data-world="${id}">${title}</button>`).join("")}</nav>
            <button class="at-add at-primary">${icon("plus")}Добавить<span> место</span></button>
        </header>
        <section class="at-map" tabindex="0" aria-label="Карта X и Z. Перемещение стрелками">
            <svg class="at-grid" aria-hidden="true"></svg>
            <div class="at-marks"></div>
            <div class="at-north" aria-hidden="true">С<svg viewBox="0 0 32 40"><path d="M16 2 4 35l12-9 12 9Z"/><path d="M16 2 4 35l12-9Z" fill="currentColor"/></svg></div>
            <div class="at-tools">${tool("plus","plus","Приблизить")}${tool("minus","minus","Отдалить")}${tool("fit","fit","Показать все места")}</div>
            <div class="at-scale"></div><output aria-live="off"></output>
            ${tool("expand","expand","Развернуть карту")}
        </section>
        <aside class="at-panel">
            <div class="at-browse">
                <div class="at-filters">
                    <label class="at-search">${icon("search")}<input type="search" placeholder="Место, владелец или координаты" aria-label="Поиск мест"></label>
                    <div class="at-row">
                        <select class="at-category" aria-label="Категория"><option value="">Все категории</option>${options(kinds)}</select>
                        <label class="at-sort">${icon("sort")}<select aria-label="Сортировка"><option value="recent">По обновлению</option><option value="name">По названию</option><option value="x">По X</option></select></label>
                        ${tool("favorites","save","Только избранное")}
                    </div>
                </div>
                <div class="at-count"></div>
                <div class="at-list"></div>
            </div>
            <div class="at-detail" hidden></div>
        </aside>
        <dialog class="at-sheet"></dialog>
        <div class="at-notice" role="status" hidden></div>`;
    document.body.append(root);
    const find = selector => root.querySelector(selector);
    const sheet = find(".at-sheet"), detail = find(".at-detail"), list = find(".at-list");
    const search = find(".at-search input"), category = find(".at-category"), sort = find(".at-sort select");
    const map = createMap(find(".at-map"), showPlace, icon);
    let world = "overworld", rows = [], selected = null, onlySaved = false;
    let revision = 0, session = 0, noticeTimer, account, loading = false, failed = false;
    const admin = () => ["owner","admin"].includes(user()?.role);
    function notify(text) {
        const bar = find(".at-notice");
        bar.textContent = text;
        bar.hidden = false;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(()=>bar.hidden = true,3000);
    }
    function expand(on) {
        root.classList.toggle("expanded",on);
        const name = on ? "Свернуть карту" : "Развернуть карту";
        const btn = find(".at-expand");
        btn.setAttribute("aria-label",name);
        btn.title = name;
        btn.innerHTML = icon(on ? "close" : "expand");
    }
    function back() {
        if (root.classList.contains("expanded")) expand(false);
        else if (selected) showPlace(null);
        else close();
    }
    function close() {
        session++;
        revision++;
        sheet.close();
        root.close();
        rows = [];
        expand(false);
        showPlace(null);
        list.replaceChildren();
        sheet.replaceChildren();
        map.show([]);
        find(".at-notice").hidden = true;
    }
    document.getElementById("navigatorButton").onclick = () => {
        if (!user() || root.open) return;
        if (account !== user().id) {
            account = user().id;
            world = "overworld";
            sort.value = "recent";
            clearFilters();
        }
        find(".at-add").hidden = !admin();
        root.showModal();
        load();
    };
    root.oncancel = e => {e.preventDefault();back();};
    find(".at-back").onclick = back;
    find(".at-expand").onclick = () => expand(!root.classList.contains("expanded"));
    find(".at-add").onclick = () => edit();
    function clearFilters() {
        search.value = category.value = "";
        onlySaved = false;
    }
    for (const btn of root.querySelectorAll("[data-world]")) btn.onclick = () => {
        if (world === btn.dataset.world) return;
        world = btn.dataset.world;
        showPlace(null);
        load();
    };
    async function load(targetId) {
        const request = ++revision;
        for (const btn of root.querySelectorAll("[data-world]")) btn.setAttribute("aria-pressed",btn.dataset.world === world);
        loading = true;
        failed = false;
        rows = [];
        render();
        const {data,error} = await supabase.rpc("upwave_navigator_list",{p_dimension:world});
        if (request !== revision) return;
        loading = false;
        failed = Boolean(error) || !Array.isArray(data) ||
            data.some(p => !p?.id || !Number.isFinite(p.x) || !Number.isFinite(p.z));
        rows = failed ? [] : data;
        render();
        if (targetId) showPlace(rows.find(p=>p.id === targetId));
    }
    search.oninput = category.onchange = () => render();
    sort.onchange = () => render(false);
    find(".at-favorites").onclick = () => { onlySaved = !onlySaved; render(); };
    function render(reset = true) {
        find(".at-favorites").setAttribute("aria-pressed",onlySaved);
        const words = search.value.trim().toLowerCase().split(/[\s,/]+/);
        const items = rows.filter(p => {
            if (onlySaved && !p.favorite || category.value && category.value !== p.category) return false;
            const text = [p.title,p.owner_name,p.description,coords(p)].join(" ").toLowerCase();
            return words.every(word=>text.includes(word));
        });
        if (sort.value === "name") items.sort((a,b)=>a.title.localeCompare(b.title,"ru"));
        if (sort.value === "x") items.sort((a,b)=>a.x-b.x);
        map.show(items,reset);
        find(".at-count").textContent = (onlySaved ? "Избранное" : "Места") + (items.length ? "  ·  " + items.length : "");
        list.replaceChildren();
        if (reset) list.scrollTop = 0;
        if (!items.length) {
            const title = loading ? "Загрузка…" : failed ? "Не удалось загрузить места" :
                rows.length ? "Совпадений нет" : "Здесь пока нет отметок";
            list.innerHTML = `<div class="at-empty">${icon("other")}<strong>${title}</strong></div>`;
            if (loading) return;
            const action = document.createElement("button");
            if (failed) {
                action.textContent = "Попробовать снова";
                action.onclick = ()=>load();
            } else if (rows.length) {
                action.textContent = "Сбросить фильтры";
                action.onclick = ()=>{clearFilters();render();};
            } else if (admin()) {
                action.textContent = "Добавить первое место";
                action.onclick = ()=>edit();
            } else return;
            list.firstChild.append(action);
            return;
        }
        for (const p of items) {
            const row = document.createElement("div");
            row.className = "at-place";
            row.dataset.kind = p.category;
            row.innerHTML = `<button class="at-open"><i>${icon(p.category)}</i>
                <span><strong>${escape(p.title)}</strong><small>${escape(p.owner_name)} · ${kinds[p.category]}</small>
                <code>X ${p.x}   Y ${p.y}   Z ${p.z}</code></span></button>
                ${tool("star","save",p.favorite ? "Убрать из избранного" : "В избранное")}`;
            row.firstChild.onclick = () => showPlace(p);
            bindFavorite(row.lastElementChild,p);
            list.append(row);
        }
    }
    function bindFavorite(btn,p) {
        btn.setAttribute("aria-pressed",p.favorite);
        btn.onclick = async () => {
            btn.disabled = true;
            const {error} = await supabase.rpc("upwave_navigator_favorite",{p_location:p.id,p_favorite:!p.favorite});
            btn.disabled = false;
            if (!rows.includes(p)) return;
            if (error) return notify("Не удалось обновить избранное");
            p.favorite = !p.favorite;
            render(false);
            if (selected) showPlace(selected);
        };
    }
    function showPlace(p) {
        selected = p;
        detail.hidden = !p;
        find(".at-browse").hidden = Boolean(p);
        detail.replaceChildren();
        map.focus(p);
        if (!p) return;
        expand(false);
        detail.innerHTML = `<div class="at-row">${tool("return","back","К списку")}<strong>${kinds[p.category]}</strong>
            ${tool("star","save",p.favorite ? "Убрать из избранного" : "В избранное")}</div>
            <h2>${escape(p.title)}</h2><small>Владелец · ${escape(p.owner_name)}</small>
            <button class="at-copy" title="Скопировать координаты" aria-label="Скопировать координаты ${coords(p)}">
                ${["x","y","z"].map(k=>`<code><small>${k.toUpperCase()}</small>${p[k]}</code>`).join("")}${icon("copy")}
            </button>
            <button class="at-primary at-share">${icon("share")}Поделиться в чате</button>
            <p>${escape(p.description)}</p>
            ${admin()?'<div class="at-row"><button class="at-edit">Изменить</button><button class="at-delete">Удалить</button></div>':""}`;
        if (/^https?:\/\//i.test(p.image_url)) {
            const img = new Image();
            img.referrerPolicy = "no-referrer";
            img.alt = p.title;
            img.onerror = ()=>img.remove();
            img.src = p.image_url;
            detail.querySelector("p").before(img);
        }
        detail.scrollTop = 0;
        find(".at-return").onclick = () => showPlace(null);
        bindFavorite(find(".at-detail .at-star"),p);
        find(".at-copy").onclick = async () => {
            try {
                await navigator.clipboard.writeText(coords(p));
                notify("Координаты скопированы");
            } catch { window.prompt("Скопируйте координаты",coords(p)); }
        };
        find(".at-share").onclick = () => chooseChat(p);
        if (admin()) {
            find(".at-edit").onclick = () => edit(p);
            find(".at-delete").onclick = async e => {
                if (!confirm("Удалить место «"+p.title+"»?")) return;
                const btn = e.currentTarget;
                btn.disabled = true;
                const {error} = await supabase.rpc("upwave_navigator_manage",{p_action:"delete",p_id:p.id});
                btn.disabled = false;
                if (!rows.includes(p)) return;
                if (error) return notify("Не удалось удалить место");
                showPlace(null);
                await load();
            };
        }
    }
    function openSheet(title,content) {
        sheet.innerHTML = `<header class="at-row"><h2>${title}</h2>${tool("cancel","close","Закрыть")}</header>
            ${content}<p role="alert"></p>`;
        sheet.setAttribute("aria-label",title);
        find(".at-cancel").onclick = ()=>sheet.close();
        sheet.showModal();
        sheet.scrollTop = 0;
    }
    function chooseChat(p) {
        openSheet("Поделиться местом",`<p>${escape(p.title)} · ${worlds[p.dimension]}</p>
            <input type="search" placeholder="Найти чат" aria-label="Найти чат"><div class="at-recipients"></div>`);
        const input = sheet.querySelector("input");
        const recipients = find(".at-recipients");
        const version = session;
        input.oninput = () => {
            recipients.replaceChildren();
            for (const c of chats()) {
                if (c.canSend === false || c.removed || !c.name.toLowerCase().includes(input.value.trim().toLowerCase())) continue;
                const btn = document.createElement("button");
                btn.innerHTML = `<span>${escape(c.name)}</span>${icon("share")}`;
                btn.onclick = async () => {
                    input.disabled = true;
                    for (const b of recipients.children) b.disabled = true;
                    try {
                        await share(c,[p.title, worlds[p.dimension], "X "+p.x+"   Y "+p.y+"   Z "+p.z,p.description].filter(Boolean).join("\n"));
                        if (session !== version) return;
                        if (recipients.isConnected) sheet.close();
                        notify("Отправлено в «"+c.name+"»");
                    } catch {
                        if (!recipients.isConnected) return;
                        input.disabled = false;
                        for (const b of recipients.children) b.disabled = false;
                        sheet.querySelector("[role=alert]").textContent = "Не удалось отправить место в этот чат.";
                    }
                };
                recipients.append(btn);
            }
            if (!recipients.childElementCount) recipients.textContent = "Нет доступных чатов";
        };
        input.oninput();
    }
    function edit(place) {
        if (!admin()) return;
        openSheet(place ? "Изменить место" : "Новое место",`<form>
            <label>Название<input name="title" required minlength="2" maxlength="120" pattern=".*\\S.*" autofocus></label>
            <div class="at-pair">
                <label>Измерение<select name="dimension">${options(worlds)}</select></label>
                <label>Категория<select name="category">${options(kinds)}</select></label>
            </div>
            <div class="at-triple">${["x","y","z"].map(k=>{
                const max = k === "y" ? 2048 : 30000000;
                return `<label>${k.toUpperCase()}<input name="${k}" type="number" required min="-${max}" max="${max}"></label>`;
            }).join("")}</div>
            <label>Описание<textarea name="description" rows="3" maxlength="1200"></textarea></label>
            <label>Ссылка на изображение<input name="image_url" type="url" pattern="https?://.+" placeholder="https://" maxlength="300000"></label>
            <button class="at-primary">Сохранить место</button>
        </form>`);
        const form = sheet.querySelector("form");
        form.elements.dimension.value = world;
        if (category.value) form.elements.category.value = category.value;
        if (place) for (const field of form.elements) {
            if (field.name) field.value = place[field.name] ?? "";
        }
        sheet.oncancel = e => { if (form.querySelector("button").disabled) e.preventDefault(); };
        form.onsubmit = async e => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(form));
            values.title = values.title.trim();
            const alert = sheet.querySelector("[role=alert]");
            if (values.title.length < 2) {
                alert.textContent = "Укажите название от двух символов.";
                return;
            }
            const submit = form.querySelector("button");
            submit.disabled = find(".at-cancel").disabled = true;
            const {data,error} = await supabase.rpc("upwave_navigator_manage",{
                p_action: place ? "update" : "create", p_id: place?.id || null, p_values:values
            });
            if (!form.isConnected) return;
            submit.disabled = find(".at-cancel").disabled = false;
            if (error || !data?.id) {
                alert.textContent = "Не удалось сохранить место. Проверьте данные и права доступа.";
                return;
            }
            sheet.close();
            world = values.dimension;
            clearFilters();
            showPlace(null);
            await load(data.id);
        };
    }
    return {close};
}
