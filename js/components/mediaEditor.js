import { encodeClip, thumbnails } from "./mediaVideo.js";

const icons = {
    rotate:"M4 4v6h6M4 10a8 8 0 1 1 2 8",
    flip:"M12 2v20M8 5L2 19h6zM16 5l6 14h-6z",
    center:"M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
    brightness:"M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
    contrast:"M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18v18M15 6v12m3-10v8",
    saturate:"M5 17a5 5 0 1 1 10 0 5 5 0 1 1-10 0M9 12a5 5 0 1 1 6 0M15 12a5 5 0 1 1 0 10",
    move:"M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3",
    crop:"M6 2v16h16M2 6h16v16",
    pen:"M3 21l1-5L17 3q4-1 4 4L8 20zM14 6l4 4",
    marker:"M4 16L16 4l5 5-12 12zM3 21h6M12 8l5 5",
    arrow:"M4 20L20 4H9M20 4v11",
    text:"M4 7V4h16v3M12 4v16M8 20h8",
    blur:"M12 2Q4 12 5 16a7 7 0 0 0 14 0Q20 12 12 2ZM9 15q0 3 3 3",
    light:"M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    time:"M3 5h18v14H3zM7 3v18M17 3v18",
    undo:"M9 4L3 10l6 6M3 10h11q7 0 7 6t-7 5",
    redo:"M15 4l6 6-6 6M21 10H10q-7 0-7 6t7 5",
    close:"M6 6l12 12M6 18L18 6"
};
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>`;

export function openMediaEditor(file,{done}) {
    const video=file.type.startsWith("video/");
    const src=document.createElement(video?"video":"img");
    src.playsInline=true;
    const url=URL.createObjectURL(file);
    const dialog=document.createElement("dialog");
    dialog.className="studio";
    dialog.setAttribute("aria-label","Редактор медиа");
    const tools=video?{time:"Монтаж",crop:"Кадр"}:
        {move:"Сдвиг",crop:"Кадр",light:"Свет",pen:"Кисть",marker:"Маркер",arrow:"Стрелка",text:"Текст",blur:"Размыть"};
    dialog.innerHTML=`<header>
        <button data-id="close" aria-label="Закрыть">${icon("close")}</button>
        <strong>${video?"Видео":"Фото"}</strong>
        <button data-id="undo" aria-label="Отменить">${icon("undo")}</button>
        <button data-id="redo" aria-label="Повторить">${icon("redo")}</button>
        <button data-id="reset">Сбросить</button></header>
        <section><div class="stage"><canvas></canvas></div>
        <aside><nav>${Object.entries(tools).map(([k,v])=>`<button data-tool="${k}">${icon(k)}${v}</button>`).join("")}</nav>
        <div data-id="crop">
          <select aria-label="Пропорции" data-key="ratio"><option value="0">Исходные пропорции</option>
          ${["1:1","4:3","3:4","16:9","9:16"].map(x=>`<option value="${x.split(":")[0]/x.split(":")[1]}">${x}</option>`).join("")}</select>
          <div class="ratios"></div>
          <div><button data-id="rotate">${icon("rotate")} 90°</button><button data-id="flip">${icon("flip")} Отразить</button></div>
        </div>
        <div data-id="light"></div>
        <div data-id="paint"><input data-id="label" maxlength="120" placeholder="Текст на фото" aria-label="Текст на фото">
        <div class="palette"><input type="color" aria-label="Свой цвет" value="#ff9966"></div>
        <svg class="sample" viewBox="0 0 200 36" aria-hidden="true"><path/></svg>
        <small data-id="blurHint">Проведите по диагонали, чтобы выделить область размытия.</small>
        <button data-id="add">Добавить текст</button></div>
        <div data-id="move"><button data-id="center">${icon("center")} По центру</button><small>Перетаскивайте надписи и рисунки. Для сдвига фона увеличьте кадр.</small></div>
        <div data-id="time"><div class="film"><canvas class="strip"></canvas></div>
        <div><button data-id="play">Пуск</button><button data-id="mute">Со звуком</button></div>
        <button data-id="cover">Кадр в начало</button></div>
        </aside></section>
        <output role="status">Открываем файл…</output>
        <footer><input data-id="caption" maxlength="1000" placeholder="Подпись" aria-label="Подпись">
        <select data-id="quality" aria-label="Качество"><option value="0">Высокое</option><option value="1">Среднее</option><option value="2">Экономное</option></select>
        <button data-id="original">Оригинал</button><button data-id="send" disabled>Отправить</button></footer>`;
    document.body.append(dialog);
    const q=s=>dialog.querySelector(s), get=k=>q('[data-id="'+k+'"]');
    const canvas=q("canvas"), status=q("output"), color=q('[type=color]');
    const controller=new AbortController();
    let W,H,initial,s,tool=video?"time":"move",frame,drag,pinch,matrix,busy=false,upload=false;
    const past=[],future=[],points=new Map();
    const remember=()=>{
        past.push(structuredClone(s));
        if(past.length>30) past.shift();
        future.length=0;
    };
    function change(fn){remember();fn();refresh()}
    function travel(a,b){
        if(!a.length)return;
        b.push(s);s=a.pop();
        if(video){src.pause();src.currentTime=clamp(src.currentTime,s.from,s.to)}
        refresh();
    }
    const ranges={};
    function range(group,key,title,min,max,value,step=1){
        const el=document.createElement("label");
        el.dataset.range=key;
        el.innerHTML=(icons[key]?icon(key):"")+'<span>'+title+'</span><b></b><input type="range" aria-label="'+title+'">';
        const input=el.lastChild;
        Object.assign(input,{min,max,step,value});
        ranges[key]=input;
        get(group).append(el);
        let started=false;
        input.oninput=()=>{
            if(!started && key!=="size" && key!=="position"){remember();started=true}
            const v=+input.value;
            if(key==="position"||key==="from"||key==="to"){
                src.pause();
                const gap=Math.min(.15,src.duration);
                if(key==="from")s.from=Math.min(v,s.to-gap);
                if(key==="to")s.to=Math.max(v,s.from+gap);
                if(s.cover!=null)s.cover=clamp(s.cover,s.from,s.to);
                src.currentTime=key==="to"?Math.max(s.from,s.to-.03):clamp(v,s.from,s.to);
            }else if(key!=="size")s[key]=v;
            else showInk();
            refresh();
        };
        input.onchange=()=>started=false;
    }
    range("crop","zoom","Масштаб",100,500,100);
    range("paint","size","Размер",1,50,10);
    for(const [key,title] of Object.entries({brightness:"Яркость",contrast:"Контраст",saturate:"Насыщенность"}))
        range("light",key,title,0,200,100);
    const ratio=q("[data-key]");
    ratio.hidden=true;
    for(const option of ratio.options){
        const b=document.createElement("button");
        b.dataset.ratio=option.value;
        b.textContent=+option.value?option.text:"Авто";
        b.style.setProperty("--ratio",option.value==="0"?1.25:option.value);
        b.onclick=()=>{ratio.value=option.value;ratio.dispatchEvent(new Event("change"))};
        q(".ratios").append(b);
    }
    const palette=q(".palette"),sample=q(".sample");
    for(const [name,hex] of Object.entries({Белый:"#ffffff",Чёрный:"#171916",Персик:"#ff9966",Красный:"#ef5757",Жёлтый:"#ffd058",Мята:"#52cda1",Синий:"#549aff"})){
        const b=document.createElement("button");
        b.setAttribute("aria-label",name);
        b.dataset.hex=hex;
        b.style.setProperty("--ink",hex);
        b.onclick=()=>{color.value=hex;showInk()};
        palette.insertBefore(b,color);
    }
    function showInk(){
        for(const b of palette.querySelectorAll("button"))b.setAttribute("aria-pressed",b.dataset.hex===color.value);
        const path=sample.firstChild;
        const width=1+Number(ranges.size.value)*.19;
        path.setAttribute("d",tool==="arrow"?"M25 18H175m-14-11 14 11-14 11":"M20 23C70 -9 115 49 180 12");
        path.style.stroke=color.value;
        path.style.strokeWidth=tool==="marker"?width*1.9:width;
        path.style.opacity=tool==="marker"?.42:1;
        get("label").style.borderBottomColor=color.value;
    }
    color.oninput=showInk;
    get("center").onclick=()=>change(()=>{s.x=s.y=.5});
    get("light").insertAdjacentHTML("beforeend",'<button data-id="neutral">Сбросить свет</button>');
    get("neutral").onclick=()=>change(()=>{s.brightness=s.contrast=s.saturate=100});
    function meter(r){
        const p=100*(r.value-r.min)/(r.max-r.min);
        const base=r.max==="200"?50:0;
        r.style.setProperty("--lo",Math.min(p,base)+"%");
        r.style.setProperty("--hi",Math.max(p,base)+"%");
    }
    function geometry(){
        const [w,h]=s.turn%2?[H,W]:[W,H],r=s.ratio||w/h;
        const width=Math.min(w,h*r)*100/s.zoom,height=width/r;
        return {w,h,width,height,x:(w-width)*s.x,y:(h-height)*s.y};
    }
    function draw(target,limit,even=false){
        const g=geometry(),scale=Math.min(1,limit/Math.max(g.width,g.height));
        const dim=n=>even?Math.max(2,2*Math.round(n*scale/2)):Math.max(1,Math.round(n*scale));
        const w=dim(g.width),h=dim(g.height);
        if(target.width!==w)target.width=w;
        if(target.height!==h)target.height=h;
        const c=target.getContext("2d");
        c.clearRect(0,0,w,h);
        c.save();
        c.scale(w/g.width,h/g.height);
        c.translate(g.w/2-g.x,g.h/2-g.y);
        c.scale(s.flip,1);
        c.rotate(s.turn*Math.PI/2);
        c.translate(-W/2,-H/2);
        if(target===canvas)matrix=c.getTransform().inverse();
        if(!video)c.filter=`brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturate}%)`;
        c.drawImage(src,0,0,W,H);
        c.filter="none";
        for(const item of s.items)paint(c,item);
        c.restore();
    }
    function paint(c,{type,p,size,color,text}){
        const a=p[0],b=p.at(-1);
        c.save();
        c.fillStyle=c.strokeStyle=color;c.lineWidth=size;c.lineJoin=c.lineCap="round";
        if(type==="text"){
            c.font="600 "+size+"px system-ui";c.textBaseline="middle";
            c.shadowColor="#0009";c.shadowBlur=3;c.fillText(text,a.x,a.y);
        }else if(type==="blur"){
            const t=c.getTransform(),u=t.transformPoint(a),v=t.transformPoint(b);
            const x=Math.min(u.x,v.x),y=Math.min(u.y,v.y),w=Math.abs(u.x-v.x),h=Math.abs(u.y-v.y);
            c.resetTransform();c.beginPath();c.rect(x,y,w,h);c.clip();
            c.filter="blur("+Math.max(2,size*Math.hypot(t.a,t.b))+"px)";
            c.drawImage(c.canvas,0,0);
        }else{
            if(type==="marker"){c.globalAlpha=.42;c.lineWidth*=3}
            c.beginPath();c.moveTo(a.x,a.y);
            for(const pt of p)c.lineTo(pt.x,pt.y);
            if(p.length===1)c.lineTo(a.x+.01,a.y);
            if(type==="arrow"){
                const angle=Math.atan2(b.y-a.y,b.x-a.x);
                for(const d of [-.55,.55]){
                    c.moveTo(b.x,b.y);c.lineTo(b.x-4*size*Math.cos(angle+d),b.y-4*size*Math.sin(angle+d));
                }
            }
            c.stroke();
        }
        c.restore();
    }
    function tick(){
        frame=0;
        if(!dialog.open||!s||busy)return;
        if(video){
            if(src.currentTime>=s.to&&!src.paused)src.pause();
            ranges.position.value=src.currentTime;
            meter(ranges.position);
            q(".film").style.setProperty("--cursor",100*src.currentTime/src.duration+"%");
            ranges.position.previousElementSibling.textContent=src.currentTime.toFixed(2)+" с";
            if(!src.paused)invalidate();
        }
        draw(canvas,video?960:1440);
    }
    function invalidate(){if(!frame)frame=requestAnimationFrame(tick)}
    function refresh(){
        get("undo").disabled=!past.length;get("redo").disabled=!future.length;
        for(const b of dialog.querySelectorAll("nav [data-tool]"))b.setAttribute("aria-pressed",b.dataset.tool===tool);
        for(const k of ["crop","light","paint","move","time"])get(k).hidden=k!==(tools[tool]&&["pen","marker","arrow","text","blur"].includes(tool)?"paint":tool);
        if(dialog.dataset.tool!==tool){
            dialog.dataset.tool=tool;
            palette.hidden=tool==="blur";
            get("blurHint").hidden=tool!=="blur";
            sample.toggleAttribute("hidden",["blur","text"].includes(tool));
            ranges.size.parentNode.querySelector("span").textContent=({text:"Кегль",blur:"Размытие",marker:"Ширина",arrow:"Толщина",pen:"Толщина"})[tool]||"Размер";
            q("aside").scrollTop=0;
            showInk();
        }
        get("label").hidden=get("add").hidden=tool!=="text";
        if(!s)return;
        ratio.value=String(s.ratio);
        for(const b of q(".ratios").children)b.setAttribute("aria-pressed",Number(b.dataset.ratio)===s.ratio);
        get("center").disabled=s.x===.5&&s.y===.5;
        get("neutral").disabled=s.brightness===100&&s.contrast===100&&s.saturate===100;
        for(const [k,r] of Object.entries(ranges)){
            if(k in s)r.value=s[k];
            meter(r);
            const delta=Number(r.value)-100;
            r.previousElementSibling.textContent=["position","from","to"].includes(k)?(+r.value).toFixed(2)+" с":
                r.max==="200"?(delta>0?"+":"")+delta:k==="zoom"?r.value+"%":r.value;
        }
        if(video){
            src.muted=s.mute;
            q(".film").style.setProperty("--start",100*s.from/src.duration+"%");
            q(".film").style.setProperty("--end",100*s.to/src.duration+"%");
            get("mute").setAttribute("aria-pressed",s.mute);
            get("mute").textContent=s.mute?"Без звука":"Со звуком";
            get("cover").textContent=s.cover==null?"Кадр в начало": "Убрать обложку · "+s.cover.toFixed(2)+" с";
        }
        const g=geometry();
        status.textContent=Math.round(g.width)+" × "+Math.round(g.height)+(video?"   ·   "+(s.to-s.from).toFixed(2)+" с":"");
        invalidate();
    }
    const presets={};
    for(const b of dialog.querySelectorAll("nav [data-tool]"))b.onclick=()=>{
        presets[tool]={size:ranges.size.value,color:color.value};
        tool=b.dataset.tool;
        ranges.size.value=presets[tool]?.size??10;
        color.value=presets[tool]?.color??"#ff9966";
        refresh();
        b.scrollIntoView({block:"nearest",inline:"nearest"});
    };
    get("undo").onclick=()=>travel(past,future);
    get("redo").onclick=()=>travel(future,past);
    get("reset").onclick=()=>change(()=>{
        s=structuredClone(initial);
        if(video){src.pause();src.currentTime=0}
        get("quality").selectedIndex=0;
    });
    q("[data-key]").onchange=e=>change(()=>{s.ratio=+e.target.value;s.x=s.y=.5});
    get("rotate").onclick=()=>change(()=>{
        s.turn=(s.turn+s.flip+4)%4;
        [s.x,s.y]=[1-s.y,s.x];
        if(s.ratio)s.ratio=1/s.ratio;
    });
    get("flip").onclick=()=>change(()=>{s.flip*=-1;s.x=1-s.x});
    const locate=e=>{
        const r=canvas.getBoundingClientRect();
        return matrix.transformPoint({x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height});
    };
    const point=e=>{const {x,y}=locate(e);return {x,y}};
    const size=()=>+ranges.size.value*Math.min(geometry().width,geometry().height)/650;
    get("add").onclick=()=>{
        const text=get("label").value.trim();
        if(!text)return get("label").focus();
        const r=canvas.getBoundingClientRect();
        change(()=>s.items.push({type:"text",text,color:color.value,size:size()*4,
            p:[point({clientX:r.x+r.width*.12,clientY:r.y+r.height*.5})]}));
        get("label").value="";tool="move";refresh();
    };
    const distance=()=>{const [a,b]=points.values();return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
    canvas.onpointerdown=e=>{
        if(!matrix||e.button!==0)return;
        canvas.setPointerCapture(e.pointerId);points.set(e.pointerId,e);
        if(points.size>1){
            if(drag)s=past.pop();
            drag=null;remember();pinch={distance:distance()||1,zoom:s.zoom};return;
        }
        remember();
        const a=point(e);
        drag={a,start:e,x:s.x,y:s.y};
        if(tool==="move"||tool==="text"){
            const hit=s.items.findLast(i=>i.p.some(p=>Math.hypot(a.x-p.x,a.y-p.y)<Math.max(i.size,geometry().width*.04))||
                (i.type==="text"&&Math.abs(a.y-i.p[0].y)<i.size&&a.x>=i.p[0].x&&a.x<i.p[0].x+i.text.length*i.size));
            if(hit)drag.hit=hit;
        }else if(["pen","marker","arrow","blur"].includes(tool)){
            drag.item={type:tool,p:[a],size:size(),color:color.value};
            s.items.push(drag.item);
        }
        refresh();
    };
    canvas.onpointermove=e=>{
        if(!points.has(e.pointerId))return;
        points.set(e.pointerId,e);
        if(pinch&&points.size===2)s.zoom=clamp(Math.round(pinch.zoom*distance()/pinch.distance),100,500);
        else if(drag){
            const p=point(e),g=geometry(),r=canvas.getBoundingClientRect();
            if(drag.item){
                if(["arrow","blur"].includes(tool))drag.item.p[1]=p;
                else drag.item.p.push(p);
            }else if(drag.hit){
                for(const v of drag.hit.p){v.x+=p.x-drag.a.x;v.y+=p.y-drag.a.y}
                drag.a=p;
            }else{
                if(g.w>g.width)s.x=clamp(drag.x-(e.clientX-drag.start.clientX)*g.width/r.width/(g.w-g.width),0,1);
                if(g.h>g.height)s.y=clamp(drag.y-(e.clientY-drag.start.clientY)*g.height/r.height/(g.h-g.height),0,1);
            }
        }
        refresh();
    };
    canvas.onpointerup=canvas.onpointercancel=e=>{points.delete(e.pointerId);drag=pinch=null};
    function lock(value){
        busy=value;
        for(const n of dialog.querySelectorAll("section,footer,header button:not([data-id=close])"))n.inert=value;
    }
    lock(true);refresh();
    src.onerror=()=>{status.textContent="Не удалось открыть файл. Проверьте формат.";get("original").parentElement.inert=false};
    src[video?"onloadeddata":"onload"]=()=>{
        if(!dialog.open||s)return;
        if(video&&src.duration===Infinity){
            const ready=src.onloadeddata;
            src.onloadeddata=null;
            src.onseeked=()=>{
                if(!Number.isFinite(src.duration))return src.onerror();
                src.onseeked=()=>{src.onseeked=null;ready()};
                src.currentTime=0;
            };
            src.currentTime=1e7;
            return;
        }
        W=src.videoWidth||src.naturalWidth;H=src.videoHeight||src.naturalHeight;
        if(video&&(!Number.isFinite(src.duration)||!src.duration))return src.onerror();
        initial={turn:0,flip:1,x:.5,y:.5,ratio:0,zoom:100,brightness:100,contrast:100,saturate:100,items:[],from:0,to:src.duration,mute:false,cover:null};
        s=structuredClone(initial);
        if(video){
            for(const [key,title] of [["position","Кадр"],["from","Начало"],["to","Конец"]])
                range("time",key,title,0,src.duration,key==="to"?src.duration:0,.01);
            src.onseeked=invalidate;
            src.onpause=()=>{get("play").textContent="Пуск";invalidate()};
            src.onplay=()=>{get("play").textContent="Пауза";invalidate()};
            get("play").onclick=()=>{
                if(!src.paused)return src.pause();
                if(src.currentTime>=s.to-.03||src.currentTime<s.from)src.currentTime=s.from;
                src.play().catch(()=>status.textContent="Не удалось запустить видео");
            };
            get("mute").onclick=()=>change(()=>s.mute=!s.mute);
            get("cover").onclick=()=>change(()=>s.cover=s.cover==null?clamp(src.currentTime,s.from,s.to):null);
            const strip=q(".strip");
            strip.onclick=e=>{src.pause();src.currentTime=clamp(src.duration*e.offsetX/strip.clientWidth,s.from,s.to)};
            thumbnails(url,strip,controller.signal,src.duration);
        }
        lock(false);get("send").disabled=false;refresh();
    };
    async function send(original){
        if(upload||busy&&s)return;
        lock(true);
        const quality=+get("quality").value;
        try{
            let result=file;
            if(video)src.pause();
            if(!original){
                status.textContent="Подготовка…";
                const out=document.createElement("canvas");
                if(video){
                    result=await encodeClip(src,s,out,()=>draw(out,[1920,1280,854][quality],true),quality,
                        n=>status.textContent="Обработка · "+n+"% · Оставьте окно открытым",controller.signal);
                }else{
                    draw(out,[4096,2048,1280][quality]);
                    const blob=await new Promise(resolve=>out.toBlob(resolve,file.type==="image/jpeg"?file.type:"image/webp",[.94,.82,.66][quality]));
                    if(!blob)throw Error("Не удалось сохранить фото");
                    result=new File([blob],"photo."+({ "image/jpeg":"jpg","image/webp":"webp","image/png":"png"}[blob.type]),{type:blob.type});
                }
            }
            if(!dialog.open)return;
            if(!result.size||result.size>25*1024*1024)throw Error("Лимит 25 МБ. Выберите меньшее качество.");
            upload=true;get("close").disabled=true;status.textContent="Отправка…";
            await done(result,get("caption").value.trim());
            dialog.close();
        }catch(e){
            if(!dialog.open)return;
            upload=false;get("close").disabled=false;lock(false);invalidate();
            status.textContent=e.message||"Ошибка обработки";
        }
    }
    get("original").onclick=()=>{if(!past.length||confirm("Отправить исходный файл без правок?"))send(true)};
    get("send").onclick=()=>send(false);
    get("close").onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(upload)e.preventDefault()};
    dialog.onclose=()=>{
        controller.abort();cancelAnimationFrame(frame);
        if(video)src.pause();
        src.onerror=null;src.removeAttribute("src");if(video)src.load();
        URL.revokeObjectURL(url);dialog.remove();
    };
    dialog.showModal();src.src=url;
    return dialog;
}
