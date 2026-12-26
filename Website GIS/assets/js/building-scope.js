// Nhận trực tiếp các đỉnh theo thứ tự kinh độ, vĩ độ từ lớp nhà của đồ án.
const BuildingScope = (() => {
    const empty = () => ({type: "FeatureCollection", features: []});
    function gridHeight(ring) {
        if (typeof HEIGHT_GRID === "undefined") return 0;
        const {west,north,dx,dy,cols,values}=HEIGHT_GRID;
        let left=Infinity, right=-Infinity, bottom=Infinity, top=-Infinity;
        for (const [x,y] of ring) {
            left=Math.min(left,x); right=Math.max(right,x);
            bottom=Math.min(bottom,y); top=Math.max(top,y);
        }
        const col=Math.round(((left+right)/2-west)/dx);
        const row=Math.round((north-(bottom+top)/2)/dy);
        if (col<0 || col>=cols || row<0 || row>=values.length/cols) return 0;
        return values[row*cols+col]/10;
    }
    async function load() {
        const cfg = CONFIG.buildings;
        let features;
        const local = new URLSearchParams(location.search).get("nhacucbo") === "1";
        if (local && !cfg.heightField && cfg.layer === "webgis:DanCu") {
            try {
                const response = await fetch("./assets/data/dancu.geojson", {cache:"no-cache", signal:AbortSignal.timeout(15000)});
                if (!response.ok) throw new Error("HTTP " + response.status);
                const data = await response.json();
                if (data.type !== "FeatureCollection" || !Array.isArray(data.features) || !data.features.length)
                    throw new Error("Dữ liệu nhà cục bộ không hợp lệ.");
                features = data.features;
            } catch (error) { console.info("Đọc chân nhà qua WFS.", error.message); }
        }
        features ??= await GeoData.allFeatures(cfg.layer, {
            srsName: "urn:ogc:def:crs:OGC:1.3:CRS84",
            propertyName: [cfg.geometryField, cfg.heightField].filter(Boolean).join(",")
        });
        for (const f of features) {
            if (!["Polygon", "MultiPolygon"].includes(f.geometry?.type))
                throw new Error("Hình học nhà không hợp lệ tại " + f.id);
            const ring = f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
            const [lon, lat] = ring[0];
            if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
                throw new Error("GeoServer trả sai hệ tọa độ tại " + f.id);
            const height = cfg.heightField ? Number(f.properties?.[cfg.heightField]) : 0;
            const measured = height > 0 && Number.isFinite(height);
            const estimate = measured ? 0 : gridHeight(ring);
            f.properties = {height: measured ? height : estimate || cfg.defaultHeight, base:0,
                heightSource: measured ? "attribute" : estimate ? "grid" : "default"};
        }
        return {type: "FeatureCollection", features};
    }
    return {empty, load, gridHeight};
})();
