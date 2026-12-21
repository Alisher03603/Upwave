
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_GROUP_ID = "92fa841a-a786-42fe-8f46-68bd795208c6";

function response(
    data: Record<string, unknown>,
    status = 200
) {
    return Response.json(data, {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8"
        }
    });
}

async function hashCode(value: string): Promise<string> {
    const bytes = new TextEncoder().encode(value);
    const hash = await crypto.subtle.digest("SHA-256", bytes);

    return Array.from(new Uint8Array(hash))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

function generateRecoveryCode(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);

    return Array.from(bytes)
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

function generateInviteCode(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);

    return Array.from(bytes)
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

export default {
    fetch: withSupabase(
        { auth: "publishable" },
        async (req, ctx) => {
            try {
                if (req.method !== "POST") {
                    return response({
                        success: false,
                        error: "Метод не поддерживается."
                    }, 405);
                }

                const body = await req.json();

                if (!body || typeof body.action !== "string") {
                    return response({
                        success: false,
                        error: "Не указано действие."
                    }, 400);
                }

                const admin = ctx.supabaseAdmin;

                if (!admin) {
                    return response({
                        success: false,
                        error: "Серверная авторизация недоступна."
                    }, 500);
                }

                switch (body.action) {

                    case "health":
                        return response({
                            success: true,
                            service: "Upwave",
                            status: "online"
                        });

                    case "admin-check":
                        return response({
                            success: true,
                            adminClientAvailable: Boolean(admin)
                        });

                    // ВХОД ЧЕРЕЗ КОД АДМИНИСТРАТОРА

                    case "maintenance-admin-login": {
                        const code = body.code;

                        if (
                            typeof code !== "string" ||
                            !/^[0-9]{4}$/.test(code)
                        ) {
                            return response({
                                success: false,
                                error: "Введите четырёхзначный код."
                            }, 400);
                        }

                        const { data: isValid, error } =
                            await admin.rpc(
                                "verify_maintenance_admin_code",
                                {
                                    p_code: code
                                }
                            );

                        if (error) {
                            console.error(
                                "MAINTENANCE ADMIN LOGIN:",
                                error
                            );

                            return response({
                                success: false,
                                error: "Не удалось проверить код."
                            }, 500);
                        }

                        if (isValid !== true) {
                            return response({
                                success: false,
                                error: "Неверный код или временная блокировка."
                            }, 401);
                        }

                        return response({
                            success: true,
                            message: "Код принят."
                        });
                    }

                    // СОЗДАНИЕ ПРИГЛАШЕНИЯ

                    case "create-invite": {
                        const authorization =
                            req.headers.get("Authorization");

                        if (!authorization?.startsWith("Bearer ")) {
                            return response({
                                success: false,
                                error: "Необходима авторизация."
                            }, 401);
                        }

                        const token = authorization.slice(7).trim();

                        if (!token) {
                            return response({
                                success: false,
                                error: "Необходима авторизация."
                            }, 401);
                        }

                        const { data: authData, error: authError } =
                            await admin.auth.getUser(token);

                        if (authError || !authData.user) {
                            return response({
                                success: false,
                                error: "Сессия недействительна."
                            }, 401);
                        }

                        const { data: profile, error: profileError } =
                            await admin
                                .from("profiles")
                                .select("role")
                                .eq("id", authData.user.id)
                                .maybeSingle();

                        if (profileError) {
                            console.error("INVITE OWNER CHECK:", profileError);

                            return response({
                                success: false,
                                error: "Не удалось проверить права доступа."
                            }, 500);
                        }

                        if (!profile || profile.role !== "owner") {
                            return response({
                                success: false,
                                error: "Недостаточно прав."
                            }, 403);
                        }

                        const inviteCode = generateInviteCode();
                        const inviteHash = await hashCode(inviteCode);

                        const { error: insertError } =
                            await admin
                                .from("invite_codes")
                                .insert({
                                    code_hash: inviteHash,
                                    max_uses: 1,
                                    uses_count: 0
                                });

                        if (insertError) {
                            console.error("INVITE CREATE ERROR:", insertError);

                            return response({
                                success: false,
                                error: "Не удалось создать приглашение."
                            }, 500);
                        }

                        return response({
                            success: true,
                            message: "Приглашение создано.",
                            inviteCode
                        });
                    }

                    // СПИСОК ПРИГЛАШЕНИЙ

                    case "list-invites": {
                        const authorization =
                            req.headers.get("Authorization");

                        if (!authorization?.startsWith("Bearer ")) {
                            return response({
                                success: false,
                                error: "Необходима авторизация."
                            }, 401);
                        }

                        const token = authorization.slice(7).trim();

                        const { data: authData, error: authError } =
                            await admin.auth.getUser(token);

                        if (authError || !authData.user) {
                            return response({
                                success: false,
                                error: "Сессия недействительна."
                            }, 401);
                        }

                        const { data: profile, error: profileError } =
                            await admin
                                .from("profiles")
                                .select("role")
                                .eq("id", authData.user.id)
                                .maybeSingle();

                        if (profileError) {
                            console.error("INVITE LIST OWNER CHECK:", profileError);

                            return response({
                                success: false,
                                error: "Не удалось проверить права доступа."
                            }, 500);
                        }

                        if (!profile || profile.role !== "owner") {
                            return response({
                                success: false,
                                error: "Недостаточно прав."
                            }, 403);
                        }

                        const { data: invites, error: invitesError } =
                            await admin
                                .from("invite_codes")
                                .select("id, code_hash, max_uses, uses_count, expires_at, revoked_at, created_at")
                                .order("created_at", { ascending: false });

                        if (invitesError) {
                            console.error("INVITE LIST ERROR:", invitesError);

                            return response({
                                success: false,
                                error: "Не удалось загрузить приглашения."
                            }, 500);
                        }

                        const result = (invites || []).map(invite => {
                            let status = "active";

                            if (invite.revoked_at) {
                                status = "revoked";
                            } else if (
                                invite.expires_at &&
                                new Date(invite.expires_at).getTime() <= Date.now()
                            ) {
                                status = "expired";
                            } else if (invite.uses_count >= invite.max_uses) {
                                status = "used";
                            }

                            return {
                                id: invite.id,
                                codeHint: invite.code_hash.slice(0, 8),
                                createdAt: invite.created_at,
                                expiresAt: invite.expires_at,
                                usesCount: invite.uses_count,
                                maxUses: invite.max_uses,
                                status
                            };
                        });

                        return response({
                            success: true,
                            invites: result
                        });
                    }

                    // ОТЗЫВ ПРИГЛАШЕНИЯ

                    case "revoke-invite": {
                        const authorization =
                            req.headers.get("Authorization");

                        if (!authorization?.startsWith("Bearer ")) {
                            return response({
                                success: false,
                                error: "Необходима авторизация."
                            }, 401);
                        }

                        const token = authorization.slice(7).trim();

                        const { data: authData, error: authError } =
                            await admin.auth.getUser(token);

                        if (authError || !authData.user) {
                            return response({
                                success: false,
                                error: "Сессия недействительна."
                            }, 401);
                        }

                        const { data: profile, error: profileError } =
                            await admin
                                .from("profiles")
                                .select("role")
                                .eq("id", authData.user.id)
                                .maybeSingle();

                        if (profileError) {
                            console.error("INVITE REVOKE OWNER CHECK:", profileError);

                            return response({
                                success: false,
                                error: "Не удалось проверить права доступа."
                            }, 500);
                        }

                        if (!profile || profile.role !== "owner") {
                            return response({
                                success: false,
                                error: "Недостаточно прав."
                            }, 403);
                        }

                        const inviteId = body.inviteId;

                        if (
                            typeof inviteId !== "string" ||
                            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(inviteId)
                        ) {
                            return response({
                                success: false,
                                error: "Некорректный ID приглашения."
                            }, 400);
                        }

                        const { data: invite, error: inviteError } =
                            await admin
                                .from("invite_codes")
                                .select("id, uses_count, max_uses, expires_at, revoked_at")
                                .eq("id", inviteId)
                                .maybeSingle();

                        if (inviteError) {
                            console.error("INVITE FIND ERROR:", inviteError);

                            return response({
                                success: false,
                                error: "Не удалось найти приглашение."
                            }, 500);
                        }

                        if (!invite) {
                            return response({
                                success: false,
                                error: "Приглашение не найдено."
                            }, 404);
                        }

                        if (invite.revoked_at) {
                            return response({
                                success: false,
                                error: "Приглашение уже отозвано."
                            }, 400);
                        }

                        if (invite.uses_count >= invite.max_uses) {
                            return response({
                                success: false,
                                error: "Использованное приглашение нельзя отозвать."
                            }, 400);
                        }

                        if (
                            invite.expires_at &&
                            new Date(invite.expires_at).getTime() <= Date.now()
                        ) {
                            return response({
                                success: false,
                                error: "Срок действия приглашения уже истёк."
                            }, 400);
                        }

                        const revokedAt = new Date().toISOString();

                        const { data: updatedInvite, error: updateError } =
                            await admin
                                .from("invite_codes")
                                .update({
                                    revoked_at: revokedAt
                                })
                                .eq("id", inviteId)
                                .is("revoked_at", null)
                                .eq("uses_count", invite.uses_count)
                                .select("id")
                                .maybeSingle();

                        if (updateError) {
                            console.error("INVITE REVOKE ERROR:", updateError);

                            return response({
                                success: false,
                                error: "Не удалось отозвать приглашение."
                            }, 500);
                        }

                        if (!updatedInvite) {
                            return response({
                                success: false,
                                error: "Приглашение уже использовано или отозвано."
                            }, 409);
                        }

                        return response({
                            success: true,
                            message: "Приглашение отозвано."
                        });
                    }

                    // РЕГИСТРАЦИЯ

                    case "register": {
                        const usernameInput = body.username;
                        const displayNameInput = body.displayName;
                        const password = body.password;
                        const inviteCode = body.inviteCode;

                        if (
                            typeof usernameInput !== "string" ||
                            typeof displayNameInput !== "string" ||
                            typeof password !== "string" ||
                            typeof inviteCode !== "string"
                        ) {
                            return response({
                                success: false,
                                error: "Заполнены не все поля."
                            }, 400);
                        }

                        const username = usernameInput.trim().toLowerCase();
                        const displayName = displayNameInput.trim();
                        const invitation = inviteCode.trim();

                        if (!/^[a-z0-9_]{4,20}$/.test(username)) {
                            return response({
                                success: false,
                                error: "Username должен содержать 4–20 символов: латинские буквы, цифры или _."
                            }, 400);
                        }

                        if (
                            displayName.length < 1 ||
                            displayName.length > 50
                        ) {
                            return response({
                                success: false,
                                error: "Имя должно содержать от 1 до 50 символов."
                            }, 400);
                        }

                        if (password.length < 8 || password.length > 128) {
                            return response({
                                success: false,
                                error: "Пароль должен содержать от 8 до 128 символов."
                            }, 400);
                        }

                        if (
                            invitation.length < 12 ||
                            invitation.length > 100
                        ) {
                            return response({
                                success: false,
                                error: "Неверный код приглашения."
                            }, 400);
                        }

                        const projectUrl = Deno.env.get("SUPABASE_URL");

                        if (!projectUrl) {
                            return response({
                                success: false,
                                error: "Ошибка конфигурации сервера."
                            }, 500);
                        }

                        const hostname = new URL(projectUrl).hostname;
                        const internalEmail =
                            `${crypto.randomUUID()}@${hostname}`;

                        const { data: authData, error: authError } =
                            await admin.auth.admin.createUser({
                                email: internalEmail,
                                password,
                                email_confirm: true,
                                user_metadata: {
                                    username,
                                    display_name: displayName
                                }
                            });

                        if (authError || !authData.user) {
                            console.error("Auth creation failed:", authError);

                            return response({
                                success: false,
                                error: "Не удалось создать аккаунт."
                            }, 400);
                        }

                        const userId = authData.user.id;

                        async function rollback() {
                            const { error } =
                                await admin.auth.admin.deleteUser(userId);

                            if (error) {
                                console.error("Account cleanup failed:", error);
                            }
                        }

                        const { error: profileError } =
                            await admin.from("profiles").insert({
                                id: userId,
                                username,
                                display_name: displayName,
                                bio: ""
                            });

                        if (profileError) {
                            console.error("PROFILE ERROR:", profileError);
                            await rollback();

                            return response({
                                success: false,
                                error: profileError.code === "23505"
                                    ? "Этот username уже занят."
                                    : "Не удалось создать профиль."
                            }, 400);
                        }

                        const { error: identityError } =
                            await admin.from("auth_identity_map").insert({
                                user_id: userId,
                                login_email: internalEmail
                            });

                        if (identityError) {
                            console.error("IDENTITY ERROR:", identityError);
                            await rollback();

                            return response({
                                success: false,
                                error: "Не удалось сохранить данные аккаунта."
                            }, 500);
                        }

                        const recoveryCode = generateRecoveryCode();
                        const recoveryHash = await hashCode(recoveryCode);

                        const { error: recoveryError } =
                            await admin.from("recovery_codes").insert({
                                user_id: userId,
                                code_hash: recoveryHash
                            });

                        if (recoveryError) {
                            console.error("RECOVERY ERROR:", recoveryError);
                            await rollback();

                            return response({
                                success: false,
                                error: "Не удалось создать код восстановления."
                            }, 500);
                        }

                        // ДОБАВЛЕНИЕ В ОБЩУЮ ГРУППУ

                        const { error: membershipError } = await admin
                            .from("chat_members")
                            .insert({
                                chat_id: DEFAULT_GROUP_ID,
                                user_id: userId
                            });

                        if (membershipError) {
                            console.error("GROUP MEMBERSHIP ERROR:", membershipError);
                            await rollback();

                            return response({
                                success: false,
                                error: "Не удалось добавить аккаунт в общую группу."
                            }, 500);
                        }

                        const { data: inviteValid, error: inviteError } =
                            await admin.rpc("consume_invite_code", {
                                p_code: invitation
                            });

                        if (inviteError || inviteValid !== true) {
                            console.error("INVITE ERROR:", inviteError);
                            await rollback();

                            return response({
                                success: false,
                                error: inviteError
                                    ? "Не удалось проверить приглашение."
                                    : "Код приглашения недействителен или уже использован."
                            }, 400);
                        }

                        return response({
                            success: true,
                            message: "Аккаунт успешно создан.",
                            user: {
                                id: userId,
                                username,
                                displayName
                            },
                            recoveryCode
                        });
                    }

                    // ВХОД

                    case "login": {
                        const usernameInput = body.username;
                        const password = body.password;

                        if (
                            typeof usernameInput !== "string" ||
                            typeof password !== "string"
                        ) {
                            return response({
                                success: false,
                                error: "Введите username и пароль."
                            }, 400);
                        }

                        const username = usernameInput.trim().toLowerCase();

                        if (
                            !/^[a-z0-9_]{4,20}$/.test(username) ||
                            password.length < 1 ||
                            password.length > 128
                        ) {
                            return response({
                                success: false,
                                error: "Неверный username или пароль."
                            }, 401);
                        }

                        const { data: profile, error: profileError } =
                            await admin
                                .from("profiles")
                                .select("id, username, display_name")
                                .eq("username", username)
                                .maybeSingle();

                        if (profileError) {
                            console.error("LOGIN PROFILE ERROR:", profileError);

                            return response({
                                success: false,
                                error: "Не удалось выполнить вход."
                            }, 500);
                        }

                        if (!profile) {
                            return response({
                                success: false,
                                error: "Неверный username или пароль."
                            }, 401);
                        }

                        const { data: identity, error: identityError } =
                            await admin
                                .from("auth_identity_map")
                                .select("login_email")
                                .eq("user_id", profile.id)
                                .maybeSingle();

                        if (identityError || !identity) {
                            console.error("LOGIN IDENTITY ERROR:", identityError);

                            return response({
                                success: false,
                                error: "Не удалось выполнить вход."
                            }, 500);
                        }

                        const projectUrl = Deno.env.get("SUPABASE_URL");
                        const publishableKey =
                            Deno.env.get("UPWAVE_PUBLISHABLE_KEY");

                        if (!projectUrl || !publishableKey) {
                            return response({
                                success: false,
                                error: "Ошибка конфигурации сервера."
                            }, 500);
                        }

                        const authClient = createClient(
                            projectUrl,
                            publishableKey,
                            {
                                auth: {
                                    persistSession: false,
                                    autoRefreshToken: false,
                                    detectSessionInUrl: false
                                }
                            }
                        );

                        const { data: loginData, error: loginError } =
                            await authClient.auth.signInWithPassword({
                                email: identity.login_email,
                                password
                            });

                        if (loginError || !loginData.session) {
                            console.error("LOGIN AUTH ERROR:", {
                                message: loginError?.message,
                                status: loginError?.status
                            });

                            return response({
                                success: false,
                                error: "Неверный username или пароль."
                            }, 401);
                        }

                        return response({
                            success: true,
                            message: "Вход выполнен успешно.",
                            user: {
                                id: profile.id,
                                username: profile.username,
                                displayName: profile.display_name
                            },
                            session: {
                                access_token: loginData.session.access_token,
                                refresh_token: loginData.session.refresh_token,
                                expires_at: loginData.session.expires_at,
                                token_type: loginData.session.token_type
                            }
                        });
                    }

                    // ВОССТАНОВЛЕНИЕ

                    case "recover": {
                        const { code, replacement, password } = body;
                        const validCode = (value: unknown) =>
                            typeof value === "string" && /^[a-f0-9]{48}$/.test(value);
                        if (!validCode(code) || !validCode(replacement) || code === replacement ||
                            typeof password !== "string" || password.length < 8 || password.length > 128) {
                            return response({ success: false, error: "Проверьте код и новый пароль." }, 400);
                        }

                        // Условная замена допускает только один запрос со старым кодом.
                        // Пользователь сохраняет следующий код до отправки формы.
                        const { data: claim, error: claimError } = await admin
                            .from("recovery_codes")
                            .update({ code_hash: await hashCode(replacement) })
                            .eq("code_hash", await hashCode(code))
                            .select("user_id")
                            .maybeSingle();
                        if (claimError) {
                            return response({ success: false, error: "Восстановление временно недоступно." }, 503);
                        }
                        if (!claim) {
                            return response({ success: false, error: "Код неверен или уже использован." }, 400);
                        }

                        const { error: resetError } = await admin.auth.admin.updateUserById(
                            claim.user_id, { password }
                        );
                        if (resetError) {
                            return response({
                                success: false,
                                error: "Код уже заменён. Начните заново с сохранённым новым кодом и другим паролем."
                            }, 400);
                        }
                        const { data: profile } = await admin.from("profiles")
                            .select("username").eq("id", claim.user_id).maybeSingle();
                        return response({ success: true, username: profile?.username });
                    }

                    default:
                        return response({
                            success: false,
                            error: "Неизвестное действие."
                        }, 400);
                }

            } catch (error) {
                console.error("Upwave function error:", error);

                return response({
                    success: false,
                    error: "Не удалось обработать запрос."
                }, 500);
            }
        }
    )
};
