import { icons } from "./portrait.js";
import { prepareUpload } from "../services/profileMedia.js";
import { saveProfile } from "../services/profileService.js";

const byId = id => document.getElementById(id);
// Региональные коды ISO 3166-1. Названия локализует браузер.
const regions = new Intl.DisplayNames(["ru"], { type: "region" });
const countryCodes = ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
    "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
    "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ " +
    "TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");

export function countryName(code) {
    return code && countryCodes.includes(code) ? regions.of(code) : "";
}

export function mountEditor({ profile, preview, showBanner, showAvatar, onSaved, stillOwner, updatePlayback }) {
    const editor = byId("profileEditor");
    editor.replaceChildren(byId("profileEditTemplate").content.cloneNode(true));
    editor.hidden = false;
    icons(editor);
    const form = byId("profileForm");
    const fields = byId("profileFields");
    const message = byId("profileFileError");
    const submit = byId("profileSave");
    const back = byId("profileCancel");
    const media = {};
    const active = () => form.isConnected && stillOwner();
    let dirty = false;

    const tabs = [...form.querySelectorAll("[data-tab]")];
    function showSection(id) {
        for (const tab of tabs) {
            tab.setAttribute("aria-pressed", String(tab.dataset.tab===id));
            byId(tab.dataset.tab).hidden=tab.dataset.tab!==id;
        }
        editor.scrollTop=0;
    }
    for(const tab of tabs) tab.onclick=()=>showSection(tab.dataset.tab);
    byId("profileName").value=profile.displayName || "";
    byId("profileUsername").value=profile.username;
    const bio=byId("profileBio");
    bio.value=profile.bio;
    const card=profile.card;
    const status=byId("personalStatus");
    const duration=byId("statusDuration");
    const valid=card.expires && Date.parse(card.expires)>Date.now();
    status.value=(!card.expires || valid) ? card.status : "";
    duration.options[0].hidden=!valid;
    duration.value=valid ? "-1" : "0";
    byId("personalInterests").value=card.interests;
    const styleKeys=["accent","shape","motif","x","y","zoom"];
    const privacy=["shareStatus","shareInterests","shareGroups","shareMedia"];
    for(const key of styleKeys) byId(key).value=card[key];
    for(const key of privacy) byId(key).checked=card[key];
    for(const set of form.querySelectorAll("[data-extended]")) set.disabled=!profile.extended;
    const counters=new Map();
    for(const input of form.querySelectorAll("[maxlength]")) {
        const count=document.createElement("small");
        count.className="portrait-count";
        input.before(count);
        counters.set(input,count);
    }
    const birth = byId("birthDate");
    const today = new Date();
    birth.max = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    birth.value = profile.birthDate || "";
    const country = byId("profileCountry");
    const collator = new Intl.Collator("ru");
    const options = countryCodes.map(code => new Option(countryName(code), code));
    country.append(...options.sort((a, b) => collator.compare(a.text, b.text)));
    country.value = profile.country || "";
    const shareDay = byId("showBirthday");
    const shareCountry = byId("showCountry");
    shareDay.checked = profile.showBirthday;
    shareCountry.checked = profile.showCountry;
    function updateChoices() {
        shareDay.disabled = !profile.supportsSettings || !birth.value;
        shareCountry.disabled = !profile.supportsSettings || !country.value;
        if (!birth.value) shareDay.checked = false;
        if (!country.value) shareCountry.checked = false;
    }
    birth.onchange = country.onchange = updateChoices;
    updateChoices();
    byId("settingsUnavailable").hidden = profile.extended;
    let guest=false;
    const guestButton=byId("guestPreview");
    function readCard(){
        const result={status:status.value.trim(), interests:byId("personalInterests").value.trim(), duration:Number(duration.value)};
        for(const key of styleKeys) result[key]=byId(key).type==="range"?Number(byId(key).value):byId(key).value;
        for(const key of privacy) result[key]=byId(key).checked;
        return result;
    }
    function refresh(){
        for(const [input,count] of counters) count.textContent=input.value.length+" / "+input.maxLength;
        const next=readCard();
        next.expires=next.duration<0?card.expires:next.duration?new Date(Date.now()+next.duration*60000).toISOString():null;
        preview({...profile,displayName:byId("profileName").value.trim(),username:byId("profileUsername").value.trim().toLowerCase(),
            bio:bio.value.trim(),country:country.value,birthDate:birth.value,showBirthday:shareDay.checked,
            showCountry:shareCountry.checked,card:next},guest);
        byId("cropControls").hidden=!("banner" in media?media.banner:profile.bannerPath);
        duration.disabled=!status.value.trim();
    }
    guestButton.onclick=()=>{
        guest=!guest;
        guestButton.setAttribute("aria-pressed",String(guest));
        refresh();
        byId("profileOverlay").scrollTop=0;
    };
    form.oninput=()=>{dirty=true;refresh();};
    byId("cropReset").onclick=()=>{
        byId("x").value=byId("y").value=50;
        byId("zoom").value=100;
        form.oninput();
    };
    for(const color of ["#e6a17b","#bf7c8c","#9294ca","#78a9ce","#83b398","#c4ab68"]){
        const b=document.createElement("button");
        b.type="button";
        b.style.background=color;
        b.setAttribute("aria-label","Акцент "+color);
        b.onclick=()=>{byId("accent").value=color;form.oninput();};
        byId("swatches").append(b);
    }
    refresh();
    byId("privateFields").disabled = !profile.supportsSettings;
    if (!profile.supportsSettings) {
        byId("bannerFileInput").accept = "image/jpeg,image/png,image/webp";
        byId("changeBannerButton").textContent = "Выбрать фото";
        byId("bannerHelp").textContent = "JPG, PNG или WebP до 5 МБ";
    }
    if (!profile.supportsBanner) {
        byId("changeBannerButton").disabled = true;
        byId("bannerHelp").textContent = "Обложки пока недоступны.";
    }

    function busy(value, text) {
        fields.disabled = back.disabled = submit.disabled = value;
        submit.textContent = value ? text : "Сохранить";
    }

    function bindFile(kind, exists) {
        const input = byId(kind + "FileInput");
        const label = kind === "avatar" ? "Avatar" : "Banner";
        const change = byId("change" + label + "Button");
        const remove = byId("remove" + label + "Button");
        remove.hidden = !exists;
        change.onclick = () => input.click();

        function replace(item) {
            if (media[kind]) URL.revokeObjectURL(media[kind].url);
            media[kind] = item;
            remove.hidden = !item;
            message.textContent = "";
            dirty = true;
            if (kind === "banner") {
                showBanner(item);
                byId("cropReset").onclick();
                byId("bannerSelection").textContent = item
                    ? (item.video ? "Живая обложка" : "Фото") + " · " + (item.file.size / 1048576).toFixed(1) + " МБ"
                    : "Будет использован стандартный фон";
            } else {
                showAvatar(item?.url);
            }
        }
        remove.onclick = () => replace(null);
        input.onchange = async () => {
            const file = input.files[0];
            input.value = "";
            if (!file || !active() || fields.disabled) return;
            message.textContent = "";
            busy(true, "Проверяем…");
            try {
                const item = await prepareUpload(kind, file, profile.supportsSettings);
                if (active()) replace(item);
                else URL.revokeObjectURL(item.url);
            } catch (error) {
                message.textContent = error.message;
            } finally {
                busy(false);
            }
        };
    }
    bindFile("avatar", profile.avatarUrl);
    bindFile("banner", profile.bannerPath);
    back.onclick = () => byId("profileClose").click();
    // Открываем нужный раздел до показа браузером ошибки скрытого поля.
    form.addEventListener("invalid", event => {
        if (byId("personalFields").contains(event.target)) showSection("personalFields");
    }, true);
    form.onsubmit = async event => {
        event.preventDefault();
        if (!active() || fields.disabled) return;
        const displayName = byId("profileName").value.trim();
        const username = byId("profileUsername").value.trim().toLowerCase();
        if (!displayName) {
            showSection("personalFields");
            message.textContent = "Введите имя.";
            byId("profileName").focus();
            return;
        }
        const settings = profile.supportsSettings ? {
            birthDate: birth.value || null,
            country: country.value || null,
            showBirthday: Boolean(birth.value && shareDay.checked),
            showCountry: Boolean(country.value && shareCountry.checked)
        } : undefined;
        message.textContent = "";
        busy(true, "Сохранение…");
        try {
            const saved = await saveProfile(profile, {
                displayName, username, bio: bio.value.trim(), settings, card:readCard()
            }, media, active);
            if (active()) onSaved(saved);
        } catch (error) {
            if (active()) message.textContent = error.message;
        } finally {
            busy(false);
        }
    };
    guestButton.focus({ preventScroll: true });
    updatePlayback();

    return {
        get dirty() { return dirty; },
        get busy() { return fields.disabled; },
        get changedBanner() { return "banner" in media; },
        dispose() {
            for (const item of Object.values(media)) {
                if (item) URL.revokeObjectURL(item.url);
            }
            editor.hidden = true;
            editor.replaceChildren();
        }
    };
}
