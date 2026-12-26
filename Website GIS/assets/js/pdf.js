// Tính khung in theo trục của màn hình, kể cả bản đồ đã xoay. Giữ vùng đang
// xem và chừa lề cho ký hiệu, đoạn nối, vùng phục vụ và các nhánh thay thế.
function pdfFrame(center, size, resolution, rotation, paper, extent) {
    const [w,h]=paper, cos=Math.cos(rotation), sin=Math.sin(rotation);
    let left=-size[0]*resolution/2, right=-left, bottom=-size[1]*resolution/2, top=-bottom;
    if (extent && extent.every(Number.isFinite)) {
        const points=[];
        for (const x of [extent[0],extent[2]]) for (const y of [extent[1],extent[3]]) {
            const dx=x-center[0], dy=y-center[1];
            points.push([dx*cos+dy*sin,dy*cos-dx*sin]);
        }
        for(const [x,y] of points) {
            left=Math.min(left,x); right=Math.max(right,x);
            bottom=Math.min(bottom,y); top=Math.max(top,y);
        }
        const margin=Math.max((right-left)/w,(top-bottom)/h)*Math.min(w,h)*.08;
        for(const [x,y] of points) {
            left=Math.min(left,x-margin); right=Math.max(right,x+margin);
            bottom=Math.min(bottom,y-margin); top=Math.max(top,y+margin);
        }
    }
    const cx=(left+right)/2, cy=(bottom+top)/2;
    return {center:[center[0]+cx*cos-cy*sin, center[1]+cy*cos+cx*sin], resolution:Math.max((right-left)/w,(top-bottom)/h)};
}

