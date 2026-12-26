// ==========================================
// WEBGIS PBL4 - KẾT NỐI GEOSERVER
// Hiển thị 5 lớp dữ liệu (Dân cư, Đường, Nút giao, Bệnh viện, Trường học) bật/tắt độc lập
// + Tìm đường ngắn nhất giữa 2 điểm (cần assets/js/routing.js)
// ==========================================
(function () {
    "use strict";

    // ------------------------------------------
    // 0. CẤU HÌNH (sửa tại đây khi triển khai)
    // ------------------------------------------
    // Cờ cho biết đang trong chế độ đo (chặn popup + chặn click feature)
    let isMeasuring = false;

    // Cờ cho biết đang trong chế độ chọn 2 điểm tìm đường (cũng chặn popup)
    let isRouting = false, analysis = null;

    // ------------------------------------------
    // 1. THÔNG BÁO TRẠNG THÁI TRÊN TRANG
    // ------------------------------------------
    const statusBox = document.getElementById("map-status");

    function showStatus(message, retry = false, source = "map") {
        if (!statusBox) return;
        statusBox.dataset.source = source;
        statusBox.textContent = message;
        statusBox.hidden = false;
        const button = document.createElement("button");
        button.textContent = retry ? "Thử lại" : "Đóng";
        button.onclick = typeof retry === "function" ? () => { hideStatus(); retry(); } : retry ? retryData : hideStatus;
        statusBox.append(button);
    }

    function hideStatus() {
        if (!statusBox) return;
        statusBox.hidden = true;
        statusBox.textContent = "";
    }

    // ------------------------------------------
    // 2. CÁC LỚP BẢN ĐỒ NỀN
    // (Không dùng tile Google trực tiếp: vi phạm điều khoản và không có CORS
    //  nên làm hỏng chức năng xuất PDF. Thay bằng OSM + Esri, đều có CORS.)
    // ------------------------------------------
    const osmMap = new ol.layer.Tile({
        title: "OpenStreetMap",
        baseLayer: true,
        visible: false,
        source: new ol.source.XYZ({
            url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
            maxZoom: 19,
            crossOrigin: "anonymous",
            attributions: '© OpenStreetMap contributors'
        })
    });
    osmMap.set("attribution", "© OpenStreetMap contributors");

    const esriStreet = new ol.layer.Tile({
        title: "Esri Đường phố",
        baseLayer: true,
        visible: false,
        source: new ol.source.XYZ({
            url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
            maxZoom: 18,
            crossOrigin: "anonymous",
            attributions: "Tiles © Esri"
        })
    });
    esriStreet.set("attribution", "Tiles © Esri");

    const params = new URLSearchParams(location.search);
    const esriSatellite = SatelliteImagery.create(document.getElementById("imagery-version"),
        document.querySelector('[data-base="satellite"]'), params, syncShareLayers);

    const baseLayerList = [osmMap, esriStreet, esriSatellite];
    const regional = SatelliteImagery.region(esriSatellite, showStatus);

    const baseGroup = new ol.layer.Group({
        title: "Bản đồ nền",
        openInLayerSwitcher: true,
        layers: regional ? [...baseLayerList, regional.layer] : baseLayerList
    });

    // ------------------------------------------
    // 3. LAYER GROUP TỪ GEOSERVER
    // Một nguồn WMS cùng origin hiển thị các lớp đã chọn.
    // ------------------------------------------
    // Trạng thái bật/tắt của từng lớp dữ liệu (mặc định bật cả năm)
    const dataLayerState = {};
    CONFIG.dataLayers.forEach(function (l) { dataLayerState[l.key] = l.key==="duong"; });

    function activeDataLayers() {
        return CONFIG.dataLayers.filter(function (l) { return dataLayerState[l.key]; });
    }

    // Các lớp đang bật được gộp vào MỘT yêu cầu WMS (lớp đầu danh sách vẽ dưới cùng)
    function activeLayersParam() {
        return activeDataLayers().map(function (l) { return l.name; }).join(",");
    }

    // STYLES phải cùng thứ tự và cùng số lượng với LAYERS trong yêu cầu WMS.
    function activeStylesParam() {
        return activeDataLayers().map(function (l) { return l.style || ""; }).join(",");
    }

    // Một layer OpenLayers duy nhất; nó chỉ hiện khi có ít nhất một lớp dữ liệu đang bật
    const geoServerLayer = new ol.layer.Tile({
        title: CONFIG.wmsTitle,
        name: "dataLayers",
        visible: true
    });

    function createWmsSource() {
        return new ol.source.TileWMS({
            url: CONFIG.wmsUrl,
            params: {
                LAYERS: activeLayersParam(),
                STYLES: activeStylesParam(),
                VERSION: "1.1.1",
                FORMAT: "image/png",
                TRANSPARENT: true,
                TILED: true
            },
            serverType: "geoserver",
            crossOrigin: "anonymous"
        });
    }

    let wmsErrorShown = false;

    // Đối chiếu tên các layer trong CONFIG với danh sách layer thật trên GeoServer.
    // Nếu có tên sai thì báo ngay, kèm danh sách tên đúng để chép vào CONFIG.dataLayers.
    function checkLayerNames() {
        const url = CONFIG.wmsUrl + "?" + new URLSearchParams({
            SERVICE: "WMS", VERSION: "1.1.1", REQUEST: "GetCapabilities"
        }).toString();
        return fetch(url, {signal: AbortSignal.timeout(10000)})
            .then(function (response) {
                if (!response.ok) throw new Error("HTTP " + response.status);
                return response.text();
            })
            .then(function (text) {
                const xml = new DOMParser().parseFromString(text, "text/xml");
                const available = Array.from(xml.querySelectorAll("Layer > Name"))
                    .map(function (n) { return n.textContent.trim(); });
                if (!available.length) throw new Error("GeoServer không trả danh sách lớp");
                const missing = CONFIG.dataLayers.filter(function (l) {
                    return available.indexOf(l.name) === -1;
                });
                if (!missing.length) { if (!geoServerLayer.getVisible()) setConnection("GeoServer sẵn sàng", true); return; }
                // GetCapabilities có thể bỏ qua một lớp vẫn vẽ được bằng GetMap.
                console.info("Lớp chưa được liệt kê trong GetCapabilities:", missing.map(l => l.name));

            })
            .catch(function () { setConnection("GeoServer chưa kết nối", false); });
    }

    function retryData() {
        wmsErrorShown = false;
        journeys.resetCache();
        for(const refresh of reloadPoi)refresh();
        hideStatus();
        geoServerLayer.getSource()?.refresh();
        document.querySelectorAll(".layer-legend").forEach(img => { img.src = img.dataset.url; });
        checkLayerNames();
        scene.retryWms();
        if (!landscape.buildingsReady()) landscape.reloadBuildings();
    }

    function initWmsSource() {
        const source = createWmsSource();
        source.on("tileloaderror", () => {
            setConnection("Lỗi tải GeoServer", false);
            if (wmsErrorShown) return;
            wmsErrorShown = true;
            showStatus("Không tải được lớp bản đồ. Kiểm tra địa chỉ GeoServer trong config.js, tên lớp và quyền CORS cho trang mở trực tiếp.", true);
        });
        source.on("tileloadend", () => setConnection("Đã kết nối GeoServer", true));
        geoServerLayer.setSource(source);
        checkLayerNames();
    }

    // ------------------------------------------
    // 4. KHỞI TẠO BẢN ĐỒ
    // ------------------------------------------
    const map = new ol.Map({
        target: "map",
        controls: ol.control.defaults.defaults({zoom: false}),
        layers: [baseGroup, geoServerLayer],
        view: new ol.View({
            minZoom: 2, maxZoom: 20,
            center: ol.proj.fromLonLat(CONFIG.center),
            zoom: CONFIG.zoom
        })
    });

    regional?.connect(map);
    // Thanh tỉ lệ nằm ở góc dưới bên trái bản đồ (vị trí được cố định bằng CSS .ol-scale-line)
    // Trình duyệt có thể chặn thay URL bằng History API khi mở file cục bộ.
    if (location.protocol !== "file:") {
        map.addInteraction(new ol.interaction.Link({params: ["x","y","z","r"], replace: true}));
    } else {
        // Mở liên kết vị trí trên ổ đĩa mà không ghi lịch sử file://.
        const v=map.getView(), read=k=>params.get(k)?.trim()?Number(params.get(k)):NaN;
        const x=read("x"),y=read("y"),z=read("z"),r=read("r");
        if(Math.abs(x)<=20037508.35&&Math.abs(y)<=20037508.35)v.setCenter([x,y]);
        if(z>=2&&z<=20)v.setZoom(z);
        if(Number.isFinite(r))v.setRotation(r%(2*Math.PI));
    }
    const panel = document.getElementById("tools-panel");
    const toggle = document.getElementById("panel-toggle");
    const feedback = document.getElementById("map-feedback");
    function closePanel() {
        if (!mobile.matches) return;
        panel.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
    }
    const main = document.querySelector(".main");
    const mobile = matchMedia("(max-width:850px)");
    function setPanel(open) {
        panel.classList.toggle("open", open && mobile.matches);
        main.classList.toggle("panel-closed", !open && !mobile.matches);
        toggle.setAttribute("aria-expanded", String(open));
    }
    toggle.onclick = () => setPanel(mobile.matches ? !panel.classList.contains("open") : main.classList.contains("panel-closed"));
    document.getElementById("collapse-panel").onclick = () => setPanel(false);
    mobile.addEventListener("change", () => setPanel(!mobile.matches));
    setPanel(!mobile.matches);
    function openTab(key) {
        document.querySelectorAll("[data-page]").forEach(section => section.hidden = section.dataset.page !== key);
        document.querySelectorAll("[data-tab]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.tab === key)));
        document.getElementById("panel-content").scrollTop = 0;
        Workspace.title(key);
        if(key==="journeys")journeys.prepare();
        if(key!=="journeys"&&isRouting)cancelRoutePick();
        if(key!=="tools"&&isMeasuring){stopMeasure();feedback.textContent="";}
        if(key!=="journeys"&&!isMeasuring&&!isRouting)feedback.textContent="";
        analysis?.onTab(key);
    }
    document.querySelectorAll("[data-tab]").forEach(button => button.onclick = () => openTab(button.dataset.tab));
    openTab("layers");
    function syncShareLayers() {
        if (location.protocol === "file:") return;
        const url = new URL(location.href);
        url.searchParams.set("base", baseLayerList.findIndex(l => l.getVisible()));
        url.searchParams.set("imagery", esriSatellite.get("imagery"));
        url.searchParams.set("layers", activeDataLayers().map(l => l.key).join(","));
        history.replaceState(history.state, "", url);
    }
    if (params.has("layers")) {
        const enabled = params.get("layers").split(",");
        CONFIG.dataLayers.forEach(l => dataLayerState[l.key] = ["duong","nutgiao"].includes(l.key) && enabled.includes(l.key));
        geoServerLayer.setVisible(activeDataLayers().length > 0);
    }
    map.addControl(new ol.control.ScaleLine({ units: "metric", minWidth: 90 }));
    const fullScreenButton = document.getElementById("fullscreen");
    fullScreenButton.hidden = !document.fullscreenEnabled;
    fullScreenButton.onclick = async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.querySelector(".app").requestFullscreen();
        } catch (error) { showStatus("Không mở được toàn màn hình. " + error.message); }
    };
    document.addEventListener("fullscreenchange", () => {
        fullScreenButton.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement)));
        map.updateSize();
    });

    const mousePositionTarget = document.getElementById("mouse-position");
    // Xóa chữ tĩnh trong thẻ đích, nếu không control sẽ chèn thêm một dòng nữa bên dưới
    if (mousePositionTarget) mousePositionTarget.textContent = "";
    map.addControl(new ol.control.MousePosition({
        coordinateFormat: ol.coordinate.createStringXY(5),
        projection: "EPSG:4326",
        className: "mouse-position",
        placeholder: "Kinh độ, Vĩ độ",
        target: mousePositionTarget || undefined
    }));

    // ------------------------------------------
    // 4B. BỘ ĐIỀU KHIỂN GIAO DIỆN WEBGIS
    // ------------------------------------------
    const connectionLabel = document.getElementById("connection-label");
    const zoomLabel = document.getElementById("zoom-level");
    const measureHint = document.getElementById("measure-hint");
    const initialCenter = ol.proj.fromLonLat(CONFIG.center);
    const initialZoom = CONFIG.zoom;

    function setConnection(text, connected) {
        if (!connectionLabel) return;
        connectionLabel.textContent = text;
        connectionLabel.closest(".connection-pill").dataset.connected = String(connected);
    }

    function syncZoomLabel() {
        if (!zoomLabel) return;
        zoomLabel.textContent = "Thu phóng " + map.getView().getZoom().toLocaleString("vi-VN",{minimumFractionDigits:1,maximumFractionDigits:1});
    }
    map.getView().on("change:resolution", syncZoomLabel);
    syncZoomLabel();

    // Chọn bản đồ nền bằng các nút giao diện.
    document.querySelectorAll("[data-base]").forEach(function (button) {
        button.addEventListener("click", function () {
            const key = button.getAttribute("data-base");
            const selected = key === "osm" ? osmMap : key === "street" ? esriStreet : esriSatellite;
            baseLayerList.forEach(function (layer) { layer.setVisible(layer === selected); });
            syncShareLayers();
            document.querySelectorAll("[data-base]").forEach(function (item) {
                item.classList.toggle("active", item === button);
                item.setAttribute("aria-pressed", String(item === button));
            });
        });
    });

    const baseKeys = ["osm","street","satellite"];
    if (params.has("base") && /^[012]$/.test(params.get("base"))) {
        document.querySelector('[data-base="' + baseKeys[Number(params.get("base"))] + '"]').click();
    }

    // Năm lớp dữ liệu bật/tắt độc lập. Các ô được sinh từ CONFIG.dataLayers nên
    // muốn đổi tên hoặc thêm bớt lớp chỉ cần sửa CONFIG.
    const dataLayerList = document.getElementById("data-layer-list");

    function applyDataLayers() {
        const active = activeDataLayers();
        const source = geoServerLayer.getSource();
        if (source && active.length) {
            source.updateParams({
                LAYERS: activeLayersParam(),
                STYLES: activeStylesParam()
            });
        }
        geoServerLayer.setVisible(active.length > 0);
        closePopup();
    }

    if (dataLayerList) {
        CONFIG.dataLayers.forEach(function (cfg) {
            if(cfg.key==="dancu")return;
            const card = document.createElement("div");
            card.className = "map-layer";

            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "checkbox"; input.dataset.key=cfg.key;
            input.id = "layer-" + cfg.key;
            label.htmlFor = input.id;
            input.checked = !!dataLayerState[cfg.key];
            const symbol = document.createElement("span");
            symbol.className = "layer-symbol " + cfg.key;
            symbol.innerHTML = gisIcon(({duong:"route",nutgiao:"network",benhvien:"cross",truonghoc:"graduation-cap"})[cfg.key] || "layers");
            label.append(symbol,cfg.title);
            card.append(label,input);
            dataLayerList.appendChild(card);
            if(["benhvien","truonghoc"].includes(cfg.key)){
                const count=document.createElement("span");
                count.className="layer-total";
                count.id=cfg.key==="benhvien"?"n-health":"n-school";
                count.textContent="…";
                input.before(count);
                input.checked=true;
                input.onchange=()=>{poi[cfg.key].setVisible(input.checked);scene.syncLayers();closePopup()};
                return;
            }

            const legend = document.createElement("img");
            legend.className = "layer-legend";
            legend.alt = "Chú giải " + cfg.title;
            legend.dataset.url = GeoData.legendUrl(cfg.name, cfg.style);
            legend.hidden = !input.checked;
            legend.loading = "lazy";
            legend.decoding = "async";
            legend.onerror = () => { legend.classList.add("legend-unavailable"); };
            legend.onload = () => { legend.classList.remove("legend-unavailable"); };
            if (input.checked) legend.src = legend.dataset.url;
            const legendRow=document.createElement("div");
            legendRow.append(cfg.title,legend);
            document.getElementById("layer-legends").appendChild(legendRow);

            input.addEventListener("change", function () {
                dataLayerState[cfg.key] = input.checked;
                applyDataLayers();
                legend.hidden = !input.checked;
                if (input.checked && !legend.getAttribute("src")) legend.src = legend.dataset.url;
                syncShareLayers();
            });
        });
    }

    // Điều khiển thu phóng.
    document.getElementById("zoom-in").addEventListener("click", function () {
        const view = map.getView();
        view.animate({ zoom: Math.min(view.getZoom() + 1, 20), duration: 180 });
    });
    document.getElementById("zoom-out").addEventListener("click", function () {
        const view = map.getView();
        view.animate({ zoom: Math.max(view.getZoom() - 1, 2), duration: 180 });
    });
    document.getElementById("btn-reset").addEventListener("click", function () {
        map.getView().animate({ center: initialCenter, zoom: initialZoom, rotation: 0, duration: 350 });
    });

    document.getElementById("quick-home").onclick = () => document.getElementById("btn-reset").click();

    // Vị trí của tôi (giống Google Maps): chấm xanh viền trắng + vòng sai số,
    // cập nhật liên tục. Chỉ xin quyền định vị khi người dùng chủ động nhấn nút.
    const locateButton = document.getElementById("btn-locate");
    // Giữ nguyên cấu trúc <b>icon</b> + chữ như trong HTML để nút không bị đổi bố cục
    const LOCATE_LABEL = gisIcon("locate-fixed")+"Vị trí của tôi";
    const LOCATE_LOADING = gisIcon("x")+"Hủy định vị";
    const LOCATE_BLUE = "26,115,232";

    const accuracyFeature = new ol.Feature();
    const positionFeature = new ol.Feature();
    accuracyFeature.setStyle(new ol.style.Style({
        fill: new ol.style.Fill({ color: "rgba(" + LOCATE_BLUE + ",0.14)" }),
        stroke: new ol.style.Stroke({ color: "rgba(" + LOCATE_BLUE + ",0.45)", width: 1 })
    }));
    positionFeature.setStyle([
        // bóng mờ, viền trắng, lõi xanh
        new ol.style.Style({ image: new ol.style.Circle({
            radius: 12, fill: new ol.style.Fill({ color: "rgba(0,0,0,0.16)" })
        }) }),
        new ol.style.Style({ image: new ol.style.Circle({
            radius: 10, fill: new ol.style.Fill({ color: "#ffffff" })
        }) }),
        new ol.style.Style({ image: new ol.style.Circle({
            radius: 7, fill: new ol.style.Fill({ color: "rgb(" + LOCATE_BLUE + ")" })
        }) })
    ]);
    // Vùng sai số được thêm trước nên nằm dưới chấm xanh.
    const locationLayer = new ol.layer.Vector({
        source: new ol.source.Vector({ features: [accuracyFeature, positionFeature] }),
        zIndex: 1000
    });
    map.addLayer(locationLayer);

    const geolocation = new ol.Geolocation({
        projection: map.getView().getProjection(),
        trackingOptions: { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
    });
    let waitingFirstFix = false;

    function setLocateButton(state) {
        locateButton.setAttribute("aria-pressed", String(state !== "idle"));
        locateButton.classList.toggle("active", state === "active");
        locateButton.innerHTML = state === "loading" ? LOCATE_LOADING : state === "active" ? gisIcon("locate-fixed")+"Tắt định vị" : LOCATE_LABEL;
    }

    // Thu phóng để thấy trọn vòng sai số quanh vị trí hiện tại (tối đa mức 17).
    function centerOnMe() {
        const position = geolocation.getPosition();
        if (!position) return;
        const accuracy = geolocation.getAccuracyGeometry();
        const view = map.getView();
        if (accuracy) {
            view.fit(accuracy.getExtent(), { padding: [70, 70, 70, 70], maxZoom: 17, duration: 500 });
        } else {
            view.animate({ center: position, zoom: 17, duration: 500 });
        }
    }

    // accuracyGeometry là thuộc tính được cập nhật sau cùng trong mỗi lần có vị trí mới.
    geolocation.on("change:accuracyGeometry", function () {
        const position = geolocation.getPosition();
        const accuracy = geolocation.getAccuracyGeometry();
        if (!position || !accuracy) return;
        positionFeature.setGeometry(new ol.geom.Point(position));
        accuracyFeature.setGeometry(accuracy);
        if (waitingFirstFix) {
            waitingFirstFix = false;
            setLocateButton("active");
            centerOnMe();
        }
    });

    geolocation.on("error", function (error) {
        geolocation.setTracking(false);
        waitingFirstFix = false;
        setLocateButton("idle");
        positionFeature.setGeometry(undefined);
        accuracyFeature.setGeometry(undefined);
        showStatus(error.code === 1
            ? "Bạn chưa cấp quyền truy cập vị trí. Hãy cho phép định vị trong trình duyệt."
            : "Không xác định được vị trí hiện tại. Hãy thử lại ngoài trời hoặc kiểm tra GPS.");
    });

    locateButton.title = "Hiện vị trí của bạn trên bản đồ (nhấn lại để tắt)";
    locateButton.addEventListener("click", function () {
        if (!window.isSecureContext || !navigator.geolocation) {
            showStatus("Định vị cần HTTPS hoặc localhost và trình duyệt hỗ trợ GPS.");
            return;
        }
        // Nhấn lần nữa để dừng theo dõi và xóa dấu vị trí.
        if (geolocation.getTracking()) {
            waitingFirstFix = false;
            geolocation.setTracking(false);
            positionFeature.setGeometry(undefined);
            accuracyFeature.setGeometry(undefined);
            setLocateButton("idle");
            return;
        }
        waitingFirstFix = true;
        setLocateButton("loading");
        closePanel();
        geolocation.setTracking(true);
    });

    // ==========================================
    // TÌM ĐỊA ĐIỂM BẰNG NOMINATIM (OpenStreetMap)
    // Yêu cầu: email liên hệ BẮT BUỘC theo usage policy
    // ==========================================
    const searchLayer = installSearch(map, closePanel);

    // ------------------------------------------
    // 4C. CÔNG CỤ ĐO KHOẢNG CÁCH / DIỆN TÍCH
    // ------------------------------------------
    const measureSource = new ol.source.Vector();
    const measureLayer = new ol.layer.Vector({
        declutter: "measurements",
        source: measureSource,
        zIndex: 1010,
        style: new ol.style.Style({
            fill: new ol.style.Fill({ color: "rgba(36,118,210,0.16)" }),
            stroke: new ol.style.Stroke({ color: "#2476d2", width: 3, lineDash: [8, 5] }),
            image: new ol.style.Circle({
                radius: 5, fill: new ol.style.Fill({ color: "#fff" }),
                stroke: new ol.style.Stroke({ color: "#2476d2", width: 2 })
            })
        })
    });
    map.addLayer(measureLayer);
    let activeDraw = null;

    function stopMeasure() {
        if (activeDraw) {
            map.removeInteraction(activeDraw);
            activeDraw = null;
        }
        isMeasuring = false;
        document.querySelectorAll("#btn-measure-distance,#btn-measure-area").forEach(function (b) {
            b.classList.remove("active");
        });
    }

    function formatDistance(line) {
        const length = Spatial.length(Spatial.lines(line));
        return length >= 1000 ? (length / 1000).toFixed(2) + " km" : length.toFixed(1) + " m";
    }
    const squareMetres = new Intl.NumberFormat("vi-VN", {minimumFractionDigits: 1, maximumFractionDigits: 1});
    const squareKilometres = new Intl.NumberFormat("vi-VN", {minimumFractionDigits: 3, maximumFractionDigits: 3});
    function formatArea(polygon) {
        const area = Spatial.measure(polygon).area;
        return area >= 1000000
            ? squareKilometres.format(area / 1000000) + " km²"
            : squareMetres.format(area) + " m²";
    }

    // OpenLayers vẽ lại cùng một đối tượng khi rê chuột và khi hoàn tất đa giác.
    function showAreaOnMap(feature) {
        const outline = measureLayer.getStyle();
        const text = new ol.style.Text({
            font: 'bold 15px "Segoe UI", Arial, sans-serif',
            fill: new ol.style.Fill({color: "#fff"}),
            backgroundFill: new ol.style.Fill({color: "rgba(15,52,87,0.96)"}),
            backgroundStroke: new ol.style.Stroke({color: "#fff", width: 1.5}),
            padding: [4, 8, 4, 8],
            declutterMode: "none"
        });
        const caption = new ol.style.Style({
            geometry: f => f.getGeometry().getInteriorPoint(),
            text, zIndex: 2
        });
        feature.setStyle((f, resolution) => {
            const polygon = f.getGeometry();
            const result = f.get("measureLabel");
            if (!result && !polygon.getArea()) return outline;
            text.setText(result || formatArea(polygon));
            // Với vùng thấp, đặt nhãn sát phía trên để không che nét vẽ.
            const height = ol.extent.getHeight(polygon.getExtent()) / resolution;
            text.setOffsetY(height < 42 ? -height / 2 - 19 : 0);
            return [outline, caption];
        });
    }

    function startMeasure(type) {
        analysis?.stop();
        closePanel();
        closePopup();
        cancelRoutePick(); // đo và chọn điểm tìm đường không chạy cùng lúc
        stopMeasure();
        isMeasuring = true;
        const button = document.getElementById(type === "LineString" ? "btn-measure-distance" : "btn-measure-area");
        button.classList.add("active");
        activeDraw = new ol.interaction.Draw({ source: measureSource, type: type, stopClick: true });
        map.addInteraction(activeDraw);
        measureHint.textContent = type === "LineString"
            ? "Nhấn các điểm trên bản đồ, nhấp đúp để kết thúc đo. Nhấn Esc để hủy."
            : "Chọn các đỉnh vùng cần đo, nhấp đúp để kết thúc. Nhấn Esc để hủy.";
        feedback.textContent = measureHint.textContent;
        if (type === "Polygon") {
            activeDraw.on("drawstart", event => {
                feedback.textContent = "";
                showAreaOnMap(event.feature);
            });
        }
        activeDraw.on("drawend", function (event) {
            const geometry = event.feature.getGeometry();
            const label = type === "Polygon" ? formatArea(geometry) : formatDistance(geometry);
            event.feature.set("measureLabel", label);
            if (type === "Polygon") {
                measureHint.textContent = "Đã đo xong. Chọn công cụ để đo tiếp.";
                feedback.textContent = "";
            } else {
                const paint = measureLayer.getStyle().clone();
                paint.setText(new ol.style.Text({text: label, placement: "point", overflow: true,
                    font: "bold 13px Arial", fill: new ol.style.Fill({color:"#123d78"}),
                    stroke: new ol.style.Stroke({color:"#fff", width:4})}));
                event.feature.setStyle((feature,resolution)=>{
                    const extent=feature.getGeometry().getExtent();
                    return Math.max(ol.extent.getWidth(extent),ol.extent.getHeight(extent)) >= resolution*80 ? paint : measureLayer.getStyle();
                });
                measureHint.textContent = "Khoảng cách: " + label;
                feedback.textContent = measureHint.textContent;
            }
            // Hẹn 250ms để tránh double-click tạo thêm điểm ở lần đo sau
            const finished = activeDraw;
            setTimeout(() => { if (activeDraw === finished) stopMeasure(); }, 250);
        });
    }

    document.getElementById("btn-measure-distance").addEventListener("click", function () {
        startMeasure("LineString");
    });
    document.getElementById("btn-measure-area").addEventListener("click", function () {
        startMeasure("Polygon");
    });
    document.getElementById("btn-clear-measure").addEventListener("click", function () {
        stopMeasure();
        measureSource.clear();
        feedback.textContent = "";
        measureHint.textContent = "Đã xóa các phép đo.";
    });

    // Phím Esc: hủy chế độ đo / chọn điểm tìm đường và đóng popup
    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        analysis?.stop();
        if (isMeasuring) {
            stopMeasure();
            measureHint.textContent = "Đã hủy đo.";
        }
        cancelRoutePick();
        closePanel();
        feedback.textContent = "";
        closePopup();
    });

    // ------------------------------------------
    // 4D. Mạng đường, hành trình nhiều chặng và khả năng tiếp cận
    // Người dùng nhấn nút, rồi chọn điểm A và điểm B trên bản đồ. Mạng đường được tải MỘT lần
    // từ GeoServer qua WFS (lớp đường và lớp nút giao), dựng đồ thị rồi chạy A*
    // bằng assets/js/routing.js. Kết quả vẽ lên bản đồ kèm quãng đường.
    // ------------------------------------------

    const routeCasingStyle = new ol.style.Style({
        stroke: new ol.style.Stroke({ color: "rgba(255,255,255,0.95)", width: 9, lineCap: "round", lineJoin: "round" }),
        zIndex: 1
    });
    const routeLineStyle = new ol.style.Style({
        stroke: new ol.style.Stroke({ color: "#1565dc", width: 5, lineCap: "round", lineJoin: "round" }),
        zIndex: 2
    });
    const routeLinkStyle = new ol.style.Style({
        stroke: new ol.style.Stroke({ color: "#555555", width: 2, lineDash: [4, 6] }),
        zIndex: 0
    });
    function makeMarkerStyle(label, color) {
        return new ol.style.Style({
            image: new ol.style.Circle({
                radius: 12,
                fill: new ol.style.Fill({ color: color }),
                stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
            }),
            text: new ol.style.Text({
                text: label,
                font: "bold 12px 'Segoe UI', Arial, sans-serif",
                fill: new ol.style.Fill({ color: "#ffffff" })
            }),
            zIndex: 5
        });
    }
    const routeMarkerStyles = {
        start: makeMarkerStyle("A", "#1e9e5a"),
        end: makeMarkerStyle("B", "#c62828")
    };
    const nearEnd=routeMarkerStyles.end.clone();
    nearEnd.getImage().setDisplacement([0,-30]);
    nearEnd.getText().setOffsetY(30);
    function routeStyle(feature,resolution) {
        const kind = feature.get("kind");
        if(kind==="end"){
            const start=routeSource.getFeatureById("start")?.getGeometry().getCoordinates();
            const end=feature.getGeometry().getCoordinates();
            if(start && Math.hypot(end[0]-start[0],end[1]-start[1])<29*resolution) return nearEnd;
        }
        if (kind === "route") return [routeCasingStyle, routeLineStyle];
        if (kind === "link") return routeLinkStyle;
        return routeMarkerStyles[kind];
    }

    const routeSource = new ol.source.Vector();
    const routeLayer = new ol.layer.Vector({ source: routeSource, zIndex: 950, style: routeStyle });
    map.addLayer(routeLayer);

    function fitRoute() {
        const view=map.getView(), [w,h]=map.getSize();
        const side=Math.min(74,w*.16), top=Math.min(112,h*.24), bottom=Math.min(110,h*.23);
        view.cancelAnimations();
        view.fit(routeSource.getExtent(), {padding:[top,side,bottom,side],maxZoom:18,duration:300});
    }

    let routeMeters=null,baseline=null;
    const journeys=installJourneys({map,routeSource,makeMarkerStyle,fitRoute,stopMeasure,closePopup,closePanel,feedback,panel,mobile,
        setRouting:v=>isRouting=v,isMeasuring:()=>isMeasuring||analysis?.busy(),stopAnalysis:()=>analysis?.stop(),
        setResult:(m,s)=>{routeMeters=m;baseline=s;}});
    const {cancelRoutePick,stopRoutePick,clearRoute,loadRoadGraph}=journeys;
    setConnection("Đang tải GeoServer", false);
    initWmsSource();

    // ------------------------------------------
    // 5. POPUP GETFEATUREINFO (JSON, dựng DOM bằng textContent => không XSS)
    // ------------------------------------------
    const popupContainer = document.getElementById("ol-popup");
    const popupTitle = document.getElementById("ol-popup-title");
    const popupContent = document.getElementById("ol-popup-content");
    const popupCloser = document.getElementById("ol-popup-closer");

    let popupOverlay = null;
    let infoController = null;

    function closePopup() {
        infoController?.abort();
        infoController = null;
        if (popupOverlay) popupOverlay.setPosition(undefined);
    }

    // Chừa dải tìm kiếm, nút thu phóng và thước tỷ lệ khi tự căn cửa sổ thông tin.
    function showPopup(coordinate){
        popupOverlay.setPosition(coordinate);
        requestAnimationFrame(()=>{
            if(!popupOverlay.getPosition())return;
            const bounds=map.getTargetElement().getBoundingClientRect();
            const box=popupContainer.getBoundingClientRect(),zoom=document.querySelector(".zoom-stack").getBoundingClientRect();
            const right=box.bottom>zoom.top-8?zoom.left-9:bounds.right-10;
            const top=bounds.top+74,bottom=bounds.bottom-50;
            const dx=Math.min(box.left-bounds.left-10,Math.max(0,box.right-right));
            const dy=box.top<top?box.top-top:Math.max(0,box.bottom-bottom);
            if(dx||dy){
                const [w,h]=map.getSize(),center=map.getCoordinateFromPixel([w/2+dx,h/2+dy]);
                if(center)map.getView().animate({center,duration:195});
            }
        });
    }
    function formatValue(value) {
        if (value === null || value === undefined) return "";
        if (typeof value === "object") return JSON.stringify(value);
        return String(value);
    }

    function buildFeatureInfo(features) {
        const fragment = document.createDocumentFragment();

        features.forEach(function (feature) {
            const block = document.createElement("div");
            block.className = "popup-feature";

            // id của GeoServer có dạng "tenLop.123" => đổi sang tên hiển thị trong CONFIG
            const prefix = feature.id ? String(feature.id).split(".")[0] : "";
            const cfg = CONFIG.dataLayers.filter(function (l) {
                return l.name.split(":").pop() === prefix;
            })[0];
            const layerName = cfg ? cfg.title : (prefix || "Đối tượng");
            const heading = document.createElement("div");
            heading.className = "popup-feature-title";
            heading.textContent = layerName;
            block.appendChild(heading);

            const table = document.createElement("table");
            table.className = "popup-table";
            const body = document.createElement("tbody");

            Object.keys(feature.properties || {}).forEach(function (key) {
                if (/^(gid|fid|id|objectid|ogc_fid|geom|the_geom|shape(?:_.*|len|length|area)?)$/i.test(key)) return;
                const labels = {name:"Tên",ten:"Tên",tenbv:"Tên bệnh viện",tentruong:"Tên trường",tentruonghoc:"Tên trường học",tenbenhvien:"Tên bệnh viện",tenduong:"Tên đường",address:"Địa chỉ",diachi:"Địa chỉ",type:"Loại",phone:"Điện thoại",dienthoai:"Điện thoại",loaiduong:"Loại đường",oneway:"Một chiều",danso:"Dân số",chuyenkhoa:"Chuyên khoa",captruong:"Cấp trường"};
                Object.assign(labels,{benhvi:"Tên",truong:"Tên",highway:"Phân loại",surface:"Mặt đường",lanes:"Số làn",maxspeed:"Tốc độ tối đa",bridge:"Cầu",access:"Tiếp cận",namevi:"Tên tiếng Việt",ref:"Mã tuyến"});
                const val=String(feature.properties[key]??"").trim();
                if(!labels[GeoData.normalized(key)] || !val || /^(null|undefined|n[/]a)$/i.test(val))return;
                const row = document.createElement("tr");
                const th = document.createElement("th");
                const td = document.createElement("td");
                th.scope = "row";
                th.textContent = labels[GeoData.normalized(key)] || key.replace(/_/g, " ");
                const terms={yes:"Có",no:"Không",primary:"Đường chính",residential:"Đường dân cư",tertiary:"Đường cấp ba",secondary:"Đường cấp hai",trunk:"Đường trục",service:"Đường nội bộ",track:"Đường nội đồng",footway:"Lối đi bộ",asphalt:"Nhựa",concrete:"Bê tông",paved:"Có trải mặt",construction:"Đang thi công",private:"Dùng riêng"};
                td.textContent = Object.hasOwn(terms,val)?terms[val]:formatValue(feature.properties[key]);
                row.appendChild(th);
                row.appendChild(td);
                body.appendChild(row);
            });

            if(!body.children.length)heading.textContent+=" · "+feature.id;table.appendChild(body);
            block.appendChild(table);
            fragment.appendChild(block);
        });

        return fragment;
    }

    if (popupContainer && popupContent && popupCloser) {
        popupOverlay = new ol.Overlay({
            element: popupContainer,
            autoPan: false
        });
        map.addOverlay(popupOverlay);
        // Khi người dùng kéo hoặc thu phóng, đóng thẻ cũ để thẻ không trôi lên thanh công cụ.
        map.on("pointerdrag",closePopup);
        map.getViewport().addEventListener("wheel",e=>{
            if(!popupContainer.contains(e.target))closePopup();
        },{passive:true});
        for(const id of ["zoom-in","zoom-out","quick-home","focus-buildings","focus-rivers","btn-reset"]){
            document.getElementById(id).addEventListener("click",closePopup,true);
        }

        popupCloser.addEventListener("click", function (event) {
            event.preventDefault();
            closePopup();
            popupCloser.blur();
        });

        map.on("singleclick", function (event) {
            // Đang đo hoặc đang chọn điểm tìm đường => không truy vấn feature (tránh popup đè lên điểm chọn)
            if (isMeasuring || isRouting || analysis?.busy() || journeys.busy()) return;
            const record=map.forEachFeatureAtPixel(event.pixel,f=>f.get("record"),{hitTolerance:5,layerFilter:l=>Object.values(poi).includes(l)});
            if(record){closePopup();popupTitle.textContent="Thông tin cơ sở";popupContent.replaceChildren(buildFeatureInfo([record]));showPopup(event.coordinate);return;}

            const local=map.forEachFeatureAtPixel(event.pixel,(f,l)=>({f,l}),{
                hitTolerance:2,layerFilter:l=>l===landscape.rivers||l===landscape.buildings
            });
            if(local){
                const {f,l}=local,house=l===landscape.buildings;
                closePopup();popupTitle.textContent=house?"Nhà và công trình":f.get("name")||"Mạng sông";
                const kind=f.get("heightSource");
                const sourceLabel=kind==="attribute"?"Theo thuộc tính GIS":kind==="grid"?"Ước tính GHSL 2018 · ô 90 m":"Minh họa do thiếu số liệu";
                const rows=house?[["Mã",f.getId()],["Diện tích chân nhà",formatArea(f.getGeometry())],
                  ["Chiều cao",Number(f.get("height")).toLocaleString("vi-VN")+" m"],["Nguồn",sourceLabel]]:
                  [["Mã tuyến",f.getId()],["Chiều dài đối tượng",formatDistance(f.getGeometry())],["Nguồn","© OpenStreetMap contributors"]];
                const table=document.createElement("table");table.className="popup-table";
                for(const [k,v] of rows){const row=table.insertRow();const th=document.createElement("th");th.textContent=k;
                    row.append(th);row.insertCell().textContent=v||"Chưa có";}
                popupContent.replaceChildren(table);showPopup(event.coordinate);return;
            }
            const source = geoServerLayer.getSource();

            // Lớp GeoServer đang tắt hoặc chưa sẵn sàng => không có gì để truy vấn
            if (!source || !geoServerLayer.getVisible()) {
                closePopup();
                return;
            }

            const view = map.getView();
            const infoUrl = source.getFeatureInfoUrl(
                event.coordinate,
                view.getResolution(),
                view.getProjection(),
                { INFO_FORMAT: "application/json", FEATURE_COUNT: 10, BUFFER: activeDataLayers().some(l => ["nutgiao","truonghoc","benhvien"].includes(l.key)) ? 8 : 3 }
            );

            if (!infoUrl) {
                closePopup();
                return;
            }

            // Hủy request cũ để kết quả cũ không ghi đè kết quả mới
            if (infoController) infoController.abort();
            const controller = new AbortController();
            infoController = controller;

            fetch(infoUrl, { signal: AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]) })
                .then(function (response) {
                    if (!response.ok) {
                        throw new Error("WMS GetFeatureInfo trả về HTTP " + response.status);
                    }
                    return response.json();
                })
                .then(function (data) {
                    if (controller !== infoController) return;
                    const features = (data && data.features) || [];

                    if (!features.length) {
                        closePopup();
                        return;
                    }

                    if (popupTitle) popupTitle.textContent = "Thông tin đối tượng";
                    popupContent.replaceChildren(buildFeatureInfo(features));
                    showPopup(event.coordinate);
                })
                .catch(function (error) {
                    if (error.name === "AbortError") return;
                    showStatus("Không đọc được thuộc tính. Kiểm tra kết nối và quyền CORS của GeoServer cho trang mở trực tiếp. " + error.message, true);
                    closePopup();
                });
        });

        let frame = 0, pixel, lastHit = 0;
        map.on("pointermove", event => {
            pixel = event.pixel;
            if (analysis?.busy() || frame || event.dragging || isRouting || isMeasuring || performance.now()-lastHit < 100) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (isRouting || isMeasuring || analysis?.busy()) return;
                lastHit = performance.now();
                const hit = geoServerLayer.getVisible() && geoServerLayer.getData(pixel)?.[3] > 0;
                map.getTargetElement().style.cursor = hit ? "pointer" : "";
            });
        });
    }

    const el=id=>document.getElementById(id);
    if(typeof installRoadReview==="function"&&typeof ROAD_REVIEW!=="undefined"){
        installRoadReview(map,el,closePopup);
    }
    const poi={},reloadPoi=[];
    window.addEventListener("gis-retry",retryData);
    for(const cfg of CONFIG.dataLayers.filter(l=>["benhvien","truonghoc"].includes(l.key))){
        const health=cfg.key==="benhvien",source=new ol.source.Vector();
        const badge=gisIcon(health?"cross":"graduation-cap")
            .replace('<svg class="ic"','<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26"')
            .replace('0 0 24 24','-9 -9 42 42').replace('stroke="currentColor"','stroke="white"')
            .replace('stroke-width="1.85"','stroke-width="2.8"')
            .replace('aria-hidden="true">','aria-hidden="true"><circle cx="12" cy="12" r="18" fill="'+(health?"#c72f50":"#1854ad")+'" stroke="white" stroke-width="3.2"/>');
        const marker=new ol.style.Style({image:new ol.style.Icon({src:"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(badge)})});
        const layer=poi[cfg.key]=new ol.layer.Vector({source,zIndex:health?921:920,style:marker,declutter:"facilities"});
        map.addLayer(layer);
        function refreshPoints(){
          if(!source.isEmpty())return;
          GeoData.facilityList(cfg.name).then(rows=>{
            if(!source.isEmpty())return;
            const points=rows.flatMap(row=>GeoData.locations(row).slice(0,1).map(p=>new ol.Feature({geometry:new ol.geom.Point(p.slice(0,2)),kind:cfg.key,label:GeoData.nameOf(row,CONFIG.facilityNames[cfg.name]),record:row})));
            source.addFeatures(points);
            el(health?"n-health":"n-school").textContent=points.length;
        }).catch(err=>{el(health?"n-health":"n-school").textContent="—";showStatus(cfg.title+" · "+err.message,true)});
        }
        reloadPoi.push(refreshPoints);refreshPoints();
    }
    el("network").onclick=async()=>{
        el("network").disabled=true;el("net").textContent="Đang dựng mạng…";
        const mode=el("transport").value;
        try{
            const g=await loadRoadGraph();
            if(mode!==el("transport").value)return;
            const km=g.eLen.reduce((a,b)=>a+b,0)/1000;
            el("net").textContent=[
                el("transport").selectedOptions[0].textContent,
                g.nodeCount.toLocaleString("vi-VN")+" đỉnh",g.edgeCount.toLocaleString("vi-VN")+" đoạn",
                km.toLocaleString("vi-VN",{maximumFractionDigits:1})+" km trên đồ thị",
                g.audit.components+" nhóm liên thông khi bỏ qua chiều đi",
                g.audit.separated+" vị trí tách theo tầng",
                g.audit.blankOneway+" đoạn trống chiều, "+g.audit.blankSpeed+" đoạn trống tốc độ. "+directionNote(g.audit)
            ].join(" · ");
        }
        catch(err){el("net").textContent=err.message}finally{el("network").disabled=false}
    };
    const landscape = installLandscape(map);
    const scene = installScene({map, landscape, activeDataLayers, geoServerLayer, baseLayerList, regional,
        closePanel, closePopup, showStatus, buildFeatureInfo,
        clearBaseStatus: () => { if (statusBox?.dataset.source === "base3d") hideStatus(); },
        stopDrawing: () => {analysis?.stop();stopMeasure();cancelRoutePick();feedback.textContent="";},
        resultLayers:[...Object.entries(poi),["route",routeLayer],["measure",measureLayer],["location",locationLayer],["search",searchLayer]]});
    landscape.connect(scene);
    Workspace.setup();
    analysis=installDashboard({map,landscape,openTab,closePanel,feedback,stopMeasure,cancelRoutePick,closePopup,mobile,scene,setPanel});
    searchLayer.getSource().on("addfeature",()=>{analysis?.stop();stopRoutePick();clearRoute(true);feedback.textContent="";closePopup()});
    for (const [id,key,layer,zoom] of [
        ["focus-rivers","show-rivers",landscape.rivers,13],
        ["focus-buildings","show-buildings",landscape.buildings,17]
    ]) {
        document.getElementById(id).onclick=async ()=>{
            const check=document.getElementById(key);if(!check.checked)check.click();
            let best=null, distance=Infinity;
            const center=initialCenter;
            if (key === "show-buildings") {
                try { await landscape.ensureBuildings(); }
                catch (error) { showStatus("Không tải được chân nhà. " + error.message, true); return; }
                if (!check.checked) return;
                const bins=new Map();let largest=0;
                for(const f of layer.getSource().getFeatures()){
                    const p=ol.extent.getCenter(f.getGeometry().getExtent()),k=p.map(x=>Math.floor(x/300)).join(",");
                    const n=(bins.get(k)||0)+1;bins.set(k,n);
                    if(n>largest){largest=n;best=p}
                }
            } else for(const f of layer.getSource().getFeatures()){
                if(key==="show-rivers" && f.get("name")!=="Sông Thu Bồn")continue;
                const point=f.getGeometry().getClosestPoint(center),d=Math.hypot(point[0]-center[0],point[1]-center[1]);
                if(d<distance){distance=d;best=point;}
            }
            if(!best && key==="show-buildings"){showStatus("Chưa có nhà trong phạm vi đồ án. Kiểm tra trạng thái nạp dữ liệu nhà.");return;}
            if(best){closePanel();if(scene.active()) scene.flyTo(best,zoom); else map.getView().animate({center:best,zoom,duration:550});}
        };
    }
    installPdf({scenario:()=>baseline?.simulated?baseline:null,poi,map, baseLayerList, activeDataLayers, geoServerLayer, ensureBuildings:landscape.ensureBuildings, measureLayer, locationLayer, routeLayer, searchLayer,
        showStatus: message => showStatus(message,false,"pdf"),
        clearPdfError: () => {if(statusBox.dataset.source==="pdf") hideStatus();},
        getRouteMeters: () => routeMeters});
})();


