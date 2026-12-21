
import { supabase } from "./supabase.js";

/* ==============================
   ПОЛУЧЕНИЕ НАСТРОЕК ОБСЛУЖИВАНИЯ
============================== */

export async function getMaintenanceStatus(userId = null) {
    const { data, error } = await supabase
        .from("maintenance_settings")
        .select("enabled, ends_at, owner_user_id")
        .eq("id", true)
        .maybeSingle();

    if (error) {
        throw error;
    }

    if (!data) {
        return {
            active: false,
            endsAt: null
        };
    }

    if (
        userId
        && data.owner_user_id
        && String(userId) === String(data.owner_user_id)
    ) {
        return {
            active: false,
            endsAt: null
        };
    }

    if (data.enabled !== true || !data.ends_at) {
        return {
            active: false,
            endsAt: null
        };
    }

    const endTimestamp = Date.parse(data.ends_at);

    if (
        !Number.isFinite(endTimestamp)
        || endTimestamp <= Date.now()
    ) {
        return {
            active: false,
            endsAt: null
        };
    }

    return {
        active: true,
        endsAt: data.ends_at
    };
}

/* ==============================
   ПРОВЕРКА КОДА АДМИНИСТРАТОРА
============================== */

export async function unlockMaintenanceAdmin(code) {
    const normalizedCode = String(code || "").trim();

    if (!/^\d{4}$/.test(normalizedCode)) {
        throw new Error("Введите четырёхзначный код.");
    }

    const { data, error } = await supabase.functions.invoke(
        "bright-api",
        {
            body: {
                action: "maintenance-admin-login",
                code: normalizedCode
            }
        }
    );

    if (error) {
        let serverMessage = "";

        try {
            const response = error.context;

            if (response && typeof response.clone === "function") {
                const body = await response.clone().json();
                serverMessage = body?.error || "";
            }
        } catch {
            // Используем стандартное сообщение ниже.
        }

        throw new Error(
            serverMessage || "Не удалось проверить код. Попробуйте ещё раз."
        );
    }

    if (!data?.success) {
        throw new Error(
            data?.error || "Не удалось подтвердить доступ."
        );
    }

    return data;
}
