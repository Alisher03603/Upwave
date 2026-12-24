const assert=require("node:assert/strict");
const fs=require("node:fs");
const {PGlite}=require("@electric-sql/pglite");
const {chromium}=require("playwright-core");
const db=new PGlite();
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const as=n=>db.exec("set role authenticated; set request.jwt.claim.sub='"+id(n)+"'");
const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
async function test(){
    await db.exec(`
        create role anon;create role authenticated;
        create schema auth;create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub')::uuid$$;
        create schema storage;create table storage.objects(bucket_id text,name text,metadata jsonb);
        create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        create table profiles(id uuid primary key,display_name text,username text,bio text,avatar_url text,role text,created_at timestamptz default now());
        create table chats(id uuid primary key default gen_random_uuid(),name text,type text default 'direct',created_at timestamptz default now());
        create table chat_members(chat_id uuid references chats,user_id uuid references profiles,primary key(chat_id,user_id));
        create table messages(id uuid primary key default gen_random_uuid(),chat_id uuid references chats,sender_id uuid references profiles,content text,created_at timestamptz default now());
        grant usage on schema auth,storage to authenticated;
        grant select on profiles to authenticated;
        insert into profiles(id,display_name,username,role,bio,avatar_url) values
        ('${id(1)}','Алишер','cactus','owner','Строю город у моря. Люблю сложные механизмы и тихие вечера.','/upwave.svg'),
        ('${id(2)}','Лиза','liza','admin','Архитектор','/upwave.svg'),('${id(3)}','Иван','ivan','user',null,null);
        create function upwave_profile_details(uuid) returns jsonb language sql as $$ select '{"country":"KZ","birthDate":"2000-05-01","showCountry":true}'::jsonb $$;
        create function upwave_save_profile(uuid,jsonb,jsonb) returns jsonb language sql security definer as $$
            update public.profiles set display_name=$2->>'display_name',bio=$2->>'bio' where id=$1 returning to_jsonb(profiles) $$;
    `);
    for(const name of ["20261222000200_chat_tools","20261225000100_portraits"])
        await db.exec(fs.readFileSync("supabase/migrations/"+name+".sql","utf8"));
    await db.exec(`insert into chats(id,name,type) values ('${id(4)}','Город у моря','group'),('${id(5)}',null,'direct');
        insert into chat_members select c.id,p.id from chats c cross join profiles p where p.id<>'${id(3)}';
        insert into messages(id,chat_id,sender_id,content) values ('${id(6)}','${id(5)}','${id(2)}','Фото');
        insert into upwave_chat.extras(id,payload) values ('${id(6)}','{"kind":"photo","path":"a.jpg"}');`);
    await as(1);
    const card={accent:"#82adcc",shape:"leaf",motif:"orbit",x:20,y:50,zoom:120,status:"В шахте",duration:60,interests:"Редстоун, Архитектура",shareStatus:false,shareInterests:true,shareGroups:true,shareMedia:true};
    const save=(n,c)=>one("select upwave_portrait_save($1,$2,'{}',$3)",[id(n),{display_name:"Алишер",bio:"Строю город у моря."},c]);
    await save(1,card);
    await assert.rejects(save(2,card),/access_denied/);
    await assert.rejects(save(1,{...card,zoom:500}),/check constraint/);
    await assert.rejects(db.query("select * from upwave_portrait.preferences"),/permission denied/);
    const get=(n,section="card")=>one("select upwave_portrait($1,$2)",[id(n),section]);
    assert.equal((await get(1)).status,card.status);
    await save(1,{...card,shareMedia:false,shareGroups:false});
    await as(2);
    assert.deepEqual(await get(1,"groups"),[]);
    assert.deepEqual(await get(1,"media"),[]);
    await as(1);
    await save(1,card);
    await db.exec("reset role; update upwave_portrait.preferences set expires=now()-interval '1 minute'");
    await as(1);
    assert.equal((await get(1)).status,undefined);
    await save(1,card);
    await as(2);
    assert.equal((await get(1)).status,undefined);
    assert.equal((await get(1,"groups")).length,1);
    assert.equal((await get(1,"media")).length,1);
    await db.exec(`reset role; insert into upwave_chat.responses(id,user_id,hidden) values ('${id(6)}','${id(2)}',true);`);
    await as(2);
    assert.deepEqual(await get(1,"media"),[]);
    await as(3);
    assert.deepEqual(await get(1),{});
    await as(1);
    console.log("Profile SQL OK");
    const browser=await chromium.launch({channel:"msedge",headless:true});
    try {
        const page=await browser.newPage();
        page.setDefaultTimeout(3500);
        const errors=[];
        page.on("pageerror",e=>{console.error(e.message);errors.push(e.message)});
        await page.exposeFunction("row",uid=>one("select to_jsonb(p) from profiles p where id=$1",[uid]));
        await page.exposeFunction("rpc",async(name,args)=>{
            if(name==="upwave_status")return {data:[{online:true}]};
            assert.match(name,/^upwave_(portrait(_save)?|profile_details)$/);
            if(name==="upwave_portrait_save") args={p_user:args.p_user,p_changes:args.p_changes,p_settings:args.p_settings,p_card:args.p_card};
            const data=await one("select "+name+"("+Object.keys(args).map((_,i)=>"$"+(i+1)).join(",")+")",Object.values(args));
            return {data};
        });
        await page.route("**/*",route=>{
            if(route.request().url().startsWith("blob:"))return route.continue();
            const path=new URL(route.request().url()).pathname.slice(1)||"index.html";
            if(!/^(index.html|upwave.svg|(js|css)\/[\w./-]+)$/.test(path))return route.abort();
            let body=fs.readFileSync(path,"utf8");
            if(path==="index.html")body=body.replace(/<script[^>]*>[\s\S]*?<\/script>/g,"");
            if(path==="js/services/supabase.js")body=`export const supabase={rpc:window.rpc,
                auth:{getUser:async()=>({data:{user:{id:"${id(1)}"}}})},
                from:()=>({select:()=>({eq:(_,uid)=>({single:async()=>({data:await window.row(uid)})})})}),
                storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:"/upwave.svg"}})})}}`;
            return route.fulfill({body,contentType:path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":path.endsWith(".svg")?"image/svg+xml":"text/html"});
        });
        await page.goto("http://localhost");
        await page.evaluate(async uid=>{
            window.p=await import("/js/pages/profile.js");
            p.setProfileUser({id:uid},()=>{},()=>{});
            await p.openProfile();
        },id(1));
        const shot=async name=>{
            await page.waitForTimeout(270);
            const size=await page.evaluate(()=>[profileOverlay.clientWidth,profileOverlay.scrollWidth]);
            assert.equal(size[0],size[1]);
            await page.screenshot({path:require("path").join(require("os").tmpdir(),"upwave-"+name+".png")});
        };
        await shot("desktop");
        await page.click("#avatarTap");
        const session=await page.context().newCDPSession(page);
        await session.send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
        const pinch=async(type,d)=>session.send("Input.dispatchTouchEvent",{type,touchPoints:d?
            [{x:640-d,y:350,id:1},{x:640+d,y:350,id:2}]:[]});
        await page.waitForFunction(()=>viewerMedia.querySelector("img")?.naturalWidth>0);
        await pinch("touchStart",45);
        await pinch("touchMove",90);
        await pinch("touchMove",135);
        await pinch("touchEnd");
        assert.match(await page.locator("#viewerMedia img").evaluate(i=>i.style.transform),/scale/);
        await page.click("#viewerClose");
        assert.equal(await page.evaluate(()=>visualViewport.scale),1);
        await page.click("#avatarTap");
        assert.equal(await page.locator("#viewerMedia img").evaluate(i=>i.style.transform),"");
        await page.click("#viewerClose");
        await session.send("Emulation.setTouchEmulationEnabled",{enabled:false});
        await page.click("#profileEdit");
        await page.fill("#personalStatus","На стройке");
        await page.click("#guestPreview");
        assert.equal(await page.isVisible("#portraitStatus"),false);
        await page.click('[data-tab="appearanceFields"]');
        await shot("editor");
        await page.evaluate(async()=>{
            const canvas=document.createElement("canvas");
            canvas.width=640;
            canvas.height=360;
            const ctx=canvas.getContext("2d",{willReadFrequently:true});
            // A deterministic three-second WebM. WebP lossy frames contain VP8 keyframes.
            const uint=(n,length=1)=>Array.from({length},(_,i)=>Math.floor(n/256**(length-i-1))%256);
            const tag=(hex,...parts)=>{
                const body=parts.flat();
                const size=body.length<127?[128+body.length]:body.length<16383?uint(16384+body.length,2):uint(2097152+body.length,3);
                return [...hex.match(/../g).map(v=>parseInt(v,16)),...size,...body];
            };
            const str=text=>Array.from(new TextEncoder().encode(text));
            const head=tag("1a45dfa3",tag("4282",str("webm")),tag("4287",2),tag("4285",2));
            const duration=new ArrayBuffer(8);
            new DataView(duration).setFloat64(0,3000);
            const info=tag("1549a966",tag("2ad7b1",uint(1000000,3)),tag("4489",Array.from(new Uint8Array(duration))),
                tag("4d80",str("test")),tag("5741",str("test")));
            const track=tag("1654ae6b",tag("ae",tag("d7",1),tag("73c5",1),tag("83",1),tag("86",str("V_VP8")),
                tag("e0",tag("b0",uint(640,2)),tag("ba",uint(360,2)))));
            const blocks=[];
            for(let i=0;i<6;i++){
                ctx.fillStyle="black";
                ctx.fillRect(0,0,640,360);
                ctx.fillStyle="#477584";
                ctx.fillRect(0,60,640,240);
                ctx.fillStyle="white";
                ctx.fillRect(100*i,100,40,40);
                const webp=atob(canvas.toDataURL("image/webp",.8).split(",")[1]);
                const offset=webp.indexOf("VP8 ");
                if(offset<0)throw Error("Test requires VP8 "+JSON.stringify(webp.slice(0,36)));
                const length=webp.charCodeAt(offset+4)+256*webp.charCodeAt(offset+5);
                blocks.push(tag("a3",129,uint(i*500,2),128,Array.from(webp.slice(offset+8,offset+8+length),c=>c.charCodeAt(0))));
            }
            const segment=tag("18538067",info,track,tag("1f43b675",tag("e7",0),...blocks));
            const files=new DataTransfer();
            files.items.add(new File([new Uint8Array([...head,...segment])],"test.webm",{type:"video/webm"}));
            bannerFileInput.files=files.files;
            bannerFileInput.dispatchEvent(new Event("change"));
        });
        await page.waitForFunction(()=>!profileVideo.hidden || profileFileError.textContent,{},{timeout:14000});
        assert.equal(await page.textContent("#profileFileError"),"");
        await page.waitForFunction(()=>profileVideo.readyState>=2);
        await page.click("#profilePlayback");
        await page.locator("#zoom").fill("150");
        assert.match(await page.locator("#profileVideo").evaluate(v=>getComputedStyle(v).transform),/1\.5/);
        page.once("dialog",d=>d.accept());
        await page.click("#profileCancel");
        await page.click("#profileEdit");
        await page.fill("#personalStatus","На стройке");
        await page.click("#guestPreview");
        await page.click('[data-tab="appearanceFields"]');
        await page.setViewportSize({width:375,height:812});
        await page.evaluate(()=>document.documentElement.dataset.theme="light");
        await shot("mobile");
        await page.click("#guestPreview");
        await page.setViewportSize({width:320,height:640});
        await shot("small");
        await page.click('[data-tab="privacyFields"]');
        await page.click("#shareStatus");
        await page.click('[data-tab="personalFields"]');
        await page.fill("#profileName","Строитель");
        page.once("dialog",d=>d.dismiss());
        await page.click("#profileCancel");
        assert.equal(await page.isVisible("#profileForm"),true);
        await page.click("#profileSave");
        await page.waitForSelector("#profileEdit");
        assert.equal((await get(1)).status,"На стройке");
        await page.evaluate(uid=>p.openUserProfile(uid),id(2));
        await page.setViewportSize({width:375,height:812});
        await page.waitForSelector("#sharedList [data-icon]");
        await shot("guest");
        await page.click("#sharedMedia");
        await page.click("#sharedList [data-icon]");
        await page.click("#viewerClose");
        assert.deepEqual(errors,[]);
        await page.click("#avatarTap");
        await page.locator("#viewerMedia .photo-zoom").dblclick();
        assert.match(await page.locator("#viewerMedia img").evaluate(i=>i.style.transform),/scale/);
        await page.reload();
        assert.equal(await page.evaluate(()=>visualViewport.scale),1);
        assert.equal(await page.locator("#viewerMedia img").count(),0);
        console.log("Profile UI OK");
    }finally{await browser.close();}
}
test().catch(e=>{console.error(e.message,e.stack?.slice(0,550));process.exitCode=1}).finally(()=>db.close());
