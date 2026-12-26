const AnalysisReport=(()=>{
    const entries=Object.entries(Metrics);
    function download(data,name,mime){
        const a=document.createElement("a");
        a.href=URL.createObjectURL(new Blob([data],{type:mime}));a.download=name;
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }
    function csv(r){
        const info=[r.method,r.measurement,r.identity,r.accuracy];
        const rows=[["Phạm vi","Chỉ số","Giá trị","Đơn vị","Nguồn","Số đối tượng","Hình học bỏ qua","Trùng mã hoặc bản ghi","Thiếu mã",
            "Tiêu chí","Cách tính chiều dài","Quy tắc đếm","Độ chính xác"],...entries.map(([k,[name]])=>
            [r.title,name,r.values[k],["roads","rivers"].includes(k)?"m":"đối tượng",
                (k==="rivers"?"":"GeoServer · ")+r.layerSources[k],r.counts[k],r.skipped[k],r.duplicates[k],r.missingIds[k],...info])];
        if(r.shape)rows.push([r.title,"Diện tích",r.area,"m²","Hình học vùng","","","","",...info],
            [r.title,"Chu vi",r.perimeter,"m","Hình học vùng","","","","",...info],
            [r.title,"Diện tích đối chiếu WGS 84",r.areaWgs84,"m²","Cùng hình học vùng, ellipsoid WGS 84","","","","",...info]);
        return "\ufeff"+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\r\n");
    }
    // Bản đồ chuyên đề dùng cùng hình học và đối tượng mà bảng số liệu đã chọn.
    function mapFrames(r){
        if(r.shape)return {main:r.shape.getExtent().slice()};
        const all=ol.extent.createEmpty(),detail=ol.extent.createEmpty();
        for(const [layer,features] of Object.entries(r.selected))for(const feature of features){
            const bounds=feature.getGeometry().getExtent();
            ol.extent.extend(all,bounds);
            if(layer!=="rivers")ol.extent.extend(detail,bounds);
        }
        // Không cắt dữ liệu khi tính thống kê. Nếu mạng sông trải quá rộng,
        // giữ một ô toàn cảnh riêng bên cạnh khung chi tiết nhà, đường và dịch vụ.
        const length=b=>Math.max(ol.extent.getWidth(b),ol.extent.getHeight(b));
        if(length(detail)>0&&length(all)>3*length(detail))return {main:detail,overview:all};
        return {main:all};
    }
    function thematic(r,w,h,extent,small=false){
        const canvas=document.createElement("canvas"),ppm=10;
        canvas.width=Math.round(w*ppm);canvas.height=Math.round(h*ppm);
        const c=canvas.getContext("2d");
        c.scale(ppm,ppm);
        c.fillStyle=r.shape||small?"#F0F5F6":"#F7FAFB";c.fillRect(0,0,w,h);
        if(ol.extent.isEmpty(extent))return {canvas};
        const center=ol.extent.getCenter(extent);
        const pad=small?3:12;
        const scale=Math.min((w-pad)/Math.max(1,ol.extent.getWidth(extent)),(h-pad)/Math.max(1,ol.extent.getHeight(extent)));
        const xy=([u,v])=>[w/2+(u-center[0])*scale,h/2-(v-center[1])*scale];
        function path(pts){if(!pts.length)return;c.moveTo(...xy(pts[0]));for(let i=1;i<pts.length;i++)c.lineTo(...xy(pts[i]));}
        function polygon(g){for(const p of Spatial.polygons(g))for(const ring of p){path(ring);c.closePath();}}
        if(r.shape){c.beginPath();polygon(r.shape);c.fillStyle="#FFF";c.fill("evenodd");}
        c.lineCap="round";c.lineJoin="round";
        for(const k of small?["rivers"]:["homes","rivers","roads","nodes","schools","health"]){
            const color=Metrics[k][2];
            c.fillStyle=c.strokeStyle=color;c.lineWidth=small ? .19 : k==="rivers" ? .48 : .25;
            for(const f of r.selected[k]){
                const g=f.getGeometry();c.beginPath();
                if(g.getType().endsWith("Polygon")){
                    polygon(g);c.globalAlpha=.84;c.fill("evenodd");c.globalAlpha=1;
                }else if(g.getType().endsWith("LineString")){
                    const reference=Spatial.referenceOnly(f);
                    if(reference)c.setLineDash([1.4,.85]);
                    Spatial.lines(g).forEach(path);c.stroke();
                    if(reference)c.setLineDash([]);
                }else{
                    const points=g.getType()==="Point"?[g.getCoordinates()]:g.getCoordinates();
                    for(const p of points){
                        const [x,y]=xy(p);
                        c.beginPath();c.arc(x,y,k==="nodes" ? .30:1.45,0,2*Math.PI);c.fill();
                        if(k!=="nodes"){
                            c.strokeStyle="#fff";c.lineWidth=.32;c.stroke();
                            if(k==="health"){
                                c.fillStyle="#fff";c.fillRect(x-.84,y-.21,1.68,.42);c.fillRect(x-.21,y-.84,.42,1.68);c.fillStyle=color;
                            }
                        }
                    }
                }
            }
        }
        if(r.shape){c.beginPath();polygon(r.shape);c.strokeStyle="#006D69";c.lineWidth=.38;c.stroke();}
        return {canvas,xy,frame:[center[0]-w/(2*scale),center[1]-h/(2*scale),center[0]+w/(2*scale),center[1]+h/(2*scale)],
            metersPerMM:1/(Math.cosh(center[1]/6378137)*scale)};
    }
    async function pdf(r){
        await AtlasPdf.prepare();
        const a=AtlasPdf.create("Thống kê không gian · "+r.title);
        const {doc,header,footer,heading,text,box,rule,dot,teal,ink,muted}=a;
        header("PHÂN TÍCH KHÔNG GIAN","Thống kê "+r.title.toLocaleLowerCase("vi-VN"),
            r.area!=null?[["DIỆN TÍCH",pretty(r.area," m²")],["CHU VI",pretty(r.perimeter," m")]]:[["PHẠM VI","Toàn bộ từng lớp"]]);
        const notes=[
            ["Tiêu chí lựa chọn",r.method+" "+r.identity],
            ["Cách tính chiều dài",r.measurement+" Số trong ngoặc là số đối tượng."+(r.mode==="centroid"?" Nét đứt chỉ để tham chiếu (0 m).":"")],
            ["Độ chính xác",r.accuracy+(r.shape?" Chu vi gồm cả mép lỗ.":"")+(r.issues?" "+r.issues:"")]
        ];
        let size=8.65,lines,rows;
        do{
            lines=notes.map(([,s])=>a.wrap(s,87.4,size));
            rows=Math.max(...lines.map(v=>v.length));
            if(rows<=7||size<=7.4)break;
            size-=.2;
        }while(true);
        const noteY=Math.min(161,182.3-(rows-1)*3.92-5.8);
        const top=35,h=noteY-6-top,w=167,side=186;
        const frames=mapFrames(r),image=thematic(r,w,h,frames.main);
        doc.addImage(image.canvas,"PNG",10,top,w,h,undefined,"FAST");
        a.border(10,top,w,h);
        if(image.metersPerMM){
            a.compass(10+w-9,top+9);
            a.scale(13,top+h-4.5,image.metersPerMM);
        }else text("Không có đối tượng",10+w/2,top+h/2,11,muted,true,"center");
        heading("Kết quả theo lớp",side,top+4,101);
        const inset=!!frames.overview;
        const dy=(h-(inset?60:51))/6;
        entries.forEach(([k,[,,color]],i)=>{
            const y=top+9.3+(i+.5)*dy;
            if(k==="homes")box(side,y-1.45,3,3,color);
            else if(k==="roads"||k==="rivers")rule(side-.5,y,side+4,y,color,.83);
            else{
                dot(side+1.55,y,k==="nodes" ? .93:1.65,color);
                if(k==="health"){
                    box(side+.57,y-.22,1.96,.44,a.paper);
                    box(side+1.33,y-.98,.44,1.96,a.paper);
                }
            }
            text(metricLabel(r,k),side+7.5,y+1.18,9.35,ink,false,"left",53);
            text(metricText(k,r.values[k]),287,y+1.25,11.2,ink,true,"right",39);
            if(i!==entries.length-1)rule(side+7.5,y+dy/2,287,y+dy/2,"#DCE6E9",.17);
        });
        rule(side,top+h-(inset?49:40),287,top+h-(inset?49:40));
        if(inset){
            const y=top+h-39,overview=thematic(r,44,38,frames.overview,true);
            text("Toàn cảnh mạng sông",side,y-4,8.85,ink,true);
            doc.addImage(overview.canvas,"PNG",side,y,44,38,undefined,"FAST");
            a.border(side,y,44,38);
            const [u,v]=overview.xy([image.frame[0],image.frame[3]]);
            const [u2,v2]=overview.xy([image.frame[2],image.frame[1]]);
            doc.setDrawColor(teal).setLineWidth(.5).rect(side+u,y+v,u2-u,v2-v);
            box(13,top+3,38,7,a.paper);
            doc.setDrawColor(teal).setLineWidth(.42).rect(15,top+5,4.4,3);
            text("Khung chi tiết",21.6,top+7.5,8.45,teal,true);
        }
        for(const [i,[l,rk]] of [["schools","health"],["roads","rivers"]].entries()){
            const v=r.values[l],u=r.values[rk],sum=v+u,y=top+h+(inset?-43+24*i:-33+19*i);
            const x=inset?236:side,bar=287-x;
            text(i?"Tỷ trọng chiều dài":"Cơ sở theo loại",x,y,8.9,ink,true);
            box(x,y+3,bar,2.5,"#E8EEF1");
            if(sum){
                const len=bar*v/sum;
                if(v)box(x,y+3,len,2.5,Metrics[l][2]);
                if(u)box(x+len,y+3,bar-len,2.5,Metrics[rk][2]);
                for(const [j,k] of [l,rk].entries()){
                    const pct=pretty(100*r.values[k]/sum,"%");
                    if(inset){
                        dot(x+.8,y+9.7+j*5,.7,Metrics[k][2]);
                        text(Metrics[k][0],x+3.3,y+10.6+j*5,8.15,muted);
                        text(pct,287,y+10.6+j*5,8.15,ink,true,"right");
                    }else text(Metrics[k][0]+"  "+pct,j?287:x,y+10.6,8.15,muted,false,j?"right":"left",49);
                }
            }else text(r.counts[l]||r.counts[rk]?"Chiều dài trong vùng bằng 0 m":"Không có đối tượng",x,y+10.6,8.15,muted,false,"left",bar);
        }
        notes.forEach(([label],i)=>{
            const x=10+94.7*i;
            text(label,x,noteY,9,teal,true);
            lines[i].forEach((s,j)=>text(s,x,noteY+5.8+3.92*j,size,muted));
        });
        footer(r.sources);
        doc.save("Dien-Ban-thong-ke.pdf");
    }


    function install(stats,get){
        const el=id=>document.getElementById(id),key="pbl4-comparison-v1";
        let saved={};
        try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
        function compare(){
            const target=el("comp-table");target.replaceChildren();
            const table=document.createElement("table");
            const row=(...values)=>{const tr=table.insertRow();values.forEach(v=>tr.insertCell().textContent=v);};
            row("Chỉ số","A","B");
            for(const [k,[name]] of entries)row(name,...["a","b"].map(id=>saved[id]?metricText(k,saved[id].values[k]):"—"));
            row("Diện tích (ha)",...["a","b"].map(id=>saved[id]?.area?pretty(saved[id].area/10000):"—"));
            target.append(table);
            for(const id of ["a","b"])if(saved[id]){
                const p=document.createElement("p");p.textContent=id.toUpperCase()+" · "+saved[id].title+" · "+
                    (saved[id].criterion||"Bản lưu cũ, chưa ghi tiêu chí")+" · "+saved[id].time;
                target.append(p);
            }
            if(saved.a&&saved.b&&(!saved.a.criterion||saved.a.criterion!==saved.b.criterion)){
                const note=document.createElement("p");note.textContent="Hai bản lưu chưa cùng tiêu chí. Kiểm tra trước khi so sánh.";
                target.append(note);
            }
        }
        function persist(){compare();try{localStorage.setItem(key,JSON.stringify(saved));}catch{el("save-status").textContent="Trình duyệt chỉ cho lưu trong phiên này.";}}
        for(const id of ["a","b"])el("save-"+id).onclick=()=>{
            const r=get();if(!r)return;
            saved[id]={values:r.values,title:r.title,time:new Date().toLocaleString("vi-VN"),area:r.area,criterion:r.criterion};
            persist();
        };
        el("clear-saves").onclick=()=>{saved={};persist();};compare();
        for(const b of stats.querySelectorAll("[data-export]"))b.onclick=async()=>{
            const r=get();if(!r)return;
            const type=b.dataset.export, status=el("save-status");
            b.disabled=true;status.textContent="Đang tạo "+type+"…";
            try{
                await new Promise(resolve=>setTimeout(resolve,40));
                if(type==="CSV")download(csv(r),"Dien-Ban.csv","text/csv;charset=utf-8");
                if(type==="GeoJSON")download(JSON.stringify(Spatial.geojson(r)),"Dien-Ban.geojson","application/geo+json");
                if(type==="PDF")await pdf(r);
                if(get()===r)status.textContent="Đã tạo tệp "+type+".";
            }catch(e){if(get()===r)status.textContent="Không thể xuất tệp. "+e.message;}finally{b.disabled=false;}
        };
    }
    return {install};
})();
