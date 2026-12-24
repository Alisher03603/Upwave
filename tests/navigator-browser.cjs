const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");

module.exports = async function testNavigator(page) {
    const click = selector => page.locator(selector).first().click();
    const shot = name => page.screenshot({path:path.join(os.tmpdir(),"upwave-atlas-"+name+".png"),animations:"disabled"});
    await page.setViewportSize({width:1280,height:760});
    await page.locator("#navigatorButton").hover();
    assert.equal(await page.locator("#navigatorButton").evaluate(b=>getComputedStyle(b).transform),"none");
    await click("#navigatorButton");
    assert.ok(await page.isHidden(".at-add"));
    await page.getByText("Здесь пока нет отметок",{exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await page.evaluate(async () => {
        window.roleForMap("owner");
        for (const [title,category,x,z] of [
            ["Северная крепость","build",-720,-340],["Долина","city",280,118],
            ["Дом на берегу","base",710,-450],["Главный портал","portal",-440,325],
            ["Пшеничные поля","farm",-60,-245]
        ]) {
            const result = await window.rpc("upwave_navigator_manage",{p_action:"create",p_id:null,
                p_values:{title,category,x,y:64,z,dimension:"overworld"}});
            if(result.error) throw Error(result.error.message);
        }
    });
    await click("#navigatorButton");
    await page.waitForSelector(".at-marker");
    for(const [width,theme] of [[1280,"dark"],[390,"light"],[320,"dark"],[760,"light"]]){
        await page.setViewportSize({width,height:width===320?570:760});
        await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
        await shot(width);
        assert.ok(await page.locator(".atlas,.at-panel,.at-top,.at-filters").evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)));
    }
    await page.setViewportSize({width:390,height:740});
    await click(".at-expand");
    await click(".at-plus");
    await click(".at-fit");
    await click(".at-marker");
    await page.waitForSelector(".at-detail");
    await shot("detail");
    await click(".at-return");
    await click(".at-add");
    await page.fill('[name=title]', 'Дом "У реки"');
    for(const k of ["x","y","z"])await page.fill(".at-sheet [name="+k+"]","12");
    await click(".at-sheet .at-primary");
    await page.locator(".at-detail h2").getByText('Дом "У реки"').waitFor();
    await click(".at-edit");
    assert.equal(await page.inputValue(".at-sheet [name=title]"),'Дом "У реки"');
    await page.fill(".at-sheet [name=title]","Причал");
    await click(".at-sheet .at-primary");
    await page.locator(".at-detail h2").getByText("Причал").waitFor();
    await click(".at-detail .at-star");
    await page.waitForSelector('.at-detail .at-star[aria-pressed=true]');
    await click(".at-share");
    await click(".at-recipients button");
    await page.waitForFunction(()=>window.sentPlace?.content.includes("Причал"));
    await click(".at-return");
    await click(".at-favorites");
    assert.equal(await page.locator(".at-open").count(),1);
    await click(".at-open");
    page.once("dialog",d=>d.accept());
    await click(".at-delete");
    await page.getByText("Совпадений нет",{exact:true}).waitFor();
    await click("[data-world=nether]");
    await page.getByText("Здесь пока нет отметок",{exact:true}).waitFor();
    await click(".at-back");
    await page.evaluate(()=>window.roleForMap("user"));
    console.log("Navigator UI: OK");
};
