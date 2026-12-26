// Mây minh họa trên quả địa cầu. Không phải ảnh thời tiết trực tiếp.
const CloudCover = (() => {
    const protocol = "dienban-clouds";
    const registered = new WeakSet();
    const size = 1024;
    let texture;

    // Nhiễu tuần hoàn theo kinh độ. Mỗi quãng tám có số ô là lũy thừa của 2.
    function periodicNoise() {
        const grid = new Uint8Array(256 * 256);
        let seed = 19373;
        for (let i = 0; i < grid.length; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            grid[i] = seed >>> 24;
        }
        return (x, y, period) => {
            const ix = Math.floor(x), iy = Math.floor(y);
            const left = ix & (period - 1), right = (ix + 1) & (period - 1);
            const top = (iy & 255) << 8, bottom = ((iy + 1) & 255) << 8;
            const a = x - ix, b = y - iy;
            const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
            const p = grid[top + left] * (1 - u) + grid[top + right] * u;
            const q = grid[bottom + left] * (1 - u) + grid[bottom + right] * u;
            return (p * (1 - v) + q * v) / 255;
        };
    }

    async function render() {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        const pixels = ctx.createImageData(size, size);
        const noise = periodicNoise();
        // Tâm và bán kính góc của các xoáy giả lập trên đại dương.
        const storms = [[-158, 43, 17], [-39, 49, 18], [141, 25, 11],
            [-110, -46, 20], [-20, -41, 17], [71, -38, 19], [166, -49, 16]];
        let start = performance.now();
        for (let y = 0; y < size; y++) {
            const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / size)));
            const degrees = lat * 180 / Math.PI, scale = Math.cos(lat);
            const band = storms.filter(([, cy, r]) => Math.abs(degrees - cy) < r);
            const wind = 0.35 * Math.sin(7 * lat) + 0.09 * Math.sin(19 * lat);
            for (let x = 0; x < size; x++) {
                const lon = (x + 0.5) * 360 / size - 180;
                let u = lon / 22.5 + wind, v = degrees / 22.5;
                for (const [cx, cy, r] of band) {
                    const dx = (((lon - cx + 540) % 360) - 180) * scale;
                    const dy = degrees - cy;
                    const fade = 1 - (dx * dx + dy * dy) / (r * r);
                    if (fade <= 0) continue;
                    const angle = Math.sign(cy) * 4.6 * fade ** 3;
                    const s = Math.sin(angle), c = Math.cos(angle) - 1;
                    u += (dx * c - dy * s) / (22.5 * scale);
                    v += (dy * c + dx * s) / 22.5;
                }
                // Biến dạng dải mây theo gió, rồi cộng 5 quãng tám fBm.
                const a = u + (noise(u / 2, v, 8) - 0.5) * 0.85;
                const b = v * 1.6 + (noise(u / 2, v + 71, 8) - 0.5) * 0.95;
                let field = 0, weight = 0.38;
                for (let f = 1; f <= 16; f *= 2) {
                    field += weight * noise(a * f, b * f + 31, 16 * f);
                    weight *= 0.67;
                }
                const i = (y * size + x) * 4;
                pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
                pixels.data[i + 3] = Math.min(213, Math.max(0, (field - 0.46) * 840));
            }
            if (performance.now() - start > 5) {
                if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
                else await new Promise(resolve => setTimeout(resolve, 0));
                start = performance.now();
            }
        }
        ctx.putImageData(pixels, 0, 0);
        const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
        if (!png) throw new Error("Không tạo được ảnh mây.");
        return png.arrayBuffer();
    }

    async function tile(params, controller) {
        controller?.signal.throwIfAborted();
        if (!texture) texture = render().catch(error => {texture = null; throw error;});
        const data = await texture;
        controller?.signal.throwIfAborted();
        // MapLibre có thể chuyển quyền sở hữu bộ đệm. Giữ bản gốc trong bộ nhớ.
        return {data: data.slice(0)};
    }
    function register(maplibregl) {
        if (registered.has(maplibregl)) return;
        maplibregl.addProtocol(protocol, tile);
        registered.add(maplibregl);
    }
    function source() {
        return {type: "raster", tileSize: 512, minzoom: 0, maxzoom: 0,
            tiles: [protocol + "://world/{z}/{x}/{y}.png"]};
    }
    return {register, source};
})();
