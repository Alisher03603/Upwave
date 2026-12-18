
import { openProfile } from "../pages/profile.js";

export function initMenu() {
    const button = document.getElementById("menuButton");
    const popup = document.getElementById("menuPopup");
    const profileButton = document.getElementById("profileButton");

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
