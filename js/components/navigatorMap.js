// X направлен на восток, Z на юг. Все расстояния заданы в блоках.
export function createMap(surface, select, icon) {
    const grid = surface.querySelector("svg.at-grid");
    const marks = surface.querySelector(".at-marks");
    const readout = surface.querySelector("output");
    const pointers = new Map();
    let points = [], selected, x = 0, z = 0, scale = 1, auto = true;
    let frame, dragged = false;
    const clamp = n => Math.max(.000001, Math.min(n, 48));
    function fit() {
        const xs = points.map(p => p.x), zs = points.map(p => p.z);
        const left = Math.min(...xs), top = Math.min(...zs);
        const dx = Math.max(...xs) - left, dz = Math.max(...zs) - top;
        x = points.length ? left + dx / 2 : 0;
        z = points.length ? top + dz / 2 : 0;
        const compact = surface.clientWidth < 540 || surface.clientHeight < 350;
        scale = clamp(Math.min(Math.max(80, surface.clientWidth - (compact ? 142 : 190)) / Math.max(dx, 320),
            Math.max(44, surface.clientHeight - (compact ? 98 : 148)) / Math.max(dz, 160)));
        auto = true;
        draw();
    }
    function draw() {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            const w = surface.clientWidth, h = surface.clientHeight;
            if (!w || !h) return;
            const px = a => w/2 + (a - x) * scale;
            const pz = a => h/2 + (a - z) * scale;
            const unit = 10 ** Math.floor(Math.log10(86 / scale));
            const step = unit * [1,2,5,10].find(n => n * unit * scale >= 86);
            let lines = "";
            for (const axis of ["X","Z"]) {
                const hor = axis === "X";
                const length = hor ? w : h;
                const first = Math.ceil(((hor ? x : z) - length / (2*scale)) / step);
                for (let i = first; i < first + length / (step*scale) + 1; i++) {
                    const n = Math.round(i*step);
                    const v = Math.round((hor ? px : pz)(n)) + .5;
                    lines += `<path d="${hor ? 'M'+v+' 0V'+h : 'M0 '+v+'H'+w}" class="${n ? '' : 'axis'}"/>`;
                    if (v > 35 && v < length - 44)
                        lines += `<text x="${hor ? v+5 : 9}" y="${hor ? 18 : v-5}">${axis} ${n}</text>`;
                }
            }
            grid.innerHTML = lines;
            surface.style.setProperty("--mesh", step*scale/4 + "px");
            surface.style.backgroundPosition = px(0) + "px " + pz(0) + "px";
            readout.textContent = "X " + Math.round(x) + "   Z " + Math.round(z);
            const ruler = surface.querySelector(".at-scale");
            ruler.style.width = step*scale/2 + "px";
            ruler.textContent = step/2 + " бл.";
            // Подписи не должны перекрывать соседние метки или шкалу.
            const used = [];
            const ordered = points.filter(p=>p.id === selected).concat(points.filter(p=>p.id !== selected));
            for (const p of ordered) {
                const a = px(p.x), b = pz(p.z);
                const node = p.node;
                node.hidden = a < -20 || a > w+20 || b < -20 || b > h+20;
                if (node.hidden) continue;
                node.style.left = a + "px";
                node.style.top = b + "px";
                node.classList.toggle("chosen", selected === p.id);
                const label = node.lastChild;
                const half = Math.min(73, 10 + label.textContent.length * 4);
                const dy = [35,-35].find(offset => {
                    const y = b + offset;
                    if (y < 32 || y > h-51 || a < half+3 || a > w-half-3) return false;
                    if (a+half > w-56 && y < h/2+75) return false;
                    return !used.some(([u,v,r]) => Math.abs(a-u)<r+half+4 && Math.abs(y-v)<25) &&
                        !points.some(q => q!==p && Math.abs(a-px(q.x))<half+21 && Math.abs(y-pz(q.z))<33);
                });
                label.hidden = !dy;
                if (dy) {
                    label.classList.toggle("above",dy < 0);
                    used.push([a,b,half]);
                }
            }
        });
    }
    function zoom(factor, dx = 0, dz = 0) {
        const next = clamp(scale*factor);
        x += dx * (1/scale - 1/next);
        z += dz * (1/scale - 1/next);
        scale = next;
        auto = false;
        draw();
    }
    surface.querySelector(".at-plus").onclick = () => zoom(2);
    surface.querySelector(".at-minus").onclick = () => zoom(.5);
    surface.querySelector(".at-fit").onclick = fit;
    surface.addEventListener("wheel", e => {
        if (e.ctrlKey) return;
        e.preventDefault();
        const rect = surface.getBoundingClientRect();
        zoom(e.deltaY < 0 ? 1.25 : .8, e.clientX-rect.left-rect.width/2, e.clientY-rect.top-rect.height/2);
    }, {passive:false});
    surface.onpointerdown = e => {
        if (e.button !== 0 || e.target.closest(".at-tools")) return;
        if (!pointers.size) dragged = false;
        pointers.set(e.pointerId, e);
        e.target.setPointerCapture(e.pointerId);
    };
    surface.onpointermove = e => {
        const prev = pointers.get(e.pointerId);
        if (!prev) return;
        const dx = e.clientX-prev.clientX, dy = e.clientY-prev.clientY;
        if (!dragged && Math.hypot(dx,dy)<4) return;
        dragged = true;
        pointers.set(e.pointerId, e);
        const other = [...pointers.values()].find(t => t !== e);
        if (other) {
            const distance = t => Math.hypot(t.clientX-other.clientX,t.clientY-other.clientY);
            zoom(distance(e) / Math.max(1, distance(prev)));
        } else {
            auto = false;
            x -= dx/scale;
            z -= dy/scale;
            draw();
        }
    };
    surface.onlostpointercapture = surface.onpointercancel = surface.onpointerup = e => pointers.delete(e.pointerId);
    surface.onkeydown = e => {
        const diff = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if (!diff) return;
        e.preventDefault();
        auto = false;
        x += diff[0]*70/scale;
        z += diff[1]*70/scale;
        draw();
    };
    new ResizeObserver(() => auto ? fit() : draw()).observe(surface);
    return {
        show(rows, reset = true) {
            marks.replaceChildren();
            selected = null;
            points = rows.map(place => {
                const node = document.createElement("button");
                node.className = "at-marker";
                node.dataset.kind = place.category;
                node.innerHTML = icon(place.category) + "<span></span>";
                node.lastChild.textContent = place.title;
                node.title = place.title;
                node.setAttribute("aria-label", place.title);
                node.onclick = e => { if (!dragged || !e.detail) select(place); };
                marks.append(node);
                return { ...place, node };
            });
            if (reset) fit();
            else draw();
        },
        focus(p) {
            selected = p?.id;
            if (p) {
                auto = false;
                x = p.x;
                z = p.z;
            }
            draw();
        }
    };
}
