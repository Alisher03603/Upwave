import { withSupabase } from "npm:@supabase/server@^1";
import * as webPush from "npm:@portable/web-push@0.1.0";

function reply(data: Record<string, unknown>, status = 200) {
    return Response.json(data, {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" }
    });
}

function vapidConfig() {
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
    const subject = Deno.env.get("VAPID_SUBJECT") || "";
    return { publicKey, privateKey, subject };
}

function validSubscription(value: unknown) {
    if (!value || typeof value !== "object") return false;
    const subscription = value as Record<string, unknown>;
    const keys = subscription.keys as Record<string, unknown> | undefined;
    if (typeof subscription.endpoint !== "string" || subscription.endpoint.length > 2048) return false;
    if (!keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") return false;
    if (keys.p256dh.length > 256 || keys.auth.length > 256) return false;

    try {
        const endpoint = new URL(subscription.endpoint);
        const host = endpoint.hostname.toLowerCase();
        const trustedPushHost = host === "fcm.googleapis.com"
            || host.endsWith(".fcm.googleapis.com")
            || host === "push.services.mozilla.com"
            || host.endsWith(".push.services.mozilla.com")
            || host.endsWith(".push.apple.com")
            || host === "push.apple.com"
            || host === "notify.windows.com"
            || host.endsWith(".notify.windows.com");
        return endpoint.protocol === "https:"
            && !endpoint.username
            && !endpoint.password
            && !endpoint.hash
            && (!endpoint.port || endpoint.port === "443")
            && trustedPushHost;
    } catch {
        return false;
    }
}

export default {
    fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
        try {
            if (req.method !== "POST") {
                return reply({ success: false, error: "Метод не поддерживается." }, 405);
            }

            const { data: auth, error: authError } = await ctx.supabase.auth.getUser();
            if (authError || !auth.user) {
                return reply({ success: false, error: "Необходима авторизация." }, 401);
            }

            const body = await req.json();
            const action = body?.action;
            const admin = ctx.supabaseAdmin;
            if (!admin) {
                return reply({ success: false, error: "Сервер уведомлений не настроен." }, 503);
            }

            if (action === "public-key") {
                const { publicKey } = vapidConfig();
                if (!publicKey) {
                    return reply({ success: false, error: "Не задан VAPID_PUBLIC_KEY." }, 503);
                }
                return reply({ success: true, publicKey });
            }

            if (action === "subscribe") {
                const subscription = body.subscription;
                if (!validSubscription(subscription)) {
                    return reply({ success: false, error: "Некорректная push-подписка." }, 400);
                }

                const { error } = await admin.from("upwave_push_subscriptions").upsert({
                    user_id: auth.user.id,
                    endpoint: subscription.endpoint,
                    subscription,
                    updated_at: new Date().toISOString()
                }, { onConflict: "endpoint" });

                if (error) {
                    console.error("PUSH SUBSCRIBE ERROR:", error);
                    return reply({ success: false, error: "Не удалось сохранить устройство." }, 500);
                }
                return reply({ success: true });
            }

            if (action === "unsubscribe") {
                const endpoint = body.endpoint;
                if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
                    return reply({ success: false, error: "Некорректное устройство." }, 400);
                }
                const { error } = await admin.from("upwave_push_subscriptions")
                    .delete().eq("user_id", auth.user.id).eq("endpoint", endpoint);
                if (error) {
                    console.error("PUSH UNSUBSCRIBE ERROR:", error);
                    return reply({ success: false, error: "Не удалось отключить устройство." }, 500);
                }
                return reply({ success: true });
            }

            if (action === "send") {
                const messageId = String(body.messageId || "");
                if (!messageId || messageId.length > 128) {
                    return reply({ success: false, error: "Некорректное сообщение." }, 400);
                }

                const { data: targets, error: targetsError } = await ctx.supabase.rpc(
                    "upwave_push_targets",
                    { p_message_id: messageId }
                );
                if (targetsError) {
                    console.error("PUSH TARGETS ERROR:", targetsError);
                    return reply({ success: false, error: "Не удалось подготовить уведомления." }, 500);
                }
                if (!targets?.length) return reply({ success: true, sent: 0 });

                await admin.from("upwave_push_deliveries")
                    .delete().lt("sent_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());

                const recipientIds = [...new Set(targets.map((item: { recipient_id: string }) => item.recipient_id))];
                const { data: subscriptions, error: subscriptionsError } = await admin
                    .from("upwave_push_subscriptions")
                    .select("user_id, endpoint, subscription")
                    .in("user_id", recipientIds);
                if (subscriptionsError) {
                    console.error("PUSH SUBSCRIPTIONS ERROR:", subscriptionsError);
                    return reply({ success: false, error: "Не удалось получить устройства." }, 500);
                }
                if (!subscriptions?.length) return reply({ success: true, sent: 0 });

                const { publicKey, privateKey, subject } = vapidConfig();
                if (!publicKey || !privateKey || !subject) {
                    return reply({ success: false, error: "Не настроены VAPID-секреты." }, 503);
                }
                let sent = 0;
                for (const target of targets) {
                    const devices = subscriptions.filter(item => item.user_id === target.recipient_id);
                    for (const device of devices) {
                        const { error: duplicate } = await admin.from("upwave_push_deliveries").insert({
                            message_id: messageId,
                            user_id: target.recipient_id,
                            endpoint: device.endpoint
                        });
                        if (duplicate?.code === "23505") continue;
                        if (duplicate) {
                            console.error("PUSH DELIVERY LOCK ERROR:", duplicate);
                            continue;
                        }

                        const createdAt = new Date(target.message_created_at).getTime();
                        const payload = {
                            title: target.sender_name || "Новое сообщение",
                            body: (target.message_text || "Новое сообщение").slice(0, 300)
                                + ((target.message_text || "").length > 300 ? "…" : ""),
                            createdAt,
                            chatId: target.chat_id,
                            tag: `upwave-${messageId}`
                        };

                        try {
                            const result = await webPush.send({
                                subscription: device.subscription,
                                payload: JSON.stringify(payload),
                                vapid: { subject, publicKey, privateKey },
                                ttl: 86400,
                                urgency: "high"
                            });

                            if (result.kind === "gone") {
                                await admin.from("upwave_push_subscriptions")
                                    .delete().eq("endpoint", device.endpoint);
                                continue;
                            }

                            sent++;
                        } catch (pushError) {
                            const status = (pushError as { status?: number })?.status;
                            console.warn("PUSH DELIVERY FAILED:", status || pushError);
                            await admin.from("upwave_push_deliveries")
                                .delete().eq("message_id", messageId).eq("endpoint", device.endpoint);
                            if (status === 404 || status === 410) {
                                await admin.from("upwave_push_subscriptions")
                                    .delete().eq("endpoint", device.endpoint);
                            }
                        }
                    }
                }

                return reply({ success: true, sent });
            }

            return reply({ success: false, error: "Неизвестное действие." }, 400);
        } catch (error) {
            console.error("UPWAVE NOTIFICATIONS ERROR:", error);
            return reply({ success: false, error: "Внутренняя ошибка уведомлений." }, 500);
        }
    })
};