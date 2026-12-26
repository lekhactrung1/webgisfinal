// Cả hai chế độ dùng cùng hình học sông, nhà và trạng thái hiển thị.
function installLandscape(map) {
    const format = new ol.format.GeoJSON();
    const projection = {dataProjection:"EPSG:4326", featureProjection:"EPSG:3857"};
    const byId = id => document.getElementById(id);
    function vector(data, style, zIndex, minZoom, credit, Layer = ol.layer.Vector) {
        const source = new ol.source.Vector({features:format.readFeatures(data, projection), attributions:credit});
        const layer = new Layer({source, style, zIndex, minZoom});
        map.addLayer(layer);
        return layer;
    }
    const riverStyle = width => new ol.style.Style({
        stroke:new ol.style.Stroke({color:"#087ec7",width,lineCap:"round",lineJoin:"round"})
    });
    const mainRiver=riverStyle(2.8), branch=riverStyle(1.6);
    const rivers = vector(STUDY_RIVERS, f=>f.get("name") ? mainRiver : branch, 12, 8,
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>');
    let buildingData=BuildingScope.empty(), buildingRequest=null, buildingsReady=false;
    const buildingSource = CONFIG.buildings.layer;
    const buildings = vector(buildingData, new ol.style.Style({
        fill:new ol.style.Fill({color:"rgba(227,185,134,.78)"}),
        stroke:new ol.style.Stroke({color:"#795e40",width:.7})
    }), 10, 12, CONFIG.buildings.layer, ol.layer.VectorImage);
    async function cache(data) {
        const key=JSON.stringify(["ghsl-2018-v1",CONFIG.wfsUrl,CONFIG.buildings,new URLSearchParams(location.search).get("nhacucbo")]);
        let db;
        try {
            db=await new Promise((resolve,reject)=>{
                const req=indexedDB.open("DienBanAtlas3",1);
                req.onupgradeneeded=()=>req.result.createObjectStore("houses");
                req.onsuccess=()=>resolve(req.result);
                req.onerror=req.onblocked=()=>reject(Error("Cache"));
            });
            return await new Promise((resolve,reject)=>{
                const tx=db.transaction("houses",data?"readwrite":"readonly");
                const store=tx.objectStore("houses");
                const req=data?store.put({stamp:Date.now(),data},key):store.get(key);
                tx.oncomplete=()=>resolve(req.result);
                tx.onerror=tx.onabort=()=>reject(Error("Cache"));
            });
        } catch { return null; } finally {db?.close()}
    }
    async function readBuildings(force=false) {
        const status = byId("building-status"), reload = byId("reload-buildings");
        reload.disabled = true;
        status.textContent = "Đang tải chân nhà từ " + buildingSource + "…";
        try {
            const saved=force?null:await cache();
            const fresh=saved?.data?.features?.length>0 && Date.now()-saved.stamp<3600000;
            const data=fresh?saved.data:await BuildingScope.load();
            status.textContent="Đang dựng lớp nhà…";
            const counts={attribute:0,grid:0,default:0};
            const source = new ol.source.Vector({attributions: buildingSource});
            // Lập chỉ mục ngoài bản đồ theo lô nhỏ, chỉ đổi lớp khi đủ dữ liệu.
            let start=performance.now();
            for (let i = 0; i < data.features.length; i += 700) {
                const batch = {type: "FeatureCollection", features: data.features.slice(i, i + 700)};
                for(const f of batch.features)counts[f.properties.heightSource]++;
                source.addFeatures(format.readFeatures(batch, projection));
                if(performance.now()-start>9){
                    if(globalThis.scheduler?.yield)await globalThis.scheduler.yield();
                    else await new Promise(resolve=>setTimeout(resolve,0));
                    start=performance.now();
                }
            }
            buildings.setSource(source);
            buildingData = data;
            buildingsReady = true;
            byId("n-home").textContent=data.features.length.toLocaleString("vi-VN");
            perspective?.setBuildings(data);
            const {grid:estimates,default:defaults,attribute:actual}=counts;
            status.textContent = buildingSource + (fresh?" · Bản lưu "+new Date(saved.stamp).toLocaleTimeString("vi-VN"):" · Đã tải") +
                ". Chiều cao 3D — " + [actual && actual.toLocaleString("vi-VN")+" theo thuộc tính",
                estimates && estimates.toLocaleString("vi-VN")+" ước tính theo ô GHSL",
                defaults && defaults.toLocaleString("vi-VN")+" minh họa "+CONFIG.buildings.defaultHeight+" m"].filter(Boolean).join(", ")+".";
            if(!fresh && data.features.length)void cache(data);
        } catch (error) {
            status.textContent = "Tải nhà thất bại. " + error.message + ". Kiểm tra WFS rồi bấm Nạp lại.";
            throw error;
        } finally {
            reload.disabled = false;
            buildingRequest = null;
        }
    }
    function ensureBuildings(force=false) {
        if (buildingRequest) return buildingRequest;
        if (buildingsReady) return Promise.resolve();
        return buildingRequest = readBuildings(force);
    }
    function reloadBuildings() {
        buildingsReady = false;
        ensureBuildings(true).catch(() => {}); // Trạng thái lỗi được hiển thị ngay dưới lớp nhà.
    }
    byId("reload-buildings").onclick = reloadBuildings;
    const arrow = new ol.style.Style({image:new ol.style.RegularShape({
        points:3,radius:5.5,rotateWithView:true,fill:new ol.style.Fill({color:"#fff"}),
        stroke:new ol.style.Stroke({color:"#0068a6",width:1.6})
    })});
    const arrowSource = new ol.source.Vector();
    const arrows = new ol.layer.Vector({source:arrowSource, zIndex:14, style:f => {
        arrow.getImage().setRotation(f.get("bearing") * Math.PI / 180);
        return arrow;
    }});
    map.addLayer(arrows);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const lineInfo = new WeakMap();
    const maxPoints = CONFIG.scene.maxFlowPoints;
    let timer = 0;
    let perspective = null, lastSignature = "", hasFlow3d = false;
    function update() {
        buildings.setVisible(byId("show-buildings").checked);
        rivers.setVisible(byId("show-rivers").checked);
        byId("river-credit").hidden=!rivers.getVisible();
        byId("show-flow").disabled = !rivers.getVisible();
        arrows.setVisible(rivers.getVisible() && byId("show-flow").checked);
        lastSignature = "";
        perspective?.syncLayers();
        schedule();
    }
    function tick() {
        if (document.hidden || !arrows.getVisible() || document.querySelector(".main").inert) return;
        const in3d = perspective?.active();
        if (in3d && (!perspective.ready() || perspective.moving())) return;
        if (!in3d && !map.getSize()?.every(v => v > 0)) return;
        const view = map.getView();
        const extent = in3d ? perspective.extent() : view.calculateExtent(map.getSize());
        const resolution = in3d ? perspective.resolution() : view.getResolution();
        if (!extent || !Number.isFinite(resolution)) return;
        const step = Math.max(100, 145 * resolution);
        const phase = reduced.matches ? .45 : (performance.now() % 6200) / 6200;
        const signature = [in3d, ...extent, resolution, phase].join(",");
        if (lastSignature === signature) return;
        lastSignature = signature;
        const points = [];
        if (resolution < 611.5) rivers.getSource().forEachFeatureIntersectingExtent(extent, f => {
            if (points.length >= maxPoints || !f.get("directed")) return;
            const line = f.getGeometry();
            let info = lineInfo.get(line);
            if (!info) {
                const c=line.getCoordinates(), d=[0];
                for(let i=1;i<c.length;i++) d.push(d[i-1]+Math.hypot(c[i][0]-c[i-1][0],c[i][1]-c[i-1][1]));
                info={c,d}; lineInfo.set(line,info);
            }
            const {c,d}=info, length=d[d.length-1];
            if(length < 40 * resolution) return;
            const count=Math.max(1,Math.floor(length/step));
            let i=1;
            for(let k=0;k<count && points.length<maxPoints;k++) {
                const along=(k+phase)*length/count;
                while(i<d.length-1 && d[i]<along) i++;
                const a=c[i-1],b=c[i],t=(along-d[i-1])/(d[i]-d[i-1]||1);
                const dx=b[0]-a[0],dy=b[1]-a[1],coord=[a[0]+dx*t,a[1]+dy*t];
                if(!ol.extent.containsCoordinate(extent,coord)) continue;
                points.push(new ol.Feature({geometry:new ol.geom.Point(coord),bearing:Math.atan2(dx,dy)*180/Math.PI}));
            }
        });
        if (in3d) {
            if (points.length || hasFlow3d) perspective.setFlow(format.writeFeaturesObject(points, projection));
            hasFlow3d = points.length > 0;
        }
        else if (points.length || !arrowSource.isEmpty()) {
            arrowSource.clear(true);
            if (points.length) arrowSource.addFeatures(points);
        }
    }
    ["show-buildings","show-rivers","show-flow"].forEach(id=>byId(id).onchange=update);
    function schedule() {
        clearTimeout(timer);
        if (document.hidden || !arrows.getVisible()) return;
        tick();
        if (!reduced.matches) timer = setTimeout(schedule, CONFIG.scene.flowIntervalMs);
    }
    document.addEventListener("visibilitychange", schedule);
    reduced.addEventListener("change", () => {lastSignature="";schedule();});
    map.on("moveend", () => {if (!perspective?.active()) tick();});
    update();
    return {buildings,rivers,arrows,ensureBuildings,buildingsReady:()=>buildingsReady,buildingData:()=>buildingData,buildingSource:()=>buildingSource,reloadBuildings,connect(controller){perspective=controller;update();ensureBuildings().catch(()=>{});},tick};
}
