const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const fs=require("node:fs");
(async()=>{
    const browser=await chromium.launch({channel:"msedge",headless:true,args:["--disable-gpu","--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"]});
    try {
        const page=await browser.newPage({viewport:{width:1200,height:800}});
        page.setDefaultTimeout(5000);
        page.on("pageerror",console.error);
        await page.context().grantPermissions(["camera"],{origin:"http://localhost"});
        const read=f=>fs.readFileSync(f,"utf8");
        await page.route("http://localhost/**",r=>{
            const file=new URL(r.request().url()).pathname.slice(1);
            if(file.endsWith(".js")){
                const code=file.startsWith("js/components/")?read(file):
                    "export const acceptedFiles='image/jpeg,video/mp4,application/pdf',checkFile=()=>'',signAttachment=0,searchChatMessages=0,enablePush=0,pushLabel=0,inboxAction=0,groupAction=0;";
                return r.fulfill({contentType:"text/javascript",body:code});
            }
            const dialog=read("index.html").match(/<dialog id="chatDialog"[\s\S]*?<\/dialog>/)[0];
            return r.fulfill({contentType:"text/html",body:"<style>"+["variables","base","chat-tools"].map(f=>read("css/"+f+".css")).join("\n")+
                "</style><button id=chatAttach style='position:fixed;bottom:12px;left:32px'>+</button><input id=messageInput><button id=chatMore></button>"+dialog});
        });
        await page.goto("http://localhost/");
        await page.evaluate(async()=>{
            const {initChatMenus}=await import("/js/components/chatMenus.js");
            const chat={id:1};
            initChatMenus({current:()=>chat});
        });
        await page.click("#chatAttach");
        const box=()=>page.locator("#chatDialog").boundingBox();
        const desktop=await box(),anchor=await page.locator("#chatAttach").boundingBox();
        assert.equal(desktop.x,anchor.x);
        assert(Math.abs(desktop.y+desktop.height-anchor.y+10)<1);
        assert.equal(await page.locator(".media-picker button:visible").count(),3);
        await page.setViewportSize({width:360,height:740});
        await page.waitForFunction(()=>Math.abs(document.querySelector("#chatDialog").getBoundingClientRect().bottom-innerHeight)<1);
        await page.click(".attach-camera");
        await page.click(".shutter").catch(async e=>{console.log(await page.locator(".up-camera span").textContent());throw e});
        await page.waitForSelector(".studio[open]");
        await page.click(".studio [data-id=close]");
        await page.waitForSelector(".attach-thumb");
        await page.click(".media-picker>.chat-action");
        assert.equal(await page.locator(".attachment-picker").count(),0);
        console.log("Attachment menu, mobile camera, editor and poll OK");
    } finally { await browser.close() }
})();
