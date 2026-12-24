import { supabase } from "./supabase.js";

const live=new Map();
let channel, user, current, chats, oldChat, last=0, idle;
export function isTyping(id){return live.has(String(id));}

function paint(id){
    for(const row of document.querySelectorAll("#chatList .chat-item")){
        if(row.dataset.id!==String(id)) continue;
        let line=row.querySelector(".chat-item-message");
        if(!line && isTyping(id)){
            const bottom=document.createElement("span");
            bottom.className="chat-item-bottom";
            line=document.createElement("span");
            line.className="chat-item-message";
            bottom.append(line);
            row.querySelector(".chat-item-content").append(bottom);
        }
        if(!line) continue;
        line.textContent=isTyping(id)?"печатает…":line.title;
        line.classList.toggle("typing",isTyping(id));
        if(!isTyping(id)&&!line.title&&line.parentElement.childElementCount===1)line.parentElement.remove();
    }
    if(current?.()?.id===id) document.getElementById("headerStatus").classList.toggle("typing",isTyping(id));
}
export function clearTyping(id){
    if(!isTyping(id))return;
    clearTimeout(live.get(String(id)));
    live.delete(String(id));
    paint(id);
}
function signal(chat,active){
    supabase.rpc("upwave_typing",{p_chat:chat.id,p_active:active}).then(()=>{},()=>{});
}
export function stopComposing(){
    clearTimeout(idle);
    if(oldChat) signal(oldChat,false);
    oldChat=null;
    last=0;
}
function input(e){
    const chat=current?.();
    if(oldChat!==chat) stopComposing();
    if(!user || !chat?.userId || chat.saved || chat.type!=="direct" || chat.blocked || !e.target.value.trim()) return stopComposing();
    if(Date.now()-last>1200){
        signal(chat,true);
        last=Date.now();
        oldChat=chat;
    }
    clearTimeout(idle);
    idle=setTimeout(stopComposing,2100);
}
export function initTyping(uid,getCurrent,getChats){
    if(user===uid)return;
    stopComposing();
    if(channel) supabase.removeChannel(channel);
    for(const id of live.keys())clearTyping(id);
    user=uid;
    current=getCurrent;
    chats=getChats;
    const field=document.getElementById("messageInput");
    field.removeEventListener("input",input);
    field.removeEventListener("blur",stopComposing);
    if(!uid)return;
    field.addEventListener("input",input);
    field.addEventListener("blur",stopComposing);
    channel=supabase.channel("upwave-type:"+uid,{config:{private:true}})
        .on("broadcast",{event:"typing"},({payload:p})=>{
            if(uid!==user || !p)return;
            const c=chats().find(c=>c.id===p.chat && c.type==="direct" && c.userId===p.sender && !c.blocked && !c.saved);
            if(!c)return;
            clearTimeout(live.get(c.id));
            if(!p.active)return clearTyping(c.id);
            live.set(c.id,setTimeout(()=>clearTyping(c.id),3500));
            paint(c.id);
        }).subscribe();
}
