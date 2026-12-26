// Nền sao minh họa, tạo tại máy. Không phải bản đồ vị trí các chòm sao.
const Cosmos = (() => {
    function randomStream() {
        let state = 1357911;
        return () => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return state / 4294967296;
        };
    }

    let grid;
    function noise(x, y) {
        const i = Math.floor(x), j = Math.floor(y);
        const a = i & 255, b = (i + 1) & 255;
        const c = (j & 255) << 8, d = ((j + 1) & 255) << 8;
        x -= i;
        y -= j;
        x *= x * (3 - 2 * x);
        y *= y * (3 - 2 * y);
        const top = grid[c + a] * (1 - x) + grid[c + b] * x;
        const bottom = grid[d + a] * (1 - x) + grid[d + b] * x;
        return top * (1 - y) + bottom * y;
    }

    function clouds(x, y) {
        let f = 0, gain = 0.5;
        for (let k = 0; k < 6; k++) {
            f += gain * noise(x, y);
            const next = 1.72 * x - 1.26 * y;
            y = 1.26 * x + 1.72 * y;
            x = next;
            gain *= 0.52;
        }
        return f;
    }

    const bell = t => Math.exp(-t * t);
    // Hệ trục xoay theo dải Ngân Hà. Vệt bụi tối chỉ che một phần lớp sáng phía sau.
    function dust(pixels, index, u, v) {
        const mist = clouds(4 * u + 9, 6 * v + 21);
        const bend = v + 0.12 * (mist - 0.5);
        let light = 0, warmth = 0;
        if (Math.abs(bend) < 0.19) {
            const clump = clouds(23 * u + 11, 33 * bend);
            const lane = bend + 0.048 * (clump - 0.5);
            const soot = clouds(42 * u, 78 * v + 24);
            const core = 0.65 + bell((u + 0.28) * 7) + 0.46 * bell((u - 0.35) * 10);
            const veil = 1 - 0.93 * bell(lane * 64 + soot * 1.8 - 1);
            light = core * veil * bell(bend * 16) * clump ** 2 * (27 + 87 * soot);
            warmth = noise(8 * u, 11 * v + 14);
        }
        const haze = mist * (6 + 15 * bell(bend * 6));
        pixels[index] = 2 + 0.41 * haze + light * (0.56 + 0.57 * warmth);
        pixels[index + 1] = 4 + 0.67 * haze + light * 0.86;
        pixels[index + 2] = 11 + 1.6 * haze + light * (1.31 - 0.49 * warmth);
        pixels[index + 3] = 255;
    }

    function star(image, x, y, power, scale, hue) {
        const {data, width, height} = image;
        const red = hue < 0.18 ? 1 : 0.66 + 0.34 * hue;
        const blue = hue < 0.18 ? 0.58 + 2 * hue : 1;
        const radius = scale * (0.46 + Math.min(0.5, power / 640));
        const flare = power > 380;
        const halo = power > 165;
        const reach = Math.ceil(radius * (flare ? 10 : halo ? 5 : 2));
        for (let j = Math.max(0, Math.floor(y) - reach); j <= y + reach && j < height; j++) {
            for (let i = Math.max(0, Math.floor(x) - reach); i <= x + reach && i < width; i++) {
                const dx = (i - x) / radius, dy = (j - y) / radius;
                const r2 = dx * dx + dy * dy;
                let light = power * Math.exp(-r2);
                if (halo) light += 0.1 * power * Math.exp(-r2 / 8);
                if (flare) light += (22 + 65 * bell(dx * dy)) * Math.exp(-r2 / 28);
                const p = 4 * (j * width + i);
                data[p] += light * red;
                data[p + 1] += light * 0.89;
                data[p + 2] += light * blue;
            }
        }
    }

    // Tính lớp mây ở độ phân giải thấp, giữ các điểm sao sắc nét ở độ phân giải màn hình.
    function* render(canvas, width, height, scale) {
        const ctx = canvas.getContext("2d", {alpha: false, willReadFrequently: true});
        if (!ctx) return;
        grid ??= Float32Array.from({length: 256 * 256}, randomStream());
        const random = randomStream();
        const diagonal = Math.hypot(width, height);
        const angle = Math.atan2(0.57 * height, width);
        const c = Math.cos(angle), s = Math.sin(angle);
        const texture = document.createElement("canvas");
        const ratio = Math.min(1, 800 / diagonal);
        const w = texture.width = Math.ceil(width * ratio);
        const h = texture.height = Math.ceil(height * ratio);
        const brush = texture.getContext("2d");
        if (!brush) return;
        const field = brush.createImageData(w, h);
        for (let j = 0; j < h; j++) {
            const y = (j / h - 0.44) * height / diagonal;
            for (let i = 0; i < w; i++) {
                const x = (i / w - 0.5) * width / diagonal;
                dust(field.data, 4 * (j * w + i), x * c - y * s, x * s + y * c);
            }
            if (j % 12 === 0) yield;
        }
        brush.putImageData(field, 0, 0);
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(texture, 0, 0, width, height);
        const image = ctx.getImageData(0, 0, width, height);
        const count = Math.round(width * height / (scale * scale * 110));
        for (let i = 0; i < count * 4; i++) {
            if (i % 800 === 0) yield;
            if (i < count) {
                const power = 24 + 92 * random() ** 4 + 460 * random() ** 85;
                star(image, random() * width, random() * height, power, scale, random());
            } else {
                const u = random() - 0.5;
                const v = 0.09 * (random() + random() + random() - 1.5);
                const x = width * 0.5 + diagonal * (u * c + v * s);
                const y = height * 0.44 + diagonal * (v * c - u * s);
                const power = noise(21 * u, 37 * v) * (32 + 108 * random() ** 3);
                star(image, x, y, power, scale, random());
            }
        }
        ctx.putImageData(image, 0, 0);
    }

    function mount(canvas) {
        let lastSize = "", timer = 0, disposed = false;
        function resize() {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (!w || !h || disposed) return;
            const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2800000 / (w * h)));
            const width = Math.max(1, Math.floor(w * ratio)), height = Math.max(1, Math.floor(h * ratio));
            const key = width + "x" + height;
            if (key === lastSize) return;
            lastSize = key;
            clearTimeout(timer);
            const task = render(canvas, width, height, Math.max(1, ratio));
            // Chia khối công việc để không giữ luồng giao diện trong lúc zoom.
            function step() {
                const deadline = performance.now() + 6;
                do {
                    if (task.next().done) return;
                } while (performance.now() < deadline);
                timer = setTimeout(step, 0);
            }
            timer = setTimeout(step, 0);
        }
        resize();
        return {resize, destroy() { disposed = true; clearTimeout(timer); }};
    }
    return {mount};
})();
