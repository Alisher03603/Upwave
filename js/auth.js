import { supabase } from "./services/supabase.js";

/* ==============================
   ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
============================== */

function showMessage(element, message, type = "error") {
    element.textContent = message;
    element.className = `auth-message ${type}`;
}

function clearMessage(element) {
    element.textContent = "";
    element.className = "auth-message";
}

function setLoading(button, loading, normalText) {
    button.disabled = loading;
    button.textContent = loading ? "Подождите..." : normalText;
}

async function getFunctionErrorMessage(error) {
    try {
        const response = error?.context;

        if (response && typeof response.clone === "function") {
            const result = await response.clone().json();

            if (typeof result?.error === "string") return result.error;
            if (typeof result?.message === "string") return result.message;
        }
    } catch {
        // Используем запасное сообщение
    }

    return error?.message || "Ошибка соединения с сервером.";
}

function resetPasswordToggle(inputId) {
    const input = document.getElementById(inputId);
    const toggle = document.querySelector(
        `[data-password-toggle="${inputId}"]`
    );

    if (input) input.type = "password";

    if (toggle) {
        toggle.setAttribute("aria-label", "Показать пароль");
        toggle.setAttribute("aria-pressed", "false");
        toggle.blur();
    }
}

/* ==============================
   ПЕРЕКЛЮЧЕНИЕ ФОРМ
============================== */

function initFormSwitching() {
    const loginForm = document.getElementById("loginForm");
    const registerForm = document.getElementById("registerForm");

    document.getElementById("showRegister").addEventListener("click", () => {
        loginForm.hidden = true;
        registerForm.hidden = false;

        clearMessage(document.getElementById("loginMessage"));
        clearMessage(document.getElementById("registerMessage"));
    });

    document.getElementById("showLogin").addEventListener("click", () => {
        registerForm.hidden = true;
        loginForm.hidden = false;

        clearMessage(document.getElementById("loginMessage"));
        clearMessage(document.getElementById("registerMessage"));
    });
}

/* ==============================
   ПОКАЗ / СКРЫТИЕ ПАРОЛЯ
============================== */

function initPasswordToggles() {
    document.querySelectorAll("[data-password-toggle]").forEach((button) => {
        button.addEventListener("click", () => {
            const input = document.getElementById(
                button.dataset.passwordToggle
            );

            if (!input) return;

            const isVisible = input.type === "text";
            input.type = isVisible ? "password" : "text";

            button.setAttribute(
                "aria-label",
                isVisible ? "Показать пароль" : "Скрыть пароль"
            );

            button.setAttribute("aria-pressed", String(!isVisible));

            // Убираем застрявший фокус с кнопки после нажатия.
            button.blur();
        });
    });
}

/* ==============================
   РЕГИСТРАЦИЯ
============================== */

function initRegistration() {
    const form = document.getElementById("registerForm");
    const button = document.getElementById("registerSubmit");
    const message = document.getElementById("registerMessage");

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage(message);

        // Значение отправляется без символа @ — так же, как и раньше.
        const username = document.getElementById("registerUsername").value.trim();
        const displayName = document.getElementById("registerDisplayName").value.trim();
        const password = document.getElementById("registerPassword").value;
        const inviteCode = document.getElementById("registerInviteCode").value.trim();

        setLoading(button, true, "Создать аккаунт");

        try {
            const { data, error } = await supabase.functions.invoke("bright-api", {
                body: {
                    action: "register",
                    username,
                    displayName,
                    password,
                    inviteCode
                }
            });

            if (error) {
                throw new Error(await getFunctionErrorMessage(error));
            }

            if (!data?.success) {
                throw new Error(data?.error || "Не удалось создать аккаунт.");
            }

            // Сохраняем код восстановления в отдельном блоке.
            document.getElementById("recoveryBox")?.remove();

            if (data.recoveryCode) {
                const recoveryBox = document.createElement("div");
                recoveryBox.className = "auth-warning";
                recoveryBox.id = "recoveryBox";

                const title = document.createElement("strong");
                title.textContent = "Твой код восстановления";

                const code = document.createElement("p");
                code.textContent = data.recoveryCode;
                code.style.fontWeight = "700";
                code.style.overflowWrap = "anywhere";
                code.style.userSelect = "all";

                const warning = document.createElement("p");
                warning.textContent =
                    "Сохрани этот код в надёжном месте. Он показывается только один раз. Никому его не отправляй.";

                recoveryBox.append(title, code, warning);

                const authCard = form.parentElement;
                authCard.insertBefore(recoveryBox, form);
            }

            // Очищаем регистрацию и сбрасываем видимость пароля.
            form.reset();
            resetPasswordToggle("registerPassword");

            // Переключаемся на вход.
            form.hidden = true;

            const loginForm = document.getElementById("loginForm");
            loginForm.hidden = false;

            // Подставляем юзернейм в поле входа.
            document.getElementById("loginUsername").value = username;

            showMessage(
                document.getElementById("loginMessage"),
                "Аккаунт успешно создан! Теперь войди в Upwave.",
                "success"
            );

        } catch (error) {
            showMessage(message, error.message || "Произошла ошибка.");
        } finally {
            setLoading(button, false, "Создать аккаунт");
        }
    });
}

