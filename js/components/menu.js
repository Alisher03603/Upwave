
import { openProfile } from "../pages/profile.js";

export function initMenu(currentUser) {
    const button = document.getElementById("menuButton");
    const popup = document.getElementById("menuPopup");
    const profileButton = document.getElementById("profileButton");

    // Меню доступно только владельцу
    if (currentUser?.role !== "owner") {
        button.hidden = true;
        popup.hidden = true;
        return;
    }

    button.hidden = false;

    function closeMenu() {
        popup.hidden = true;
        button.setAttribute("aria-expanded", "false");
    }

    button.addEventListener("click", event => {
        event.stopPropagation();

        popup.hidden = !popup.hidden;

        button.setAttribute(
            "aria-expanded",
            String(!popup.hidden)
        );
    });

    popup.addEventListener("click", event => {
        event.stopPropagation();
    });

    document.addEventListener("click", closeMenu);

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeMenu();
        }
    });

    profileButton.addEventListener("click", () => {
        closeMenu();
        openProfile();
    });
}
