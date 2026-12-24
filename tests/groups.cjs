// Run with node tests/groups.cjs and @electric-sql/pglite in NODE_PATH. Never connects to hosted data.
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const db = new PGlite();
const uid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const one = async (q, a = []) => Object.values((await db.query(q, a)).rows[0])[0];
const as = (n) => db.exec("set role authenticated; set request.jwt.claim.sub='" + uid(n) + "'");
const action = (g, a, b = {}) => one("select public.upwave_group_action($1,$2,$3)", [g, a, b]);
const space = (g) => one("select public.upwave_group_space($1)", [g]);
const feed = (g, k) => one("select public.upwave_group_feed($1,$2)", [g, k]);
const chat = (g, a, b) => one("select public.upwave_chat_action($1,$2,$3)", [g, a, b]);
const send = (g) =>
    one(
        "insert into public.messages(chat_id,sender_id,content) values($1,auth.uid(),'Встречаемся в пятницу. Материалы на https://example.org') returning id",
        [g]
    );
async function test() {
    await db.exec(`
create role anon; create role authenticated;
create schema auth; create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub',true)::uuid$$;
create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table profiles(id uuid primary key,display_name text,username text,avatar_url text,role text);
create table chats(id uuid primary key default gen_random_uuid(),name text,description text,type text default 'direct',created_at timestamptz default now());
create table chat_members(chat_id uuid references chats on delete cascade,user_id uuid references profiles,joined_at timestamptz default now(),primary key(chat_id,user_id));
create table messages(id uuid primary key default gen_random_uuid(),chat_id uuid references chats on delete cascade,sender_id uuid references profiles,content text,created_at timestamptz default now());
grant usage on schema auth,storage to authenticated;
grant all on all tables in schema public to authenticated;
grant select,insert on storage.objects to authenticated;
insert into profiles values ${[1, 2, 3, 4].map((i) => "('" + uid(i) + "','Name" + i + "','user" + i + "',null,'" + (i === 1 ? "owner" : "user") + "')").join(",")};
insert into chats(id,name,type) values('${uid(8)}','Existing','group');
insert into chat_members(chat_id,user_id) select '${uid(8)}',id from profiles where role='owner';
`);
    for (const file of ["20261222000200_chat_tools", "20261223000100_group_spaces", "20261223000300_inbox", "20261223000600_upwave_shield", "20261223000700_shield_journal_filter", "20261224000100_navigator"]) {
        await db.exec(fs.readFileSync("supabase/migrations/" + file + ".sql", "utf8"));
    }
    await db.exec(fs.readFileSync("supabase/migrations/20261224000200_navigator_list.sql", "utf8"));
    await db.exec(`create schema realtime; create table realtime.messages(extension text);
        create function realtime.topic() returns text language sql as $$select ''::text$$;
        create table realtime.sent(topic text,payload jsonb);
        create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$insert into realtime.sent values($3,$1)$$;`);
    await db.exec(fs.readFileSync("supabase/migrations/20261225000200_chat_notifications.sql","utf8"));
    // The integration suite creates several fixture groups. Keep the production
    // defaults intact while allowing the fixture setup to exercise other RPCs.
    await db.exec("update upwave_shield.settings set group_limit=20, message_limit=100, search_limit=200, upload_limit=300");
    await db.exec("insert into profiles(id) values ('"+uid(42)+"')");
    await as(42);
    assert.equal((await one("select public.upwave_inbox()")).filter(c=>c.saved).length,1);
    await as(1);
    const inbox=(id=null,a='list',v='')=>one('select public.upwave_inbox($1,$2,$3)',[id,a,v]);
    const saved=(await inbox()).find(c=>c.saved).id;
    await send(saved);
    await inbox(saved,'pin');
    await inbox(saved,'filter','direct');
    await inbox(saved,'quiet','60');
    assert.equal((await inbox()).find(c=>c.saved).slot,1);
    assert.equal((await one("select public.upwave_saved('links')")).length,1);
    await as(2);
    assert.equal(await one("select count(*) from messages where chat_id=$1",[saved]),0);
    assert.deepEqual(await one("select public.upwave_saved('links')"),[]);
    await assert.rejects(inbox(saved,'pin'),/access_denied/);
    await assert.rejects(send(saved),/row-level/);
    await as(1);
    await inbox(saved,'clear');
    assert.deepEqual(await one("select public.upwave_saved('all')"),[]);
    await assert.rejects(inbox(saved,'remove'),/invalid_action/);
    assert.equal((await space(uid(8))).owner, uid(1));
    const { id: g } = await action(null, "create", { name: "Test" });
    const { token } = await action(g, "ticket", { hours: 24, uses: 3 });
    await as(2);
    await assert.rejects(space(g), /access_denied/);
    await assert.rejects(send(g), /row-level/);
    assert.equal((await action(null, "join", { token })).pending, true);
    await as(1);
    await action(g, "approve", { user: uid(2) });
    const direct = await one("select public.create_direct_chat($1)", [uid(2)]);
    assert.notEqual(direct, g);
    await inbox(g,"pin");
    await inbox(g,"up");
    assert.equal((await inbox()).find(c=>c.id===g).slot,1);
    await inbox(g,"down");
    await inbox(direct,"pin");
    await inbox(uid(8),"pin");
    const extra=(await action(null,"create",{name:"Extra"})).id;
    await inbox(extra,"pin");
    const overflow=(await action(null,"create",{name:"Overflow"})).id;
    await assert.rejects(inbox(overflow,"pin"),/pin_limit/);
    await inbox(extra,"archive");
    await inbox(overflow,"pin");
    await inbox(overflow,"unpin");
    await inbox(extra,"restore");
    await as(2);
    await one("select upwave_typing($1,true)",[direct]);
    await one("select upwave_typing($1,true)",[g]);
    await db.exec("reset role");
    assert.equal(await one("select count(*)::int from realtime.sent"),1);
    assert.equal(await one("select topic from realtime.sent"),"upwave-type:"+uid(1));
    await as(2);
    const original=await send(direct);
    const targets=mid=>one("select count(*)::int from upwave_push_targets($1)",[mid]);
    assert.equal(await targets(original),1);
    await as(1);
    await inbox(direct,"quiet","forever");
    await as(2);
    assert.equal(await targets(original),0);
    await as(1);
    await inbox(direct,"quiet","0");
    await as(2);
    await as(1);
    assert.equal((await inbox()).find(c=>c.id===direct).unread,1);
    await inbox(direct,"read");
    assert.equal((await inbox()).find(c=>c.id===direct).unread,0);
    await inbox(direct,"unread");
    assert.equal((await inbox()).find(c=>c.id===direct).marked,true);
    await chat(direct,"forward",{id:original,to:saved});
    assert.equal((await one("select public.upwave_saved('shared')")).length,1);
    await inbox(direct,"remove");
    assert.equal(await one("select count(*) from messages where chat_id=$1",[direct]),0);
    await as(2);
    assert.equal(await one("select count(*) from messages where chat_id=$1",[direct]),1);
    await as(1);
    await inbox(saved,"filter","all");
    const matrix = (await space(g)).matrix;
    await action(g, "access", { rights: matrix, access: "link", forwarding: false });
    await assert.rejects(
        action(g, "access", { rights: { ...matrix, member: ["moderate"] }, access: "link" }),
        /invalid_rights/
    );
    await as(3);
    await action(null, "join", { token });
    await as(2);
    await assert.rejects(action(g, "role", { user: uid(3), role: "admin" }), /access_denied/);
    await assert.rejects(feed(g, "journal"), /access_denied/);
    await assert.rejects(db.query("update public.chat_members set user_id=auth.uid()"), /permission/);
    const id = await send(g);
    await assert.rejects(chat(g, "pin", { id }), /access_denied/);
    await assert.rejects(chat(g, "forward", { id, to: direct }), /forward_disabled/);
    await assert.rejects(action(g, "edit", { name: "Wrong", accent: "mint" }), /access_denied/);
    await as(1);
    await action(g, "edit", {
        name: "Студия Upwave",
        accent: "mint",
        description: "Обсуждаем дизайн и собираем идеи для следующего релиза.",
        rules: "Публикуйте макеты вместе с описанием изменений."
    });
    await action(g, "access", { rights: matrix, access: "link", forwarding: true });
    await chat(g, "forward", { id, to: direct });
    const single = await action(g, "ticket", { hours: 1, uses: 1 });
    await action(g, "revoke", {
        id: (await space(g)).tickets.find((t) => t.left === 1 && new Date(t.expires) - Date.now() < 7200000)
            .id
    });
    await as(4);
    await assert.rejects(action(null, "join", { token: single.token }), /invalid_ticket/);
    await as(1);
    await action(g, "role", { user: uid(2), role: "moderator" });
    await as(2);
    await chat(g, "pin", { id });
    await assert.rejects(action(g, "kick", { user: uid(1) }), /access_denied/);
    await action(g, "mute", { user: uid(3), hours: 1 });
    await as(3);
    await assert.rejects(send(g), /row-level/);
    await assert.rejects(chat(g, "poll", { text: "?", options: ["a", "b"] }), /access_denied/);
    await as(2);
    await action(g, "mute", { user: uid(3), hours: 0 });
    await action(g, "restrict", { user: uid(3), deny: ["poll"] });
    await as(3);
    await assert.rejects(chat(g, "poll", { text: "?", options: ["a", "b"] }), /access_denied/);
    const m = await send(g);
    assert.equal(await targets(m),2);
    await as(1);
    await action(g,"notify",{alerts:"silent"});
    await as(3);
    assert.equal(await targets(m),1);
    await as(2);
    await action(g, "remove_message", { id: m });
    await action(g, "ban", { user: uid(3) });
    await as(3);
    await assert.rejects(action(null, "join", { token }), /invalid_ticket/);
    assert.equal(await one("select count(*)::int from messages where chat_id=$1", [g]), 0);
    await as(1);
    await action(g, "unban", { user: uid(3) });
    await action(g, "notify", { alerts: "silent" });
    assert.equal((await one("select public.upwave_group_index()")).find((x) => x.id === g).alerts, "silent");
    await chat(g, "poll", { text: "Когда проведём разбор макетов?", options: ["В среду", "В пятницу"] });
    const filePath = uid(1) + "/" + g + "/notes.txt";
    await db.query("insert into storage.objects(bucket_id,name,metadata) values('upwave-chat',$1,$2)", [
        filePath,
        { mimetype: "text/plain" }
    ]);
    await chat(g, "file", { name: "notes.txt", path: filePath });
    assert.equal((await feed(g, "files"))[0].filename, "notes.txt");
    await assert.rejects(chat(g, "file", { name: "test.exe", path: filePath }), /invalid_media/);
    assert.equal((await feed(g, "pulse")).days.length, 7);
    for (const k of ["links", "polls", "pins", "journal"]) assert.ok((await feed(g, k)).length);
    if (process.argv.includes("--browser")) {
        await require("./group-browser.cjs")({ one, g, user: uid(1) });
        await action(g, "edit", { name: "Wave", accent: "sky" });
    }
    await action(g, "edit", { name: "Wave", accent: "sky" });
    await action(g, "transfer", { user: uid(2) });
    await assert.rejects(action(g, "delete", { confirm: "Wave" }), /access_denied/);
    await action(g, "leave");
    await as(2);
    await action(g, "delete", { confirm: "Wave" });
    await assert.rejects(space(g), /access_denied/);
    console.log("Group migration, RPCs and RLS: OK");
}
test()
    .catch((e) => {
        console.error(e.message, e.position, e.where, e.detail);
        process.exitCode = 1;
    })
    .finally(() => db.close());
