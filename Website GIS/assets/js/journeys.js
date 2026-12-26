// Chỉ chú thích khi mã, hình học và thuộc tính hiện tại vẫn khớp với bản đối chiếu.
// Số làn không xác lập quyền đi lại hoặc thay thế biển báo.
function roadDirectionEvidence(f){
    if(typeof ROAD_REVIEW==="undefined")return "";
    const p=f.properties||{},r=ROAD_REVIEW.evidence[f.id];
    if(!r||p.oneway||r.way!==p._id||f.geometry?.type!=="MultiLineString"||
        JSON.stringify(f.geometry.coordinates)!==JSON.stringify(r.coordinates))return "";
    if(r.kind==="roundabout"&&p.junction==="roundabout")return r.kind;
    if(r.kind==="lanes"&&+p.lanes_forw===r.forward&&+p.lanes_back===r.backward&&
        +p.lanes===r.forward+r.backward)return r.kind;
    return "";
}
function directionNote(a){
    const parts=[];
    if(a.roundaboutHints)parts.push(a.roundaboutHints+" đoạn vòng xuyến");
    if(a.laneHints)parts.push(a.laneHints+" đoạn có làn cả hai hướng");
    const note=parts.length?"Trong số trống chiều có "+parts.join(" và ")+". Chưa kiểm chứng biển báo. ":"";
    return note+(a.oldBridgeConflict?"Mạng ô tô vẫn loại cầu Câu Lâu cũ. Xem điều kiện tải trọng tại vị trí 53 trong mục rà soát. ":"");
}
// Đọc trực tiếp thuộc tính DuongGT, không suy diễn cột DBF rút gọn nếu tên mơ hồ.
function networkFor(rows,nodes,mode,speed){
    const lines=[],directions=[],roads=[],cfg=CONFIG.routing;
    const structureEnds=new Map(), walk=mode==="foot";
    const stats={features:rows.length,invalid:0,excluded:0,unsupported:0,blankOneway:0,blankSpeed:0,laneHints:0,roundaboutHints:0};
    const allowed=v=>/^(yes|designated|permissive|official|public)$/.test(v);
    const active=v=>!!v&&!/^(no|false|0)$/.test(v);
    const labels={residential:"Đường dân cư",footway:"Lối đi bộ",track:"Đường nội đồng",service:"Đường nội bộ",path:"Lối nhỏ",primary:"Đường chính",secondary:"Đường cấp hai",tertiary:"Đường cấp ba",trunk:"Đường trục"};
    for(const f of rows){
        const p=f.properties||{},geom=f.geometry;
        const tag=field=>String(p[field]??"").trim().toLowerCase();
        if(mode==="motorcar"&&f.id==="DuongGT.20"&&p._id==="way/81206727"&&tag("motorcar")==="no")
            stats.oldBridgeConflict=true;
        const k=tag("highway");
        let hint="";
        if(!tag(cfg.onewayField||"oneway")){
            stats.blankOneway++;
            hint=roadDirectionEvidence(f);
            if(hint==="lanes")stats.laneHints++;
            if(hint==="roundabout")stats.roundaboutHints++;
        }
        if(!tag("maxspeed"))stats.blankSpeed++;
        if(!["LineString","MultiLineString"].includes(geom?.type)||!Array.isArray(geom.coordinates)){stats.invalid++;continue;}
        const parts=geom.type==="MultiLineString"?geom.coordinates:[geom.coordinates];
        const valid=parts.filter(line=>Array.isArray(line)&&line.length>=2&&line.every(RoadRouter.validPoint));
        if(valid.length!==parts.length||!valid.length)stats.invalid++;
        const bridge=active(tag("bridge")),tunnel=active(tag("tunnel")),layer=tag("layer");
        if((bridge&&tunnel)||(layer&&!/^[+-]?\d+$/.test(layer))){stats.unsupported++;continue;}
        // Thiếu layer trên cầu/hầm thì tách theo loại, không tự gán cao độ.
        const structure=bridge?"bridge":tunnel?"tunnel":"";
        const level=structure?structure+":"+(layer||"?"):Number(layer);
        // Đếm cả đoạn cấm để khi lọc theo phương tiện không biến giữa cầu thành đầu cầu.
        if(structure)for(const line of valid)for(const p of [line[0],line.at(-1)]){
            const key=RoadRouter.pointKey(...p);
            structureEnds.set(key,(structureEnds.get(key)||0)+1);
        }
        const modes=walk?["foot"]:[mode,"motor_vehicle","motor_vehi","vehicle"];
        const specific=modes.map(tag).find(Boolean);
        // Thẻ chi tiết theo loại phương tiện được xét trước quy tắc chung.
        const scope=[...modes,"access"];
        function permitted(side){
            for(const key of scope){
                const v=tag(key+":"+side)||tag(key);
                if(v)return allowed(v);
            }
            return true;
        }
        const forward=permitted("forward"),backward=permitted("backward");
        if([...scope,"oneway",...modes.map(m=>"oneway:"+m)].some(k=>tag(k+":conditional"))||
            scope.some(k=>tag(k+":forward:conditional")||tag(k+":backward:conditional"))){
            stats.unsupported++;continue;
        }
        if((cfg.roadClassField&&cfg.allowedRoadClasses.length&&!cfg.allowedRoadClasses.includes(String(p[cfg.roadClassField])))||
            /^(construction|proposed|abandoned|razed|disused|demolished|removed|planned)$/.test(k)||active(tag("area"))||
            (!forward&&!backward)||
            (!walk&&/^(footway|steps|pedestrian|path|cycleway|bridleway|corridor)$/.test(k)&&!allowed(specific))||
            (mode!=="motorcar"&&/^motorway/.test(k)&&!allowed(tag(mode)))){stats.excluded++;continue;}
        const speedTag=tag("maxspeed");
        const limit=/^\d+(\.\d+)?\s*(mph|km\/h|kph)?$/.test(speedTag)
            ? Number.parseFloat(speedTag)*(/mph/.test(speedTag)?1.609344:1) : NaN;
        const factor=walk?1:/^(track|service|living_street)/.test(k) ? .55 : /^residential/.test(k) ? .75 : 1;
        const name=p.name_vi||p.Name||p.name||p.name2||p.ref||labels[k]||"Đường chưa có tên";
        const raw=tag("oneway:"+mode)||(walk?"":tag("oneway:motor_vehicle")||tag("oneway:vehicle")||tag(cfg.onewayField||"oneway"));
        const circle=!walk&&tag("junction")==="roundabout";
        let dir=raw?(cfg.onewayValues[raw]??(raw==="false"?0:undefined)):(circle?1:0);
        if(![-1,0,1].includes(dir)){stats.unsupported++;continue;}
        if((dir===1&&!forward)||(dir===-1&&!backward)){stats.excluded++;continue;}
        if(!forward)dir=-1;
        if(!backward)dir=1;
        for(const line of valid){
            lines.push(line);directions.push(dir);roads.push({name,level,structure,id:f.id,directionEvidence:hint,
                assumedDirection:!walk&&!raw&&!circle&&forward&&backward,
                missingLimit:!walk&&!(limit>0),speed:Math.min(speed*factor,!walk&&limit>0?limit:Infinity)});
        }
    }
    const vertices=nodes.filter(n=>["Point","MultiPoint"].includes(n.geometry?.type)).flatMap(GeoData.locations);
    const graph=RoadRouter.buildGraph(lines,vertices,{snapMeters:cfg.snapMeters,directions,roads,structureEnds,ellipsoid:true});
    Object.assign(graph.audit,stats);
    return graph;
}

