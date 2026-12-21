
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
        <div class="maintenance-card">

            <div class="maintenance-logo">
                <span>U</span>
            </div>

            <div class="maintenance-loader">
                <div class="maintenance-loader-ring"></div>
                <div class="maintenance-loader-core"></div>
            </div>

            <div class="maintenance-heading">
                <span class="maintenance-label">UPWAVE</span>

                <h1>Технические работы</h1>

                <p>
                    Мы проводим техническое обслуживание,
                    чтобы сделать Upwave ещё лучше.
                </p>
            </div>

            <div class="maintenance-progress">
                <div class="maintenance-progress-dot"></div>
                <span>Работы уже выполняются</span>
            </div>

            <div class="maintenance-countdown-container">

                <span class="maintenance-countdown-label">
                    Ожидаемое завершение через
                </span>

                <div
                    class="maintenance-countdown"
                    id="maintenanceCountdown"
                    aria-live="off"
                >
                    00:00:00
                </div>

                <span class="maintenance-countdown-caption">
                    Часы : минуты : секунды
                </span>

            </div>

            <div class="maintenance-footer">
                Спасибо за терпение
            </div>

            <form class="maintenance-admin" id="maintenanceAdminForm">

                <div class="maintenance-admin-heading">
                    <span class="maintenance-admin-icon">⌑</span>

                    <div>
                        <h2>Ты администратор?</h2>
                        <p>
                            Введи четырёхзначный код для доступа.
                        </p>
                    </div>
                </div>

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
                    Разблокировать доступ
                </button>

            </form>

        </div>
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
        button.textContent = "Проверка кода...";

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
            button.textContent = "Разблокировать доступ";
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

    const message = document.getElementById(
        "maintenanceAdminMessage"
    );

    const input = document.getElementById(
        "maintenanceAdminCode"
    );

    button.disabled = false;
    button.textContent = "Разблокировать доступ";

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
