// Cảnh màu thực được chiếu một lần sang EPSG:3857. Hai bộ dựng dùng chung khung ảnh.
// Ngày Wayback là ngày phát hành lớp, không phải ngày chụp từng khu vực.
const SatelliteImagery = (() => {
    const credit="Sentinel-2C 07/12/2026 · Contains modified Copernicus Sentinel data 2026";
    const localMode=id=>id==="auto"||id==="sentinel";
    const clamp=n=>Math.max(0,Math.min(1,n));
    // Chuyển liên tục theo tỷ lệ, không phụ thuộc vào góc xoay hoặc mép khung.
    function opacity(id,zoom) {
        if(!localMode(id))return 0;
        const t=id==="auto"?clamp((zoom-14.15)/1.1):0;
        return clamp(zoom-8)*(1-t*t*(3-2*t));
    }
    function offshore(frame,box){
        const [w,,,n]=frame.extent;
        const col=Math.max(0,Math.floor((box[0]-w)/1000));
        const end=Math.floor((box[2]-w)/1000);
        for(let j=Math.max(0,Math.floor((n-box[3])/1000));j<frame.grid.length&&j<=(n-box[1])/1000;j++){
            const i=frame.grid[j].indexOf("1",col);
            if(i>=0&&i<=end)return true;
        }
        return false;
    }
    const versions = {
        wayback: {
            title: "Esri Wayback · bản phát hành 10/08/2023",
            attribution: "Esri Wayback 10/08/2023 · © Esri, Vantor, Earthstar Geographics, GIS User Community",
            url: "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/17632/{z}/{y}/{x}"
        },
        live: {
            title: "Esri World Imagery · bản hiện hành",
            attribution: "Tiles © Esri, Maxar, Earthstar Geographics",
            url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        }
    };
    function create(select, button, params, onChange) {
        const layer = new ol.layer.Tile({baseLayer:true, visible:true});
        const sources = new Map();
        function choose(value) {
            const id = localMode(value)||Object.hasOwn(versions,value) ? value : "auto";
            const key=localMode(id)?"live":id;
            const v = versions[key];
            if (!sources.has(key)) sources.set(key, new ol.source.XYZ({
                url:v.url, maxZoom:19, interpolate:true, transition:190,
                crossOrigin:"anonymous", attributions:v.attribution
            }));
            select.value = id;
            const title = localMode(id) ? "Sentinel-2C 07/12/2026 · 10 m"+(id==="auto"?" / Esri khi xem gần, Sentinel ngoài khơi":"") : v.title;
            button.title = select.title = title;
            layer.setProperties({title, attribution:v.attribution, imagery:id});
            layer.setSource(sources.get(key));
        }
        choose(params.get("imagery"));
        select.addEventListener("change", () => {
            choose(select.value);
            onChange();
        });
        layer.on("change:visible", () => {select.hidden = !layer.getVisible();});
        return layer;
    }
    function region(base, warn) {
        if(typeof DIENBAN_S2==="undefined"){
            warn("Thiếu ảnh Sentinel-2 cục bộ. Bản đồ đang dùng Esri.");
            return null;
        }
        const sources={}, layers=[], failed=new Set();
        let refresh=()=>{};
        function add(id,{extent,webp}) {
            const [w,s,e,n]=extent;
            const coordinates=[[w,n],[e,n],[e,s],[w,s]].map(p=>ol.proj.toLonLat(p));
            // Dùng chung Blob cho 2D và 3D khi mở qua file:// hoặc HTTP.
            let data;
            if(Uint8Array.fromBase64)data=Uint8Array.fromBase64(webp);
            else{
                const bytes=atob(webp);
                data=new Uint8Array(bytes.length);
                for(let i=0;i<bytes.length;i++)data[i]=bytes.charCodeAt(i);
            }
            const url=URL.createObjectURL(new Blob([data],{type:"image/webp"}));
            sources[id]={type:"image",url,coordinates};
            const source=new ol.source.ImageStatic({url,imageExtent:extent,projection:"EPSG:3857",
                interpolate:true,attributions:credit});
            const image=new ol.layer.Image({source,extent,visible:false});
            source.on("imageloaderror",()=>{
                failed.add(id);
                refresh();
                warn("Một lớp Sentinel-2 không đọc được. Bản đồ dùng ảnh nền còn lại.");
            });
            layers.push(image);
        }
        if(DIENBAN_S2.sea)add("dienban-s2-sea",DIENBAN_S2.sea);
        if(DIENBAN_S2.overview)add("dienban-s2-wide",DIENBAN_S2.overview);
        add("dienban-s2",DIENBAN_S2);
        const bounds=(DIENBAN_S2.overview||DIENBAN_S2).extent;
        const layer=new ol.layer.Group({layers,extent:bounds,visible:false});
        const ids=Object.keys(sources), core=ol.extent.buffer(DIENBAN_S2.extent,-3100);
        // Hai bộ dựng cùng tính độ trong suốt. Bỏ lớp bị che kín hoặc nằm ngoài màn hình.
        function weights(zoom,box,unavailable){
            const result={}, mode=base.get("imagery");
            if(!base.getVisible()||!localMode(mode)||zoom<=8||!box||!ol.extent.intersects(bounds,box))return result;
            const detail=mode==="auto"&&DIENBAN_S2.sea&&globalThis.navigator?.onLine!==false;
            const alpha=opacity(detail?"auto":"sentinel",zoom);
            const fine=!unavailable.has("dienban-s2")&&ol.extent.intersects(DIENBAN_S2.extent,box);
            if(fine&&alpha>0)result["dienban-s2"]=alpha;
            if(alpha>0&&(!fine||!ol.extent.containsExtent(core,box))&&!unavailable.has("dienban-s2-wide"))
                result["dienban-s2-wide"]=alpha;
            if(detail&&zoom>13.9&&!unavailable.has("dienban-s2-sea")&&offshore(DIENBAN_S2.sea,box))
                result["dienban-s2-sea"]=clamp((zoom-13.9)*4);
            return result;
        }
        function connect(map){
            const view=map.getView();
            function update(){
                const size=map.getSize();
                if(!size||!size[0]||!size[1])return;
                const box=view.calculateExtent(size);
                // Độ phân giải bản in cao hơn không phải là thao tác phóng gần.
                const mix=weights(layer.get("printZoom")??view.getZoom(),box,failed);
                let visible=false;
                layers.forEach((image,i)=>{
                    const alpha=mix[ids[i]]||0;
                    if(image.getVisible()!==(alpha>0))image.setVisible(alpha>0);
                    if(alpha>0){visible=true;if(image.getOpacity()!==alpha)image.setOpacity(alpha);}
                });
                if(layer.getVisible()!==visible)layer.setVisible(visible);
            }
            refresh=update;
            layer.on("change:printZoom",update);
            for(const event of ["online","offline"])globalThis.addEventListener?.(event,update);
            base.on(["change:imagery","change:visible"],update);
            view.on(["change:center","change:resolution","change:rotation"],update);
            map.on("change:size",update);
            update();
        }
        base.set("localImage",layer);
        return {layer,connect,weights,credit,sources};
    }
    return {create,region,opacity};
})();