function networkData(cfg){
    // Cùng Promise cho thao tác mở thẻ và tìm đường. GeoData xóa kết quả lỗi khỏi cache.
    return Promise.all([GeoData.cached(cfg.roadLayer),cfg.nodeLayer?GeoData.cached(cfg.nodeLayer):[]]);
}
function routeSnap(graph,p,point="xuất phát"){
    const limit=CONFIG.routing.maxClickMeters;
    const s=RoadRouter.snapPoint(graph,p[0],p[1],limit);
    if(!s)throw Error("Điểm "+point+" cách mạng đường cho phép quá "+limit+" m. Hãy chọn lại gần tuyến đường hơn.");
    if(s.conflict)throw Error("Điểm "+point+" nằm trên các đoạn trùng hình học nhưng khác quy tắc đi. Hãy chọn ngoài đoạn này hoặc kiểm tra lại nguồn đường.");
    if(s.ambiguous)throw Error("Điểm "+point+" có nhiều cách gắn vào mạng đường. Hãy chọn lệch khỏi chỗ giao cắt, trên đúng tuyến muốn đi.");
    return s;
}
function routeEvidence(path){
    let assumed=0,missing=0;
    for(const {road,len} of path.segments){
        if(road.assumedDirection)assumed+=len;
        if(road.missingLimit)missing+=len;
    }
    return {assumed,missing};
}

