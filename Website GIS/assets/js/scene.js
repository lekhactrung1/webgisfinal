// Chỉ tải lại các ô nền lỗi còn trong khung nhìn. MapLibre giữ nguyên các ô đã vẽ.
function baseTileRecovery(gl, {enabled, notify, clear}) {
    const pending = new Map(), delays = [650, 1800];
    const key = c => [c.z, c.x, c.y].join("/");
    let timer, warned = false, retryOnStop = false;
    function dismiss() {
        if (warned) clear();
        warned = false;
    }
    function pause() {
        clearTimeout(timer);
        retryOnStop = false;
        dismiss();
    }
    function reset() {
        pause();
        pending.clear();
    }
    function run(manual = false) {
        clearTimeout(timer);
        if (!enabled()) return;
        if (gl.isMoving?.()) {
            if (manual) retryOnStop = true;
            return;
        }
        manual = manual || retryOnStop;
        retryOnStop = false;
        const now = Date.now(), targets = [];
        let next = Infinity, missing = false;
        for (const [id, item] of pending) {
            const {tile} = item;
            if (tile.aborted || tile.uses === 0 || tile.state === "loaded") {
                pending.delete(id);
                continue;
            }
            if (item.due === null) continue; // Đang tải, chờ sourcedata hoặc error.
            if (manual || item.due <= now) {
                item.attempt = manual ? 0 : item.attempt + 1;
                item.due = null;
                targets.push(item);
            } else if (item.due === Infinity) missing = true;
            else next = Math.min(next, item.due);
        }
        if (!missing) dismiss();
        else if (!warned) {
            warned = true;
            notify(() => run(true));
        }
        if (next < Infinity) timer = setTimeout(run, Math.max(80, next - now));
        if (!targets.length) return;
        gl.refreshTiles("base", targets.map(item => item.coord));
        // MapLibre 6.23 gắn "expired" ngay cả khi ô lỗi chưa có texture.
        // Giữ ảnh cấp thấp hơn đến khi ảnh mới sẵn sàng để WebGL vẽ.
        for (const {tile} of targets) {
            if (tile.state === "expired" && !tile.texture) tile.state = "loading";
        }
    }
    function failed({tile, error}) {
        const coord = tile?.tileID?.canonical;
        if (!coord || tile.aborted || error?.name === "AbortError" || error?.status === 404) return;
        const id = key(coord), old = pending.get(id);
        const attempt = old?.tile === tile ? old.attempt : 0;
        // Tôn trọng giới hạn truy cập của nhà cung cấp.
        const delay = [401, 403, 429].includes(error?.status) ? undefined : delays[attempt];
        pending.set(id, {tile, coord, attempt, due: delay == null ? Infinity : Date.now() + delay});
        run();
    }
    gl.on("sourcedata", e => {
        if (!pending.size || e.sourceId !== "base" || e.tile?.state !== "loaded") return;
        const coord = e.tile.tileID?.canonical;
        if (coord && pending.delete(key(coord))) run();
    });
    gl.on("sourcedataabort", e => {
        if (!pending.size || e.sourceId !== "base" || !e.tile?.tileID?.canonical) return;
        const id = key(e.tile.tileID.canonical);
        if (pending.get(id)?.tile === e.tile) { pending.delete(id); run(); }
    });
    return {failed, pause, reset, resume: () => run(), retry: () => run(true)};
}

// Chọn ít ô Esri hơn hai bậc cho nền dự phòng (512 / 1024 so với 512 / 256).
// XYZ vẫn xác định đúng phạm vi địa lý. Ảnh chi tiết ở trên luôn dùng lưới gốc.
function satelliteUnderlay(source, visible) {
    const layout = {visibility: visible ? "visible" : "none"};
    const layer = (id, minzoom, fade) => ({
        id, type: "raster", source: "satellite-preview", minzoom, layout: {...layout},
        paint: {...Orbit.basePaint(false), "raster-fade-duration": fade}
    });
    return {
        source: {...source, tileSize: source.tileSize * 4, maxzoom: Math.min(12, source.maxzoom)},
        // Chuyển dần ở tầm vùng. Ở tầm phố, giữ ngay ô z12 trong khi chờ chi tiết.
        layers: [{...layer("satellite-context", 5, 130), maxzoom: 14}, layer("satellite-preview", 14, 0)]
    };
}

