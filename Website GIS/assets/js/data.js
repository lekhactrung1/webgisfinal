// WFS mặc định EPSG:3857. Chân nhà yêu cầu CRS84 (kinh độ, vĩ độ).
const GeoData = (() => {
    const schemas = new Map();
    const featureCache = new Map();
    const normalized = key => key.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
    function wfsUrl(layer, options) {
        return CONFIG.wfsUrl + "?" + new URLSearchParams({
            service: "WFS", version: "2.0.0", typeNames: layer, outputFormat: "application/json",
            request: "GetFeature", srsName: "EPSG:3857", ...options
        });
    }
    async function readJson(url, signal) {
        const res = await fetch(url, {signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000)});
        if (!res.ok) throw new Error("GeoServer trả về HTTP " + res.status);
        return res.json();
    }
    async function allFeatures(layer, options = {}) {
        const bounds = CONFIG.facilityBounds[layer];
        const query = bounds ? {...options, bbox: bounds} : options;
        async function readPage(startIndex, count) {
            const page = await readJson(wfsUrl(layer, {...query, startIndex, count}));
            // GeoServer có thể gắn EPSG:4326 cho kết quả GeoJSON yêu cầu theo CRS84.
            // Không diễn giải số độ thành mét nếu máy chủ bỏ qua srsName.
            const expected = query.srsName || "EPSG:3857";
            if (page.crs != null) {
                const name = String(page.crs.properties?.name || "");
                const code = /(?:^|[:/])EPSG(?::(?:[^:]*:)?|\/[^/]*\/)(\d+)$/i.exec(name)?.[1];
                const ok = /CRS84$/i.test(expected)
                    ? /(?:^|[:/])CRS84$/i.test(name) || code === "4326"
                    : name === expected || (code && expected.toUpperCase() === "EPSG:" + code);
                if (!ok) throw Error("Sai hệ tọa độ WFS ở " + layer + " (cần " + expected + ", nhận " + (name || "không rõ") + ").");
            }
            return page;
        }
        const hits = await fetch(wfsUrl(layer, {...query, resultType: "hits", outputFormat: "application/gml+xml; version=3.2"}), {signal:AbortSignal.timeout(20000)});
        if (!hits.ok) throw new Error("Không đếm được đối tượng của " + layer);
        const xml = new DOMParser().parseFromString(await hits.text(), "application/xml");
        const matched = xml.documentElement.getAttribute("numberMatched");
        if (!matched || !/^\d+$/.test(matched)) throw new Error("Không xác nhận được tổng số đối tượng của " + layer);
        const total = Number(matched), result = [], ids = new Set();
        // Hạn chế số lần GeoServer phải đọc lại các bản ghi trước startIndex.
        // Dò giới hạn thực tế bằng trang đầu, vẫn đối chiếu đủ ID và trang cuối.
        const requested = Math.min(total, layer === CONFIG.buildings.layer ? 10000 : 3000);
        // Một số máy chủ giới hạn cả kết quả hits. Kiểm tra trang sau tổng đã báo.
        async function checkTail() {
            const tail = await readPage(total, 1);
            if (!Array.isArray(tail.features) || tail.features.length) {
                throw new Error("Tổng số đối tượng WFS bị giới hạn hoặc đã thay đổi ở " + layer + ". Kiểm tra cấu hình giới hạn WFS.");
            }
        }
        if (!requested) {
            await checkTail();
            return [];
        }
        const first = await readPage(0, requested);
        const size = first.features?.length;
        if (!size || size > requested) throw Error("Trang đầu không hợp lệ ở " + layer);
        let next = size;
        const pages = [first.features];
        let received=size;
        function progress() {
            if (layer !== CONFIG.buildings.layer || typeof document === "undefined") return;
            const status=document.getElementById("building-status");
            if (status) status.textContent="Đang tải chân nhà · "+Math.round(100*received/total)+"%";
        }
        progress();
        async function worker() {
            while(next < total) {
                const startIndex = next;
                next += size;
                const count = Math.min(size,total-startIndex);
                const page = await readPage(startIndex, count);
                if(page.features?.length !== count) throw Error("Trang dữ liệu thiếu ở "+layer+" ("+startIndex+")");
                pages[startIndex/size]=page.features;
                received+=count;
                progress();
            }
        }
        // Đợi các trang còn lại hoàn tất trước khi cho phép nạp lại sau lỗi.
        const jobs = await Promise.allSettled([checkTail(), ...Array.from({length:3},worker)]);
        const failed=jobs.find(job=>job.status==="rejected");
        if(failed) throw failed.reason;
        for(const page of pages) for(const f of page){
            const id=String(f.id ?? "").trim();
            if(!id || ids.has(id)) throw Error("Trùng hoặc thiếu mã trong "+layer);
            ids.add(id); result.push(f);
        }
        if (result.length !== total) throw new Error("Số đối tượng thay đổi trong khi tải " + layer);
        return result;
    }
    function memo(cache, key, load) {
        if (!cache.has(key)) cache.set(key, load().catch(e => { cache.delete(key); throw e; }));
        return cache.get(key);
    }
    function nameFields(layer) {
        return memo(schemas, layer, async () => {
            const schema = await readJson(wfsUrl(layer, {request: "DescribeFeatureType"}));
            const fields = schema.featureTypes[0].properties.filter(p => /string/i.test(p.type) && /^[\p{L}_][\p{L}0-9_]*$/u.test(p.name));
            const configured = CONFIG.facilityNames[layer];
            const names = configured?.length ? configured : fields.map(p => p.name).filter(key => /^(ten|name)|name$/.test(normalized(key)));
            if (!names.length || names.some(key => !fields.some(p => p.name === key))) throw new Error("Hãy khai báo cột tên của " + layer + " trong config.js.");
            return names;
        });
    }
    function nameOf(feature, fields) {
        return fields.map(k => feature.properties?.[k]).find(v => typeof v === "string" && v.trim()) || feature.id;
    }
    function locations(feature) {
        const geometry = feature.geometry;
        if (!geometry) return [];
        if (geometry.type === "Point") return [geometry.coordinates];
        if (geometry.type === "MultiPoint") return geometry.coordinates;
        const shape = new ol.format.GeoJSON().readGeometry(geometry);
        if (shape.getType() === "Polygon") return [shape.getInteriorPoint().getCoordinates().slice(0, 2)];
        if (shape.getType() === "MultiPolygon") return shape.getInteriorPoints().getCoordinates().map(p => p.slice(0, 2));
        return [];
    }
    function cached(layer) {
        return memo(featureCache, layer, () => allFeatures(layer));
    }
    async function search(layer, term, signal) {
        const fields = CONFIG.facilityNames[layer] || await nameFields(layer);
        const features = await cached(layer);
        if (signal?.aborted) throw new DOMException("Đã hủy", "AbortError");
        const key = normalized(term);
        if (!key) return [];
        return features.filter(f => fields.some(field => normalized(String(f.properties?.[field] || "")).includes(key)))
            .slice(0, 10).flatMap(f => locations(f).slice(0, 1).map(coordinate => ({
                coordinate, label: nameOf(f, fields)
            })));
    }
    function legendUrl(layer, style) {
        return CONFIG.wmsUrl + "?" + new URLSearchParams({SERVICE:"WMS", VERSION:"1.1.1",
            REQUEST:"GetLegendGraphic", FORMAT:"image/png", LAYER:layer, STYLE:style,
            LEGEND_OPTIONS:"forceLabels:on;forceTitles:off;fontAntiAliasing:true"});
    }
    function roads(features) {
        const lines = [], directions = [];
        for (const f of features) {
            const geom = f.geometry, props = f.properties || {};
            if (!geom || !["LineString","MultiLineString"].includes(geom.type)) continue;
            const tag = key => String(props[key] ?? "").trim().toLowerCase();
            if (["no", "private"].includes(tag("access")) || ["construction", "proposed"].includes(tag("highway"))) continue;
            const {roadClassField, allowedRoadClasses} = CONFIG.routing;
            if (roadClassField && allowedRoadClasses.length && !allowedRoadClasses.includes(String(props[roadClassField]))) continue;
            const field = CONFIG.routing.onewayField || Object.keys(props).find(k => normalized(k) === "oneway");
            const raw = String(props[field] ?? "").trim().toLowerCase();
            const direction = CONFIG.routing.onewayValues[raw] ?? (tag("junction") === "roundabout" ? 1 : 0);
            for (const line of geom.type === "LineString" ? [geom.coordinates] : geom.coordinates) {
                lines.push(line); directions.push(direction);
            }
        }
        return {lines, directions};
    }
    return {normalized, roads, allFeatures, cached, facilityList:cached, nameFields, nameOf, locations, search, legendUrl};
})();
