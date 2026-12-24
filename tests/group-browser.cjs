// Local browser integration. Run via tests/groups.cjs --browser.
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");

module.exports = async function browserTest({ one, g, user }) {
    const browser = await chromium.launch({ channel: "msedge", headless: true });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.setDefaultTimeout(4000);
        page.on("pageerror", (e) => {
            errors.push(e.message);
            console.error(e.message);
        });
        await page.exposeFunction("rpc", async (name, args) => {
            assert.match(name, /^upwave_(inbox|saved|group_(space|index|action|feed)|chat_(action|snapshot)|navigator_(list|manage|favorite))$/);
            try {
                const data = await one(
                    "select public." +
                        name +
                        "(" +
                        Object.keys(args)
                            .map((_, i) => "$" + (i + 1))
                            .join(",") +
                        ")",
                    Object.values(args)
                );
                return { data };
            } catch (e) {
                console.error(name, e.message);
                return { error: { message: e.message } };
            }
        });
        await page.route("**/*", async (route) => {
            const u = new URL(route.request().url());
            if (u.origin !== "http://localhost") return route.abort();
            const file = u.pathname.slice(1) || "index.html";
            if (!/^(index.html|upwave.svg|(js|css)\/[\w./-]+)$/.test(file)) return route.abort();
            let body = fs.readFileSync(file, "utf8");
            if (file === "js/services/supabase.js")
                body = `export const supabase={
                    auth:{onAuthStateChange(){}},
                    storage:{from:()=>({createSignedUrl:async signedUrl=>({data:{signedUrl}})})},
                    rpc(name, args) {
                        if (name === "upwave_status") {
                            window.statusRequests.push(args.p_user);
                            return {data: [{online: args.p_user === "visible" ? true : null}]};
                        }
                        if (name === "upwave_search_messages") return {data: []};
                        return window.rpc(name, args);
                    },
                    functions:{invoke: async (name,{body})=>{
                        if(name!=="bright-api") return {};
                        window.inviteCalls.push(body.action);
                        if(body.action==="create-invite") window.testCode="test-code";
                        if(body.action==="revoke-invite") window.testCode=null;
                        return {data:{success:true,inviteCode:window.testCode,invites:window.testCode?
                            [{id:"test-invite",status:"active",usesCount:0,maxUses:1}]:[]}};
                    }},
                    channel(){return {
                        on(event,config,handler){
                            if(config.event==='typing')window.incomingTyping=handler;
                            if(config.table==='messages')window.deliver=handler;
                            if(config.table==='upwave_inbox_events')window.inboxEvent=handler;
                            return this;
                        },
                        subscribe(){return this;}
                    }},
                    from(){return {
                        select(){return this},eq(){return this},order(){return this},
                        in(){return this},limit(){return {error:{code:"offline"}}}
                    }},
                    removeChannel(){}
                };`;
            if (file === "js/services/chatService.js")
                body = body
                    .replace("const text = content.trim();", "window.sentPlace={chatId,content}; return {id:'local-map-test',text:content,createdAt:new Date().toISOString()};")
                    .replace(
                        "function loadUserChats(userId) {",
                        `function loadUserChats(userId) {
                    const {data:groups}=await window.rpc("upwave_group_index",{p_known:{}});
                    return groups.map(x=>({...x,type:"group",members:[],messages:[],messagesLoadedAt:Date.now()}));`
                    )
                    .replace(
                        "function getRecommendedUsers(currentUserId) {",
                        "function getRecommendedUsers(currentUserId) { return [];"
                    );
            if (file === "js/app.js")
                body =
                    body.split("initAuth(showMessenger);")[0] +
                    `
                currentUser={id:"${user}",username:"user1"};
                window.inviteCalls=[];
                window.statusRequests=[];
                initTyping(currentUser.id,()=>activeChat,()=>userChats);
                window.roleForMap=role=>currentUser.role=role;
                window.previewInbox = rows => {
                    userChats = rows;
                    updateChatList(rows, []);
                };
                window.setInviteRole=role=>updateInviteManager(role ? {...currentUser,role} : null);
                document.body.classList.add("app-ready");
                document.getElementById("authScreen").hidden=true;
                document.getElementById("app").hidden=false;
                const sample={id:"${g}",name:"Wave",type:"group",members:[],messages:[],messagesLoadedAt:Date.now()};
                const prefs=(await window.rpc('upwave_inbox',{})).data;
                const fav={...prefs.find(r=>r.saved),name:"Избранное",type:"direct",messages:[],members:[],messagesLoadedAt:Date.now()};
                userChats=[sample,fav]; displayedChats=userChats;
                initApp();
                await selectChat(sample);
                await syncGroups();
                startRealtimeMessages();
            `;
            await route.fulfill({
                body,
                contentType:
                    { js: "text/javascript", css: "text/css", svg: "image/svg+xml", html: "text/html" }[
                        file.split(".").pop()
                    ] + "; charset=utf-8"
            });
        });
        const click = (selector) => page.locator(selector).first().click();
        const tab = (key) => click('[data-key="' + key + '"]');
        const shot = (name) => page.screenshot({ path: path.join(os.tmpdir(), "upwave-" + name + ".png") });
        await page.goto("http://localhost/");
        const incoming = await one("select to_jsonb(m) from messages m where chat_id=$1 limit 1",[g]);
        await page.waitForFunction(() => !!window.deliver);
        const role = value => page.evaluate(r => window.setInviteRole(r), value);
        const panel = page.locator("#inviteManagerButton, #inviteManagerOverlay");
        for (const r of ["user", "admin", null]) {
            await role(r);
            assert.equal(await panel.count(), 0);
        }
        await role("owner");
        await role("owner");
        assert.equal(await panel.count(), 2);
        await click("#menuButton");
        await click("#inviteManagerButton");
        await page.waitForSelector(".invite-empty");
        await click("#createInviteButton");
        await page.waitForSelector(".invite-revoke-button");
        assert.equal(await page.inputValue("#inviteCode"), "test-code");
        page.once("dialog", dialog => dialog.accept());
        await click(".invite-revoke-button");
        await page.waitForSelector(".invite-empty");
        await role("user");
        assert.equal(await panel.count(), 0);
        await role("owner");
        assert.equal(await page.inputValue("#inviteCode"), "");
        await role(null);
        assert.equal(await panel.count(), 0);
        assert.deepEqual(await page.evaluate(()=>window.inviteCalls),
            ["list-invites","create-invite","list-invites","revoke-invite","list-invites"]);
        await page.evaluate(row => {
            window.deliver({new:row});
            window.deliver({new:row});
        }, incoming);
        const rendered = page.locator('[data-message-id="'+incoming.id+'"]');
        await rendered.first().waitFor();
        assert.equal(await rendered.count(),1);
        assert.ok((await rendered.textContent()).includes(incoming.content));
        assert.equal(await rendered.locator(".message-more").count(),0);
        await rendered.click({button:"right"});
        await page.waitForSelector("#chatDialog[open]");
        await page.keyboard.press("Escape");
        await rendered.dispatchEvent("pointerdown",{pointerType:"touch",isPrimary:true});
        await rendered.dispatchEvent("pointermove",{pointerType:"touch",isPrimary:true,clientY:60});
        await page.waitForTimeout(500);
        assert.equal(await page.isVisible("#chatDialog"),false);
        await rendered.dispatchEvent("pointerdown",{pointerType:"touch",isPrimary:true});
        await page.waitForSelector("#chatDialog[open]");
        await page.keyboard.press("Escape");
        for(const ratio of [0.5,1,2.4]){
            const size=await page.evaluate(async ratio=>{
                const {renderDetails}=await import("/js/components/chatDetails.js");
                const row=document.createElement("div");
                row.className="message own";
                row.innerHTML='<div class="message-bubble">Фото</div><div class="message-time">12:00</div>';
                document.getElementById("messagesArea").prepend(row);
                row.scrollIntoView();
                const canvas=document.createElement("canvas");
                canvas.width=ratio*300;
                canvas.height=300;
                renderDetails(row,{kind:"photo",path:canvas.toDataURL()}, {},()=>{},()=>{});
                await new Promise((resolve,reject)=>{
                    const timer=setTimeout(()=>reject(Error("Photo layout timed out")),3000);
                    new MutationObserver((_,observer)=>{
                        if(row.style.getPropertyValue("--media-ratio")){
                            observer.disconnect();
                            clearTimeout(timer);
                            resolve();
                        }
                    }).observe(row,{attributes:true});
                });
                const img=row.querySelector("img").getBoundingClientRect();
                const result=[img.width/img.height,row.offsetWidth-img.width,row.querySelector(".message-bubble").textContent];
                row.remove();
                return result;
            },ratio);
            assert.ok(Math.abs(size[0]-ratio)<.02 && size[1]<10 && !size[2],JSON.stringify(size));
        }
        const favRow=page.locator(".chat-item").filter({hasText:"Избранное"});
        await page.evaluate(() => {
            const tabs = document.querySelectorAll("#inboxTabs button");
            for (const i of [1, 2, 3, 0]) tabs[i].click();
        });
        await page.waitForFunction(() => document.querySelector("#inboxTabs button").ariaPressed === "true");
        await favRow.click({button:"right"});
        await page.getByText("Мои материалы",{exact:true}).click();
        await page.waitForSelector(".ib-results button span");
        await page.keyboard.press("Escape");
        await page.locator("#inboxTabs button").nth(1).click();
        await page.waitForFunction(()=>document.querySelectorAll(".chat-item").length===1);
        await favRow.dispatchEvent("pointerdown",{pointerType:"touch",isPrimary:true,clientX:50,clientY:130});
        await page.waitForSelector(".ib-option");
        await page.getByText("Архивировать",{exact:true}).click();
        await page.waitForSelector(".ib-archive");
        await click(".ib-archive");
        await favRow.click({button:"right"});
        await page.getByText("Вернуть из архива",{exact:true}).click();
        await page.waitForSelector(".ib-dialog",{state:"hidden"});
        await click(".ib-archive");
        await click("#inboxTabs button");
        await favRow.waitFor();
        await shot("inbox");
        await page.evaluate(async id=>{
            await window.rpc("upwave_inbox",{p_chat:id,p_action:"unread",p_value:""});
            window.inboxEvent({new:{revision:2}});
        },g);
        await page.waitForSelector('.chat-item.active [aria-label="Отмечено непрочитанным"]');
        await page.waitForTimeout(180);
        assert.equal((await one("select public.upwave_inbox()")).find(c=>c.id===g).marked,true);
        await page.locator(".chat-item.active").click();
        await page.waitForSelector('.chat-item.active [aria-label="Отмечено непрочитанным"]',{state:"detached"});
        await page.setViewportSize({width:320,height:590});
        await page.evaluate(()=>{
            document.querySelector(".app").classList.remove("chat-open");
            document.documentElement.dataset.theme="light";
            for(const span of document.querySelectorAll("#inboxTabs span"))span.textContent="99+";
        });
        await shot("smallInbox");
        await page.evaluate(()=>document.querySelector(".app").classList.add("chat-open"));
        await page.setViewportSize({width:1280,height:780});
        await click(".chat-header-info");
        await page.waitForSelector(".gs-chart");
        await shot("pulse");
        for (const width of [1280, 390, 320, 701]) {
            await page.setViewportSize({ width, height: width === 320 ? 540 : 780 });
            await page.evaluate(
                (w) => (document.documentElement.dataset.theme = w < 700 ? "light" : "dark"),
                width
            );
            for (const key of ["people", "entry", "journal", "settings", "library", "pulse"]) {
                await tab(key);
                await page.waitForTimeout(70);
                const overflow = await page.evaluate(() =>
                    [...document.querySelectorAll("#groupSpace,.gs-main,#gsBody")]
                        .filter((n) => n.scrollWidth > n.clientWidth + 2)
                        .map((n) => n.id || n.className)
                );
                assert.deepEqual(overflow, [], key + " " + width + " " + overflow);
                if (width === 390 && ["pulse", "entry"].includes(key)) await shot("mobile-" + key);
            }
        }
        await tab("settings");
        await click("#gsBody .gs-row");
        const image = Buffer.from(
            await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 80, height: 80 } })
        );
        for (const file of await page.locator("#gsBody input[type=file]").all()) {
            await file.setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: image });
            await page.waitForSelector("#groupSpace[aria-busy=false]");
        }
        await page.fill('#gsBody input[placeholder="Название"]', "Команда");
        await click("#gsBody .gs-primary");
        await page.waitForSelector(".gs-chart");
        assert.equal(await page.textContent(".gs-identity strong"), "Команда");
        assert.equal(await page.locator(".gs-cover").count(), 1);
        await tab("entry");
        await click("#gsBody .gs-primary");
        await page.waitForSelector("#gsBody textarea[readonly]");
        await click("#gsBack");
        await tab("people");
        await page.fill("#gsBody input", "user2");
        await click("#gsBody .gs-row");
        await page.waitForSelector(".gs-toggle");
        await click("#gsClose");
        await page.keyboard.press("Control+k");
        assert.equal(await page.evaluate(() => document.activeElement.id), "searchInput");
        await click("#newChatButton");
        await click("#joinGroup");
        await page.fill("#gsBody textarea", "wrong");
        await click("#gsBody .gs-primary");
        await page.waitForSelector("#gsStatus.error");
        await click("#gsClose");
        await click("#newChatButton");
        await click("#createGroup");
        await page.fill("#gsBody input", "Новая команда");
        await click("#gsBody .gs-primary");
        await page.waitForSelector("#gsBody .gs-actions");
        assert.equal(await page.textContent("#headerName"), "Новая команда");
        await tab("settings");
        await click(".gs-row.gs-danger");
        await page.fill("#gsBody input", "Новая команда");
        await click("#gsBody .gs-solid");
        await page.waitForSelector("#groupSpace", { state: "hidden" });
        await page.waitForSelector("#welcomeScreen");
        await require("./navigator-browser.cjs")(page);
        await require("./inbox-browser.cjs")(page);
        assert.deepEqual(errors, []);
        console.log("Group UI: OK");
    } finally {
        await browser.close();
    }
};
