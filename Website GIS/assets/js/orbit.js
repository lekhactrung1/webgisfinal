// Hiệu ứng bầu trời và điều khiển camera độc lập với các lớp dữ liệu GIS.
const Orbit = (() => {
    const ramp = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
    const projection = {type: ramp(4.5, "vertical-perspective", 5.5, "mercator")};
    const nightTiles = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png";

    function sky(night) {
        return {
            "sky-color": ramp(4, "transparent", 7, night ? "#071128" : "#6fabe3"),
            "horizon-color": ramp(4, "transparent", 7, night ? "#405070" : "#deedff"),
            "fog-color": ramp(4, "transparent", 7, night ? "#344563" : "#b9d3ed"),
            "fog-ground-blend": ramp(6, 1, 10, .78, 16, .92),
            "sky-horizon-blend": .56, "horizon-fog-blend": .52,
            "atmosphere-blend": ramp(0, night ? .28 : .63, 3, night ? .18 : .47, 5.5, 0)
        };
    }
    function basePaint(night) {
        return {
            "raster-resampling":"linear",
            "raster-fade-duration": 195,
            "raster-saturation": night ? -.42 : 0,
            "raster-contrast": night ? .1 : 0,
            "raster-brightness-max": night ? .44 : 1,
            "raster-hue-rotate": night ? 4 : 0
        };
    }
    function layers() {
        return [
            {id:"night-lights", source:"night-lights", type:"raster", maxzoom:9,
                layout:{visibility:"none"}, paint:{"raster-opacity":ramp(5,.97,7,.86,9,0)}},
            {id:"clouds", source:"clouds", type:"raster", maxzoom:5,
                paint:{"raster-opacity":ramp(2,.55,3.5,.28,5,0)}}
        ];
    }
    function light(gl, night) {
        gl.setSky(sky(night));
        for (const [key,value] of Object.entries(basePaint(night))) {
            gl.setPaintProperty("base",key,value);
            if(key!=="raster-fade-duration")for(const id of ["dienban-s2-sea","dienban-s2-wide","dienban-s2"]){
                if(gl.getLayer(id))gl.setPaintProperty(id,key,value);
            }
        }
        gl.setLayoutProperty("night-lights","visibility",night?"visible":"none");
        gl.setPaintProperty("clouds","raster-opacity",ramp(2,night ? .19 : .55,3.5,night ? .1 : .28,5,0));
        CityLight.apply(gl, night);
    }

    function mount(gl, {stage, enabled, onNight, beforeFlight}) {
        const el = id => document.getElementById("orbit-" + id);
        const earth = el("earth"), vietnam = el("vietnam"), local = el("local");
        const spin = el("spin"), night = el("night");
        const field = document.getElementById("star-field");
        const canvas = gl.getCanvas();
        const reduced = matchMedia("(prefers-reduced-motion: reduce)");
        let stars, isNight = false, auto = !reduced.matches, rotating = false, playing = false;
        let pending = 0, region = "";
        // Chừa khoảng trống cho thanh tìm kiếm, các nút thu phóng và dải điều khiển.
        function earthZoom() {
            const h = stage.clientHeight, w = stage.clientWidth;
            const room = Math.max(h - 196, Math.min(h - 150, 125));
            const diameter = Math.min(w * .74, h * .74, Math.max(h * .34, room));
            const radius = diameter / 2;
            const perspective = radius / Math.max(1, 1.5 * h);
            const scale = Math.hypot(1, perspective) + perspective;
            return Math.min(2.95, Math.max(-1, Math.log2(diameter * scale * .962 * Math.PI / 512)));
        }
        const distant = () => gl.getZoom() < Math.max(2.5, earthZoom()+.45);
        const atEarth = () => ({center:[108.25, 15.89], zoom:earthZoom(), pitch:0, bearing:0});
        const atHome = () => ({center:CONFIG.center, zoom:CONFIG.zoom-1, pitch:50, bearing:0});
        const atVN = () => ({
            center:[107.8, 16.15], zoom:Math.max(3, Math.log2(stage.clientHeight * .69 * 360 / (512 * 16.5))),
            pitch:0, bearing:0
        });
        let fittedZoom = earthZoom();
        function resize() {
            stars?.resize();
            const previous = fittedZoom;
            fittedZoom = earthZoom();
            // Chỉ căn lại khi đang xem toàn cầu. Tôn trọng mức zoom người dùng tự chọn.
            if (!enabled() || playing || fittedZoom === previous || Math.abs(gl.getZoom()-previous) > .01) return;
            stop();
            gl.jumpTo({zoom:fittedZoom});
        }

        function tourState(running) {
            playing = running;
            local.classList.toggle("playing", running);
            local.querySelector("span").textContent = running ? "Dừng" : "Điện Bàn";
            local.title = running ? "Dừng chuyến bay (Esc)" : "Bay từ vũ trụ đến Điện Bàn trong 12 giây";
        }
        function updateSpin() {
            spin.setAttribute("aria-pressed", String(rotating));
            spin.title = rotating ? "Dừng xoay địa cầu" : "Tự xoay địa cầu";
        }
        function stop() {
            if (playing) tourState(false);
            rotating = false;
            updateSpin();
            gl.stop();
            // stop() có thể phát moveend và hẹn một lượt tự xoay.
            clearTimeout(pending);
        }
        function rotate() {
            if (!enabled() || document.hidden || !auto || playing || !distant() || gl.isMoving()) return;
            rotating = true;
            updateSpin();
            const {lng, lat} = gl.getCenter();
            gl.easeTo({center:[lng-7,lat], duration:5000, easing:t=>t}, {spinStep:true});
        }
        function settled(event) {
            clearTimeout(pending);
            if (playing && event.tourEnd) tourState(false);
            if (!enabled() || playing || document.hidden) return;
            // Thu nhỏ bằng chuột/cảm ứng có thể giữ góc nghiêng của thành phố,
            // đẩy nửa dưới địa cầu ra ngoài khung. Chỉ chỉnh khi đã ngừng cuộn.
            if (gl.getZoom() < Math.max(2, fittedZoom + .6) && gl.getPitch() > .1) {
                pending = setTimeout(() => {
                    if (!enabled() || playing || document.hidden || gl.isMoving()) return;
                    const zoom = Math.min(gl.getZoom(), fittedZoom);
                    gl.easeTo({pitch:0, zoom, duration:reduced.matches ? 0 : 520});
                }, 100);
                return;
            }
            if (!auto || !distant()) return;
            pending = setTimeout(rotate, event.spinStep ? 0 : 1200);
        }
        function interrupt() {
            if (rotating || playing) stop();
        }
        function flight(target, duration) {
            if (!enabled()) return;
            stop();
            beforeFlight();
            gl.easeTo({...target, duration:reduced.matches ? 0 : duration});
        }
        function play() {
            if (!enabled()) return;
            if (playing) { stop(); return; }
            stop();
            beforeFlight();
            tourState(true);
            // Cùng tâm với điểm hạ cánh để không trượt ngang ở những mức zoom cuối.
            const center = [108.24624, 15.8949];
            gl.jumpTo({...atEarth(), center});
            gl.easeTo({center, zoom:16.6, bearing:-24, pitch:55, duration:12000,
                essential:true, easing:t=>t*t*(3-2*t)}, {tourEnd:true});
        }
        function setNight(value) {
            isNight = value;
            night.setAttribute("aria-pressed", String(value));
            night.title = value ? "Chuyển sang ban ngày" : "Chuyển sang ban đêm";
            light(gl, value);
            onNight(value);
        }
        function update() {
            if (!enabled()) return;
            const z = gl.getZoom();
            if (z < 5.5 && !stars) stars = Cosmos.mount(field);
            field.style.opacity = String(Math.max(0, Math.min(1, (5.5-z)/1.8)));
            const next = z < 3 ? "earth" : z < 7 ? "vietnam" : "local";
            if (region === next) return;
            region = next;
            stage.classList.toggle("orbital", z < 7);
            stage.classList.toggle("globe-halo", next === "earth");
            for (const button of [earth,vietnam,local]) {
                if (button === el(next)) button.setAttribute("aria-current","true");
                else button.removeAttribute("aria-current");
            }
        }
        function key(event) {
            if (!enabled()) return;
            if (event.key === "Escape") { auto = false; stop(); }
        }
        function visibility() {
            if (document.hidden) interrupt();
            else settled({});
        }
        earth.onclick = () => { auto = !reduced.matches; flight(atEarth(),2200); };
        vietnam.onclick = () => flight(atVN(),1950);
        local.onclick = play;
        night.onclick = () => { if (enabled()) setNight(!isNight); };
        spin.onclick = () => {
            if (!enabled()) return;
            auto = !rotating;
            stop();
            if (!auto) return;
            if (distant()) rotate();
            else flight(atEarth(),1750);
        };
        const events = ["pointerdown","wheel","keydown"];
        for (const type of events) canvas.addEventListener(type, interrupt, true);
        document.addEventListener("keydown", key);
        document.addEventListener("visibilitychange",visibility);
        gl.on("moveend",settled);
        tourState(false);
        updateSpin();
        return {
            update, stop, flight, resize, home:() => flight(atHome(), Math.abs(gl.getZoom()-12)>5 ? 2100 : 650),
            activate() { region=""; update(); settled({}); },
            night:()=>isNight,
            destroy() {
                stop();
                stars?.destroy();
                for (const type of events) canvas.removeEventListener(type,interrupt,true);
                document.removeEventListener("keydown",key);
                document.removeEventListener("visibilitychange",visibility);
                gl.off("moveend",settled);
            }
        };
    }
    return {overview:()=>ramp(3.75,1,5.8,0),projection, nightTiles, sky, basePaint, layers, light, mount};
})();

