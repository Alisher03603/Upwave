self.addEventListener("install", event => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
    let data = {};

    try {
        data = event.data ? event.data.json() : {};
    } catch {
        data = { body: event.data?.text() || "Новое сообщение" };
    }

    const time = data.createdAt
        ? new Date(data.createdAt).toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit"
        })
        : "";

    const body = [
        data.body || "Новое сообщение",
        time
    ].filter(Boolean).join(" · ");

    event.waitUntil(
        self.registration.showNotification(data.title || "Upwave", {
            body,
            icon: new URL("upwave-192.png", self.registration.scope).href,
            badge: new URL("upwave-192.png", self.registration.scope).href,
            tag: data.chatId ? "upwave-chat-"+data.chatId : data.tag || "upwave-message",
            renotify: true,
            timestamp: data.createdAt || Date.now(),
            data: {
                url: data.url || (data.chatId
                    ? new URL(
                        `?openChat=${encodeURIComponent(data.chatId)}`,
                        self.registration.scope
                    ).href
                    : self.registration.scope),
                chatId: data.chatId || null
            }
        })
    );
});

self.addEventListener("notificationclick", event => {
    event.notification.close();

    const target = event.notification.data?.url || self.registration.scope;
    const chatId = event.notification.data?.chatId || null;

    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true
        });

        for (const client of windows) {
            const clientUrl = new URL(client.url);

            if (
                clientUrl.origin !== new URL(self.registration.scope).origin ||
                !client.url.startsWith(self.registration.scope)
            ) continue;

            if ("focus" in client) {
                await client.focus();
                client.postMessage({
                    type: "UPWAVE_OPEN_CHAT",
                    chatId
                });
                return;
            }
        }

        await self.clients.openWindow(target);
    })());
});
