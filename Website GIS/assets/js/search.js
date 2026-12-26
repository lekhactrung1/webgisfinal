function installSearch(map, closePanel) {
    const list = document.getElementById("search-results");
    const scope = document.getElementById("search-scope");
    const source = new ol.source.Vector();
    const layer = new ol.layer.Vector({
        source, zIndex: 940, style: new ol.style.Style({image: new ol.style.Circle({
            radius: 7, fill: new ol.style.Fill({color: "#9a2672"}), stroke: new ol.style.Stroke({color: "#fff", width: 3})
        })})
    });
    map.addLayer(layer);
    let controller;
    const input = document.getElementById("place-search");
    const finder = input.closest(".place-finder");
    const narrow = matchMedia("(max-width:540px)");
    function updateHint() {
        scope.title = "Đổi nguồn tìm kiếm · " + scope.selectedOptions[0].textContent;
        input.placeholder = scope.value === "places"
            ? (narrow.matches ? "Địa danh" : "Tìm địa danh Việt Nam…")
            : (narrow.matches ? "Tìm cơ sở" : "Tìm trường học, cơ sở y tế…");
    }
    narrow.addEventListener("change", updateHint);
    updateHint();
    function dismissResults() {
        controller?.abort();
        list.replaceChildren();
    }
    function clearSearch() {
        dismissResults();
        source.clear();
    }
    scope.onchange = () => {
        clearSearch();
        updateHint();
    };
    input.addEventListener("input", () => {
        dismissResults();
        if (!input.value.trim()) source.clear();
    });
    finder.addEventListener("keydown", e => {
        if (e.key === "Escape") clearSearch();
    });
    document.addEventListener("pointerdown", e => {
        if (list.hasChildNodes() && !finder.contains(e.target)) dismissResults();
    });
    document.getElementById("search-form").onsubmit = async event => {
        event.preventDefault();
        const term = input.value.trim();
        dismissResults();
        if (!term) return;
        controller = new AbortController();
        const {signal} = controller;
        list.textContent = "Đang tìm…";
        try {
            let results;
            if (scope.value === "facilities") {
                const layers = CONFIG.dataLayers.filter(l => ["benhvien","truonghoc"].includes(l.key));
                results = (await Promise.all(layers.map(async l => (await GeoData.search(l.name, term, signal))
                    .map(p => ({...p, label: l.title + " · " + p.label}))))).flat();
            } else {
                const params = new URLSearchParams({q:term, format:"jsonv2", countrycodes:"vn", limit:5, email:CONFIG.nominatimEmail, "accept-language":"vi"});
                const res = await fetch("https://nominatim.openstreetmap.org/search?" + params, {signal});
                if (!res.ok) throw new Error("Nominatim trả về HTTP " + res.status);
                results = (await res.json()).map(p => ({
                    label:p.display_name, coordinate:ol.proj.fromLonLat([Number(p.lon),Number(p.lat)]), box:p.boundingbox?.map(Number)
                }));
            }
            if (signal.aborted) return;
            list.textContent = results.length ? "" : "Không tìm thấy kết quả.";
            for (const place of results) {
                const button = document.createElement("button");
                button.className = "result-item"; button.textContent = place.label;
                button.onclick = () => {
                    closePanel();
                    source.clear();
                    source.addFeature(new ol.Feature(new ol.geom.Point(place.coordinate)));
                    const b = place.box;
                    if (b?.length === 4 && b.every(Number.isFinite) && b[0] < b[1] && b[2] < b[3]) {
                        const extent = ol.proj.transformExtent([b[2], b[0], b[3], b[1]], "EPSG:4326", map.getView().getProjection());
                        map.getView().fit(extent, {padding:[35,35,35,35], maxZoom:18, duration:400});
                    } else map.getView().animate({center:place.coordinate, zoom:17, duration:400});
                    list.replaceChildren();
                };
                list.append(button);
            }
        } catch (error) { if (!signal.aborted) list.textContent = "Không tìm được dữ liệu. " + error.message; }
    };
    return layer;
}
