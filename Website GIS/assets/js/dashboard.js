// Các số liệu, biểu đồ và tệp xuất dùng chung một kết quả đã tính.
const Metrics={
    homes:["Nhà và công trình","building-2","#2966d7"],schools:["Trường học","graduation-cap","#0b9386"],
    health:["Cơ sở y tế","cross","#d33c63"],nodes:["Nút giao thông","network","#8757c9"],
    roads:["Mạng đường","route","#d17b10"],rivers:["Mạng sông","waves","#087fb7"]
};
const metricText=(k,v)=>["roads","rivers"].includes(k)?
    (v>0&&v<0.5?"< 1 m":(v/1000).toLocaleString("vi-VN",{maximumFractionDigits:3})+" km"):v.toLocaleString("vi-VN");
const pretty=(n,u="")=>n.toLocaleString("vi-VN",{maximumFractionDigits:1})+u;
const regionText=r=>r.area==null?"Toàn bộ dữ liệu từng lớp":pretty(r.area," m²")+" · "+pretty(r.perimeter," m chu vi");
const scopeTitle={all:"Toàn khu vực",view:"Vùng đang xem",draw:"Vùng tự chọn"};
const metricLabel=(r,k)=>Metrics[k][0]+(["roads","rivers"].includes(k)?" ("+pretty(r.counts[k])+")":"");
// Một kết quả cố định cho bản đồ, biểu đồ, so sánh và tất cả định dạng xuất.
function describeAnalysis(result,title){
    const layer=k=>CONFIG.dataLayers.find(l=>l.key===k).name;
    const osm="© OpenStreetMap contributors, ODbL, 17/12/2026";
    const layerSources={homes:CONFIG.buildings.layer,schools:layer("truonghoc"),health:layer("benhvien"),
        nodes:layer("nutgiao"),roads:layer("duong"),rivers:osm};
    if(CONFIG.facilityBounds?.[layerSources.health])layerSources.health+=" (lọc tọa độ)";
    const sources="GeoServer · "+Object.values(layerSources).slice(0,5).join(", ")+". Sông "+osm+".";
    const rule={
        intersects:"Chọn cả đối tượng cắt một phần hoặc chỉ chạm biên.",
        within:"Mọi phần phải thuộc vùng, kể cả các phần rời.",
        centroid:"Một trọng tâm cho cả đối tượng, theo diện tích trừ lỗ, chiều dài hoặc trung bình các điểm."
    };
    const criterion=result.shape?Spatial.modes[result.mode]:"Toàn bộ từng lớp";
    const method=result.shape?criterion+". "+rule[result.mode]+" Tính cả biên ngoài và mép lỗ, loại phần trong lỗ.":
        "Tính toàn bộ từng lớp theo phạm vi nguồn, không cắt theo địa giới.";
    const measurement=result.shape?"Chỉ cộng phần đường, sông được chọn trong vùng, kể cả đoạn trùng biên. Chạm tại điểm tính 0 m.":
        "Cộng toàn bộ chiều dài đường và sông.";
    const comparison=result.areaWgs84>0?" Đối chiếu WGS 84 cùng biên "+pretty(result.areaWgs84," m²")+
        " (chênh mô hình "+(100*Math.abs(result.area-result.areaWgs84)/result.areaWgs84).toLocaleString("vi-VN",{maximumFractionDigits:3})+"%).":"";
    const accuracy="EPSG:3857 · Đo trên mặt cầu (m, m²)."+comparison+" Chưa kiểm định sai số vị trí.";
    const total=field=>Object.values(result[field]).reduce((a,b)=>a+b,0);
    const issues=[[total("skipped"),"hình học bị bỏ qua"],[total("duplicates"),"bản ghi trùng đã loại"],[total("missingIds"),"bản ghi thiếu mã"]]
        .filter(([n])=>n).map(([n,label])=>pretty(n)+" "+label).join(" · ");
    const identity="Đếm một lần theo mã từng lớp. Khi thiếu mã, đối chiếu hình học và thuộc tính trùng khớp.";
    return {...result,title,criterion,method,measurement,identity,sources,layerSources,accuracy,issues};
}
function installDashboard({map,landscape,openTab,closePanel,feedback,stopMeasure,cancelRoutePick,closePopup,mobile,scene,setPanel}){
    const el=id=>document.getElementById(id), view=map.getView();
    const stats=document.createElement("section");
    stats.className="section analytics";stats.dataset.page="stats";stats.hidden=true;
    stats.innerHTML=`
      <div class="scopes">${Object.entries(scopeTitle).map(([key,t])=>'<button data-scope="'+key+'" title="'+t+'">'+(key==="all"?"Toàn vùng":key==="draw"?"Tự chọn":"Đang xem")+'</button>').join("")}</div>
      <div id="region-actions" hidden><button id="back-draw">Vẽ / sửa vùng</button><button id="focus-area">Đến vùng</button></div>
      <label class="field" id="criterion-field" hidden>Tiêu chí chọn đối tượng
        <select id="spatial-mode">${Object.entries(Spatial.modes).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join("")}</select>
      </label>
      <p id="stats-message" role="status"></p><button id="try-data" hidden>Thử tải lại</button>
      <div id="stats-body" hidden>
        <div class="summary-cards"></div>
        <div class="chart-box">
          <div class="chart-nav"><strong>Phân bố dữ liệu</strong>
          <button data-chart="0" title="Biểu đồ cột nhà và nút giao">${gisIcon("chart-column")}</button>
          <button data-chart="1" title="Tỷ lệ cơ sở dịch vụ">${gisIcon("chart-pie")}</button>
          <button data-chart="2" title="Chiều dài mạng lưới">${gisIcon("chart-bar")}</button></div>
          <div class="chart-wrap"><canvas id="chart"></canvas></div>
          <p class="info-small" id="chart-note"></p>
        </div>
        <button class="clear-highlight" id="hl" hidden></button>
        <div class="exports">${["CSV","PDF","GeoJSON"].map(n=>'<button data-export="'+n+'" title="Xuất '+n+'">'+gisIcon('download')+n+'</button>').join("")}</div>
        <p class="info-small" id="save-status" role="status"></p>
        <details id="comparisons"><summary>So sánh hai vùng</summary>
          <div class="exports"><button id="save-a">Lưu vào A</button><button id="save-b">Lưu vào B</button><button id="clear-saves">Xóa bản lưu</button></div>
          <div id="comp-table"></div>
        </details>
        <details><summary>Nguồn · GeoServer và OpenStreetMap</summary><p id="stats-sources"></p><p>Thống kê mọi lớp, kể cả lớp đang ẩn. Lớp sông có phạm vi rộng hơn. Chân nhà có thể lấy từ bộ nhớ đệm tối đa một giờ.</p></details>
        <details><summary>Phương pháp · Số đo gần đúng</summary><p id="stats-method"></p><p id="stats-accuracy"></p>
          <p>Khung nhìn tính trên bản đồ 2D. Chu vi gồm cả mép lỗ. Hình tròn được xấp xỉ bằng 128 cạnh. GeoJSON xuất theo WGS 84, kinh độ trước vĩ độ.</p></details>
      </div>`;
    document.querySelector('[data-page="tools"]').before(stats);
    const tools=document.createElement("section");tools.dataset.page="tools";tools.className="section analytics";tools.hidden=true;
    const button=(id,ico,name)=>'<button id="'+id+'" title="'+name+'">'+gisIcon(ico)+name+'</button>';
    tools.innerHTML=`
      <div class="section-head"><h2 class="section-title">Vùng thống kê</h2></div>
      <div class="draw-grid">${button("polygon","pentagon","Đa giác")}${button("rectangle","square","Chữ nhật")}${button("circle","circle","Hình tròn")}
      </div>
      <div class="draw-actions">${button("modify","pencil","Chỉnh sửa")}${button("undo","undo-2","Hoàn tác")}${button("remove","trash-2","Xóa vùng")}</div>
      <p id="draw-note" class="info-small" role="status"></p>
      <button id="go-stats" class="atlasbtn" hidden>Xem thống kê vùng</button>
      <div class="section-head buffer-title"><h2 class="section-title">Vùng đệm</h2></div>
      <div class="buffer-fields"><label class="field">Bán kính<select id="radii">${[100,300,500,1000,2000].map(n=>'<option value="'+n+'" '+(n===500?'selected':'')+'>'+(n>=1000?n/1000+' km':n+' m')+'</option>').join("")}<option value="custom">Tùy chỉnh</option></select></label>
      <label class="field" id="custom-field" hidden>Bán kính tùy chỉnh (m)<input id="custom-radius" type="number" min="1" max="50000" value="750"></label>
      <label class="field">Tạo đệm quanh<select id="object-type"><option value="point">Điểm bất kỳ</option>${Object.entries(Metrics).map(([k,[name]])=>'<option value="'+k+'">'+name+'</option>').join("")}</select></label></div>
      ${button("buffer","map-pin","Chọn trên bản đồ")}
      <p class="info-small buffer-tip">Chọn đối tượng trên lớp tương ứng để tạo vùng đệm quanh toàn bộ đối tượng.</p>
      <button id="to-access">Tìm cơ sở gần nhất và vùng phục vụ ${gisIcon("chevron-right")}</button>`;
    document.querySelector('[data-page="tools"]').after(tools);
    const keys=Object.keys(Metrics), colors=k=>Metrics[k][2];
    stats.querySelector(".summary-cards").innerHTML=keys.map(k=>'<button data-key-stat="'+k+'" title="Tô sáng '+Metrics[k][0].toLowerCase()+'" style="--accent:'+colors(k)+'">'+gisIcon(Metrics[k][1])+'<span>'+Metrics[k][0]+'</span><b></b></button>').join("");
    const fmt=new ol.format.GeoJSON(), read=rows=>fmt.readFeatures({type:"FeatureCollection",features:rows},
        {dataProjection:"EPSG:3857",featureProjection:"EPSG:3857"});
    let pending,indexedSource,epoch=0,cache=new Map();
    async function index(){
        if(!pending){
            const job=Promise.all([landscape.ensureBuildings(),...["truonghoc","benhvien","nutgiao","duong"].map(k=>
                GeoData.cached(CONFIG.dataLayers.find(l=>l.key===k).name))])
            .then(([,schools,health,nodes,roads])=>{
                indexedSource=landscape.buildings.getSource();
                return Spatial.create({
                    homes:indexedSource.getFeatures(),schools:read(schools),health:read(health),
                    nodes:read(nodes),roads:read(roads),rivers:landscape.rivers.getSource().getFeatures()
                });
            });
            pending=job;
            job.catch(()=>{if(pending===job)pending=null});
        }
        return pending;
    }
    const areaSource=new ol.source.Vector(), highlighted=new ol.source.Vector();
    const zone=new ol.layer.Vector({source:areaSource,zIndex:928,style:new ol.style.Style({
        fill:new ol.style.Fill({color:"rgba(6,180,168,.15)"}),stroke:new ol.style.Stroke({width:3,color:"#00ebce"})
    })});
    const light=new ol.layer.VectorImage({source:highlighted,zIndex:924});
    map.addLayer(zone);map.addLayer(light);
    const callout=document.createElement("div");callout.className="zone-label";
    const label=new ol.Overlay({element:callout,stopEvent:false,positioning:"bottom-center",offset:[0,-5]});map.addOverlay(label);
    function annotate(shape,result){
        if(!shape){label.setPosition();return;}
        const {area,perimeter}=result||Spatial.measure(shape);
        if(!(area>0)){label.setPosition();return;}
        const g=shape.getType()==="Polygon"?shape:shape.getPolygons().sort((a,b)=>b.getArea()-a.getArea())[0];
        const p=g.getInteriorPoint().getCoordinates();
        if(!Number.isFinite(p[0])){label.setPosition();return;}
        callout.textContent=pretty(area," m²")+" · "+pretty(perimeter," m");
        if(result&&active){
            callout.append(document.createElement("br"),metricLabel(result,active)+" · "+metricText(active,result.values[active]));
        }
        label.setPosition(p.slice(0,2));
    }
    let tab="layers",scope="all",current=null,shape=null,chart=null,chartType=0,active="",timer=0;
    let draw=null,modify=null,pick=null,ignoreUntil=0,history=[],reason="";
    const busy=()=>!!(draw||modify||pick||Date.now()<ignoreUntil);
    function flat(){if(scene.active())el("mode-2d").click();}
    function mark(key){
        highlighted.clear(true);
        active=active===key?"":key;
        stats.querySelectorAll("[data-key-stat]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.keyStat===active)));
        el("hl").hidden=!active;
        if(tab==="stats"&&scope==="draw"&&current?.shape===shape)annotate(shape,current);
        if(!active||!current)return;
        flat();
        const list=current.selected[key];
        const style=new ol.style.Style({fill:new ol.style.Fill({color:"#f5c81977"}),
            stroke:new ol.style.Stroke({color:"#ffe132",width:key==="homes"?1.4:4}),
            image:new ol.style.Circle({radius:key==="nodes"?5:14,fill:new ol.style.Fill({color:"#ffd21ca6"}),stroke:new ol.style.Stroke({width:2,color:"#fff"})})});
        const reference=new ol.style.Style({stroke:new ol.style.Stroke({color:"#ffe132",width:3,lineDash:[6,5]})});
        light.setStyle(f=>Spatial.referenceOnly(f)?reference:style);highlighted.addFeatures(list);
        el("hl").textContent= list.length?"Bỏ tô sáng · "+metricLabel(current,key)+" · "+metricText(key,current.values[key]):"Không có đối tượng · Đóng";
        if(list.length&&mobile.matches)closePanel();
    }
    el("hl").onclick=()=>mark("");
    stats.querySelectorAll("[data-key-stat]").forEach(b=>b.onclick=()=>{
        const k=b.dataset.keyStat;
        chartType=["roads","rivers"].includes(k)?2:["health","schools"].includes(k)?1:0;drawChart();mark(k);
    });
    function drawChart(){
        chart?.destroy();chart=null;
        if(!current||stats.hidden)return;
        const pair=[["homes","nodes"],["schools","health"],["roads","rivers"]][chartType];
        const color=getComputedStyle(stats).getPropertyValue("--muted").trim();
        const horizontal=chartType===2,pie=chartType===1;
        const data=pair.map(k=>current.values[k]/(horizontal?1000:1));
        stats.querySelectorAll("[data-chart]").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.chart)===chartType)));
        el("chart-note").textContent=data.some(Boolean)?"Chọn trên biểu đồ để tô sáng lớp.":
            horizontal&&pair.some(k=>current.counts[k])?"Có đối tượng được chọn nhưng chiều dài trong vùng bằng 0 m.":"Không có dữ liệu trong nhóm này.";
        el("chart").parentNode.hidden=!data.some(Boolean);
        if(!data.some(Boolean))return;
        chart=new Chart(el("chart"),{type:pie?"doughnut":"bar",
            data:{labels:pair.map(k=>Metrics[k][0]),datasets:[{data,backgroundColor:pair.map(colors),borderWidth:0,borderRadius:pie?0:5,maxBarThickness:36}]},
            options:{responsive:true,maintainAspectRatio:false,locale:"vi-VN",animation:{duration:180},indexAxis:horizontal?"y":"x",
                onClick:(_,items)=>{if(items[0])mark(pair[items[0].index]);},
                plugins:{legend:{display:pie,position:"bottom",labels:{color,usePointStyle:true,boxHeight:8}},tooltip:{callbacks:{label:t=>metricText(pair[t.dataIndex],current.values[pair[t.dataIndex]])}}},
                scales:pie?{}:{x:{grid:{display:horizontal},ticks:{color,maxTicksLimit:5},title:{display:horizontal,text:"km",color}},
                    y:{beginAtZero:true,grid:{display:!horizontal},ticks:{color,maxTicksLimit:5,precision:0}}}
            }});
    }
    window.addEventListener("gis-theme",drawChart);
    stats.querySelectorAll("[data-chart]").forEach(b=>b.onclick=()=>{chartType=+b.dataset.chart;drawChart()});
    function cards(result){
        stats.querySelectorAll("[data-key-stat]").forEach(b=>{
            const k=b.dataset.keyStat;
            b.querySelector("span").textContent=metricLabel(result,k);
            b.querySelector("b").textContent=metricText(k,result.values[k]);
        });
    }
    function viewport(){
        const [w,h]=map.getSize();
        return new ol.geom.Polygon([[[0,0],[w,0],[w,h],[0,h],[0,0]].map(p=>map.getCoordinateFromPixel(p))]);
    }
    const message=(text,error=false)=>{
        el("stats-message").textContent=text;el("stats-message").classList.toggle("error",error);el("try-data").hidden=!error;
    };
    async function update(){
        clearTimeout(timer);
        const token=++epoch;
        mark("");current=null;
        stats.querySelectorAll("[data-scope]").forEach(b=>b.setAttribute("aria-pressed",String(scope===b.dataset.scope)));
        el("region-actions").hidden=scope!=="draw";
        el("criterion-field").hidden=scope==="all";
        el("focus-area").disabled=!shape;
        zone.setVisible(scope==="draw");annotate(scope==="draw"?shape:null);
        el("stats-body").hidden=true;el("save-status").textContent="";
        if(scope==="draw"&&!shape){message("Chưa có vùng. Chọn Vẽ / sửa vùng để bắt đầu.");return;}
        const region=scope==="all"?null:scope==="view"?viewport():shape;
        const mode=el("spatial-mode").value;
        const id=scope==="all"?"all":mode+":"+(scope==="draw"?"selection":JSON.stringify(region.getCoordinates()));
        message("Đang tổng hợp dữ liệu…");
        try{
            const db=await index();
            if(token!==epoch)return;
            if(!cache.has(id)){
                if(cache.size>=6)cache.delete(cache.keys().next().value);
                cache.set(id,db.query(region,mode));
            }
            current=describeAnalysis(cache.get(id),scope==="draw"?reason:scopeTitle[scope]);
            if(scope==="draw")annotate(shape,current);
            message((!Object.values(current.counts).some(Boolean)?"Không có đối tượng. ":"")+
                (scope==="draw"?reason+" · ":"")+regionText(current)+(current.issues?" · "+current.issues:""));
            el("stats-sources").textContent=current.sources;
            el("stats-method").textContent=[current.method,current.identity,current.measurement,
                "Số trong ngoặc là số đối tượng đường hoặc sông.",
                current.mode==="centroid"?"Nét đứt biểu thị tuyến có tâm trong vùng nhưng không giao vùng, chiều dài tính 0 m.":""].join(" ");
            el("stats-accuracy").textContent=current.accuracy;
            el("stats-body").hidden=false;
            if(chartType===1&&!current.values.schools&&!current.values.health)chartType=0;
            cards(current);drawChart();
        }catch(e){
            if(token===epoch){
                current=null;el("stats-body").hidden=true;
                message("Không thể tổng hợp đủ các lớp. "+e.message,true);
            }
        }
    }
    el("spatial-mode").value="intersects";
    el("spatial-mode").onchange=update;
    el("try-data").onclick=()=>{window.dispatchEvent(new Event("gis-retry"));update();};
    landscape.buildings.on("change:source",()=>{
        if(!indexedSource||indexedSource===landscape.buildings.getSource())return;
        indexedSource=pending=null;cache.clear();if(tab==="stats")update();
    });
    function onTab(key){
        if(tab==="tools"&&key!=="tools")stop();
        tab=key;
        if(key==="stats"){flat();update();}
        else{
            ++epoch;clearTimeout(timer);mark("");zone.setVisible(key==="tools");annotate(key==="tools"?shape:null);
        }
    }
    map.on("movestart",()=>{
        if(tab==="stats"&&scope==="view"&&!document.querySelector(".main").inert){
            ++epoch;clearTimeout(timer);mark("");current=null;el("stats-body").hidden=true;
            message("Đang cập nhật khung nhìn…");
        }
    });
    map.on("moveend",()=>{
        if(tab==="stats"&&scope==="view"&&!document.querySelector(".main").inert){
            clearTimeout(timer);timer=setTimeout(update,240);
        }
    });
    stats.querySelectorAll("[data-scope]").forEach(b=>b.onclick=()=>{
        scope=b.dataset.scope;flat();
        if(scope==="draw"&&!shape)openTab("tools");else update();
    });
    el("back-draw").onclick=()=>openTab("tools");
    el("focus-area").onclick=()=>{flat();closePanel();view.fit(shape,{padding:[82,58,62,50],duration:250,maxZoom:19});};
    el("go-stats").onclick=()=>{scope="draw";openTab("stats");};
    el("to-access").onclick=()=>{openTab("journeys");el("facility-type").scrollIntoView({block:"center"});};
    const note=txt=>{el("draw-note").textContent=txt;feedback.textContent=txt};
    function toolsState(){
        el("go-stats").hidden=!shape;el("remove").disabled=el("modify").disabled=!shape;
        el("undo").disabled=!(history.length||draw||modify);
        el("draw-note").textContent=shape?reason+" · "+pretty(Spatial.measure(shape).area," m²"):"Vẽ vùng để thống kê các đối tượng.";
    }
    function stop(){
        if(modify&&shape)areaSource.getFeatures()[0]?.setGeometry(shape);
        if(draw)map.removeInteraction(draw);if(modify)map.removeInteraction(modify);
        if(pick)map.un("singleclick",pick);
        if(draw||modify||pick){feedback.textContent="";map.getTargetElement().style.cursor="";}
        draw=modify=pick=null;annotate(zone.getVisible()?shape:null);
        el("modify").textContent="Chỉnh sửa";el("modify").insertAdjacentHTML("afterbegin",gisIcon("pencil"));
        tools.querySelectorAll("button").forEach(b=>b.classList.remove("active"));
        toolsState();
    }
    function restore(g,title){
        for(const mode of Object.keys(Spatial.modes))cache.delete(mode+":selection");
        shape=g;reason=title;areaSource.clear();zone.setVisible(true);
        if(g)areaSource.addFeature(new ol.Feature(g));
        annotate(g);toolsState();
    }
    function commit(g,title){
        if(g&&!Spatial.validShape(g)){
            stop();restore(shape,reason);note("Vùng không hợp lệ. Kiểm tra các cạnh tự cắt, lỗ và phần chồng lấn.");return;
        }
        stop();history.push([shape,reason]);if(history.length>24)history.shift();
        restore(g,title);
        if(!g){feedback.textContent="";return;}
        ignoreUntil=Date.now()+350;scope="draw";openTab("stats");setPanel(true);
    }
    function prepare(id){
        flat();stop();stopMeasure();cancelRoutePick();closePopup();closePanel();
        el(id).classList.add("active");map.getTargetElement().style.cursor="crosshair";
    }
    for(const [id,name] of [["polygon","Đa giác"],["circle","Hình tròn"],["rectangle","Hình chữ nhật"]]){
        el(id).onclick=()=>{
            prepare(id);
            draw=new ol.interaction.Draw({type:id==="polygon"?"Polygon":"Circle",stopClick:true,
                geometryFunction:id==="rectangle"?ol.interaction.Draw.createBox():id==="circle"?ol.interaction.Draw.createRegularPolygon(128):undefined});
            const task=draw;
            draw.on("drawstart",e=>e.feature.on("change",()=>{if(draw===task)annotate(e.feature.getGeometry());}));
            draw.on("drawend",e=>{
                const g=e.feature.getGeometry().clone();
                queueMicrotask(()=>{if(draw===task)commit(g,name);});
            });
            map.addInteraction(draw);toolsState();
            note(id==="polygon"?"Nhấn lần lượt các đỉnh, nhấp đúp để kết thúc.":"Nhấn hai điểm để xác định vùng.");
        };
    }
    el("modify").onclick=()=>{
        if(modify){commit(areaSource.getFeatures()[0].getGeometry().clone(),"Vùng đã sửa");return;}
        prepare("modify");restore(shape.clone(),reason);

        const copy=shape.clone();
        areaSource.getFeatures()[0].on("change",e=>annotate(e.target.getGeometry()));
        modify=new ol.interaction.Modify({source:areaSource});map.addInteraction(modify);
        shape=copy;
        modify.on("modifyend",()=>commit(areaSource.getFeatures()[0].getGeometry().clone(),"Vùng đã sửa"));
        el("modify").textContent="Áp dụng";note("Kéo một đỉnh hoặc cạnh. Thả để cập nhật thống kê.");
    };
    el("remove").onclick=()=>commit(null,"");
    el("undo").onclick=()=>{
        if(draw){draw.removeLastPoint();return;}
        stop();if(history.length)restore(...history.pop());
        if(shape){scope="draw";openTab("stats");}
    };
    el("radii").onchange=()=>{el("custom-field").hidden=el("radii").value!=="custom";};
    el("buffer").onclick=()=>{
        const meters=Number(el("radii").value==="custom"?el("custom-radius").value:el("radii").value);
        if(!(meters>=1&&meters<=50000)){note("Nhập bán kính từ 1 đến 50.000 m.");return;}
        prepare("buffer");const k=el("object-type").value;
        note(k==="point"?"Nhấn để chọn tâm vùng đệm.":"Chọn đối tượng gần vị trí nhấn · "+Metrics[k][0]);
        pick=async e=>{
            const task=pick;
            try{
                let g=new ol.geom.Point(e.coordinate),objectName="";
                if(k!=="point"){
                    note("Đang xác định đối tượng…");
                    const db=await index();
                    if(task!==pick)return;
                    const hit=db.nearest(e.coordinate,[k],view.getResolution()*12);
                    if(!hit){note("Không có đối tượng ở đây. Nhấn gần hơn hoặc nhấn Esc.");return;}
                    g=hit.g;
                    objectName=hit.f.get('Trường')||hit.f.get('Bệnh_Vi')||hit.f.get('name_vi')||hit.f.get('Name')||hit.f.get('name')||Metrics[k][0]+' '+hit.f.getId();
                }
                commit(Spatial.buffer(g,meters),"Đệm "+pretty(meters," m")+(k==="point"?"":" · "+objectName));
            }catch(error){if(task===pick){stop();note(error.message);}}
        };
        map.on("singleclick",pick);
    };
    toolsState();
    for(const button of document.querySelectorAll(".analytics button"))if(!button.title)button.title=button.textContent.trim();
    scene.attachZone(zone);
    el("mode-3d").addEventListener("click",()=>{if(tab==="stats"&&scope==="view")openTab("layers");});
    AnalysisReport.install(stats,()=>current);
    return {stop,busy,onTab,zone};
}
