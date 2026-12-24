import { supabase } from "./supabase.js";

const FUNCTION = "upwave-notifications";

function decodeKey(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

function supportMessage() {
    if (!window.isSecureContext) return "Для уведомлений нужен HTTPS.";
    if (!("Notification" in window)) return "Браузер не поддерживает уведомления.";
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        return "Push-уведомления не поддерживаются.";
    }
    return "";
}

async function registration() {
    const workerUrl = new URL("../../sw.js", import.meta.url);
    const scope = new URL("../../", import.meta.url).pathname;

    return navigator.serviceWorker.register(workerUrl, {
        scope,
        updateViaCache: "none"
    });
}

async function getCurrentSubscription() {
    const worker = await navigator.serviceWorker.getRegistration();
    return worker?.pushManager.getSubscription() || null;
}

async function callFunction(body) {
    const { data, error } = await supabase.functions.invoke(FUNCTION, { body });

    if (error) {
        let message = error.message || "Ошибка сервера.";

        try {
            const response = error.context?.clone
                ? await error.context.clone().json()
                : null;

            message = response?.error || message;
        } catch {}

        throw new Error(message);
    }

    if (!data?.success) {
        throw new Error(data?.error || "Не удалось выполнить действие.");
    }

    return data;
}

// Group delivery can take seconds. Do not keep the composer waiting for every device.
export async function dispatchPush(id) {
    try {
        const {error}=await supabase.functions.invoke(FUNCTION,{body:{action:"send",messageId:String(id)}});
        if(error) console.warn("Не удалось отправить push",error.message);
    } catch { console.warn("Нет соединения для отправки push"); }
}

let activeUser, pending;
export function pushLabel() {
    if (supportMessage()) return "Уведомления устройства недоступны";
    if (Notification.permission==="denied") return "Уведомления заблокированы браузером";
    return Notification.permission==="granted" ? "Обновить подписку устройства" : "Разрешить уведомления на устройстве";
}

export async function enablePush() {
    const reason=supportMessage();
    if(reason) throw Error(reason);
    if(Notification.permission==="default") await Notification.requestPermission();
    if(Notification.permission!=="granted") throw Error("Разрешите уведомления в настройках сайта.");
    if(pending) return pending;
    const user=activeUser;
    pending=(async()=>{
        await registration();
        const worker=await navigator.serviceWorker.ready;
        let subscription=await worker.pushManager.getSubscription();
        if(!subscription){
            const {publicKey}=await callFunction({action:"public-key"});
            subscription=await worker.pushManager.subscribe({
                userVisibleOnly:true,applicationServerKey:decodeKey(publicKey)
            });
        }
        if(user && activeUser===user) {
            await callFunction({action:"subscribe",subscription:subscription.toJSON()});
            if(activeUser===user)document.documentElement.dataset.pushReady="true";
        }
    })().finally(()=>{pending=null;});
    return pending;
}

export function initPush(user) {
    if(activeUser===user) return;
    const previous=activeUser;
    activeUser=user;
    delete document.documentElement.dataset.pushReady;
    document.getElementById("pushRequest")?.remove();
    if(supportMessage()) return;
    if(!user){
        if(previous) getCurrentSubscription().then(s=>!activeUser && s?.unsubscribe()).catch(()=>{});
        return;
    }
    if(Notification.permission==="granted") {
        enablePush().catch(()=>{});
        return;
    }
    if(Notification.permission!=="default") return;
    const key="upwave-push-asked:"+user;
    if(localStorage.getItem(key)) return;
    const prompt=document.createElement("aside");
    prompt.id="pushRequest";
    const note=document.createElement("p");
    note.textContent="Получать сообщения, когда Upwave закрыт?";
    const allow=document.createElement("button"), later=document.createElement("button");
    allow.textContent="Разрешить";
    later.textContent="Позже";
    later.onclick=()=>{localStorage.setItem(key,"1");prompt.remove();};
    allow.onclick=async()=>{
        allow.disabled=true;
        try{await enablePush();prompt.remove();}
        catch(e){note.textContent=e.message;allow.disabled=false;}
    };
    prompt.append(note,later,allow);
    document.body.append(prompt);
}

export async function clearChatPush(id){
    if(supportMessage() || Notification.permission!=="granted") return;
    try{
        const worker=await navigator.serviceWorker.getRegistration();
        const items=await worker?.getNotifications?.({tag:"upwave-chat-"+id});
        items?.forEach(item=>item.close());
    } catch {}
}
