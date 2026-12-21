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

    // Владелец Upwave всегда получает доступ.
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