import { zoomablePhoto } from "../components/photoZoom.js";
import { sharedItems } from "../services/profileService.js";
import { signAttachment } from "../services/chatActions.js";

const el = id => document.getElementById(id);
const paths = {
    back:"M20 12H4m7-7-7 7 7 7", more:"M5 12h.1M12 12h.1M19 12h.1",
    copy:"M9 9h11v12H9zM5 15H3V3h11v2",eye:"M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    image:"M3 4h18v16H3zM3 16l6-6 6 6 3-3 3 3M16 8h.5",
    expand:"M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5",
    group:"M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20a7 6 0 0 1 14 0m0-16q6 4 0 8m2 2q4 1 4 6",
    camera:"M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
    owner:"M3 6l5 4 4-7 4 7 5-4-2 11H5ZM6 20h12",
    admin:"M12 2l9 4v6q-1 6-9 10-8-4-9-10V6ZM8 12l3 3 5-6",
    moderator:"M12 2l9 9-9 11L3 11ZM8 12l4-4 4 4",
    user:"M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0",
    edit:"M4 16 16 4l4 4L8 20H4ZM13 7l4 4",
    send:"M3 4l18 8-18 8 3-8Zm3 8h14", file:"M5 3h9l5 5v13H5ZM14 3v6h5M9 14h6m-6 3h4",
    video:"M4 4h16v16H4ZM10 9l5 3-5 3Z"
};
export function icons(root) {
    for (const b of root.querySelectorAll("[data-icon]")) {
        if(b.querySelector("svg")) continue;
        const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
        svg.setAttribute("viewBox","0 0 24 24");
        svg.setAttribute("aria-hidden","true");
        const path=document.createElementNS(svg.namespaceURI,"path");
        path.setAttribute("d",paths[b.dataset.icon]);
        svg.append(path);
        b.prepend(svg);
    }
}
export function role(name) {
    const node=el("profileRole");
    const roles={owner:"Владелец",admin:"Администратор",moderator:"Модератор",user:"Участник"};
    const key=Object.hasOwn(roles,name) ? name : "user";
    if(node.dataset.icon===key) return;
    node.textContent=roles[key];
    node.dataset.icon=key;
    icons(node.parentNode);
}

export function decorate(card, guest) {
    const root=el("profileOverlay");
    root.style.setProperty("--pigment",card.accent);
    root.dataset.shape=card.shape;
    root.style.setProperty("--focus",card.x+"% "+card.y+"%");
    root.style.setProperty("--scale",card.zoom/100);
    const art=el("signature");
    if (art.dataset.motif!==card.motif) {
        art.dataset.motif=card.motif;
        art.replaceChildren();
        for (let i=0;i<24;i++) {
            const line=document.createElementNS(art.namespaceURI,"path");
            const y=80+i*9;
            line.setAttribute("d",card.motif==="orbit"
                ? "M"+(510-i*18)+" 130a"+(80+i*18)+" "+(28+i*6)+" -18 1 0 1 -1Z"
                :card.motif==="ridge"
                ? "M-10 "+y+"l200 -45 120 64 228 -"+(90+i*3)+" 73 42 110 -61 130 80"
                : "M-20 "+y+"C230 "+(y-130)+" 280 "+(y+178)+" 520 "+(y-15)+"S710 "+(y-80)+" 830 "+(y-58));
            art.append(line);
        }
    }
    const interests=el("interests");
    interests.replaceChildren();
    if (!guest || card.shareInterests) {
        for (const tag of card.interests.split(",").map(s=>s.trim()).filter(Boolean)) {
            const span=document.createElement("span");
            span.textContent=tag;
            interests.append(span);
        }
    }
    const expiry=card.expires && new Date(card.expires);
    const visible=card.status && (!guest || card.shareStatus) && (!expiry || expiry>Date.now());
    el("portraitStatus").hidden=!visible;
    el("statusText").textContent=visible ? card.status : "";
    el("statusTime").textContent=visible && expiry ? "до "+expiry.toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}) : "";
}
const viewer=el("profileViewer");
el("viewerClose").onclick=()=>viewer.close();
viewer.onclick=e=>{if(e.target===viewer || e.target===el("viewerMedia")) viewer.close();};
viewer.onclose=()=>{
    el("viewerMedia").replaceChildren();
    el("profileVideo").dispatchEvent(new Event("viewerclosed"));
};
export function viewMedia(url,video=false,muted=false) {
    if (!url || viewer.open) return;
    const item=document.createElement(video?"video":"img");
    if (video) {
        item.controls=true;
        item.playsInline=true;
        item.muted=muted;
        item.autoplay=!matchMedia("(prefers-reduced-motion: reduce)").matches;
        item.loop=muted;
    } else item.alt="Просмотр изображения";
    item.onerror=()=>{if(item.isConnected) el("viewerMedia").textContent="Не удалось открыть файл";};
    item.src=url;
    el("profileVideo").pause();
    el("viewerMedia").replaceChildren(video ? item : zoomablePhoto(item));
    viewer.showModal();
}

export function shared(profile,openGroup,active) {
    const box=el("shared"), list=el("sharedList"), groups=el("sharedGroups"), media=el("sharedMedia");
    groups.hidden=!profile.card.shareGroups;
    media.hidden=!profile.card.shareMedia;
    box.hidden=groups.hidden && media.hidden;
    let revision=0;
    async function load(section,cursor) {
        const current=++revision;
        const isGroup=section==="groups";
        groups.setAttribute("aria-pressed",isGroup);
        media.setAttribute("aria-pressed",!isGroup);
        if (!cursor) list.replaceChildren();
        const next=document.createElement("button");
        next.textContent="Загрузка…";
        next.disabled=true;
        list.append(next);
        try {
            const items=await sharedItems(profile.id,section,cursor);
            if (!active() || current!==revision) return;
            for (const item of isGroup ? items : items.slice(0,20)) {
                const row=document.createElement("button");
                row.dataset.icon=isGroup?"group":item.kind==="photo"?"image":item.kind;
                const label=item.name || (isGroup?"Группа":item.kind==="photo"?"Фото":"Видео");
                row.textContent=label;
                if (!isGroup) {
                    const date=document.createElement("time");
                    date.textContent=new Date(item.created_at).toLocaleDateString("ru-RU");
                    row.append(date);
                }
                row.onclick=async()=>{
                    row.disabled=true;
                    try {
                        if (isGroup) return await openGroup(item.id);
                        const file=item.kind==="file";
                        const url=await signAttachment(item.path,file && label);
                        if (!active() || !row.isConnected) return;
                        if (file) {
                            const a=document.createElement("a");
                            a.href=url;
                            a.download=label;
                            a.click();
                        } else viewMedia(url,item.kind==="video");
                    } catch {
                        if (active()) el("profileError").textContent="Не удалось открыть. Проверьте доступ и повторите.";
                    } finally {row.disabled=false;}
                };
                list.insertBefore(row,next);
            }
            if (!items.length) next.textContent=isGroup?"Общих групп пока нет":"В личной переписке пока нет вложений";
            else if (!isGroup && items.length>20) {
                next.textContent="Показать ещё";
                next.disabled=false;
                next.onclick=()=>{next.remove();load(section,items[19]);};
            } else next.remove();
            icons(list);
        } catch {
            next.textContent="Повторить загрузку";
            next.disabled=false;
            next.onclick=()=>{next.remove();load(section,cursor);};
        }
    }
    groups.onclick=()=>load("groups");
    media.onclick=()=>load("media");
    if (!box.hidden) load(groups.hidden?"media":"groups");
}
