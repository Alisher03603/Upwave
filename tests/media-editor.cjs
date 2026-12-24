const {chromium}=require("playwright-core");
const fs=require("node:fs");
const assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true,args:["--disable-gpu","--disable-accelerated-video-encode"]});
 try{
 const page=await browser.newPage({viewport:{width:360,height:740}});
 page.on("pageerror",e=>console.error(e));
 await page.route("http://localhost/**",route=>{
    const path=new URL(route.request().url()).pathname.slice(1);
    return path.startsWith("js/components/media")?route.fulfill({path,contentType:"text/javascript"}):
        route.fulfill({contentType:"text/html",body:"<style>"+["variables","base","chat-tools"].map(f=>fs.readFileSync("css/"+f+".css","utf8")).join("\n")+"</style>"});
 });
 await page.goto("http://localhost/");
 await page.evaluate(async()=>{
    const {openMediaEditor}=await import("/js/components/mediaEditor.js");
    const c=document.createElement("canvas");c.width=320;c.height=180;
    const ctx=c.getContext("2d");ctx.fillStyle="red";ctx.fillRect(0,0,320,180);
    window.openFile=file=>openMediaEditor(file,{done:out=>{window.output=out}});
    c.toBlob(blob=>openFile(new File([blob],"a.png",{type:blob.type})));
    window.makeClip=async()=>{
        window.output=null;
        document.body.append(c);
        const stream=c.captureStream(24);
        const rec=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8"});
        const chunks=[];
        rec.ondataavailable=e=>chunks.push(e.data);
        rec.onstop=()=>openFile(new File(chunks,"b.webm",{type:"video/webm"}));
        rec.start();
        ctx.fillStyle="blue";
        for(let i=0;i<30;i++){ctx.fillRect(i,0,20,40);stream.getVideoTracks()[0].requestFrame();await new Promise(r=>setTimeout(r,45))}
        rec.stop();
    };
 });
 const click=id=>page.click('[data-id="'+id+'"]',{timeout:4000});
 for(const tool of ["light","pen","marker","arrow","text","blur","move","crop"]){
    await page.click('[data-tool='+tool+']',{timeout:4000});
    assert(await page.locator("aside").evaluate(el=>el.scrollWidth<=el.clientWidth+1),tool);
    if(tool==="light"){
        const brightness=page.getByRole("slider",{name:"Яркость"});
        await brightness.press("ArrowRight");
        assert.equal(await brightness.inputValue(),"101");
        await click("neutral");
        assert.equal(await brightness.inputValue(),"100");
    }
    if(tool==="pen")await page.getByRole("button",{name:"Мята"}).click({timeout:2000});
 }
 await page.click('[data-tool=crop]',{timeout:5000});
 await click("rotate");await click("undo");await click("redo");
 assert(await page.evaluate(()=>document.querySelector("footer").scrollWidth<=innerWidth));
 await click("send");
 await page.waitForFunction(()=>window.output,null,{timeout:5000});
 assert.deepEqual(await page.evaluate(async()=>{const img=await createImageBitmap(output);return [img.width,img.height]}),[180,320]);
 await page.setViewportSize({width:1200,height:800});
 await page.evaluate(()=>makeClip());
 await page.waitForSelector(".strip",{timeout:5000});
 await click("mute");
 await page.click("[data-tool=crop]");
 await click("rotate");
 await page.click('[data-ratio="1"]');
 await click("send");
 await page.waitForFunction(()=>window.output,null,{timeout:10000}).catch(async e=>{console.log(await page.locator("output").textContent());throw e});
 const result=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const v=document.createElement("video");v.onloadeddata=()=>resolve([output.type,output.size,v.videoWidth,v.videoHeight]);
    v.onerror=()=>reject(Error("unreadable"));v.src=URL.createObjectURL(output);
 }));
 assert.deepEqual(result.slice(2),[180,180]);
 console.log(result);
 }finally{await browser.close()}
})();
