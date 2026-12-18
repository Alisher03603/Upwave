
export function initTheme() {
    const button = document.getElementById("themeButton");

    const moonIcon = `
        <svg viewBox="0 0 24 24" width="21" height="21"
             fill="none" stroke="currentColor" stroke-width="1.8"
             stroke-linecap="round" stroke-linejoin="round">
            <path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5
                     8.5 8.5 0 1 0 20.5 15.5Z"/>
        </svg>
    `;

    const sunIcon = `
        <svg viewBox="0 0 24 24" width="21" height="21"
             fill="none" stroke="currentColor" stroke-width="1.8"
             stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2v2"/>
            <path d="M12 20v2"/>
            <path d="m4.93 4.93 1.42 1.42"/>
            <path d="m17.65 17.65 1.42 1.42"/>
            <path d="M2 12h2"/>
            <path d="M20 12h2"/>
            <path d="m4.93 19.07 1.42-1.42"/>
            <path d="m17.65 6.35 1.42-1.42"/>
        </svg>
    `;

    function updateIcon(theme) {
        button.innerHTML = theme === "dark"
            ? sunIcon
            : moonIcon;

        button.title = theme === "dark"
            ? "Светлая тема"
            : "Тёмная тема";
    }

    const savedTheme = localStorage.getItem("upwave-theme") || "dark";

    document.documentElement.dataset.theme =
        savedTheme === "light" ? "light" : "dark";

    updateIcon(document.documentElement.dataset.theme);

    button.addEventListener("click", () => {
        const currentTheme = document.documentElement.dataset.theme;

        const newTheme = currentTheme === "dark"
            ? "light"
            : "dark";

        document.documentElement.dataset.theme = newTheme;

        localStorage.setItem("upwave-theme", newTheme);

        updateIcon(newTheme);
    });
}
