// Lớp kiểm tra tạm thời, tách khỏi các nguồn định tuyến và thống kê.
function installRoadReview(map,el,closePopup){
    const section=el("junction-review"), select=el("junction-choice"), summary=el("junction-summary");
    const sites=[...ROAD_REVIEW.sites].sort((a,b)=>Number(b.priority)-Number(a.priority)||a.id-b.id);
    const group=(label,priority)=>{
        const optgroup=document.createElement("optgroup");optgroup.label=label;
        for(const site of sites.filter(s=>s.priority===priority)){
            optgroup.append(new Option("#"+site.id+" · "+site.title,String(site.id)));
        }
        select.append(optgroup);
    };
    group("11 giao cắt khác tầng",true);group("65 đầu cầu hoặc hầm",false);
    select.value=String(sites[0].id);
    const line=(color,zIndex,dash)=>new ol.style.Style({zIndex,
        stroke:new ol.style.Stroke({color,width:5,lineDash:dash,lineCap:"round"})});
    const style={
        ordinary:line("#16c2ff",2),
        bridge:line("#ffae29",3),
        tunnel:line("#ffae29",3,[9,7]),
        point:new ol.style.Style({zIndex:4,image:new ol.style.Circle({radius:11,
            stroke:new ol.style.Stroke({color:"#fff",width:3})})})
    };
    const source=new ol.source.Vector(), layer=new ol.layer.Vector({source,zIndex:910,
        style:f=>style[f.get("structure")]});
    function hide(){
        if(source.isEmpty())return;
        map.removeLayer(layer);source.clear(true);
    }
    function show(focus){
        const s=sites[select.selectedIndex];if(!s)return;
        hide();
        summary.replaceChildren();
        const note=t=>{const p=document.createElement("p");p.textContent=t;summary.append(p);};
        note(s.priority?"Hai đường không chung nút OSM. Không chuyển tầng tại điểm khoanh.":
            "Chung nút OSM "+s.shared+". Kiểm tra thêm chiều đi, quyền vào đường và cấm rẽ.");
        note("Xe máy · "+s.verdict[0]+" / Ô tô · "+s.verdict[1]+" / Đi bộ · "+s.verdict[2]+".");
        if(s.flag)note(s.flag);
        if(s.notice){
            const a=document.createElement("a");
            a.href=s.notice;a.target="_blank";a.rel="noopener";
            a.textContent="Thông báo thông xe · Báo Đà Nẵng ↗";summary.append(a);
        }
        for(const id of s.ways){
            const parts=s.lines.filter(a=>a[3]===id),type=parts[0][1],a=document.createElement("a");
            a.href="https://www.openstreetmap.org/way/"+id;a.target="_blank";a.rel="noopener";
            a.textContent=({ordinary:"Đường · xanh",bridge:"Cầu · cam",tunnel:"Hầm · cam đứt"})[type]+" · "+
                "DuongGT "+parts.map(p=>p[0].replace("DuongGT.","")).join(", ")+" ↗";
            const p=document.createElement("p");p.append(a);summary.append(p);
        }
        if(!focus)return;
        if(el("mode-3d").getAttribute("aria-pressed")==="true")el("mode-2d").click();
        closePopup();
        source.addFeatures(s.lines.map(([,structure,coords])=>new ol.Feature({structure,geometry:new ol.geom.LineString(coords)})));
        source.addFeature(new ol.Feature({structure:"point",geometry:new ol.geom.Point(s.xy)}));
        map.addLayer(layer);
        const view=map.getView();view.cancelAnimations();
        view.animate({center:s.xy,zoom:18,rotation:0,duration:420});
    }
    select.onchange=()=>show(true);
    el("junction-show").onclick=()=>show(true);
    el("junction-next").onclick=()=>{select.selectedIndex=(select.selectedIndex+1)%sites.length;show(true);};
    section.addEventListener("toggle",()=>{if(!section.open)hide();});
    function close(){section.open=false;hide();}
    for(const b of document.querySelectorAll("[data-tab]"))b.addEventListener("click",close);
    el("mode-3d").addEventListener("click",close);
    el("quick-home").addEventListener("click",close);
    el("btn-reset").addEventListener("click",close);
    show(false);
}