// Hai mẫu in dùng chung hệ chữ, lề, thước tỷ lệ và nguồn. Kích thước tính theo mm.
// Chỉ raster hóa bản đồ. Chữ tiếng Việt, nét bảng, biểu đồ và ký hiệu là vector.
const AtlasPdf=(()=>{
    const ink="#102F46", muted="#466075", teal="#006D69", line="#CDD9DF", paper="#FFFFFF", accent="#10A393";
    async function prepare(){
        const jobs=[];
        if(!window.jspdf?.jsPDF)jobs.push(loadMapScript("./assets/js/jspdf.umd.min.js"));
        if(!window.DBPrintFonts)jobs.push(loadMapScript("./assets/vendor/print-inter.js"));
        await Promise.all(jobs);
    }
    function create(title){
        const doc=new window.jspdf.jsPDF({orientation:"landscape",unit:"mm",format:"a4",compress:true,putOnlyUsedFonts:true,precision:5});
        for(const style of ["normal","bold"]){
            const file="Atlas-"+style+".ttf";
            doc.addFileToVFS(file,window.DBPrintFonts[style]);
            doc.addFont(file,"Atlas",style);
        }
        doc.setProperties({title,author:"Lê Khắc Trung",creator:"WebGIS Điện Bàn · PBL4"});
        const now=new Date();
        const date=now.toLocaleDateString("vi-VN",{day:"2-digit",month:"2-digit",year:"numeric"});
        const time=now.toLocaleTimeString("vi-VN",{hour:"2-digit",minute:"2-digit",hour12:false});
        const clean=s=>String(s??"").normalize("NFC").replace(/\s+/g," ").replace(/[‑‐]/g,"-").trim();
        const font=(size,bold)=>doc.setFont("Atlas",bold?"bold":"normal").setFontSize(size);
        const width=(s,size,bold=false)=>font(size,bold).getTextWidth(clean(s));
        function text(s,x,y,size=9,color=ink,bold=false,align="left",max=Infinity){
            const str=clean(s);
            if(!str)return;
            const w=width(str,size,bold);
            if(w>max)size*=max/w;
            font(size,bold).setTextColor(color).text(str,x,y,{align});
        }
        function wrap(s,w,size,bold=false){
            const result=[];let row="";
            for(const word of clean(s).split(" ")){
                const next=row?row+" "+word:word;
                if(width(next,size,bold)<=w){row=next;continue;}
                if(row)result.push(row);
                row=word;
                if(width(row,size,bold)>w){
                    row="";
                    for(const ch of word){
                        if(row&&width(row+ch,size,bold)>w){result.push(row);row="";}
                        row+=ch;
                    }
                }
            }
            if(row)result.push(row);
            return result;
        }
        const rule=(x1,y1,x2,y2,c=line,t=.22)=>doc.setDrawColor(c).setLineWidth(t).line(x1,y1,x2,y2);
        const box=(x,y,w,h,c)=>doc.setFillColor(c).rect(x,y,w,h,"F");
        const border=(x,y,w,h)=>doc.setDrawColor(line).setLineWidth(.2).rect(x,y,w,h);
        const dot=(x,y,r,c)=>doc.setFillColor(c).circle(x,y,r,"F");
        function heading(s,x,y,w){
            text(s,x,y,10,ink,true);
            const start=x+width(s,10,true)+3;
            if(start<x+w)rule(start,y-1.1,x+w,y-1.1);
        }
        function header(kicker,headline,metrics=[]){
            // Dấu hiệu bản đồ gấp của bộ báo cáo.
            for(let i=0;i<3;i++){
                const tilt=i%2?1.1:-1.1;
                doc.setFillColor([ink,teal,accent][i]).lines([[2.45,tilt],[0,4.5],[-2.45,-tilt]],10+i*2.86,10.4+(i%2?-1.1:0),[1,1],"F",true);
            }
            text("WEBGIS ĐIỆN BÀN",21.2,13.35,9.4,ink,true);
            rule(54,10.3,54,13.8);
            text(kicker,58,13.35,8.25,teal,true,"left",158);
            text(time+"   /   "+date,287,13.35,8.7,muted,false,"right");
            const end=metrics.length===2?185:metrics.length?218:287;
            let size=21;
            while(size>15&&width(headline,size,true)>end-10)size-=.5;
            const rows=wrap(headline,end-10,size,true);
            if(rows.length===1)text(headline,10,26.8,size,ink,true);
            else{
                text(rows[0],10,22.1,14.5,ink,true,"left",end-10);
                text(rows.slice(1).join(" "),10,28.4,14.5,ink,true,"left",end-10);
            }
            metrics.forEach(([label,value],i)=>{
                const right=287-49*(metrics.length-i-1),w=metrics.length===1?62:45;
                text(label,right,21,7.45,teal,true,"right",w);
                text(value,right,27,12,ink,true,"right",w);
            });
            rule(10,31.2,287,31.2,ink,.4);rule(10,31.2,29,31.2,accent,.88);
        }
        function footer(source,page=1,pages=1){
            rule(10,187.2,287,187.2);
            text("NGUỒN",10,192,7.45,teal,true);
            let size=7.7,rows=wrap(source,258,size);
            while(rows.length>2&&size>6.7){size-=.2;rows=wrap(source,258,size);}
            text(rows[0],28,192,size,muted,false,"left",258);
            text(rows.slice(1).join(" "),28,195.6,size,muted,false,"left",258);
            text("Lê Khắc Trung   /   23DTTM   /   PBL4",10,201,8.1,ink,true);
            text("Trường Đại học Bách khoa – Đại học Đà Nẵng",148.5,201,8.1,muted,false,"center");
            text("Trang "+page+" / "+pages,287,201,8.1,ink,true,"right");
        }
        function compass(x,y,rotation=0){
            dot(x,y,6.25,paper);
            doc.setDrawColor(line).setLineWidth(.22).circle(x,y,6.25);
            const a=Math.sin(rotation),b=Math.cos(rotation);
            const pt=(u,v)=>[x+u*b-v*a,y+u*a+v*b];
            for(const sign of [-1,1])doc.setFillColor(sign===-1?ink:accent)
                .triangle(...pt(0,-2.45),...pt(2.75*sign,3.7),...pt(0,2.45),"F");
            const [tx,ty]=pt(0,-4.05);
            text("B",tx,ty+.79,6.4,ink,true,"center");
        }
        function scale(x,y,metersPerMM){
            if(!Number.isFinite(metersPerMM)||metersPerMM<=0)return;
            const max=36*metersPerMM,pow=10**Math.floor(Math.log10(max));
            const length=pow*([5,2,1].find(k=>k*pow<=max)||1),w=length/metersPerMM;
            const label=(length>=1000?length/1000:length).toLocaleString("vi-VN",{maximumSignificantDigits:4})+(length>=1000?" km":" m");
            box(x,y-8.3,w+6,9.5,paper);
            text("0",x+3,y-4.2,7,ink,true);
            text(label,x+3+w,y-4.2,7,ink,true,"right");
            for(let i=0;i<4;i++)box(x+3+i*w/4,y-2.8,w/4,1.55,i%2?paper:ink);
            doc.setDrawColor(ink).setLineWidth(.2).rect(x+3,y-2.8,w,1.55);
        }
        return {doc,ink,muted,teal,line,paper,accent,text,width,wrap,rule,box,border,dot,heading,header,footer,compass,scale};
    }
    return {prepare,create};
})();


