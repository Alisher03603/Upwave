import { prepareMedia } from "../services/profileMedia.js";
import { saveProfile } from "../services/profileService.js";

const byId = id => document.getElementById(id);
const colors = [
    ["#ffffff", "Белый"], ["#67ebca", "Мята"], ["#6cc9ff", "Небо"],
    ["#b49aff", "Сирень"], ["#ff92b3", "Пион"], ["#ffc276", "Абрикос"]
];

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

// Берём небольшой срез палитры, чтобы даже большое фото не копировалось целиком.
function coverColor(source) {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 18;
    const context = canvas.getContext("2d");
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const sums = [0, 0, 0];
    let weight = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        const saturation = Math.max(r, g, b) - Math.min(r, g, b);
        const w = 1 + saturation * saturation / 256;
        weight += w;
        sums[0] += r * w;
        sums[1] += g * w;
        sums[2] += b * w;
    }
    if (!weight) return "#ffffff";
    const light = Math.max(0, 196 - Math.max(...sums) / weight);
    return "#" + sums.map(sum => Math.round(sum / weight + light).toString(16).padStart(2, "0")).join("");
}

function setupPalette(color, onChange) {
    const input = byId("frameColor");
    const palette = byId("profilePalette");
    const choices = [];
    function select(value) {
        input.value = value;
        byId("profileHero").style.setProperty("--frame-color", value);
        byId("matchCover").style.setProperty("--frame-color", value);
        for (const button of choices) {
            button.setAttribute("aria-pressed", String(button.value === value));
        }
        palette.lastElementChild.style.setProperty("--chosen", value);
    }
    for (const [value, label] of colors) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "frame-swatch";
        button.value = value;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.style.setProperty("--swatch", value);
        button.onclick = () => { select(value); onChange(); };
        choices.push(button);
        palette.insertBefore(button, palette.lastElementChild);
    }
    select(color.toLowerCase());
    input.oninput = () => select(input.value);
    const match = byId("matchCover");
    match.hidden = byId("profileBanner").hidden && byId("profileVideo").hidden;
    match.onclick = () => {
        const source = byId("profileVideo").hidden ? byId("profileBanner") : byId("profileVideo");
        const message = byId("profileFileError");
        if (source.tagName === "VIDEO" ? source.readyState < 2 : !source.naturalWidth) {
            message.textContent = "Обложка ещё загружается. Попробуйте через пару секунд.";
            return;
        }
        select(coverColor(source));
        message.textContent = "";
        onChange();
        byId("profilePreview").scrollIntoView({ block: "center" });
    };
}

export function mountEditor({ profile, showBanner, showAvatar, cancel, onSaved, stillOwner, updatePlayback }) {
    const editor = byId("profileEditor");
    editor.replaceChildren(byId("profileEditTemplate").content.cloneNode(true));
    editor.hidden = false;
    byId("profilePreview").append(byId("profileHero"));
    const form = byId("profileForm");
    const fields = byId("profileFields");
    const message = byId("profileFileError");
    const submit = byId("profileSave");
    const back = byId("profileCancel");
    const media = {};
    const active = () => form.isConnected && stillOwner();
    let dirty = false;

    function showSection(personal) {
        byId("showAppearance").setAttribute("aria-pressed", String(!personal));
        byId("showPersonal").setAttribute("aria-pressed", String(personal));
        byId("appearanceFields").hidden = personal;
        byId("personalFields").hidden = !personal;
        byId("profileOverlay").scrollTop = 0;
        updatePlayback();
    }
    byId("showAppearance").onclick = () => showSection(false);
    byId("showPersonal").onclick = () => showSection(true);
    byId("profileName").value = profile.displayName || "";
    byId("profileUsername").value = profile.username;
    const bio = byId("profileBio");
    bio.value = profile.bio;
    bio.oninput = () => { byId("bioCounter").textContent = bio.value.length + " / 160"; };
    bio.oninput();
    form.oninput = () => { dirty = true; };
    byId("profileName").oninput = event => {
        const name = event.target.value.trim() || profile.username;
        byId("profileDisplayName").textContent = name;
        byId("profileInitial").textContent = Array.from(name)[0].toUpperCase();
    };
    byId("profileUsername").oninput = event => {
        byId("profileHandle").textContent = "@" + event.target.value.trim().toLowerCase();
    };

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
        shareDay.disabled = !birth.value;
        shareCountry.disabled = !country.value;
        if (!birth.value) shareDay.checked = false;
        if (!country.value) shareCountry.checked = false;
    }
    birth.onchange = country.onchange = updateChoices;
    updateChoices();
    setupPalette(profile.frameColor, () => { dirty = true; });

    byId("settingsUnavailable").hidden = profile.supportsSettings;
    byId("privateFields").disabled = byId("frameFields").disabled = !profile.supportsSettings;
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
                const item = await prepareMedia(kind, file, profile.supportsSettings);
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
    back.onclick = cancel;
    // Открываем нужный раздел до показа браузером ошибки скрытого поля.
    form.addEventListener("invalid", event => {
        if (byId("personalFields").contains(event.target)) showSection(true);
    }, true);
    form.onsubmit = async event => {
        event.preventDefault();
        if (!active() || fields.disabled) return;
        const displayName = byId("profileName").value.trim();
        const username = byId("profileUsername").value.trim().toLowerCase();
        if (!displayName) {
            showSection(true);
            message.textContent = "Введите имя.";
            byId("profileName").focus();
            return;
        }
        const settings = profile.supportsSettings ? {
            frameColor: byId("frameColor").value,
            birthDate: birth.value || null,
            country: country.value || null,
            showBirthday: Boolean(birth.value && shareDay.checked),
            showCountry: Boolean(country.value && shareCountry.checked)
        } : undefined;
        message.textContent = "";
        busy(true, "Сохранение…");
        try {
            const saved = await saveProfile(profile, {
                displayName, username, bio: bio.value.trim(), settings
            }, media, active);
            if (active()) onSaved(saved);
        } catch (error) {
            if (active()) message.textContent = error.message;
        } finally {
            busy(false);
        }
    };
    byId("showAppearance").focus({ preventScroll: true });
    updatePlayback();

    return {
        get dirty() { return dirty; },
        get busy() { return fields.disabled; },
        get changedBanner() { return "banner" in media; },
        dispose() {
            byId("profileContent").prepend(byId("profileHero"));
            for (const item of Object.values(media)) {
                if (item) URL.revokeObjectURL(item.url);
            }
            editor.hidden = true;
            editor.replaceChildren();
        }
    };
}
