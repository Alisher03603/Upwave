function seek(video,time){
    if(!video.seeking&&Math.abs(video.currentTime-time)<.001)return Promise.resolve();
    return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>finish(false),8000);
        function finish(ok){
            clearTimeout(timer);video.onseeked=null;
            ok?resolve():reject(Error("Не удалось прочитать кадр"));
        }
        video.onseeked=()=>finish(true);
        video.currentTime=time;
    });
}

export async function thumbnails(url,canvas,signal,duration){
    const v=document.createElement("video");
    v.muted=true;v.playsInline=true;
    canvas.width=560;canvas.height=72;
    try{
        await new Promise((resolve,reject)=>{
            v.onloadeddata=resolve;v.onerror=reject;v.src=url;
        });
        const ctx=canvas.getContext("2d");
        const d=Math.min(v.videoWidth,v.videoHeight);
        for(let i=0;i<8&&!signal.aborted;i++){
            await seek(v,duration*(i+.25)/8);
            ctx.drawImage(v,(v.videoWidth-d)/2,(v.videoHeight-d)/2,d,d,i*70,0,70,72);
        }
    }catch{canvas.hidden=true}
    finally{v.removeAttribute("src");v.load()}
}

const audio=new WeakMap();
export async function encodeClip(v,s,canvas,draw,quality,progress,signal){
    const mime=["video/mp4","video/webm;codecs=vp8,opus","video/webm"].find(t=>window.MediaRecorder?.isTypeSupported(t));
    if(!mime||!canvas.captureStream||(!s.mute&&!window.AudioContext))
        throw Error("Браузер не поддерживает монтаж. Можно отправить оригинал.");
    const refresh=v.onseeked;
    v.onseeked=null;
    let stream,rec,ctx,output,raf,timeout;
    const chunks=[];
    try{
        if(!s.mute){
            if(!audio.has(v)){
                ctx=new AudioContext();
                const source=ctx.createMediaElementSource(v);
                source.connect(ctx.destination);
                audio.set(v,{ctx,source});
                signal.addEventListener("abort",()=>ctx.close(),{once:true});
            }
            const graph=audio.get(v);
            await graph.ctx.resume();
            output=graph.ctx.createMediaStreamDestination();
            graph.source.disconnect();
            graph.source.connect(output);
        }
        await seek(v,s.cover??s.from);
        signal.throwIfAborted();
        draw();
        stream=canvas.captureStream(25);
        if(output)stream.addTrack(output.stream.getAudioTracks()[0]);
        rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:[5000000,2400000,950000][quality]});
        await new Promise((resolve,reject)=>{
            let bytes=0;
            const fail=()=>reject(Error("Обработка прервана. Попробуйте ещё раз."));
            signal.addEventListener("abort",fail,{once:true});
            rec.onerror=fail;
            rec.ondataavailable=e=>{
                bytes+=e.data.size;
                if(bytes>25*1024*1024)reject(Error("Лимит 25 МБ. Сократите видео или снизьте качество."));
                chunks.push(e.data);
            };
            rec.onstop=resolve;
            function step(){
                if(signal.aborted||document.hidden||v.error)return fail();
                if(v.currentTime>=s.to||v.ended){v.pause();rec.stop();return}
                draw();progress(Math.floor(100*(v.currentTime-s.from)/(s.to-s.from)));
                raf=requestAnimationFrame(step);
            }
            timeout=setTimeout(fail,(s.to-s.from)*1500+12000);
            rec.start(500);draw();
            async function start(){
                if(s.cover!=null){
                    await new Promise(r=>setTimeout(r,300));
                    await seek(v,s.from);
                }
                signal.throwIfAborted();
                await v.play();step();
            }
            start().catch(fail);
        });
        const ext=mime.includes("mp4")?"mp4":"webm";
        const result=new File(chunks,"clip."+ext,{type:"video/"+ext});
        const probe=document.createElement("video");
        const url=URL.createObjectURL(result);
        try{
            await new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>reject(Error("Видео не открылось. Попробуйте другое качество.")),10000);
                probe.onloadeddata=()=>{clearTimeout(timer);resolve()};
                probe.onerror=()=>{clearTimeout(timer);reject(Error("Не удалось записать видео. Можно отправить оригинал."))};
                probe.muted=true;probe.playsInline=true;probe.src=url;
            });
            return result;
        }finally{
            probe.removeAttribute("src");URL.revokeObjectURL(url);
        }
    }finally{
        clearTimeout(timeout);cancelAnimationFrame(raf);
        if(rec?.state==="recording")rec.stop();
        stream?.getTracks().forEach(t=>t.stop());
        v.pause();v.onseeked=refresh;
        if(output&&!signal.aborted){
            const graph=audio.get(v);
            graph.source.disconnect();graph.source.connect(graph.ctx.destination);
        }
    }
}