function installJourneys({map,routeSource:source,makeMarkerStyle,fitRoute,stopMeasure,closePopup,closePanel,feedback,panel,mobile,setRouting,isMeasuring,stopAnalysis,setResult}){
    const el=id=>document.getElementById(id),R=RoadRouter,cfg=CONFIG.routing;
    const section=el("btn-route").closest("section");
    const meters=m=>m>=1000?(m/1000).toLocaleString("vi-VN",{maximumFractionDigits:2})+" km":Math.round(m)+" m";
    const minutes=s=>Math.max(1,Math.round(s/60))+" phút";
    const node=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};
    const icon=(name,title,fn)=>{const b=node("button","");b.innerHTML=gisIcon(name);b.title=b.ariaLabel=title;b.onclick=fn;return b;};
    const flat=()=>{if(el("mode-3d").getAttribute("aria-pressed")==="true")el("mode-2d").click()};
    const cfgForm=document.createElement("div");cfgForm.className="journey-options";
    cfgForm.innerHTML=`
      <div class="facility-fields">
        <label class="field">Phương tiện<select id="transport"><option value="motorcycle">Xe máy</option><option value="motorcar">Ô tô</option><option value="foot">Đi bộ</option></select></label>
        <label class="field">Ưu tiên<select id="priority"><option value="length">Ngắn nhất</option><option value="time">Nhanh nhất</option></select></label>
      </div>
      <div id="stops"></div>
      <div class="journey-row"><button id="via" title="Thêm điểm dừng" aria-label="Thêm điểm dừng">${gisIcon("plus")} Thêm điểm</button><button id="reverse">${gisIcon("arrow-down-up")} Đảo chiều</button></div>
      <details class="source-info"><summary>Vận tốc và độ chính xác</summary>
      <label class="field">Vận tốc giả định (km/h)<input type="number" min="1" max="130" id="speed" value="${cfg.speeds.motorcycle}"></label>
      <p>Thời gian ước tính, không có giao thông trực tiếp. Xe cơ giới dùng 75% vận tốc đặt trên đường dân cư, 55% trên đường nội bộ và đường đồng ruộng, tối đa theo maxspeed nếu có. Đi bộ dùng tốc độ riêng. Chỉ tính trên mạng, không tính đoạn nối nét đứt.</p>
      <p id="network-audit"></p>
      <p>Chiều dài xấp xỉ trên ellipsoid WGS 84 theo từng đoạn. DuongGT và NutGT chưa xác nhận đủ cao độ, cấm rẽ và hạn chế theo giờ. Đường thiếu chiều được giả định hai chiều, trừ vòng xuyến cho xe cơ giới. Loại đoạn hạn chế đi xuyên và điều kiện chưa giải được. Các tuyến phụ chỉ là gợi ý.</p></details>
      <button id="plan" class="btn-primary-custom">${gisIcon("route")} Tìm đường</button>`;
    section.querySelector(".tool-grid").before(cfgForm);
    el("route-hint").textContent="Nhập tên hoặc chọn điểm trên bản đồ.";
    el("service-radius").insertAdjacentHTML("beforeend",[5,10,15].map(n=>'<option value="t'+n+'">'+n+' phút</option>').join(""));
    el("facility-pick").insertAdjacentHTML("beforebegin",'<label class="flow-opt"><input type="checkbox" id="reach-low"> Xem đoạn khó tiếp cận dịch vụ</label>');
    let stops=[null,null],picking=null,token=0,graph=null,paths=[],chosen=0,block=null,service=null,ignoreUntil=0,searchId=0;
    const graphs=new Map(),hint=(s,bad=false)=>{
        el("route-hint").textContent=s;el("route-hint").classList.toggle("is-error",bad);feedback.textContent=s;
        if(bad)el("facility-result").textContent=s;
    };
    const coordLabel=p=>ol.proj.toLonLat(p).map(n=>n.toFixed(5)).join(", ");
    const label=i=>i===0?"A":i===stops.length-1?"B":String(i);
    function loadRoadGraph(){
        const mode=el("transport").value,speed=+el("speed").value,key=mode+speed;
        if(!el("speed").checkValidity()||!speed)throw Error("Kiểm tra lại vận tốc giả định.");
        if(!graphs.has(key)){
            if(graphs.size>=3)graphs.delete(graphs.keys().next().value);
            const job=networkData(cfg).then(([roads,nodes])=>networkFor(roads,nodes,mode,speed))
                .catch(e=>{if(graphs.get(key)===job)graphs.delete(key);throw e;});
            graphs.set(key,job);
        }
        return graphs.get(key).then(g=>{
            if(mode===el("transport").value&&speed===+el("speed").value){
                const a=g.audit;
                el("network-audit").textContent="Trong "+a.features+" đối tượng đường, "+a.blankOneway+" trống chiều, "+a.blankSpeed+" trống tốc độ. Tách "+a.separated+" vị trí khác tầng. Mạng gồm "+a.components+" nhóm rời khi bỏ qua chiều đi. "+
                    directionNote(a)+(a.unsupported||a.invalid?"Cần rà soát "+a.unsupported+" thuộc tính chưa hỗ trợ và "+a.invalid+" hình học lỗi.":"");
            }
            return g;
        });
    }
    function stopRoutePick(){
        picking=null;setRouting(false);if(!block)el("block").textContent="Chọn đoạn cần tránh trên tuyến";el("btn-route").classList.remove("active");el("facility-pick").classList.remove("active");
        el("facility-pick").textContent="Chọn điểm xuất phát";map.getTargetElement().style.cursor="";
    }
    function cancelRoutePick(){if(picking){stopRoutePick();hint("Đã hủy chọn điểm.");}}
    function clearOutput(){
        stopRoutePick();
        for(const s of stops)if(s)delete s.snap;
        token++;source.clear();paths=[];service=null;block=null;setResult(null,null);
        el("route-result").hidden=el("scenario").hidden=true;
        for(const id of ["facility-result","ranking","delta","route-result"])el(id).replaceChildren();
        el("block").textContent="Chọn đoạn cần tránh trên tuyến";
    }
    function clearRoute(silent=false){
        stopRoutePick();clearOutput();stops=[null,null];fields();
        if(!silent)hint("Đã xóa tuyến đường.");
    }
    function drawPoint(p,k,tag){
        const f=new ol.Feature({kind:k,geometry:new ol.geom.Point(p),label:tag});
        if(k==="waypoint")f.setStyle(makeMarkerStyle(tag,"#693ac4"));
        else f.setId(k);
        source.addFeature(f);
    }
    function line(coords,kind,color,width,zIndex=0,multi=false){
        const geometry=multi?new ol.geom.MultiLineString(coords):new ol.geom.LineString(coords);
        const f=new ol.Feature({kind,geometry});
        if(color)f.setStyle(new ol.style.Style({stroke:new ol.style.Stroke({color,width,lineJoin:"round",lineCap:"round"}),zIndex}));
        source.addFeature(f);return f;
    }
    function pins(){
        stops.forEach((s,i)=>{
            if(!s)return;
            drawPoint(s.p,i===0?"start":i===stops.length-1?"end":"waypoint",label(i));
            if(s.snap?.meters>1)line([s.p,[s.snap.x,s.snap.y]],"link");
        });
    }
    function changed(){stopRoutePick();clearOutput();fields();pins();el("net").textContent="";hint("Kiểm tra các điểm rồi nhấn Tìm đường.");}
    function assign(i,p,name){stops[i]={p,name:name||coordLabel(p)};changed();}
    async function search(value,list,i){
        const version=++searchId;
        list.replaceChildren();const term=GeoData.normalized(value);if(!term)return;
        list.textContent="Đang tìm trong GeoServer…";
        try{
            const [schools,health,roads]=await Promise.all([...["webgis:truonghoc","webgis:benhvien"].map(k=>GeoData.search(k,value)),GeoData.cached(cfg.roadLayer)]);
            if(version!==searchId)return;
            const results=[...schools,...health],seen=new Set();
            for(const {properties:p,geometry:g} of roads){
                const name=p.name_vi||p.Name||p.name||p.name2||p.ref;
                if(!name||seen.has(name)||!GeoData.normalized(name).includes(term))continue;
                seen.add(name);const pts=g.type==="LineString"?g.coordinates:g.coordinates[0];
                results.push({label:name+" · điểm giữa đoạn",coordinate:pts[Math.floor(pts.length/2)]});
            }
            list.replaceChildren();
            if(!results.length)list.textContent="Không có kết quả trong dữ liệu địa phương.";
            for(const r of results.slice(0,8)){
                const b=node("button",r.label);b.onclick=()=>assign(i,r.coordinate,r.label);list.append(b);
            }
        }catch{if(version===searchId)list.textContent="Không tải được danh sách địa điểm.";}
    }
    function fields(){
        searchId++;const host=el("stops");host.replaceChildren();
        stops.forEach((s,i)=>{
            const group=node("div","","stop-wrap"),row=node("div","","stop"),input=document.createElement("input"),list=node("div","","suggest");
            input.type="search";input.placeholder=i===0?"Điểm xuất phát":i===stops.length-1?"Điểm đến":"Điểm dừng "+i;
            input.ariaLabel=input.placeholder;input.value=s?.name||"";input.autocomplete="off";
            input.oninput=()=>{stops[i]=null;clearOutput();pins();search(input.value,list,i)};
            input.onkeydown=e=>{if(e.key==="Escape")list.replaceChildren();if(e.key==="Enter")list.querySelector("button")?.click();};
            row.append(node("b",label(i)),input,icon("map-pin","Chọn "+label(i)+" trên bản đồ",()=>start(i)),
                icon("locate-fixed","Dùng vị trí hiện tại cho "+label(i),()=>{
                    if(!navigator.geolocation){hint("Thiết bị không hỗ trợ định vị.",true);return;}
                    const version=++token;hint("Đang xác định vị trí…");
                    navigator.geolocation.getCurrentPosition(pos=>{
                        if(version===token)assign(i,ol.proj.fromLonLat([pos.coords.longitude,pos.coords.latitude]),"Vị trí hiện tại");
                    },()=>{if(version===token)hint("Không đọc được vị trí. Kiểm tra quyền định vị.",true);},{timeout:15000,enableHighAccuracy:true});
                }));
            if(i>0&&i<stops.length-1)row.append(icon("x","Xóa điểm dừng",()=>{stops.splice(i,1);changed();}));
            group.append(row,list);host.append(group);
        });
    }
    document.addEventListener("pointerdown",e=>document.querySelectorAll(".stop-wrap").forEach(g=>{if(!g.contains(e.target))g.querySelector(".suggest").replaceChildren();}));
    function steps(path){
        const details=node("details","");details.append(node("summary","Hướng dẫn từng chặng"));
        const list=document.createElement("ol");
        let item;
        path.segments.forEach(({road,len},i)=>{
            const change=path.via.includes(i);
            if(change)list.append(node("li","Đến điểm dừng "+(path.via.indexOf(i)+1)));
            const [a,b,c]=[path.coords[i-1],path.coords[i],path.coords[i+1]];
            let angle=0;
            if(a)angle=Math.atan2((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]),(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1]));
            if(!item||change||road.name!==item.name||Math.abs(angle)>.94){
                const action=i===0?"Khởi hành":Math.abs(angle)>2.7?"Quay đầu":angle>.55?"Rẽ trái":angle<-.55?"Rẽ phải":"Đi tiếp";
                item={name:road.name,action,len:0,row:node("li","")};list.append(item.row);
            }
            item.len+=len;item.row.textContent=item.action+" · "+item.name+" · "+meters(item.len);
        });
        list.append(node("li","Đến điểm B"));details.append(list);return details;
    }
    function edgeCoords(e){return [graph.eFrom[e],graph.eTo[e]].map(u=>[graph.nx[u],graph.ny[u]]);}
    function render(i,fit=true){
        chosen=i;source.clear();pins();const path=paths[i];
        const result=el("route-result");result.replaceChildren();result.hidden=false;
        paths.forEach((p,j)=>{
            const f=j===i?line(p.coords,"route"):line(p.coords,"alternative","#91b7ec",6);
            f.set("choice",j);
            const b=node("button","Tuyến "+(j+1)+"  ·  "+meters(p.meters)+"  ·  ≈ "+minutes(p.seconds),"journey-choice");
            b.setAttribute("aria-pressed",String(j===i));b.onclick=()=>{flat();render(j);};result.append(b);
        });
        const message=path?meters(path.meters)+" · khoảng "+minutes(path.seconds):"Không có đường thay thế.";
        hint(message,!path);
        if(path){
            const {assumed,missing}=routeEvidence(path);
            const note=[assumed>0&&meters(assumed)+" giả định hai chiều",missing>0&&meters(missing)+" thiếu giới hạn tốc độ"].filter(Boolean).join(" · ");
            result.append(node("p","Ước tính trên mạng · "+el("speed").value+" km/h trước điều chỉnh. Chưa tính đoạn nối "+stops.map((s,i)=>(i===0||i===stops.length-1?label(i):"dừng "+i)+" · "+meters(s.snap.meters)).join(", ")+". "+(note?note+". ":"")+"Chưa xác minh đầy đủ cấm rẽ.","info-small"),steps(path));
        }
        if(block){
            line(edgeCoords(block.e),"closed","#d31242",9,4);
            line(block.result.coords,"original","rgba(86,104,127,0.65)",4,-1);
            block.alternative=path?.meters??null;
            el("delta").textContent="Đoạn đỏ đóng giả định. Gốc "+meters(block.result.meters)+(path?" · Mới "+meters(path.meters)+" · Chênh "+meters(path.meters-block.result.meters):" · Mất kết nối");
        }
        el("scenario").hidden=false;el("block").textContent=block?"Khôi phục tuyến ban đầu":"Chọn đoạn cần tránh trên tuyến";
        setResult(path?.meters??block?.result.meters??null,block);
        if(fit)fitRoute();
        if(!mobile.matches)result.scrollIntoView({block:"nearest",behavior:"smooth"});
    }
    async function plan(){
        flat();stopAnalysis();stopMeasure();stopRoutePick();closePopup();
        if(stops.some(s=>!s)){hint("Chọn đủ các điểm đi, đến và điểm dừng.",true);return;}
        clearOutput();pins();const version=token;
        hint("Đang tìm các tuyến khả thi…");
        try{
            const g=await loadRoadGraph();if(version!==token)return;graph=g;
            const snaps=stops.map((s,i)=>routeSnap(g,s.p,label(i)));
            stops.forEach((s,i)=>{s.snap=snaps[i];});
            paths=R.journeys(g,snaps,el("priority").value==="time");
            if(!paths.length)throw Error("Hai điểm trùng nhau hoặc không nối được theo chiều đường cho phép.");
            closePanel();render(0);
        }catch(e){if(version===token)hint(e.message,true);}
    }
    function coverage(){
        if(!service)return;
        for(const f of source.getFeatures())if(["service","low"].includes(f.get("kind")))source.removeFeature(f);
        const {best,snaps}=service,range=el("service-radius"),v=range.value,timed=v.startsWith("t"),limit=timed?Number(v.slice(1))*60:Number(v);
        const title=range.selectedOptions[0].textContent;
        const lines=R.coverage(graph,[best.snap],limit,timed).served;
        const f=line(lines,"service","rgba(3,161,126,.7)",8,0,true);f.setProperties({facility:best.name,rangeLabel:title,radius:limit});
        const low=el("reach-low").checked;
        if(low){
            const inaccessible=R.coverage(graph,snaps,limit,timed,true).low;
            if(inaccessible.length)line(inaccessible,"low","rgba(202,56,90,.68)",3,-1,true);
        }
        el("facility-result").textContent=best.name+" · "+meters(best.meters)+" theo mạng · "+meters(service.air)+" đường thẳng. Xanh ngọc là đoạn đi được từ cơ sở trong "+title+(timed?" (ước tính).":".")+
            (low?" Đỏ là đoạn không đến được bất kỳ cơ sở cùng loại nào theo ngưỡng này, kể cả mạng rời.":"");
        fitRoute();
    }
    async function nearest(p){
        clearOutput();const version=token;
        hint("Đang tìm cơ sở gần nhất…");
        try{
            const layer=CONFIG.dataLayers.find(c=>c.key===el("facility-type").value).name;
            const [g,rows]=await Promise.all([loadRoadGraph(),GeoData.facilityList(layer)]);
            if(version!==token)return;graph=g;
            const origin=routeSnap(g,p),best=await nearestFacility(g,origin,layer);
            if(version!==token)return;
            const snaps=rows.flatMap(GeoData.locations).map(q=>R.snapPoint(g,...q.slice(0,2),cfg.maxClickMeters)).filter(s=>s&&!s.ambiguous);
            stops=[{p,snap:origin,name:coordLabel(p)},{p:best.coordinate,snap:best.snap,name:best.name}];fields();pins();
            const air=ol.sphere.getDistance(ol.proj.toLonLat(p),ol.proj.toLonLat(best.coordinate));
            service={best,snaps,air};
            line(best.path.coords,"route");setResult(best.meters,null);coverage();
            const rank=el("ranking");rank.textContent="Theo mạng, chưa tính đoạn nối từ điểm đi "+meters(origin.meters)+"."+(best.ambiguousCount?" Bỏ qua "+best.ambiguousCount+" vị trí chưa rõ tuyến kết nối.":"");
            best.ranking.forEach((r,i)=>rank.append(node("div",(i+1)+". "+r.name+" · "+meters(r.meters)+" · nối "+meters(r.link))));
            hint(best.name+" · "+meters(best.meters)+" theo mạng · "+meters(air)+" đường thẳng");
            if(!mobile.matches)rank.scrollIntoView({block:"nearest"});
        }catch(e){if(version===token)hint(e.message,true);}
    }
    function start(kind){
        if(picking){stopRoutePick();hint("Đã hủy chọn điểm.");return;}
        flat();stopAnalysis();stopMeasure();closePopup();closePanel();
        if(kind==="pair")clearRoute(true);
        if(kind==="avoid")el("block").textContent="Hủy chọn đoạn";
        picking={kind};setRouting(true);map.getTargetElement().style.cursor="crosshair";
        if(kind==="facility"||kind==="pair")el(kind==="facility"?"facility-pick":"btn-route").classList.add("active");
        if(kind==="facility")el("facility-pick").textContent="Hủy chọn điểm";
        hint(kind==="avoid"?"Nhấn đoạn màu xanh cần tránh.":typeof kind==="number"?"Chọn điểm "+label(kind)+" trên bản đồ.":"Chọn điểm xuất phát trên bản đồ.");
    }
    map.on("singleclick",e=>{
        if(isMeasuring())return;
        const p=e.coordinate.slice(),kind=picking?.kind;
        if(kind===undefined){
            if(paths.length<2)return;
            const idx=map.forEachFeatureAtPixel(e.pixel,f=>f.get("choice")!=null?{i:f.get("choice")}:undefined,{hitTolerance:5});
            if(idx){ignoreUntil=Date.now()+350;closePopup();render(idx.i,false);}
            return;
        }
        ignoreUntil=Date.now()+350;
        if(kind==="avoid"){
            const path=paths[chosen],at=path.segments.map((s,i)=>{
                const q=new ol.geom.LineString(path.coords.slice(i,i+2)).getClosestPoint(p);
                return {e:s.e,d:Math.hypot(q[0]-p[0],q[1]-p[1])};
            }).sort((a,b)=>a.d-b.d)[0];
            if(!at||at.d>map.getView().getResolution()*10){hint("Nhấn sát tuyến đang chọn.");return;}
            stopRoutePick();block={e:at.e,result:path,simulated:true,paths,chosen};
            paths=R.journeys(graph,stops.map(s=>s.snap),el("priority").value==="time",new Set([at.e]));
            render(0);return;
        }
        if(kind==="pair"&&!stops[0]){
            stops[0]={p,name:coordLabel(p)};fields();pins();hint("Chọn điểm đến B.");return;
        }
        stopRoutePick();
        if(kind==="facility"){nearest(p);return;}
        assign(kind==="pair"?1:kind,p);
        if(stops.every(Boolean))plan();
        else if(mobile.matches)el("panel-toggle").click();
    });
    el("block").onclick=()=>{
        if(!block)return start("avoid");
        const prev=block;paths=prev.paths;block=null;el("delta").textContent="";render(prev.chosen);
    };
    el("btn-route").onclick=()=>start("pair");el("btn-route-clear").onclick=()=>clearRoute(false);
    el("facility-pick").onclick=()=>start("facility");el("facility-type").onchange=()=>clearRoute(true);
    el("service-radius").onchange=el("reach-low").onchange=coverage;
    el("plan").onclick=plan;
    el("via").onclick=()=>{stops.splice(-1,0,null);changed();};
    el("reverse").onclick=()=>{stops.reverse();changed();if(stops.every(Boolean))plan();};
    el("transport").onchange=()=>{el("network-audit").textContent="";el("speed").value=cfg.speeds[el("transport").value];changed();};
    el("speed").onchange=el("priority").onchange=changed;
    fields();
    for(const b of section.querySelectorAll("button"))if(!b.title)b.title=b.textContent.trim();
    function prepare(){
        // Chỉ tải khi mở Chỉ đường. Lỗi tải sớm không ngăn lần tìm chủ động sau đó.
        networkData(cfg).catch(()=>{});
    }
    return {prepare,resetCache:()=>graphs.clear(),loadRoadGraph,stopRoutePick,cancelRoutePick,clearRoute,busy:()=>!!picking||Date.now()<ignoreUntil};
}