function installPdf({scenario,poi,map, baseLayerList, activeDataLayers, geoServerLayer, ensureBuildings, measureLayer, locationLayer, routeLayer, searchLayer, showStatus, clearPdfError, getRouteMeters}) {
    // Bản đồ A4 ngang, chú giải lấy từ lớp đang hiển thị.
    const exportButton = document.getElementById("btn-export");
    const EXPORT_BUTTON_HTML = exportButton?.innerHTML;
    let exporting = false, selectedDpi = CONFIG.pdf.dpi;

    // Mặc định PDF KHÔNG kèm nét đo và chấm vị trí; người dùng tích chọn ở sidebar nếu muốn.
    // Tuyến đường ngắn nhất được tích sẵn trong HTML (bỏ tích nếu không muốn đưa vào PDF).
    const optMeasure = document.getElementById("pdf-measure");
    const optLocation = document.getElementById("pdf-location");
    const optRoute = document.getElementById("pdf-route");
    const hiddenForPdf = [];
    const serviceFeature=()=>optRoute.checked && routeLayer.getSource().getFeatures().find(f=>f.get("kind")==="service");
    const exportStatus=document.getElementById("pdf-status");

    function hideForPdf(layer, checkbox) {
        if ((checkbox && checkbox.checked) || !layer.getVisible()) return;
        layer.setVisible(false);
        hiddenForPdf.push(layer);
    }

    function makeCanvas(width, height) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        return canvas;
    }

    // Tải chú giải của MỘT lớp; trả về null nếu không có (không làm hỏng việc xuất)
    function loadLegendImage(layerName, styleName) {
        return new Promise(function (resolve) {
            const image = new Image();
            image.crossOrigin = "anonymous";
            const timer = setTimeout(function () { resolve(null); }, 5000);
            image.onload = function () { clearTimeout(timer); resolve(image); };
            image.onerror = function () { clearTimeout(timer); resolve(null); };
            const url=new URL(GeoData.legendUrl(layerName,styleName),document.baseURI);
            url.searchParams.set("LEGEND_OPTIONS","forceLabels:off;forceTitles:off;dpi:180");
            url.searchParams.set("TRANSPARENT","true");
            image.src=url.href;
        });
    }

    // Chú giải của các lớp đang bật: [{ title, image | null }, ...]
    function landscapeLegends() {
        const entries = [];
        if(poi.benhvien.getVisible())entries.push({title:"Cơ sở y tế",symbol:"✚",color:"#c72f50"});
        if(poi.truonghoc.getVisible())entries.push({title:"Trường học",symbol:"school",color:"#1854ad"});
        if(measurementValues().length)entries.push({title:"Nét đo",symbol:"dash",color:"#2476d2"});
        if(optLocation.checked&&locationLayer.getVisible()&&locationLayer.getSource().getFeatures().some(f=>f.getGeometry()))
            entries.push({title:"Vị trí đã chọn",symbol:"marker",color:"#1674CE"});
        if(optRoute.checked && getRouteMeters()!=null){
            if(!scenario()||scenario().alternative!=null)entries.push({title:serviceFeature()?"Đường đến cơ sở":"Tuyến đã chọn",symbol:"━━",color:"#1565dc"});
            for(const [kind,title,color] of [["service","Phạm vi từ cơ sở · "+serviceFeature()?.get("rangeLabel"),"#149272"],["original","Tuyến trước khi chặn","#66778d"],["alternative","Tuyến khác","#91b7ec"],["low","Tiếp cận thấp","#ca4966"],["detour","Tuyến thay thế","#0061d5"],["closed","Đoạn đóng giả định","#d31242"]]){
                if(routeLayer.getSource().getFeatures().some(f=>f.get("kind")===kind))entries.push({title,symbol:"━━",color})
            }
        }
        if (document.getElementById("show-buildings").checked) entries.push({title:"Nhà và công trình",symbol:"▰",color:"#E3B986"});
        if (document.getElementById("show-rivers").checked && map.getView().getZoom()>8) {
            const flow = document.getElementById("show-flow").checked;
            entries.push({title:flow ? "Mạng sông · chiều số hóa" : "Mạng sông",symbol:flow ? "━➤" : "━━",color:"#168bd0"});
        }
        return entries;
    }
    function loadLegends() {
        return Promise.all(activeDataLayers().map(function (cfg) {
            return loadLegendImage(cfg.name, cfg.style).then(function (image) {
                return { title: cfg.title, image: image };
            });
        })).then(entries => entries.concat(landscapeLegends()));
    }

    function buildPdfTitle(){
        const custom=document.getElementById("pdf-title").value.trim();
        const title=custom||((CONFIG.pdf.title==="Bản đồ tổng hợp")?"Bản đồ tổng hợp Điện Bàn":CONFIG.pdf.title);
        const facility=serviceFeature();
        if(facility)return (custom||"Tiếp cận dịch vụ")+" · "+facility.get("facility")+" · "+facility.get("rangeLabel");
        return title;
    }
    // Đổi kích thước bản đồ rồi đợi vẽ xong đúng khung hình kích thước đó
    function renderAtSize(size, resolution) {
        return new Promise(function (resolve, reject) {
            const timer = setTimeout(function () {
                map.un("rendercomplete", onComplete);
                reject(new Error("RENDER_TIMEOUT"));
            }, CONFIG.pdf.renderTimeoutMs);

            function onComplete(event) {
                const frameSize = event.frameState && event.frameState.size;
                if (!frameSize ||
                    Math.round(frameSize[0]) !== size[0] ||
                    Math.round(frameSize[1]) !== size[1]) {
                    return; // frame cũ, tiếp tục đợi
                }
                clearTimeout(timer);
                map.un("rendercomplete", onComplete);
                resolve();
            }

            map.on("rendercomplete", onComplete);
            map.setSize(size);
            map.getView().setResolution(resolution);
            map.renderSync();
        });
    }

    // Gộp các canvas của OpenLayers thành một canvas, nền trắng
    function captureMap(size) {
        const canvas = makeCanvas(size[0], size[1]);
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, size[0], size[1]);

        map.getViewport()
            .querySelectorAll(".ol-layer canvas, canvas.ol-layer")
            .forEach(function (layerCanvas) {
                if (!layerCanvas.width || !layerCanvas.height) return;

                const holder = layerCanvas.classList.contains("ol-layer")
                    ? layerCanvas
                    : layerCanvas.parentNode;
                const opacity = holder.style.opacity;
                context.globalAlpha = opacity === "" ? 1 : Number(opacity);

                const transform = layerCanvas.style.transform;
                context.setTransform(
                    transform && transform !== "none" ? new DOMMatrix(transform) : new DOMMatrix()
                );
                context.drawImage(layerCanvas, 0, 0);
            });

        context.globalAlpha = 1;
        context.setTransform(1, 0, 0, 1, 0, 0);
        return canvas;
    }

    const printBox={x:10,y:35,w:208,h:148};
    function measurementValues(){
        return optMeasure.checked?measureLayer.getSource().getFeatures().map(f=>f.get("measureLabel")).filter(Boolean):[];
    }
    function legendIcon(a,item,x,y,h){
        const {doc,rule,box,dot,text}=a;
        if(item.image){
            const ratio=Math.min(9/item.image.width,h/item.image.height);
            const w=item.image.width*ratio,ht=item.image.height*ratio;
            doc.addImage(item.image,"PNG",x-w/2,y-ht/2,w,ht);
        }else if(item.symbol==="✚"){
            dot(x,y,2.1,item.color);box(x-1.35,y-.39,2.7,.78,a.paper);box(x-.39,y-1.35,.78,2.7,a.paper);
        }else if(item.symbol==="school"){
            dot(x,y,2.1,item.color);
            doc.setFillColor(a.paper).lines([[1.55,.68],[-1.55,.68],[-1.55,-.68]],x,y-1,[1,1],"F",true);
            rule(x-.84,y+.32,x,y+.74,a.paper,.32);rule(x,y+.74,x+.84,y+.32,a.paper,.32);
            rule(x+1.26,y-.38,x+1.26,y+.59,a.paper,.24);
        }else if(item.symbol==="▰"){
            box(x-2.45,y-1.45,4.9,2.9,item.color);
            doc.setLineWidth(.23).setDrawColor("#795E40").rect(x-2.45,y-1.45,4.9,2.9);
        }else if(item.symbol==="marker"){
            dot(x,y,1.85,item.color);
        }else if(item.symbol){
            if(item.symbol==="dash")doc.setLineDashPattern([1.3,.75],0);
            rule(x-4,y,x+4,y,item.color,.85);
            doc.setLineDashPattern([],0);
            if(item.symbol==="━➤")doc.setFillColor(item.color).triangle(x+1,y-1.3,x+4.7,y,x+1,y+1.3,"F");
        }else text("SLD",x,y+.85,6.6,a.muted,true,"center");
    }
    function appendMeasurements(a,values,title,total){
        const {doc,text,box,rule,header,footer}=a;
        for(let start=0;start<values.length;start+=24){
            doc.addPage();
            header("PHỤ LỤC ĐO ĐẠC","Kết quả đo trên bản đồ",[["SỐ PHÉP ĐO",values.length]]);
            text(title,10,39,10,a.muted,true,"left",277);
            const data=values.slice(start,start+24);
            const cols=data.length>12?2:1,w=cols===2?133:277;
            for(let col=0;col<cols;col++){
                const x=10+144*col;
                box(x,45,w,10,a.ink);
                for(const [label,dx] of [["STT",4],["Đại lượng",22]])text(label,x+dx,51.5,9,a.paper,true);
                text("Kết quả",x+w-5,51.5,9,a.paper,true,"right");
                data.slice(12*col,12*col+12).forEach((value,i)=>{
                    const y=55+10*i;
                    if(i%2===0)box(x,y,w,10,"#F1F6F7");
                    text(String(start+12*col+i+1).padStart(2,"0"),x+4,y+6.5,9,a.teal,true);
                    text(value.includes("²")?"Diện tích":"Chiều dài",x+22,y+6.5,9.5);
                    text(value,x+w-5,y+6.5,10,a.ink,true,"right",w-55);
                });
                rule(x,55+Math.min(12,data.length-12*col)*10,x+w,55+Math.min(12,data.length-12*col)*10);
            }
            footer("Phép đo trên WebGIS Điện Bàn. Thứ tự theo danh sách đo của bản đồ, đơn vị theo từng kết quả.",2+start/24,total);
        }
    }
    // Vẽ ô định vị từ cảnh Sentinel có sẵn, giữ nguyên tỷ lệ và bốn góc
    // thật của khung in kể cả khi góc xoay của bản đồ khác 0.
    async function locator(a,x,top,w,h,view){
        if(h<22||typeof DIENBAN_S2==="undefined"||!DIENBAN_S2.overview||
            view.getProjection().getCode()!=="EPSG:3857")return false;
        const frame=DIENBAN_S2.overview;
        const [west,south,east,north]=frame.extent;
        // Cảnh ghép có dải trong suốt quanh mép. Chỉ cắt khung xem, không đổi tọa độ.
        const span=(east-west)*.8,originX=west+.1*(east-west);
        const [cw,ch]=map.getSize();
        const footprint=[[0,0],[cw,0],[cw,ch],[0,ch]].map(p=>map.getCoordinateFromPixel(p));
        if(footprint.some(p=>!p||!ol.extent.containsCoordinate(frame.extent,p)))return false;
        const bounds=ol.extent.boundingExtent(footprint),mpp=span/w;
        const clipH=mpp*h;
        if(ol.extent.getWidth(bounds)>span*.85||ol.extent.getHeight(bounds)>clipH*.86)return false;
        const upper=Math.min(north-.1*(north-south),Math.max(south+.1*(north-south)+clipH,view.getCenter()[1]+clipH/2));
        if(bounds[0]<originX||bounds[2]>originX+span||bounds[1]<upper-clipH||bounds[3]>upper)return false;
        // Ảnh ngoài biển và ảnh toàn cảnh có cùng biên nhưng khác nội dung.
        const img=new Image();
        img.src="data:image/webp;base64,"+frame.webp;
        try{await img.decode();}catch{return false;}
        const canvas=makeCanvas(620,Math.round(10*h)),ctx=canvas.getContext("2d");
        ctx.fillStyle="#EFF4F6";ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.imageSmoothingQuality="high";
        ctx.drawImage(img,(originX-west)*img.width/(east-west),(north-upper)*img.height/(north-south),
            span*img.width/(east-west),clipH*img.height/(north-south),0,0,canvas.width,canvas.height);
        const y=top+5;
        a.heading("Vị trí khung in",x,top+1,w);
        a.doc.addImage(canvas.toDataURL("image/jpeg",.93),"JPEG",x,y,w,h);
        const pts=footprint.map(([u,v])=>[x+(u-originX)/mpp,y+(upper-v)/mpp]);
        if(Math.max(ol.extent.getWidth(bounds),ol.extent.getHeight(bounds))/mpp<2.2){
            const cx=(pts[0][0]+pts[2][0])/2,cy=(pts[0][1]+pts[2][1])/2;
            a.dot(cx,cy,1.4,a.paper);a.dot(cx,cy,.87,"#BF344C");
        }else{
            for(const [color,lw] of [[a.ink,.92],["#FFE488",.54]])
                pts.forEach((p,i)=>a.rule(...p,...pts[(i+1)%4],color,lw));
        }
        a.border(x,y,w,h);
        return true;
    }
    async function composePage(mapCanvas,legends,resolution){
        const title=buildPdfTitle(),a=AtlasPdf.create(title);
        const {doc,ink,muted,teal,box,rule,text,heading}=a;
        const base=baseLayerList.find(l=>l.getVisible()),regional=base?.get("localImage");
        const view=map.getView(),proj=view.getProjection(),center=view.getCenter();
        const [lon,lat]=ol.proj.transform(center,proj,"EPSG:4326");
        const [w,s,e,n]=ol.proj.transformExtent(view.calculateExtent(map.getSize()),proj,"EPSG:4326");
        const b=printBox;
        const metersPerMM=ol.proj.getPointResolution(proj,resolution,center,"m")*mapCanvas.width/b.w;
        const scale="1 : "+Math.max(1,Math.round(1000*metersPerMM)).toLocaleString("vi-VN");
        const sim=optRoute.checked&&scenario(),facility=serviceFeature();
        const route=optRoute.checked?getRouteMeters():null;
        const values=measurementValues(),total=values.length<=3?1:1+Math.ceil(values.length/24);
        a.header(sim?"MÔ PHỎNG ĐÓNG ĐƯỜNG":facility?"PHẠM VI PHỤC VỤ":route!=null?"BẢN ĐỒ TUYẾN ĐƯỜNG":"BẢN ĐỒ CHUYÊN ĐỀ",
            title,[["TỶ LỆ TẠI TÂM",scale]]);
        // Nền vệ tinh lưu riêng với chất lượng cao. Các lớp chữ và thước không bị nén JPEG.
        const photo=!!base?.get("imagery");
        if(photo)doc.addImage(mapCanvas.toDataURL("image/jpeg",.965),"JPEG",b.x,b.y,b.w,b.h);
        else doc.addImage(mapCanvas,"PNG",b.x,b.y,b.w,b.h,undefined,"FAST");
        a.border(b.x,b.y,b.w,b.h);
        a.compass(b.x+b.w-10,b.y+10,view.getRotation());
        a.scale(b.x+4,b.y+b.h-5,metersPerMM);
        const x=225,side=62;
        const coord=v=>v.toLocaleString("vi-VN",{minimumFractionDigits:5,maximumFractionDigits:5})+"°";
        const m=v=>Math.round(v).toLocaleString("vi-VN")+" m";
        const data=[
            ["Hệ quy chiếu",proj.getCode()],
            ["Tâm WGS 84",coord(lon)+"  /  "+coord(lat)],
            ["Kinh độ",coord(w)+" – "+coord(e)],
            ["Vĩ độ",coord(s)+" – "+coord(n)]
        ];
        const results=[];
        if(sim){
            results.push(["Tuyến gốc",m(sim.result.meters)],["Thay thế",sim.alternative==null?"Mất kết nối":m(sim.alternative)]);
            if(sim.alternative!=null)results.push(["Chênh lệch",m(sim.alternative-sim.result.meters)]);
        }else if(route!=null)results.push([facility?"Đến cơ sở":"Tuyến đã chọn",m(route)]);
        if(values.length<=3)values.forEach((v,i)=>results.push(["Phép đo "+(i+1),v]));
        else results.push(["Số phép đo",values.length+"  /  xem phụ lục"]);
        const maxRows=data.length+results.length;
        const step=Math.min(8.4,Math.max(5.45,(126-5.35*legends.length)/maxRows));
        const metaY=181-step*data.length;
        const resultY=results.length?metaY-10-step*results.length:metaY;
        heading("Chú giải",x,39,side);
        const lh=Math.min(10.2,(resultY-48)/Math.max(1,legends.length));
        if(!legends.length)text("Chỉ hiển thị bản đồ nền",x,49,9,muted);
        legends.forEach((item,i)=>{
            const y=43+lh*(i+.5);
            legendIcon(a,item,x+4.6,y,Math.min(lh-.7,6.3));
            text(item.title,x+12,y+1.05,lh<5.9?8.15:9,ink,false,"left",50);
            if(i<legends.length-1)rule(x+12,y+lh/2,287,y+lh/2,"#E5EBEE",.16);
        });
        function section(label,start,list){
            heading(label,x,start,side);
            list.forEach(([key,value],i)=>{
                const y=start+(i+1)*step;
                text(key,x,y,8.1,muted,false,"left",21.4);
                text(value,287,y,8.35,ink,true,"right",39.7);
            });
        }
        if(results.length)section("Kết quả",resultY,results);
        section("Thông tin bản đồ",metaY,data);
        // Hiện tên nền khi đủ chỗ, luôn in đầy đủ nguồn ở chân trang.
        const baseName=photo?(regional?.getVisible()?"Sentinel-2C / Esri":base.get("imagery")==="wayback"?"Esri Wayback":"Esri World Imagery"):base?.get("title")||"Không có";
        const firstFree=44+Math.max(1,legends.length)*lh;
        const free=resultY-firstFree;
        const inset=photo&&await locator(a,x,firstFree+4,side,Math.min(39,free-28),view);
        if(free>=23){
            const sy=resultY-(inset?16:22),ht=inset?10:16;
            box(x,sy,side,ht,"#EDF6F5");box(x,sy,.85,ht,teal);
            text("Nền",x+3.6,sy+ht/2+1.1,8.4,teal,true);
            text(baseName,x+side-3,sy+ht/2+1.1,8.8,ink,true,"right",45);
        }
        const credits=[];
        if(activeDataLayers().length||poi.benhvien.getVisible()||poi.truonghoc.getVisible()||route!=null||document.getElementById("show-buildings").checked)
            credits.push("GeoServer · webgis"+(document.getElementById("show-buildings").checked?" · "+CONFIG.buildings.layer:""));
        if(base?.get("attribution"))credits.push(base.get("attribution"));
        if(regional?.getVisible()||inset)credits.push("Sentinel-2C 07/12/2026 · Contains modified Copernicus Sentinel data 2026");
        if(document.getElementById("show-rivers").checked)credits.push("Sông © OpenStreetMap contributors · ODbL 1.0");
        if(legends.some(l=>!l.image&&!l.symbol))credits.push("SLD chỉ lớp chưa tải được ký hiệu từ GeoServer");
        a.footer(credits.join("   /   ")||baseName,1,total);
        if(total>1)appendMeasurements(a,values,title,total);
        return doc;
    }


    function setBusy(busy) {
        exporting = busy;
        document.querySelector(".main").inert = busy;
        if (exportButton) {
            exportButton.disabled = busy;
            exportButton.innerHTML = busy
                ? '<span class="spinner"></span>Đang xuất PDF...'
                : EXPORT_BUTTON_HTML;
        }
        document.body.style.cursor = busy ? "wait" : "";
    }

    async function exportPdf() {
        if (exporting) return;
        clearPdfError();
        exportStatus.textContent="Đang chuẩn bị bản đồ…";
        selectedDpi = Number(document.getElementById("pdf-dpi").value);
        setBusy(true);

        const view = map.getView();
        view.cancelAnimations();
        const mapElement = map.getTargetElement();
        const oldSize = map.getSize();
        const oldResolution = view.getResolution();
        const oldCenter = view.getCenter();
        const exportSources = [];
        const printImage = baseLayerList.find(l=>l.getVisible())?.get("localImage");
        let failedLayer = "";


        try {
            await AtlasPdf.prepare();
            const mm=selectedDpi/25.4;
            const mapSize=[Math.round(printBox.w*mm),Math.round(printBox.h*mm)];
            const bounds=ol.extent.createEmpty();
            if (optRoute.checked && getRouteMeters()!=null) ol.extent.extend(bounds,routeLayer.getSource().getExtent());
            if (optMeasure.checked) ol.extent.extend(bounds,measureLayer.getSource().getExtent());
            const frame=pdfFrame(oldCenter,oldSize,oldResolution,view.getRotation(),mapSize,bounds);

            if (document.getElementById("show-buildings").checked) await ensureBuildings();
            const legendTask = loadLegends();

            // Ẩn tạm lớp đo, lớp vị trí và lớp tuyến đường nếu không được tích chọn (khôi phục trong finally)
            hideForPdf(measureLayer, optMeasure);
            hideForPdf(locationLayer, optLocation);
            hideForPdf(routeLayer, optRoute);
            hideForPdf(searchLayer, null);

            exportStatus.textContent="Đang dựng bản in "+selectedDpi+" dpi…";
            mapElement.style.visibility = "hidden";
            document.querySelector(".mapstage").classList.add("printing");
            printImage?.set("printZoom",view.getZoom());
            // Dùng nguồn riêng để ô ảnh lỗi còn trong cache màn hình cũng được kiểm tra lại.
            for (const layer of [...baseLayerList, geoServerLayer].filter(layer => layer.getVisible())) {
                const original = layer.getSource();
                const options = {urls:original.getUrls(), crossOrigin:"anonymous"};
                const source = layer === geoServerLayer
                    ? new ol.source.TileWMS({...options, params:{...original.getParams()}, serverType:"geoserver"})
                    : new ol.source.XYZ({...options, tileGrid:original.getTileGrid()});
                const onError = () => { failedLayer = layer.get("title") || "GeoServer"; };
                source.on("tileloaderror", onError);
                exportSources.push({layer, original, source, onError});
                layer.setSource(source);
            }
            view.setCenter(frame.center);
            await renderAtSize(mapSize, frame.resolution);
            const legends=await legendTask;
            if (failedLayer) throw new Error("Tải thiếu ô ảnh của " + failedLayer + ". Hãy kiểm tra kết nối và xuất lại.");

            const mapCanvas = captureMap(mapSize);
            const pdf=await composePage(mapCanvas,legends,view.getResolution());
            pdf.save(CONFIG.pdf.fileName);
            clearPdfError();
            exportStatus.textContent="Đã tạo bản đồ A4 ngang · "+selectedDpi+" dpi.";
        } catch (error) {
            exportStatus.textContent="Xuất PDF chưa thành công.";
            console.error(error);
            if (error && error.name === "SecurityError") {
                showStatus(
                    "Không xuất được PDF vì một lớp bản đồ không cho phép CORS.\n" +
                    "Hãy bật CORS trên GeoServer (hoặc chạy website cùng origin với GeoServer)."
                );
            } else if (error && error.message === "RENDER_TIMEOUT") {
                showStatus("Bản đồ tải quá lâu nên đã hủy xuất PDF. Hãy kiểm tra kết nối rồi thử lại.");
            } else {
                showStatus("Không xuất được PDF: " + (error && error.message ? error.message : error));
            }
        } finally {
            for (const {layer, original, source, onError} of exportSources) {
                source.un("tileloaderror", onError);
                layer.setSource(original);
                source.dispose();
            }
            hiddenForPdf.splice(0).forEach(function (layer) { layer.setVisible(true); });
            mapElement.style.visibility = "";
            document.querySelector(".mapstage").classList.remove("printing");
            printImage?.unset("printZoom");
            map.setSize(oldSize);
            view.setResolution(oldResolution);
            view.setCenter(oldCenter);
            map.updateSize();
            setBusy(false);
        }
    }

    if (exportButton) {
        exportButton.addEventListener("click", exportPdf);
    }
}
