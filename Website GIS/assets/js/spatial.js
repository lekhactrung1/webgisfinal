// Quan hệ hình học và trọng tâm trên EPSG:3857. Số đo trên mặt cầu, GeoJSON theo WGS84.
const Spatial=(()=>{
    const format=new ol.format.GeoJSON();
    const crs={featureProjection:"EPSG:3857",dataProjection:"EPSG:4326",decimals:8,rightHanded:true};
    const modes=Object.freeze({intersects:"Giao vùng",within:"Nằm trọn trong vùng",centroid:"Tâm nằm trong vùng"});
    const project=g=>format.writeGeometryObject(g,crs);
    const isLine=k=>k==="roads"||k==="rivers";
    const isPolygon=g=>g.getType()==="Polygon"||g.getType()==="MultiPolygon";
    const polygons=g=>g.getType()==="Polygon"?[g.getCoordinates()]:g.getCoordinates();
    const lines=g=>g.getType()==="LineString"?[g.getCoordinates()]:g.getType()==="MultiLineString"?g.getCoordinates():[];
    const points=g=>g.getType()==="Point"?[g.getCoordinates()]:g.getCoordinates();
    const coord=(a,b,t)=>t===0?a.slice(0,2):t===1?b.slice(0,2):[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    const box=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
    const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
    const radius=6371008.8,eps=1e-7; // Dung sai tính toán trên mặt phẳng chiếu (m).
    const dist=(a,b)=>ol.sphere.getDistance(ol.proj.toLonLat(a),ol.proj.toLonLat(b),radius);
    const references=new WeakSet(),referenceOnly=f=>references.has(f);
    function length(parts){
        let meters=0;
        for(const line of parts)for(let i=1;i<line.length;i++)meters+=dist(line[i-1],line[i]);
        return meters;
    }
    // Đối chiếu cùng biên EPSG:3857 bằng tích phân diện tích trên ellipsoid WGS 84.
    // Tung độ trụ đồng diện tích (vĩ tuyến chuẩn 0°). Trừ mốc cục bộ trước khi cộng.
    function ellipsoidArea(g){
        const a=6378137,f=1/298.257223563,e2=f*(2-f),e=Math.sqrt(e2);
        function ordinate(y){
            const s=Math.tanh(y/a);
            return a*(1-e2)*.5*(s/(1-e2*s*s)+Math.atanh(e*s)/e);
        }
        let total=0;
        for(const polygon of polygons(g))for(const [j,ring] of polygon.entries()){
            let sum=0;
            const ref=ordinate(ring[0][1]);
            for(let i=1;i<ring.length;i++){
                const [x0,y0]=ring[i-1],[x1,y1]=ring[i];
                if(x1===x0)continue;
                // Hai điểm Gauss trên mỗi đoạn con dài tối đa 10 km theo trục y.
                const steps=Math.min(4096,Math.max(1,Math.ceil(Math.abs(y1-y0)/10000)));
                const dy=(y1-y0)/steps,r=dy/Math.sqrt(12);
                for(let k=0;k<steps;k++){
                    const mid=y0+(k+.5)*dy;
                    sum+=(x1-x0)/steps*((ordinate(mid-r)-ref)+(ordinate(mid+r)-ref))/2;
                }
            }
            total+=(j?-1:1)*Math.abs(sum);
        }
        return total;
    }
    const distances=new WeakMap();
    function lineMeters(g){
        const old=distances.get(g),revision=g.getRevision();
        if(old&&old.revision===revision)return old.meters;
        const meters=length(lines(g));
        distances.set(g,{revision,meters});
        return meters;
    }
    function measure(g){
        return g?{area:ol.sphere.getArea(g,{projection:crs.featureProjection,radius}),perimeter:length(polygons(g).flat())}
            :{area:null,perimeter:null};
    }

    // Giao hai đoạn đóng. Với hai đoạn thẳng hàng, cắt ở cả hai đầu phần trùng.
    function crossing(a,b,c,d,cut){
        const dx=b[0]-a[0],dy=b[1]-a[1],u=d[0]-c[0],v=d[1]-c[1],x=c[0]-a[0],y=c[1]-a[1];
        const den=dx*v-dy*u,sq=dx*dx+dy*dy;
        if(!sq)return false;
        if(Math.abs(den)<=Number.EPSILON*8*(Math.abs(dx*v)+Math.abs(dy*u))){
            if(Math.abs(x*dy-y*dx)>eps*Math.sqrt(sq))return false;
            const t=(x*dx+y*dy)/sq,z=((x+u)*dx+(y+v)*dy)/sq;
            const l=Math.max(0,Math.min(t,z)),r=Math.min(1,Math.max(t,z));
            if(l>r)return false;
            if(cut){cut(l);cut(r);}
        }else{
            const t=(x*v-y*u)/den,s=(x*dy-y*dx)/den;
            if(t<0||t>1||s<0||s>1)return false;
            if(cut)cut(t);
        }
        return true;
    }
    const overlaps=(a,b,c,d)=>Math.max(a[0],b[0])>=Math.min(c[0],d[0])&&Math.min(a[0],b[0])<=Math.max(c[0],d[0])&&
        Math.max(a[1],b[1])>=Math.min(c[1],d[1])&&Math.min(a[1],b[1])<=Math.max(c[1],d[1]);
    function ringCrosses(r,s){
        for(let i=1;i<r.length;i++)for(let j=r===s?i+2:1;j<s.length;j++){
            if(r===s&&i===1&&j===r.length-1)continue;
            if(overlaps(r[i-1],r[i],s[j-1],s[j])&&crossing(r[i-1],r[i],s[j-1],s[j]))return true;
        }
        return false;
    }
    const planar=g=>({type:g.getType(),coordinates:g.getCoordinates()});
    const pair=(a,b)=>turf.featureCollection([turf.feature(a),turf.feature(b)]);
    const finite=g=>g?.getFlatCoordinates?.()?.length>0&&g.getFlatCoordinates().every(Number.isFinite)&&
        !ol.extent.isEmpty(g.getExtent());
    function validShape(g){
        if(!finite(g)||!isPolygon(g))return false;
        const parts=polygons(g);
        for(let p=0;p<parts.length;p++){
            const poly=parts[p];
            if(!poly.length)return false;
            for(let i=0;i<poly.length;i++){
                const r=poly[i];
                if(r.length<4||!same(r[0],r.at(-1))||ringCrosses(r,r))return false;
                let twiceArea=0;
                for(let j=1;j<r.length;j++){
                    const a=r[j-1],b=r[j],c=r[j+1]||r[1];
                    if(same(a,b))return false;
                    const dx=b[0]-a[0],dy=b[1]-a[1],u=c[0]-b[0],v=c[1]-b[1];
                    if(dx*v===dy*u&&dx*u+dy*v<0)return false;
                    twiceArea+=(a[0]-r[0][0])*dy-(a[1]-r[0][1])*dx;
                }
                if(!twiceArea)return false;
                // Lỗ phải nằm trong vỏ ngoài, không cắt hay chứa lỗ khác.
                for(let j=0;j<i;j++){
                    const s=poly[j];
                    if(ringCrosses(r,s)||new ol.geom.Polygon([s]).intersectsCoordinate(r[0])!==(j===0)||
                        j>0&&new ol.geom.Polygon([r]).intersectsCoordinate(s[0]))return false;
                }
            }
        }
        // Các phần chạm tại một điểm được phép. Nếu phép hợp gộp các phần lại,
        // chúng chồng diện tích hoặc trùng cạnh và sẽ làm tính trùng diện tích/chu vi.
        if(parts.length>1){
            const union=turf.union(turf.featureCollection(parts.map(poly=>turf.polygon(poly))))?.geometry;
            return union?.type==="MultiPolygon"&&union.coordinates.length===parts.length;
        }
        return parts.length>0;
    }
    function validFeature(g,line){
        if(!finite(g))return false;
        if(!line)return g.getType()==="Point"||g.getType()==="MultiPoint"||validShape(g);
        const parts=lines(g);
        return parts.length>0&&parts.every(l=>l.length>=2&&l.some(p=>!same(l[0],p)));
    }

    // Dịch gốc trước phép nhân để tránh trừ hai số rất lớn ở kinh độ 108°.
    // Mỗi đối tượng có một tâm duy nhất. Trừ mômen của lỗ, không phụ thuộc chiều vòng.
    function centroid(g,line){
        const [ox,oy]=g.getExtent();
        let x=0,y=0,weight=0;
        if(isPolygon(g)){
            for(const poly of polygons(g))for(let j=0;j<poly.length;j++){
                const r=poly[j];
                let area2=0,mx=0,my=0;
                for(let i=1;i<r.length;i++){
                    const a=r[i-1][0]-ox,b=r[i-1][1]-oy,c=r[i][0]-ox,d=r[i][1]-oy;
                    const cross=a*d-c*b;
                    area2+=cross;mx+=(a+c)*cross;my+=(b+d)*cross;
                }
                const sign=Math.sign(area2)*(j?-1:1);
                weight+=sign*area2;x+=sign*mx/3;y+=sign*my/3;
            }
        }else if(line){
            for(const l of lines(g))for(let i=1;i<l.length;i++){
                const a=l[i-1],b=l[i],w=Math.hypot(b[0]-a[0],b[1]-a[1]);
                weight+=w;x+=(a[0]-ox+b[0]-ox)*w/2;y+=(a[1]-oy+b[1]-oy)*w/2;
            }
        }else for(const p of points(g)){x+=p[0]-ox;y+=p[1]-oy;weight++;}
        return [ox+x/weight,oy+y/weight];
    }

    function mask(shape){
        const extent=shape.getExtent(),parts=polygons(shape),edges=[],region=planar(shape);
        const ring=parts[0][0],rectangle=parts.length===1&&parts[0].length===1&&ring.length===5&&
            ring.slice(1).every((p,i)=>p[0]===ring[i][0]||p[1]===ring[i][1]);
        for(const poly of parts)for(const r of poly)for(let i=1;i<r.length;i++){
            const a=r[i-1],b=r[i];edges.push({a,b,bounds:box(a,b)});
        }
        const tree=edges.length>24?new ol.structs.RBush():null;
        tree?.load(edges.map(e=>e.bounds),edges);
        const nearby=b=>tree?tree.getInExtent(b):edges.filter(e=>ol.extent.intersects(e.bounds,b));
        function contains(p){
            if(!ol.extent.containsCoordinate(extent,p))return false;
            if(rectangle||shape.intersectsCoordinate(p))return true;
            return nearby([p[0]-eps,p[1]-eps,p[0]+eps,p[1]+eps]).some(({a,b})=>
                Math.abs((p[0]-a[0])*(b[1]-a[1])-(p[1]-a[1])*(b[0]-a[0]))<=eps*Math.hypot(b[0]-a[0],b[1]-a[1]));
        }
        function polygonMatch(g,within){
            const bounds=g.getExtent();
            if(within&&!ol.extent.containsExtent(extent,bounds))return false;
            if(rectangle&&ol.extent.containsExtent(extent,bounds))return true;
            const start=g.getFirstCoordinate(),inside=contains(start);
            if(within!==inside)return inside;
            const candidates=nearby(bounds);
            if(!candidates.length)return inside;
            // Thử đỉnh không đủ với chỗ lõm hoặc khi đối tượng phủ kín một lỗ.
            if(within)return !turf.difference(pair(planar(g),region));
            const subject=polygons(g);
            if(subject.some(poly=>contains(poly[0][0]))||parts.some(poly=>g.intersectsCoordinate(poly[0][0])))return true;
            for(const poly of subject)for(const r of poly)for(let i=1;i<r.length;i++){
                const a=r[i-1],b=r[i];
                if(candidates.some(e=>overlaps(a,b,e.a,e.b)&&crossing(a,b,e.a,e.b)))return true;
            }
            return false;
        }
        function clipLines(g,mode){
            const result=[],contacts=[];
            for(const line of lines(g)){
                let last=null;
                for(let j=1;j<line.length;j++){
                    const a=line[j-1],b=line[j],bounds=box(a,b);
                    if(same(a,b))continue;
                    if(!ol.extent.intersects(extent,bounds)){
                        if(mode==="within")return null;
                        last=null;continue;
                    }
                    const cuts=[0,1],add=t=>{
                        if(t>0&&t<1)cuts.push(t);
                        if(!result.length)contacts.push(coord(a,b,t));
                    };
                    for(const e of nearby(bounds))crossing(a,b,e.a,e.b,add);
                    cuts.sort((x,y)=>x-y);
                    const tolerance=eps/Math.hypot(b[0]-a[0],b[1]-a[1]);
                    for(let i=1;i<cuts.length;i++){
                        const l=cuts[i-1],r=cuts[i];
                        if(r-l<tolerance)continue;
                        if(!contains(coord(a,b,(l+r)/2))){
                            if(mode==="within")return null;
                            last=null;continue;
                        }
                        if(!last){last=[coord(a,b,l)];result.push(last);}
                        last.push(coord(a,b,r));
                    }
                }
            }
            if(result.length)return new ol.geom.MultiLineString(result);
            if(contacts.length)return new ol.geom.MultiPoint([...new Map(contacts.map(p=>[p.join(),p])).values()]);
            return null;
        }
        return {contains,extent,polygonMatch,clipLines};
    }

    // Thiếu FID thì chỉ gộp các bản ghi trùng khớp hình học và thuộc tính.
    function fallbackId(f,g){
        const props=f.getProperties();
        delete props[f.getGeometryName()];
        return JSON.stringify([planar(g),Object.keys(props).sort().map(key=>[key,props[key]])]);
    }
    const pause=()=>new Promise(res=>setTimeout(res,0));
    async function create(layers){
        const groups={},skipped={},duplicates={},missingIds={};
        for(const [k,array] of Object.entries(layers)){
            const tree=new ol.structs.RBush(),rows=[],seen=new Set(),bounds=[],line=isLine(k);
            skipped[k]=duplicates[k]=missingIds[k]=0;
            for(let i=0;i<array.length;i++){
                if(i&&i%3000===0)await pause();
                const f=array[i],g=f.getGeometry(),id=f.getId();
                if(!validFeature(g,line)){skipped[k]++;continue;}
                const missing=id==null||String(id).trim()==="";
                if(missing)missingIds[k]++;
                const key=missing?"raw:"+fallbackId(f,g):"id:"+String(id);
                if(seen.has(key)){duplicates[k]++;continue;}
                seen.add(key);
                rows.push({f,g});bounds.push(g.getExtent());
            }
            tree.load(bounds,rows);groups[k]={tree,rows};
        }
        function query(shape,mode="intersects"){
            if(shape&&!validShape(shape))throw Error("Vùng không hợp lệ. Kiểm tra các vòng, lỗ và phần chồng lấn.");
            if(shape&&!Object.hasOwn(modes,mode))throw Error("Tiêu chí thống kê không hợp lệ.");
            const clip=shape?mask(shape):null,values={},selected={},counts={};
            for(const [k,{tree,rows}] of Object.entries(groups)){
                const features=selected[k]=[],line=isLine(k);
                let total=0;
                for(const row of clip?tree.getInExtent(clip.extent):rows){
                    const {f,g}=row;
                    let item=f;
                    if(clip){
                        if(mode==="centroid"&&!clip.contains(row.center??=centroid(g,line)))continue;
                        if(line){
                            const geometry=clip.clipLines(g,mode);
                            if(!geometry&&mode!=="centroid")continue;
                            item=f.clone();item.setId(f.getId());
                            if(geometry)item.setGeometry(geometry);
                            else references.add(item); // Tâm trong vùng nhưng tuyến không chạm vùng.
                        }else if(mode!=="centroid"){
                            const within=mode==="within";
                            if(isPolygon(g)?!clip.polygonMatch(g,within):!points(g)[within?"every":"some"](clip.contains))continue;
                        }
                    }
                    features.push(item);
                    if(line&&!referenceOnly(item))total+=lineMeters(item.getGeometry());
                }
                counts[k]=features.length;
                values[k]=line?total:counts[k];
            }
            return {values,selected,counts,skipped,duplicates,missingIds,shape,mode:shape?mode:"all",
                ...measure(shape),areaWgs84:shape?ellipsoidArea(shape):null};
        }
        function nearest(point,keys,tolerance){
            let best=null,d=tolerance;
            const bounds=ol.extent.buffer([...point,...point],d);
            for(const k of keys)for(const {g,f} of groups[k].tree.getInExtent(bounds)){
                const p=g.getClosestPoint(point),delta=g.intersectsCoordinate(point)?0:Math.hypot(point[0]-p[0],point[1]-p[1]);
                if(delta<d){best={g,f,k};d=delta;}
            }
            return best;
        }
        return {query,nearest};
    }
    function buffer(g,radius){
        if(!(radius>0&&radius<=50000))throw Error("Nhập bán kính lớn hơn 0 và tối đa 50.000 m.");
        const result=turf.buffer(project(g),radius,{units:"meters",steps:32});
        if(!result?.geometry)throw Error("Không tạo được vùng đệm cho hình học này.");
        return format.readGeometry(result.geometry,crs);
    }
    function geojson(result){
        const features=[];
        const {mode,method,sources,accuracy,counts,values,skipped,duplicates,missingIds}=result;
        const {criterion,measurement,identity,layerSources}=result;
        const metadata={mode,method,sources,accuracy,criterion,measurement,identity,layerSources,counts,values,skipped,duplicates,missingIds,
            topology:crs.featureProjection,coordinates:"WGS84 (longitude, latitude)",sphere_radius_m:radius,
            units:Object.fromEntries(Object.keys(values).map(k=>[k,isLine(k)?"m":"count"])),
            area_m2:result.area,area_wgs84_m2:result.areaWgs84,perimeter_m:result.perimeter};
        if(result.shape)features.push({type:"Feature",properties:{layer:"vung",name:result.title,mode,area_m2:result.area,perimeter_m:result.perimeter},geometry:project(result.shape)});
        for(const [layer,rows] of Object.entries(result.selected))for(const f of rows){
            const item=format.writeFeatureObject(f,crs);
            item.properties={...item.properties,layer};
            if(isLine(layer)){
                item.properties.reference_only=referenceOnly(f);
                item.properties.clipped_m=referenceOnly(f)?0:lineMeters(f.getGeometry());
            }
            features.push(item);
        }
        return {type:"FeatureCollection",metadata,features};
    }
    return {create,buffer,geojson,project,length,polygons,lines,modes,measure,validShape,referenceOnly};
})();