/* ==============================
   АВТОРИЗАЦИЯ
============================== */

function initLogin(onAuthenticated) {
    const form = document.getElementById("loginForm");
    const button = document.getElementById("loginSubmit");
    const message = document.getElementById("loginMessage");

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage(message);

        const username = document.getElementById("loginUsername").value.trim();
        const password = document.getElementById("loginPassword").value;

        setLoading(button, true, "Войти");

        try {
            const { data, error } = await supabase.functions.invoke("bright-api", {
                body: {
                    action: "login",
                    username,
                    password
                }
            });

            if (error) {
                throw new Error(await getFunctionErrorMessage(error));
            }

            if (!data?.success || !data?.session) {
                throw new Error(data?.error || "Не удалось выполнить вход.");
            }

            const { error: sessionError } = await supabase.auth.setSession({
                access_token: data.session.access_token,
                refresh_token: data.session.refresh_token
            });

            if (sessionError) {
                throw sessionError;
            }

            onAuthenticated(data.user);

        } catch (error) {
            showMessage(message, error.message || "Произошла ошибка.");
        } finally {
            setLoading(button, false, "Войти");
        }
    });
}

/* ==============================
   ЗАПУСК
============================== */

export function initAuth(onAuthenticated) {
    initRecovery();
    initFormSwitching();
    initPasswordToggles();
    initRegistration();
    initLogin(onAuthenticated);
}

function initRecovery() {
    const form = document.getElementById("recoverForm");
    const login = document.getElementById("loginForm");
    const output = document.getElementById("nextRecoveryCode");
    const message = document.getElementById("recoverMessage");
    const cancel = document.getElementById("cancelRecovery");
    const submit = form.querySelector("button[type=submit]");
    const notice = document.getElementById("loginMessage");

    function close() {
        form.reset();
        output.textContent = "";
        form.hidden = true;
        login.hidden = false;
        document.getElementById("loginPassword").value = "";
        resetPasswordToggle("loginPassword");
        clearMessage(notice);
    }

    cancel.addEventListener("click", close);
    document.getElementById("showRecovery").addEventListener("click", () => {
        document.getElementById("recoveryBox")?.remove();
        clearMessage(message);
        output.textContent = Array.from(crypto.getRandomValues(new Uint8Array(24)),
            byte => byte.toString(16).padStart(2, "0")).join("");
        login.hidden = true;
        form.hidden = false;
        form.elements.code.focus();
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (submit.disabled) return;
        const password = form.elements.password.value;
        if (password !== form.elements.confirmation.value) {
            showMessage(message, "Пароли не совпадают.");
            return;
        }
        clearMessage(message);
        cancel.disabled = true;
        setLoading(submit, true, "Сменить пароль");
        try {
            const { data, error } = await supabase.functions.invoke("bright-api", {
                body: {
                    action: "recover", password,
                    code: form.elements.code.value.toLowerCase(),
                    replacement: output.textContent
                }
            });
            if (error?.context?.status === 400) {
                showMessage(message, await getFunctionErrorMessage(error));
                return;
            }
            if (error || !data?.success) throw new Error();
            close();
            document.getElementById("loginUsername").value = data.username || "";
            showMessage(notice, "Пароль изменён. Войдите с новым паролем.", "success");
        } catch {
            showMessage(message, "Сохраните оба кода. Проверьте вход с новым паролем. Если он не работает, откройте восстановление заново и попробуйте новый код, затем старый.");
        } finally {
            cancel.disabled = false;
            setLoading(submit, false, "Сменить пароль");
        }
    });
}