function scenePixelRatio(width, height, dpr, cores) {
    // Giới hạn chi phí MSAA trên màn hình lớn, lấy mẫu dư nhẹ trên màn hình 1x nhỏ.
    const preferred = Math.max(dpr || 1, cores >= 8 ? 1.25 : 1);
    const budget = Math.sqrt(3500000 / Math.max(1, width * height));
    return Math.min(preferred, 2, Math.max(1, budget));
}

// Bản đồ WebGL dùng DEM Terrarium, WMS trong config và hai bộ dữ liệu địa phương.
function installScene({map, landscape, baseLayerList, activeDataLayers, geoServerLayer, resultLayers, regional,
    closePanel, closePopup, stopDrawing, buildFeatureInfo, showStatus, clearBaseStatus = () => {}}) {
    const el=id=>document.getElementById(id), view=map.getView();
    const container=el("scene3d"), stage=container.parentNode;
    const empty=()=>({type:"FeatureCollection",features:[]});
    const format=new ol.format.GeoJSON();
    let gl=null, active=false, ready=false, popup=null, request=null, syncFrame=0, resultFrame=0, sceneError="", alignment=false, terrainOn=CONFIG.scene.terrain, globe=false;
    let recovery=null, lastHomes=null;
    let orbit=null, nightUnavailable=false, localScale=true;
    function camera() {
        return {center:ol.proj.toLonLat(view.getCenter()),zoom:view.getZoom()-1,bearing:-view.getRotation()*180/Math.PI};
    }
    function resolution(){return 78271.51696402048 / Math.pow(2,gl.getZoom());}
    function extent(){
        if (!gl || !ready) return null;
        const b=gl.getBounds();
        return ol.proj.transformExtent([b.getWest(),b.getSouth(),b.getEast(),b.getNorth()],"EPSG:4326","EPSG:3857");
    }
    function sourceForBase(base=baseLayerList.find(l=>l.getVisible())){
        return {type:"raster",tileSize:256,tiles:base.getSource().getUrls(),attribution:base.get("attribution"),maxzoom:base.getSource().getTileGrid().getMaxZoom()};
    }
    function wmsTiles(){
        const layers=activeDataLayers();
        const query=new URLSearchParams({SERVICE:"WMS",VERSION:"1.1.1",REQUEST:"GetMap",FORMAT:"image/png",TRANSPARENT:"TRUE",
            LAYERS:layers.map(l=>l.name).join(","),STYLES:layers.map(l=>l.style||"").join(","),SRS:"EPSG:3857",WIDTH:"256",HEIGHT:"256"});
        return CONFIG.wmsUrl+"?"+query+"&BBOX={bbox-epsg-3857}";
    }
    function visibility(id,show){const value=show?"visible":"none";if(gl.getLayer(id) && (gl.getLayoutProperty(id,"visibility")||"visible")!==value)gl.setLayoutProperty(id,"visibility",value);}
    function applyTerrain(){if(!ready)return;const enabled=terrainOn && !alignment && !globe;if(enabled!==Boolean(gl.getTerrain()))gl.setTerrain(enabled ? {source:"terrain",exaggeration:1}:null);el("scene-terrain").setAttribute("aria-pressed",String(terrainOn&&!alignment&&!globe));}
    function applyAlignment(){if(!ready)return;applyTerrain();gl.setMaxPitch(alignment?0:75);syncLayers();el("scene-align").setAttribute("aria-pressed",String(alignment));gl.easeTo({pitch:alignment?0:55,bearing:alignment?0:gl.getBearing(),duration:250});}
    let previousWms="", previousBase="", previousPhoto="";
    function syncLayers(){
        if(!ready || !active) return;
        const base=sourceForBase(),url=base.tiles[0];
        if (url !== previousBase) {
            recovery.reset();
            // Nền dự phòng và ảnh chi tiết phải cùng bản phát hành.
            if (/World_Imagery/.test(url) && url!==previousPhoto) {
                gl.getSource("satellite-preview").setTiles(base.tiles);
                previousPhoto=url;
            }
            gl.removeLayer("base");
            gl.removeSource("base");
            gl.addSource("base", base);
            gl.addLayer({id:"base", type:"raster", source:"base", paint:Orbit.basePaint(orbit.night())}, localIds[0]||"blue-marble");
            previousBase = url;
        }
        updatePhoto();
        updateRegion();
        const wms=wmsTiles(), enabled=activeDataLayers().length>0;
        if(enabled && wms!==previousWms){gl.getSource("wms").setTiles([wms]);previousWms=wms;}
        results();visibility("wms",enabled);
        CityLight.sync(gl,{visible:landscape.buildings.getVisible(),alignment});
        visibility("rivers",landscape.rivers.getVisible());visibility("flow",landscape.arrows.getVisible());
        credits();
    }
    // Chuyển từ Blue Marble sang ảnh chi tiết theo mức thu phóng.
    let lastPhotoState;
    function updatePhoto(){
        const satellite=/World_Imagery/.test(previousBase);
        const state=String(satellite)+":"+orbit.night();
        if (state===lastPhotoState) return;
        lastPhotoState=state;
        visibility("blue-marble",satellite);
        for (const id of ["satellite-context","satellite-preview"]) {
            visibility(id,satellite);
            for (const [key,value] of Object.entries(Orbit.basePaint(orbit.night()))) {
                if (key!=="raster-fade-duration") gl.setPaintProperty(id,key,value);
            }
        }
        gl.setPaintProperty("blue-marble","raster-brightness-max",orbit.night() ? .37 : 1);
    }
    let lastAlpha=-1, lastMix={};
    const localIds=Object.keys(regional?.sources||{}), failedImages=new Set();
    function updateRegion(){
        if(!regional||!ready||!active)return;
        const z=gl.getZoom()+1, mix=z>8?regional.weights(z,extent(),failedImages):{};
        let max=0;
        for(const id of localIds){
            const alpha=Math.round((mix[id]||0)*100)/100;
            max=Math.max(max,alpha);
            if(lastMix[id]===alpha)continue;
            if((lastMix[id]>0)!==(alpha>0))visibility(id,alpha>0);
            if(alpha>0)gl.setPaintProperty(id,"raster-opacity",alpha);
            lastMix[id]=alpha;
        }
        const changed=(lastAlpha>0)!==(max>0);
        lastAlpha=max;
        if(changed)credits();
    }
    if(regional)for(const type of ["offline","online"])globalThis.addEventListener?.(type,updateRegion);
    function credits() {
        const z=gl.getZoom(), night=orbit.night();
        el("scene-credit").textContent=[regional && lastAlpha>0 && regional.credit,sourceForBase().attribution,
            z<5.8 && /World_Imagery/.test(previousBase) && "NASA GIBS · Blue Marble",
            night && (z>=9 || nightUnavailable ? "Đêm minh họa" : "NASA GIBS · Black Marble 2016"),
            z<5 && "Mây minh họa",terrainOn && !alignment && !globe && "Địa hình Mapzen",
            z>=7 && landscape.rivers.getVisible() && "Sông © OpenStreetMap contributors",
            z>=11 && landscape.buildings.getVisible() && "Nhà "+landscape.buildingSource()+" · Theo thuộc tính / GHSL 2018 ước tính / minh họa"].filter(Boolean).join(" · ");
    }
    const measurementMarkers = new Map();
    function updateMarker(feature, endpoint) {
        const label = endpoint ? feature.get("label") || (feature.get("kind")==="start" ? "A" : "B") : feature.get("measureLabel");
        if (!label) return;
        const shape = feature.getGeometry();
        const area = shape.getType() === "Polygon";
        const anchor = endpoint ? shape.getCoordinates() : area
            ? shape.getInteriorPoint().getCoordinates() : shape.getCoordinateAt(0.5);
        let marker = measurementMarkers.get(feature);
        if (!marker) {
            const element = document.createElement("span");
            element.className = endpoint ? "route-pin "+feature.get("kind") : "measurement-label";
            if (area) element.classList.add("area-label");
            marker = new maplibregl.Marker({element, anchor: endpoint || area ? "center" : "bottom"});
            measurementMarkers.set(feature, marker);
        }
        marker.getElement().textContent = label;
        marker.setLngLat(ol.proj.toLonLat(anchor).slice(0,2)).addTo(gl);
    }
    // Giữ nhãn diện tích trên bản đồ, kể cả khi vùng đo nhỏ.
    function layoutMarkers() {
        if (!active || !ready || !measurementMarkers.size) return;
        const occupied=[];
        const entries=Array.from(measurementMarkers.entries()).sort(([a],[b])=>Number(!!a.get("measureLabel"))-Number(!!b.get("measureLabel")));
        for (const [feature,marker] of entries) {
            const elem=marker.getElement(), {x,y}=gl.project(marker.getLngLat());
            const label=feature.get("measureLabel"), geometry=feature.getGeometry();
            const bounds=geometry.getExtent();
            if (geometry.getType() === "Polygon") {
                const step = y < 65 ? 34 : -34;
                let dy = ol.extent.getHeight(bounds) < 42 * resolution() ? step : 0;
                while (occupied.some(p => Math.abs(p.x-x) < 120 && Math.abs(p.y-y-dy) < 32)) dy += step;
                marker.setOffset([0, dy]);
                occupied.push({x, y:y+dy});
                continue;
            }
            const small=label && Math.max(ol.extent.getWidth(bounds),ol.extent.getHeight(bounds))<80*resolution();
            const collision=occupied.some(p=>Math.abs(p.x-x)<(label?100:28) && Math.abs(p.y-y)<32);
            elem.hidden=!!(small || (label && collision));
            if(!label) marker.setOffset(collision?[0,29]:[0,0]);
            if(!elem.hidden) occupied.push({x,y});
        }
    }
    function clearLabels(keep) {
        for (const [feature, marker] of measurementMarkers) {
            if (keep?.has(feature)) continue;
            marker.remove();
            measurementMarkers.delete(feature);
        }
    }
    function results(){
        if(!ready || !active)return;
        const data=empty(), labels=new Set();
        for(const [role,layer] of resultLayers) {
            if(!layer?.getVisible())continue;
            for(const f of layer.getSource().getFeatures()){
                if(!f.getGeometry())continue;
                const endpoint=role==="route" && ["start","end","waypoint"].includes(f.get("kind"));
                if (endpoint || (role === "measure" && f.get("measureLabel"))) {
                    if (localScale) {
                        labels.add(f);
                        updateMarker(f,endpoint);
                    }
                    if(endpoint)continue;
                }
                const g=format.writeGeometryObject(f.getGeometry(),{featureProjection:"EPSG:3857",dataProjection:"EPSG:4326"});
                data.features.push({type:"Feature",geometry:g,properties:{kind:f.get("kind")||role,label:f.get("label")||""}});
            }
        }
        clearLabels(labels);
        layoutMarkers();
        gl.getSource("results").setData(data);
    }
    for(const [,layer] of resultLayers) layer?.getSource().on("change",()=>{
        if(active && !resultFrame)resultFrame=requestAnimationFrame(()=>{resultFrame=0;results();});
    });
    function updateProjection(){
        if (!ready || !active) return;
        const z=gl.getZoom(), far=z<6, showLocal=z>=7;
        if (globe!==far) {
            globe=far;
            applyTerrain();
            if (globe) { request?.abort(); popup?.remove(); }
        }
        if (localScale!==showLocal) {localScale=showLocal;results();}
        orbit.update();
    }
    function beforeFlight() {
        request?.abort(); popup?.remove(); closePanel();
        if (alignment) {
            alignment=false;
            el("scene-align").setAttribute("aria-pressed","false");
            gl.setMaxPitch(75);
            applyTerrain();
            syncLayers();
        }
    }
    function init(){
        CloudCover.register(maplibregl);
        const base=sourceForBase();
        const satellite=baseLayerList.find(l=>/World_Imagery/.test(l.getSource().getUrls()[0]));
        const photo=/World_Imagery/.test(base.tiles[0]);
        const preview=satelliteUnderlay(sourceForBase(satellite),photo);
        const style={version:8,projection:Orbit.projection,sky:Orbit.sky(false),sources:{
            "satellite-preview":preview.source,
            ...regional?.sources,
            base,
            "blue-marble":{type:"raster",tileSize:256,maxzoom:8,tiles:["https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg"]},
            clouds:CloudCover.source(),
            "night-lights":{type:"raster",tileSize:256,maxzoom:8,tiles:[Orbit.nightTiles]},
            terrain:{type:"raster-dem",tiles:["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],tileSize:256,encoding:"terrarium",maxzoom:15},
            buildings:{type:"geojson",data:(lastHomes=landscape.buildingData()),maxzoom:18,tolerance:0,buffer:64},rivers:{type:"geojson",data:STUDY_RIVERS},
            flow:{type:"geojson",data:empty()},results:{type:"geojson",data:empty()},
            wms:{type:"raster",tiles:[wmsTiles()],tileSize:256}
        },layers:[
            {id:"background",type:"background",paint:{"background-color":"#122944"}},
            ...preview.layers,
            {id:"base",type:"raster",source:"base",paint:Orbit.basePaint(false)},
            ...localIds.map(id=>({id,type:"raster",source:id,minzoom:7,layout:{visibility:"none"},
                paint:{...Orbit.basePaint(false),"raster-fade-duration":0,"raster-opacity-transition":{duration:0,delay:0}}})),
            {id:"blue-marble",type:"raster",source:"blue-marble",maxzoom:6,layout:{visibility:photo?"visible":"none"},paint:{"raster-opacity":Orbit.overview(),"raster-resampling":"linear","raster-fade-duration":180}},
            ...Orbit.layers(),
            {id:"wms",type:"raster",source:"wms",minzoom:7,layout:{visibility:activeDataLayers().length?"visible":"none"},paint:{"raster-fade-duration":120}},
            ...CityLight.layers(),
            {id:"rivers",type:"line",source:"rivers",minzoom:7,layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":"#087ec7","line-width":["case",["==",["get","name"],""],1.6,2.8]}},
            {id:"result-areas",type:"fill",source:"results",minzoom:7,filter:["==",["geometry-type"],"Polygon"],paint:{"fill-color":["case",["==",["get","kind"],"zone"],"#00b5a9","#4e99d3"],"fill-opacity":.25}},
            ...[
                ["service","#119776",7,.76],["measure","#307db9",3,1],["link","#384c62",3,1],
                ["original","#66778d",4,.8],["zone","#00dbc0",3,1],["low","#ca4966",3,.65],["alternative","#91b7ec",5,1],["route","#ffffff",9,1],["route","#1565dc",5,1],["detour","#0061d5",5,1],["closed","#d31242",9,1]
            ].map(([kind,color,width,opacity])=>({
                id:kind==="route" && width===9 ? "route-casing" : "line-"+kind,
                type:"line",source:"results",minzoom:7,filter:["==",["get","kind"],kind],
                layout:{"line-join":"round","line-cap":"round"},
                paint:{"line-color":color,"line-width":width,"line-opacity":opacity,...(kind==="link"?{"line-dasharray":[1,2]}:{})}
            })),
            {id:"result-points",type:"circle",source:"results",minzoom:7,filter:["==",["geometry-type"],"Point"],paint:{"circle-color":["match",["get","kind"],"benhvien","#c72f50","truonghoc","#1854ad","end","#c23b3b","start","#14845f","search","#a02977","#267ac5"],"circle-radius":6,"circle-stroke-width":2,"circle-stroke-color":"white"}}
        ]};
        gl=new maplibregl.Map({container,style,...camera(),pitch:camera().zoom<7?0:55,maxPitch:75,maxZoom:19,minZoom:-1,attributionControl:false,
            maxTileCacheSize:256, maxTileCacheZoomLevels:5, canvasContextAttributes:{antialias:true},
            anisotropicFilterPitch:0, cancelPendingTileRequestsWhileZooming:true,
            pixelRatio:scenePixelRatio(stage.clientWidth,stage.clientHeight,devicePixelRatio,globalThis.navigator?.hardwareConcurrency)});
        nightUnavailable=false;
        recovery=baseTileRecovery(gl,{
            enabled:()=>active && ready,
            notify:retry=>showStatus("Một số ô bản đồ nền chưa tải được. Bạn có thể thử lại hoặc đổi nền.",retry,"base3d"),
            clear:clearBaseStatus
        });
        orbit=Orbit.mount(gl,{stage,enabled:()=>active && ready,beforeFlight,
            onNight:()=>{nightUnavailable=false;updatePhoto();credits();}});
        gl.addControl(new maplibregl.NavigationControl({showZoom:false,visualizePitch:true}),"top-right");
        gl.on("style.load",()=>{
            const compass=container.querySelectorAll?.(".maplibregl-ctrl-compass")?.[0];
            if(compass)compass.title=compass.ariaLabel="Xoay về hướng Bắc";
            ready=false;lastPhotoState=null;lastAlpha=-1;lastMix={};failedImages.clear();previousBase=style.sources.base.tiles[0];previousWms=style.sources.wms.tiles[0];
            previousPhoto=style.sources["satellite-preview"].tiles[0];
            const c=document.createElement("canvas");c.width=c.height=32;
            const ctx=c.getContext("2d");ctx.beginPath();ctx.moveTo(16,2);ctx.lineTo(26,27);ctx.lineTo(16,22);ctx.lineTo(6,27);ctx.closePath();
            ctx.fillStyle="white";ctx.fill();ctx.strokeStyle="#086fa5";ctx.lineWidth=3;ctx.stroke();
            if(!gl.hasImage("direction"))gl.addImage("direction",ctx.getImageData(0,0,32,32));
            if(!gl.getLayer("flow"))gl.addLayer({id:"flow",type:"symbol",source:"flow",minzoom:7,layout:{"icon-image":"direction","icon-size":.54,"icon-rotate":["get","bearing"],
                "icon-rotation-alignment":"map","icon-pitch-alignment":"map","icon-allow-overlap":true,"icon-ignore-placement":true}});
            ready=true;if(lastHomes!==landscape.buildingData())gl.getSource("buildings").setData(lastHomes=landscape.buildingData());gl.setMaxPitch(alignment?0:75);
            CityLight.apply(gl,orbit.night());
            updateProjection();applyTerrain();syncLayers();recovery.resume();landscape.tick();
            if(active)orbit.activate();
        });
        gl.on("error",e=>{
            const msg=String(e.error?.message||"");
            const id=e.sourceId || e.source?.id || (/terrarium/.test(msg)?"terrain":/geoserver/i.test(msg)?"wms":"");
            if(id==="base" || (!id && /World_Imagery/.test(msg))){
                recovery.failed(e);
                return;
            }
            if(!active || id==="satellite-preview" || id==="blue-marble" || /BlueMarble_NextGeneration/.test(msg))return;
            if(localIds.includes(id)){
                failedImages.add(id);visibility(id,false);updateRegion();
                showStatus("Một lớp Sentinel-2 không đọc được trong 3D. Đang dùng ảnh nền còn lại.");return;
            }
            if(id==="night-lights" || /gibs\.earthdata/.test(msg)) {
                nightUnavailable=true;
                visibility("night-lights",false);
                credits();
                return;
            }
            if(id==="clouds") {visibility("clouds",false);return;}
            if(!id){console.warn("MapLibre",msg);if(!ready)showStatus("Chưa khởi tạo được lớp 3D. Hãy kiểm tra WebGL hoặc chuyển về 2D.");return;}
            if(id===sceneError)return;
            sceneError=id;
            showStatus(id==="wms"?"Không tải được lớp GeoServer trong 3D. Kiểm tra kết nối và CORS.":id==="terrain"?"Chưa tải được cao độ địa hình. Kiểm tra kết nối Internet.":"Chưa tải được dữ liệu nền 3D. Kiểm tra kết nối Internet.");
        });
        // Style nội suy mặt cầu sang Mercator. Không thay toàn bộ phép chiếu sau mỗi lần cuộn.
        gl.on("webglcontextlost",()=>{if(active)showStatus("Mất ngữ cảnh WebGL. Có thể chuyển về 2D trong khi chờ khôi phục.");});
        gl.on("webglcontextrestored",()=>{if(active&&ready)syncLayers();});
        gl.on("zoom",updateProjection);
        if(regional){gl.on("move",updateRegion);gl.on("resize",updateRegion);}
        gl.on("zoomend",()=>{if(active && ready)credits();});
        gl.on("moveend",()=>{if(active){recovery.resume();layoutMarkers();landscape.tick();}});
        gl.once("load",updateProjection);
        gl.on("mousemove",e=>{if(active)el("scene-coordinates").textContent=e.lngLat.lng.toFixed(5)+", "+e.lngLat.lat.toFixed(5);});
        let displayedZoom="";
        gl.on("move",()=>{
            if(!active)return;
            const next=(gl.getZoom()+1).toFixed(1);
            if(next!==displayedZoom){displayedZoom=next;el("zoom-level").textContent="Thu phóng "+next;}
        });
        gl.on("click",async e=>{
            request?.abort();popup?.remove();
            if(!ready || !active || !localScale)return;
            const point=gl.queryRenderedFeatures(e.point,{layers:["result-points"]}).find(f=>f.properties.label);
            if(point){popup=new maplibregl.Popup().setLngLat(e.lngLat).setText(point.properties.label).addTo(gl);return}
            const hit=gl.queryRenderedFeatures(e.point,{layers:[alignment?"building-footprints":"buildings"]})[0];
            if(hit){
                const {height,heightSource}=hit.properties;
                const note=heightSource==="attribute" ? "Theo thuộc tính "+landscape.buildingSource() :
                    heightSource==="grid" ? "Ước tính theo ô khoảng 90 m, EC JRC GHSL 2018" : "Giá trị minh họa do thiếu dữ liệu";
                popup=new maplibregl.Popup().setLngLat(e.lngLat).setText("Chiều cao mô hình "+Number(height).toLocaleString("vi-VN")+" m · "+note+".").addTo(gl);
                return;
            }
            if(!activeDataLayers().length)return;
            request=new AbortController();const signal=request.signal;
            try{
                const url=geoServerLayer.getSource()?.getFeatureInfoUrl(ol.proj.fromLonLat(e.lngLat.toArray()),resolution(),"EPSG:3857",{INFO_FORMAT:"application/json",BUFFER:8,FEATURE_COUNT:10});
                if(!url)return;const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});if(!response.ok)throw Error();
                const json=await response.json();if(signal.aborted || !active || !json.features?.length)return;
                const node=document.createElement("div");node.append(buildFeatureInfo(json.features));
                popup=new maplibregl.Popup().setLngLat(e.lngLat).setDOMContent(node).addTo(gl);
            }catch(err){if(!signal.aborted)showStatus("Không đọc được thông tin đối tượng từ GeoServer.");}
        });
        gl.getCanvas().addEventListener("webglcontextlost",()=>{if(active){leave();showStatus("Mất kết nối WebGL. Bản đồ đã trở về 2D.");}const lost=gl;ready=false;orbit?.destroy();orbit=null;gl=null;queueMicrotask(()=>lost?.remove());});
    }
    function switchUI(on){
        el("mouse-position").hidden = on;
        el("scene-coordinates").hidden = !on;
        if (!on) {clearLabels();recovery?.pause();}
        active=on;stage.classList.toggle("in-3d",on);container.hidden=!on;
        el("mode-2d").setAttribute("aria-pressed",String(!on));el("mode-3d").setAttribute("aria-pressed",String(on));
        el("scene-note").hidden=!on;el("scene-credit").hidden=!on;el("scene-tools").hidden=!on;
    }
    function enter(){
        if(active)return;
        closePanel();stopDrawing();closePopup();view.cancelAnimations();sceneError="";switchUI(true);
        try{
            if(!gl){globe=false;init();}
            const dest=camera();
            gl.resize();
            gl.jumpTo({...dest,pitch:alignment || dest.zoom<7 ? 0 : (gl.getPitch()||55)});
            if (ready) {updateProjection();orbit.resize();orbit.activate();syncLayers();recovery.retry();}
        }catch(e){
            console.error("Khởi tạo 3D", e);
            switchUI(false);orbit?.destroy();orbit=null;gl?.remove();gl=null;ready=false;
            showStatus("Không khởi tạo được bản đồ 3D. Hãy kiểm tra WebGL và tải lại trang.");
        }
    }
    function leave(){
        modeRequest++;
        if(!active)return;
        orbit?.stop();const c=gl?.getCenter(),z=gl?.getZoom(),b=gl?.getBearing();switchUI(false);
        request?.abort();popup?.remove();map.updateSize();
        if(c && Number.isFinite(z)){view.setCenter(ol.proj.fromLonLat(c.toArray()));view.setZoom(z+1);view.setRotation(-b*Math.PI/180);}
        map.render();landscape.tick();
    }
    view.on(["change:resolution","change:center","change:rotation"],()=>{
        if(active && !syncFrame)syncFrame=requestAnimationFrame(()=>{syncFrame=0;if(active && gl)gl.jumpTo(camera());});
    });
    let modeRequest = 0;
    window.addEventListener?.("online",()=>{if(active)recovery?.retry();});
    el("mode-2d").onclick = leave;
    el("mode-3d").onclick = async () => {
        const version = ++modeRequest;
        try {
            if (!window.maplibregl) { await loadMapScript("./assets/vendor/maplibre-gl.js"); await window.maplibreReady; }
            if (version === modeRequest) enter();
        } catch (error) { if (version === modeRequest) showStatus(error.message); }
    };
    el("scene-align").onclick=()=>{if(!ready||!active)return;orbit.stop();alignment=!alignment;applyAlignment();};
    el("scene-terrain").onclick=()=>{if(!ready||!active)return;orbit.stop();if(globe){showStatus("Phóng to khu vực để sử dụng địa hình.");return;}if(alignment){alignment=false;el("scene-align").setAttribute("aria-pressed","false");terrainOn=true;applyAlignment();}else{terrainOn=!terrainOn;applyTerrain();syncLayers();}};
    for (const [id,delta] of [["zoom-in",1],["zoom-out",-1]])el(id).addEventListener("click",e=>{
        if(active){
            e.stopImmediatePropagation();
            orbit.stop();
            const zoom=gl.getZoom()+delta;
            gl.easeTo({zoom,pitch:Math.min(gl.getPitch(), Math.max(0,(zoom-4)*11)),duration:430,easing:t=>t*t*(3-2*t)});
        }
    },true);
    for (const id of ["btn-route","facility-pick","btn-measure-area","btn-measure-distance","btn-export","btn-locate"])el(id).addEventListener("click",leave,true);
    el("btn-reset").addEventListener("click",e=>{if(active){e.stopImmediatePropagation();orbit.home();}},true);
    document.getElementById("search-results").addEventListener("click",leave,true);
    let syncQueued=false;
    for(const l of baseLayerList)l.on(["change:visible","change:source","change:imagery"],()=>{
        if(!active||syncQueued)return;
        syncQueued=true;
        queueMicrotask(()=>{syncQueued=false;syncLayers();});
    });
    el("data-layer-list").addEventListener("change",()=>{request?.abort();popup?.remove();syncLayers();});
    new ResizeObserver(()=>{if(active){gl?.resize();orbit?.resize();}}).observe(stage);
    return {attachZone(layer){resultLayers.push(["zone",layer]);layer.on("change:visible",()=>{if(active&&ready)results();});},setBuildings:data=>{if(ready&&gl&&data!==lastHomes)gl.getSource("buildings")?.setData(lastHomes=data);},active:()=>active,ready:()=>ready,extent,resolution,syncLayers,retryWms:()=>{if(ready&&active&&activeDataLayers().length){gl.getSource("wms").setTiles([wmsTiles()+"&_retry="+Date.now()]);previousWms=wmsTiles();}},
        flyTo:(coordinate,zoom)=>{
            if(active&&gl)orbit.flight({center:ol.proj.toLonLat(coordinate),zoom:zoom-1,pitch:55},gl.getZoom()<7 ? 2800 : 850);
        },
        moving:()=>gl.isMoving(),
        setFlow:data=>{if(ready&&active)gl.getSource("flow")?.setData(data);}};
}



