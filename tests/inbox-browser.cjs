const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");

module.exports = async function testInbox(page) {
    const dates = await page.evaluate(async () => {
        const { inboxTime } = await import("/js/components/chatList.js");
        const now = new Date(2026, 0, 5, 0, 2);
        return [5, 4, 3, -2].map(day => inboxTime(new Date(2026, 0, day, 0, 1), now));
    });
    assert.deepEqual(dates, ["00:01", "Вчера", "сб", "29.12.25"]);
    await page.evaluate(() => {
        const ago = days => {
            const d = new Date();
            d.setDate(d.getDate() - days);
            return d.toISOString();
        };
        const rows = [
            { name: "Команда сервера", type: "group", slot: 1, unread: 3, lastMessage: "Строим мост у вокзала?" },
            { name: "Избранное", saved: true, avatarUrl: "upwave.svg", slot: 2, lastMessage: "База · 128 64 −205" },
            { name: "Тимур", userId: "visible", unread: 1, lastMessage: "Зайду через пару минут" },
            { name: "Новости сервера", type: "group", channel: true, unread: 5, lastMessage: "Карта обновлена" },
            { name: "Амина", userId: "hidden", lastMessage: "До завтра!" },
            { name: "Антон", userId: "blocked", blocked: true },
            ...Array.from({ length: 12 }, (_, i) => ({ name: "Группа " + (i + 1), type: "group" }))
        ];
        window.previewInbox(rows.map((row, i) => ({
            id: String(i), type: "direct", lastMessageAt: row.lastMessage ? ago(i === 4 ? 10 : i) : null, ...row
        })));
    });
    const tabs = page.locator("#inboxTabs");
    const pane = page.locator(".sidebar-section");
    const search = page.locator("#searchInput");
    const items = page.locator(".chat-item");
    await page.waitForSelector('[data-peer="visible"] .chat-online');
    await page.waitForFunction(() => window.statusRequests.includes("hidden"));
    assert.equal(await page.locator(".chat-online").count(), 1);
    assert.equal(await page.locator(".chat-portrait:has(.ib-icon) img").getAttribute("src"), "upwave.svg");
    assert.equal(await items.nth(5).locator(".chat-item-bottom").count(), 0);
    assert.equal(await page.locator("#notificationsButton").count(),0);
    const signal=(sender,active)=>page.evaluate(payload=>window.incomingTyping({payload}),{chat:"2",sender,active});
    const preview=items.nth(2).locator(".chat-item-message");
    await signal("other",true);
    assert.equal(await preview.textContent(),"Зайду через пару минут");
    await signal("visible",true);
    assert.equal(await preview.textContent(),"печатает…");
    await signal("visible",false);
    assert.equal(await preview.textContent(),"Зайду через пару минут");
    assert.deepEqual(await tabs.locator("span").allTextContents(), ["9", "1", "3", "5"]);
    for (const [width, theme] of [[390, "dark"], [320, "light"], [701, "dark"], [1440, "light"]]) {
        await page.setViewportSize({ width, height: 720 });
        await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
        await page.waitForFunction(() => {
            const tab = document.querySelector("#inboxTabs [aria-pressed=true]");
            return parseInt(tab.parentElement.style.getPropertyValue("--tab-width")) === tab.offsetWidth;
        });
        for (const box of [tabs, pane]) assert.ok(await box.evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.locator(".sidebar").screenshot({ path: path.join(os.tmpdir(), "upwave-inbox-" + width + ".png"), animations: "disabled" });
    }
    await search.fill("Тимур");
    await page.waitForFunction(() => document.querySelectorAll(".chat-item").length === 1);
    await page.click("#clearSearch");
    assert.equal(await items.count(), 18);
    assert.ok(await search.evaluate(el => document.activeElement === el));
    await search.fill("Тимур");
    await search.fill("Амина");
    await page.waitForFunction(() => document.querySelectorAll(".chat-item").length === 1);
    assert.equal(await items.locator(".chat-item-name").textContent(), "Амина");
    await search.fill("Запрос");
    await search.press("Escape");
    assert.equal(await search.inputValue(), "");
    await pane.evaluate(el => el.scrollTop = 200);
    await page.waitForSelector(".sidebar-section.scrolling");
    await page.waitForSelector(".sidebar-section.scrolling", {state: "detached"});
    assert.deepEqual(await page.evaluate(() => window.statusRequests.sort()), ["hidden", "visible"]);
    console.log("Inbox UI: OK");
};
