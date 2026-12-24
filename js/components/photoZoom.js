// Each viewer owns its transform. Removing the wrapper also discards the zoom.
export function zoomablePhoto(image) {
    const frame = document.createElement("div");
    frame.className = "photo-zoom";
    frame.append(image);
    image.draggable = false;
    const fingers = new Map();
    let scale = 1, x = 0, y = 0;
    const clamp = (n, limit) => Math.max(-limit, Math.min(limit, n));
    function gesture() {
        const [a, b = a] = fingers.values();
        return {
            x: (a.clientX + b.clientX) / 2,
            y: (a.clientY + b.clientY) / 2,
            distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        };
    }
    function move(before, after, target) {
        const rect = frame.getBoundingClientRect();
        const next = Math.max(1, Math.min(6, target));
        const ratio = next / scale;
        const dx = before.x - rect.left - rect.width / 2;
        const dy = before.y - rect.top - rect.height / 2;
        const fit = Math.min(rect.width / (image.naturalWidth || 1), rect.height / (image.naturalHeight || 1));
        x = clamp(x * ratio + dx * (1 - ratio) + after.x - before.x,
            Math.max(0, (image.naturalWidth * fit * next - rect.width) / 2));
        y = clamp(y * ratio + dy * (1 - ratio) + after.y - before.y,
            Math.max(0, (image.naturalHeight * fit * next - rect.height) / 2));
        scale = next;
        image.style.transform = scale === 1 ? "" : `translate(${x}px,${y}px) scale(${scale})`;
    }
    frame.onpointerdown = e => {
        if (fingers.size >= 2 || e.button !== 0) return;
        frame.setPointerCapture(e.pointerId);
        fingers.set(e.pointerId, e);
    };
    frame.onpointermove = e => {
        if (!fingers.has(e.pointerId)) return;
        const before = gesture();
        fingers.set(e.pointerId, e);
        const after = gesture();
        move(before, after, before.distance ? scale * after.distance / before.distance : scale);
    };
    frame.onpointerup = frame.onpointercancel = frame.onlostpointercapture =
        e => fingers.delete(e.pointerId);
    frame.ondblclick = e => {
        const point = {x:e.clientX, y:e.clientY};
        move(point, point, scale > 1 ? 1 : 2.5);
    };
    frame.addEventListener("wheel", e => {
        e.preventDefault();
        const point = {x:e.clientX, y:e.clientY};
        move(point, point, scale * Math.exp(-e.deltaY * .003));
    }, {passive:false});
    return frame;
}
