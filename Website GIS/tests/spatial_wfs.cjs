// Chỉ đọc. Chạy node tests/spatial_wfs.cjs --wfs trên máy chủ GeoServer.
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),assert=require("node:assert/strict");
if(!process.argv.includes("--wfs")){
    console.log("Bỏ qua kiểm tra trực tiếp. Dùng node tests/spatial_wfs.cjs --wfs khi GeoServer hoạt động.");
    process.exit(0);
}
function load(name){
    vm.runInThisContext(fs.readFileSync(path.join(__dirname,"../assets/"+name+".js"),"utf8"),{filename:name});
}
for(const f of ["js/ol","vendor/turf.min","js/spatial","data/rivers"])load(f);
global.window={};global.location={protocol:"file:",search:""};
global.DOMParser=class{
    parseFromString(xml){
        return {documentElement:{getAttribute:key=>key==="numberMatched"?xml.match(/\bnumberMatched="(\d+)"/)?.[1]:null}};
    }
};
for(const f of ["js/config","js/data","js/building-scope"])load(f);
const read=global.fetch;
global.fetch=async (url,opts)=>{
    const {origin,pathname,searchParams:q}=new URL(url);
    assert.equal(origin,"http://localhost:8080");
    assert.equal(pathname,"/geoserver/wfs");assert.equal(q.get("request"),"GetFeature");
    const response=await read(url,{...opts,redirect:"error"});
    if(q.get("resultType")==="hits")return response;
    return {ok:response.ok,status:response.status,async json(){
        const body=await response.json();
        if(body.features?.length){
            const code=body.crs?.properties?.name || "";
            assert.match(code,q.get("srsName").includes("CRS84")?/CRS84|4326/:/3857/);
        }
        return body;
    }};
};
(async()=>{
    const fmt=new ol.format.GeoJSON(),projection={dataProjection:"EPSG:4326",featureProjection:"EPSG:3857"};
    const layers={homes:fmt.readFeatures(await BuildingScope.load(),projection),
        rivers:fmt.readFeatures(STUDY_RIVERS,projection)};
    for(const [key,id] of Object.entries({schools:"truonghoc",health:"benhvien",nodes:"nutgiao",roads:"duong"})){
        const rows=await GeoData.cached(CONFIG.dataLayers.find(l=>l.key===id).name);
        layers[key]=fmt.readFeatures({type:"FeatureCollection",features:rows},
            {dataProjection:"EPSG:3857",featureProjection:"EPSG:3857"});
    }
    console.time("Lập chỉ mục");
    const db=await Spatial.create(layers);
    console.timeEnd("Lập chỉ mục");
    const all=db.query();
    console.log("Toàn lớp",all.counts,"Bỏ qua",all.skipped,"Trùng",all.duplicates,"Thiếu mã",all.missingIds);
    for(const [k,rows] of Object.entries(layers)){
        assert.ok(all.counts[k]>0);
        assert.equal(all.counts[k]+all.skipped[k]+all.duplicates[k],rows.length);
    }
    const shape=Spatial.buffer(new ol.geom.Point(ol.proj.fromLonLat(CONFIG.center)),500);
    const results={};
    for(const mode of Object.keys(Spatial.modes)){
        console.time(mode);
        const result=results[mode]=db.query(shape,mode);
        console.timeEnd(mode);
        console.log(mode,result.counts,result.values.roads.toFixed(2)+" m đường",result.values.rivers.toFixed(2)+" m sông");
        const geo=Spatial.geojson(result);
        assert.equal(geo.features.length,1+Object.values(result.counts).reduce((s,n)=>s+n,0));
        assert.ok(Math.abs(result.area/(Math.PI*500**2)-1)<.001);
        for(const k of Object.keys(layers)){
            const rows=geo.features.filter(f=>f.properties.layer===k);
            assert.equal(new Set(rows.map(f=>f.id)).size,result.counts[k]);
            const total=rows.reduce((s,f)=>s+(f.properties.clipped_m??1),0);
            assert.ok(Math.abs(total-result.values[k])<1e-6);
        }
    }
    for(const k of Object.keys(layers)){
        const overlapping=new Set(results.intersects.selected[k].map(f=>f.getId()));
        for(const f of results.within.selected[k])assert.ok(overlapping.has(f.getId()));
    }
    console.log("Đạt kiểm tra số liệu thực tế của 5 lớp WFS và lớp sông tại vùng đệm 500 m ở tâm bản đồ.");
})().catch(e=>{console.error(e);process.exitCode=1;});

