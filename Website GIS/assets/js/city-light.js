// Ánh sáng minh họa cố định theo bản đồ, không phụ thuộc hướng quay camera.
const CityLight = (() => {
    const azimuth = 132, zenith = 44;
    const radians = Math.PI / 180;
    const metersPerPixel = 40075016.686 * Math.cos(15.8851 * radians) / 512;
    const day = {
        light: "#fffaf2", intensity: 0.55,
        roofs: ["#e3c7a7", "#f5dfbf", "#c5d2d9", "#9db1c7"],
        plan: "#e6c094", outline: "#795e40", shadow: "#112039"
    };
    const dusk = {
        light: "#ffd3ab", intensity: 0.59,
        roofs: ["#af8d83", "#cdaba0", "#a694a4", "#938fa8"],
        plan: "#c59676", outline: "#533c4c", shadow: "#060d25"
    };
    const roofColor = palette => ["case",["==",["get","heightSource"],"default"],palette===day?"#94adc3":"#706d89",["interpolate", ["linear"], ["get", "height"],
        2, palette.roofs[0], 5, palette.roofs[1], 10, palette.roofs[2], 18, palette.roofs[3]]];

    // MapLibre chỉ cho phép dịch lớp fill theo zoom. Các lát bóng dùng chung nguồn
    // và bố cục, mỗi lát mờ dần nếu chiều cao nhà chưa đạt tới độ cao lấy mẫu.
    // Giới hạn ở 12 m để tránh phải tạo một bộ đa giác bóng cho toàn khu vực.
    const samples = [1, 2.5, 4.25, 6.25, 8.75, 12];
    const shadowIds = samples.map((_, i) => i ? "building-shadow-" + i : "building-shadow");
    function shadowLayer(height, i) {
        const length = height * Math.tan(zenith * radians);
        function offset(zoom) {
            const pixels = length * 2 ** zoom / metersPerPixel;
            return ["literal", [pixels * Math.sin(azimuth * radians), -pixels * Math.cos(azimuth * radians)]];
        }
        return {
            id: shadowIds[i], type: "fill", source: "buildings", minzoom: 15,
            paint: {
                "fill-color": day.shadow,
                "fill-antialias": false,
                "fill-translate-anchor": "map",
                "fill-translate": ["interpolate", ["exponential", 2], ["zoom"], 15, offset(15), 19, offset(19)],
                "fill-opacity": ["interpolate", ["linear"], ["get", "height"],
                    samples[i - 1] || 0, 0, height, 0.145 - i * 0.013]
            }
        };
    }
    function layers() {
        return [
            {id: "building-footprints", type: "fill", source: "buildings", minzoom: 11,
                layout: {visibility: "none"},
                paint: {"fill-color": day.plan, "fill-outline-color": day.outline, "fill-opacity": 0.78}},
            ...samples.map(shadowLayer),
            {id: "buildings", type: "fill-extrusion", source: "buildings", minzoom: 11,
                paint: {
                    "fill-extrusion-base": ["get", "base"],
                    "fill-extrusion-height": ["get", "height"],
                    "fill-extrusion-color": roofColor(day),
                    "fill-extrusion-vertical-gradient": true,
                    "fill-extrusion-opacity": 1
                }}
        ];
    }
    function apply(gl, night) {
        const palette = night ? dusk : day;
        gl.setLight({anchor: "map", position: [1.15, azimuth, zenith],
            color: palette.light, intensity: palette.intensity});
        gl.setPaintProperty("buildings", "fill-extrusion-color", roofColor(palette));
        gl.setPaintProperty("building-footprints", "fill-color", palette.plan);
        gl.setPaintProperty("building-footprints", "fill-outline-color", palette.outline);
        for (const id of shadowIds) gl.setPaintProperty(id, "fill-color", palette.shadow);
    }
    function sync(gl, {visible, alignment}) {
        function show(id, enabled) {
            const value = enabled ? "visible" : "none";
            if ((gl.getLayoutProperty(id, "visibility") || "visible") !== value)
                gl.setLayoutProperty(id, "visibility", value);
        }
        show("building-footprints", visible && alignment);
        show("buildings", visible && !alignment);
        for (const id of shadowIds) show(id, visible && !alignment);
    }
    return {layers, apply, sync};
})();
