const memberForms = new Intl.PluralRules("ru");

// Цвет закреплён за диалогом и не зависит от его места в списке.
export function chatTone(id) {
    let hash = 0;
    for (const character of String(id)) {
        hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
    }
    return ["lagoon", "mint", "iris", "sky", "apricot"][hash % 5];
}

export function chatSubtitle(chat) {
    if (chat.saved) return "Личные материалы · Открыть коллекцию";
    if (chat.type !== "group") return chat.username ? "@" + chat.username : "";
    const count = chat.groupCount ?? chat.members?.length;
    if (!count) return chat.status || "Групповой чат";
    const form = memberForms.select(count);
    const noun = { one: "участник", few: "участника" }[form] || "участников";
    return count + " " + noun;
}
