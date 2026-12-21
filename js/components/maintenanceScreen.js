
import {
    unlockMaintenanceAdmin
} from "../services/maintenanceService.js";

let maintenanceScreen = null;
let countdownInterval = null;
let completionHandled = false;
let unlockInProgress = false;
let activeUnlockCallback = null;

/* ==============================
   СОЗДАНИЕ ЭКРАНА
============================== */

function createMaintenanceScreen() {
    if (maintenanceScreen) {
        return maintenanceScreen;
    }

    maintenanceScreen = document.createElement("section");

    maintenanceScreen.className = "maintenance-screen";
    maintenanceScreen.id = "maintenanceScreen";
    maintenanceScreen.hidden = true;

    maintenanceScreen.innerHTML = `
        <div class="maintenance-background">
            <div class="maintenance-background-glow"></div>
            <div class="maintenance-background-grid"></div>
        </div>

        <main class="maintenance-card">

            <header class="maintenance-topbar">
                <div class="maintenance-brand">
                    <div class="maintenance-logo">
                        <span>U</span>
                    </div>

                    <span class="maintenance-brand-name">
                        UPWAVE
                    </span>
                </div>

                <span class="maintenance-version">
                    SYSTEM UPDATE
                </span>
            </header>

            <div class="maintenance-visual">
                <div class="maintenance-loader">
                    <div class="maintenance-loader-ring"></div>

                    <div class="maintenance-loader-core">
                        <span>U</span>
                    </div>
                </div>
            </div>

            <section class="maintenance-heading">

                <span class="maintenance-label">
                    ТЕХНИЧЕСКОЕ ОБСЛУЖИВАНИЕ
                </span>

                <h1>
                    Мы скоро<br>
                    <span>вернёмся.</span>
                </h1>

                <p>
                    Сейчас Upwave проходит техническое обслуживание.
                    Мы работаем над улучшением сервиса.
                </p>

            </section>

            <div class="maintenance-progress">
                <span class="maintenance-progress-text">
                    Выполняется техническое обслуживание
                </span>
            </div>

            <section class="maintenance-countdown-container">

                <span class="maintenance-countdown-label">
                    ПРЕДПОЛАГАЕМОЕ ЗАВЕРШЕНИЕ
                </span>

                <div
                    class="maintenance-countdown"
                    id="maintenanceCountdown"
                    aria-live="off"
                >
                    00:00:00
                </div>

                <div class="maintenance-countdown-units">
                    <span>ЧАСЫ</span>
                    <span>МИНУТЫ</span>
                    <span>СЕКУНДЫ</span>
                </div>

            </section>

            <div class="maintenance-note">
                <p>
                    Мы скоро вернёмся. Спасибо за терпение.
                </p>
            </div>

            <form class="maintenance-admin" id="maintenanceAdminForm">

                <div class="maintenance-admin-heading">
                    <div class="maintenance-admin-heading-text">
                        <h2>Доступ администратора</h2>

                        <p>
                            Вход для управления обслуживанием
                        </p>
                    </div>
                </div>

                <label
                    class="maintenance-admin-label"
                    for="maintenanceAdminCode"
                >
                    Четырёхзначный код
                </label>

                <input
                    class="maintenance-admin-input"
                    id="maintenanceAdminCode"
                    type="password"
                    inputmode="numeric"
                    pattern="[0-9]{4}"
                    maxlength="4"
                    autocomplete="off"
                    placeholder="••••"
                    aria-label="Четырёхзначный код администратора"
                    required
                >

                <p
                    class="maintenance-admin-message"
                    id="maintenanceAdminMessage"
                    aria-live="polite"
                ></p>

                <button
                    class="maintenance-admin-button"
                    id="maintenanceAdminButton"
                    type="submit"
                >
                    <span>Разблокировать доступ</span>
                </button>

            </form>

            <footer class="maintenance-footer">
                <span class="maintenance-footer-line"></span>
                <span>UPWAVE © 2026</span>
                <span class="maintenance-footer-line"></span>
            </footer>

        </main>
    `;

    document.body.appendChild(maintenanceScreen);

    initAdminUnlock();

    return maintenanceScreen;
}

/* ==============================
   АДМИНИСТРАТИВНАЯ РАЗБЛОКИРОВКА
============================== */

function initAdminUnlock() {
    const form = document.getElementById(
        "maintenanceAdminForm"
    );

    const input = document.getElementById(
        "maintenanceAdminCode"
    );

    const button = document.getElementById(
        "maintenanceAdminButton"
    );

    const buttonText = button.querySelector("span");

    const message = document.getElementById(
        "maintenanceAdminMessage"
    );

    input.addEventListener("input", () => {
        input.value = input.value
            .replace(/\D/g, "")
            .slice(0, 4);

        message.textContent = "";
        message.classList.remove("success");
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (unlockInProgress) return;

        const code = input.value.trim();

        if (!/^\d{4}$/.test(code)) {
            message.textContent = "Введите четыре цифры.";
            return;
        }

        unlockInProgress = true;

        button.disabled = true;
        buttonText.textContent = "Проверка кода...";

        message.textContent = "";
        message.classList.remove("success");

        try {
            await unlockMaintenanceAdmin(code);

            message.textContent = "Доступ подтверждён.";
            message.classList.add("success");

            input.value = "";

            const callback = activeUnlockCallback;

            hideMaintenanceScreen();

            if (typeof callback === "function") {
                callback();
            }

        } catch (error) {
            console.error(
                "Ошибка разблокировки обслуживания:",
                error
            );

            message.textContent =
                error.message || "Не удалось проверить код.";

            input.select();

        } finally {
            unlockInProgress = false;

            button.disabled = false;
            buttonText.textContent = "Разблокировать доступ";
        }
    });
}

/* ==============================
   ФОРМАТИРОВАНИЕ ВРЕМЕНИ
============================== */

function formatCountdown(milliseconds) {
    const totalSeconds = Math.max(
        0,
        Math.ceil(milliseconds / 1000)
    );

    const hours = Math.floor(totalSeconds / 3600);

    const minutes = Math.floor(
        (totalSeconds % 3600) / 60
    );

    const seconds = totalSeconds % 60;

    return [
        String(hours).padStart(2, "0"),
        String(minutes).padStart(2, "0"),
        String(seconds).padStart(2, "0")
    ].join(":");
}

/* ==============================
   ПОКАЗ ЭКРАНА
============================== */

export function showMaintenanceScreen(
    endsAt,
    onComplete,
    onUnlock
) {
    const screen = createMaintenanceScreen();

    const endTimestamp = Date.parse(endsAt);

    if (!Number.isFinite(endTimestamp)) {
        return;
    }

    if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
    }

    completionHandled = false;
    unlockInProgress = false;

    activeUnlockCallback = onUnlock;

    const button = document.getElementById(
        "maintenanceAdminButton"
    );

    const buttonText = button.querySelector("span");

    const message = document.getElementById(
        "maintenanceAdminMessage"
    );

    const input = document.getElementById(
        "maintenanceAdminCode"
    );

    button.disabled = false;
    buttonText.textContent = "Разблокировать доступ";

    message.textContent = "";
    message.classList.remove("success");

    input.value = "";

    screen.hidden = false;
    screen.style.display = "flex";

    document.body.classList.add("maintenance-active");

    const countdown = document.getElementById(
        "maintenanceCountdown"
    );

    function updateCountdown() {
        const remaining = endTimestamp - Date.now();

        if (remaining <= 0) {
            countdown.textContent = "00:00:00";

            if (countdownInterval) {
                clearInterval(countdownInterval);
                countdownInterval = null;
            }

            hideMaintenanceScreen();

            if (!completionHandled) {
                completionHandled = true;

                if (typeof onComplete === "function") {
                    onComplete();
                }
            }

            return;
        }

        countdown.textContent = formatCountdown(remaining);
    }

    updateCountdown();

    if (!completionHandled) {
        countdownInterval = setInterval(
            updateCountdown,
            1000
        );
    }
}

/* ==============================
   СКРЫТИЕ ЭКРАНА
============================== */

export function hideMaintenanceScreen() {
    if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
    }

    if (maintenanceScreen) {
        maintenanceScreen.hidden = true;
        maintenanceScreen.style.display = "none";
    }

    document.body.classList.remove("maintenance-active");
}
