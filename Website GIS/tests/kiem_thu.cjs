// Chạy node tests/kiem_thu.cjs từ thư mục dự án (không cần npm).
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
process.chdir(path.join(__dirname,'..'));
const load=f=>vm.runInThisContext(fs.readFileSync(f,'utf8'),{filename:f});
load('assets/js/ol.js');load('assets/data/rivers.js');
const STUDY_BUILDINGS={type:"FeatureCollection",features:[{type:"Feature",id:"DanCu.1",properties:{height:5,base:0},geometry:{type:"Polygon",coordinates:[[[108.27,15.88],[108.271,15.88],[108.271,15.881],[108.27,15.88]]]}}]};
const format=new ol.format.GeoJSON(), opts={dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'};
for(const [name,data] of [['Nhà',STUDY_BUILDINGS],['Sông',STUDY_RIVERS]]){
 const features=format.readFeatures(data,opts); assert.equal(features.length,data.features.length);
 const roundtrip=format.writeFeaturesObject(features,opts);
 let max=0; function compare(a,b){assert.equal(a.length,b.length);if(typeof a[0]==='number'){for(let j=0;j<2;j++){assert.ok(Number.isFinite(a[j])&&Number.isFinite(b[j]));max=Math.max(max,Math.abs(a[j]-b[j]));}}else a.forEach((x,i)=>compare(x,b[i]));}
 for(let i=0;i<features.length;i++)compare(data.features[i].geometry.coordinates,roundtrip.features[i].geometry.coordinates);
 assert.ok(max<1e-8); console.log(`${name}: ${features.length} đối tượng, chuyển CRS và đổi ngược sai số tối đa ${max.toExponential(2)} độ.`);
}
const router=require(path.resolve('assets/js/routing.js'));
const graph=router.buildGraph([[[0,0],[100,0]],[[100,0],[200,0]]],[],{snapMeters:3});
const a=router.snapPoint(graph,10,0,300), b=router.snapPoint(graph,190,0,300);const route=router.shortestPath(graph,a,b);assert.ok(route&&Math.abs(route.meters-180)<1); console.log('Tìm đường: mạng mẫu 180 m đạt.');
// Test tích hợp bộ điều khiển scene bằng mock API WebGL. Không phải kiểm thử GPU/render.
class Element extends EventTarget {
    constructor() {
        super();
        this.attrs={};
        this.style={};
        this.clientWidth=1024;
        this.clientHeight=640;
        this.classList=new Set();
        this.classList.toggle=(key,on)=>on ? this.classList.add(key) : this.classList.delete(key);
        this.parentNode=this;
    }
    setAttribute(k,v){this.attrs[k]=v;}
    removeAttribute(k){delete this.attrs[k];}
    querySelector(selector){
        assert.equal(selector,"span");
        return this.span ??= new Element();
    }
}
class Canvas extends Element {
    constructor() {
        super();
        this.clientWidth=80;
        this.clientHeight=48;
        const createImageData=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)});
        this.ctx={
            beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){},stroke(){},
            createImageData,
            putImageData:image=>{this.image=image;this.onDraw?.();},
            drawImage:source=>{this.image=source.image;},
            getImageData:(_x,_y,w,h)=>this.image || createImageData(w,h)
        };
    }
    getContext(kind){assert.equal(kind,"2d");return this.ctx;}
    // Giữ nguyên RGBA để kiểm tra dữ liệu mây trước khi nén PNG.
    toBlob(done,type){assert.equal(type,"image/png");done(new Blob([this.image.data],{type}));}
}
const els=new Map();
function element(id) {
    if(!els.has(id))els.set(id,id==="star-field" ? new Canvas() : new Element());
    return els.get(id);
}
global.document=Object.assign(new EventTarget(),{
    getElementById:element,createElement:tag=>tag==="canvas" ? new Canvas() : new Element()
});
global.window={devicePixelRatio:2};
global.location={protocol:"file:"};
global.devicePixelRatio=2;
global.matchMedia=()=>({matches:true});
global.ResizeObserver=class{observe(){}};
global.requestAnimationFrame=f=>setImmediate(f);
global.fetch=async()=>{throw Error("Kiểm thử ngoại tuyến không được gọi mạng");};
for(const name of ["config","building-scope","city-light","clouds","cosmos","orbit","scene"])load("assets/js/"+name+".js");

const {EventEmitter}=require("node:events");
let instance;
class FakeMap extends EventEmitter {
    constructor(options) {
        super();
        instance=this;
        this.options=options;
        const {center,zoom,bearing,pitch,style}=options;
        Object.assign(this,{center,zoom,bearing,pitch,style,sky:style.sky});
        this.canvas=new Canvas();
        this.images=new Set();
        this.layers=new Map();
        this.sources=new Map(Object.entries(style.sources).map(([k,v])=>[k,{
            ...v,setData(d){this.data=d;},setTiles(t){this.tiles=t;}
        }]));
        style.layers.forEach(l=>this.addLayer(l));
    }
    addControl(){}
    getLayer(k){return this.layers.get(k);}
    getLayoutProperty(k,p){return this.getLayer(k)?.layout?.[p];}
    setLayoutProperty(k,p,v){(this.getLayer(k).layout??={})[p]=v;}
    setPaintProperty(k,p,v){(this.getLayer(k).paint??={})[p]=v;}
    getSource(k){return this.sources.get(k);}
    removeLayer(k){assert.ok(this.layers.delete(k));}
    removeSource(k){assert.ok(this.sources.delete(k));}
    addSource(k,source){assert.ok(!this.sources.has(k));this.sources.set(k,source);}
    refreshTiles(){}
    hasImage(k){return this.images.has(k);}
    addImage(k){this.images.add(k);}
    addLayer(l,before){
        assert.ok(!this.layers.has(l.id),"Trùng lớp "+l.id);
        if(l.source)assert.ok(this.sources.has(l.source),"Thiếu nguồn "+l.source);
        if(before){
            const entries=Array.from(this.layers);
            const at=entries.findIndex(([k])=>k===before);
            assert.ok(at>=0);
            entries.splice(at,0,[l.id,structuredClone(l)]);
            this.layers=new Map(entries);
        }else this.layers.set(l.id,structuredClone(l));
    }
    setSky(s){this.sky=s;}
    setLight(l){this.light=l;}
    setTerrain(t){this.terrain=t;}
    getTerrain(){return this.terrain;}
    setMaxPitch(p){this.maxPitch=p;}
    getCanvas(){return this.canvas;}
    resize(){}
    jumpTo(o,event={}) {
        const changed=o.zoom!==undefined && this.zoom!==o.zoom;
        Object.assign(this,o);
        if(changed)this.emit("zoom",event);
        this.emit("move",event);
        if(changed)this.emit("zoomend",event);
        this.emit("moveend",event);
    }
    easeTo(o,event){this.jumpTo(o,event);}
    getPitch(){return this.pitch;}
    getZoom(){return this.zoom;}
    getBounds(){return {getWest:()=>108.318,getSouth:()=>15.916,getNorth:()=>15.937,getEast:()=>108.35};}
    getBearing(){return this.bearing;}
    getCenter(){return {lng:this.center[0],lat:this.center[1],toArray:()=>this.center};}
    isMoving(){return false;}
    stop(){}
    remove(){}
}
const protocols=new Map();
global.maplibregl=window.maplibregl={
    Map:FakeMap,NavigationControl:class{},
    addProtocol(id,fn){assert.ok(!protocols.has(id),"Trùng giao thức "+id);protocols.set(id,fn);}
};
let center=ol.proj.fromLonLat(CONFIG.center),zoom=13,rotation=0;
const view={getCenter:()=>center,getZoom:()=>zoom,getRotation:()=>rotation,setCenter:v=>center=v,setZoom:v=>zoom=v,setRotation:v=>rotation=v,cancelAnimations(){},on(){}};
load("assets/js/imagery.js");
load("assets/data/sentinel-20261207.js");
const version=new Element(), satelliteButton=new Element();
let shared=0;
const base=SatelliteImagery.create(version,satelliteButton,new URLSearchParams("imagery=wayback"),()=>shared++);
const archived=base.getSource();
assert.equal(version.value,"wayback");
assert.match(archived.getUrls()[0],/wayback\.maptiles\.arcgis\.com.*\/17632\/\{z\}\/\{y\}\/\{x\}$/);
assert.equal(archived.getTileUrlFunction()([12,3280,1864],1,ol.proj.get("EPSG:3857")).split("/").slice(-4).join("/"),"17632/12/1864/3280");
assert.match(base.get("attribution"),/10\/08\/2023/);
base.setVisible(false);assert.equal(version.hidden,true);
base.setVisible(true);assert.equal(version.hidden,false);
let buildings=true,rivers=true,flow=true, layers=CONFIG.dataLayers.slice();
const scene=installScene({regional:SatelliteImagery.region(base,m=>assert.fail(m)),map:{getView:()=>view,updateSize(){},render(){}},landscape:{buildingData:()=>STUDY_BUILDINGS,buildingSource:()=>"test",buildings:{getVisible:()=>buildings},rivers:{getVisible:()=>rivers},arrows:{getVisible:()=>flow},tick(){}},baseLayerList:[base],activeDataLayers:()=>layers,geoServerLayer:{},resultLayers:[],closePanel(){},closePopup(){},stopDrawing(){},buildFeatureInfo(){},showStatus(m){throw Error(m)}});
const click=id=>document.getElementById(id).onclick();click('mode-3d');instance.emit('style.load');assert.ok(scene.active()&&scene.ready());assert.equal(instance.zoom,12);assert.equal(instance.getTerrain(),undefined);assert.ok(instance.getSource('wms').tiles[0].includes('DuongGT'));
const layerOrder=[...instance.layers.keys()];
instance.emit("load");
assert.deepEqual(instance.style.projection.type,["interpolate",["linear"],["zoom"],4.5,"vertical-perspective",5.5,"mercator"]);
assert.ok(instance.getLayer("clouds").maxzoom <= instance.getLayer("wms").minzoom);
assert.equal(instance.getSource("night-lights").maxzoom,8);
assert.match(instance.getSource("night-lights").tiles[0],/VIIRS_Black_Marble\/default\/2016-01-01\/GoogleMapsCompatible_Level8\/\{z\}\/\{y\}\/\{x\}\.png$/);
const shadows=layerOrder.filter(id=>id.startsWith("building-shadow"));
const visibility=id=>instance.getLayoutProperty(id,"visibility") ?? "visible";
// Lỗi cục bộ và yêu cầu bị hủy khi di chuyển không được đổi nền toàn cảnh.
assert.equal(instance.getLayer("blue-marble").maxzoom,6);
assert.ok(layerOrder.indexOf("satellite-preview")<layerOrder.indexOf("base"));
assert.equal(instance.getLayer("satellite-preview").minzoom,14);
assert.equal(instance.getSource("satellite-preview").maxzoom,12);
assert.deepEqual(instance.getSource("satellite-preview").tiles,instance.getSource("base").tiles);
// Kiểm tra cả tầm vùng trước ngưỡng 14 và tầm phố sau ngưỡng 14.
const overview=instance.getLayer("satellite-context"), preview=instance.getLayer("satellite-preview");
const baseSource=instance.getSource("base"), previewSource=instance.getSource(preview.source);
assert.ok(layerOrder.indexOf(overview.id)<layerOrder.indexOf("base"));
assert.equal(overview.source,preview.source);
assert.equal(overview.maxzoom,preview.minzoom);
assert.ok(overview.minzoom<instance.getLayer("blue-marble").maxzoom);
assert.equal(baseSource.tileSize,256);
assert.equal(baseSource.maxzoom,19);
const nativeZoom=(s,z)=>Math.min(s.maxzoom,Math.round(z+Math.log2(512/s.tileSize)));
for(let z=5;z<=19;z+=.125) {
    assert.equal([overview,preview].filter(l=>z>=l.minzoom && z<(l.maxzoom??24)).length,1);
    assert.ok(nativeZoom(previewSource,z)<=nativeZoom(baseSource,z)-2);
}
assert.equal(instance.options.canvasContextAttributes.antialias,true);
assert.equal(instance.options.anisotropicFilterPitch,0);
assert.equal(instance.getLayer("base").paint["raster-contrast"],0);
assert.equal(instance.getLayer("base").paint["raster-saturation"],0);
const checkPhoto=()=>{
    for(const id of [overview.id,preview.id])for(const key of ["raster-resampling","raster-saturation","raster-contrast","raster-hue-rotate","raster-brightness-max"])
        assert.equal(instance.getLayer(id).paint[key],instance.getLayer("base").paint[key]);
};
checkPhoto();
instance.emit("error",{sourceId:"satellite-preview",error:new Error("World_Imagery unavailable")});
assert.equal(visibility("base"),"visible");
const imagery=()=>[instance.getLayer("base"),instance.getLayer("blue-marble"),element("scene-credit").textContent];
const initialImagery=structuredClone(imagery());
const baseTile=x=>({tileID:{canonical:{z:13,x,y:3730}},state:"errored"});
instance.emit("error",{sourceId:"base",tile:baseTile(6556),error:new DOMException("Aborted","AbortError")});
instance.emit("error",{sourceId:"base",tile:{...baseTile(6557),aborted:true},error:new Error("cancelled")});
assert.deepEqual(imagery(),initialImagery);
const failedTiles=[baseTile(6558),baseTile(6559)];
for(const tile of failedTiles)instance.emit("error",{sourceId:"base",tile,error:new Error("HTTP 503")});
assert.deepEqual(imagery(),initialImagery);
for(const tile of failedTiles)instance.emit("sourcedata",{sourceId:"base",tile:{...tile,state:"loaded"}});
for(const value of ["live","wayback"]){
    version.value=value;
    version.dispatchEvent(new Event("change"));
    scene.syncLayers();
    const urls=base.getSource().getUrls();
    assert.equal(urls[0].includes("wayback.maptiles"),value==="wayback");
    assert.deepEqual(instance.getSource("base").tiles,urls);
    assert.deepEqual(instance.getSource("satellite-preview").tiles,urls);
    assert.ok(element("scene-credit").textContent.includes(base.get("attribution")));
}
assert.equal(shared,2);
assert.equal(base.getSource(),archived);
for(const choice of ["auto","sentinel","wayback"]){
    version.value=choice;version.dispatchEvent(new Event("change"));scene.syncLayers();
    const order=[...instance.layers.keys()];
    assert.ok(order.indexOf("base")<order.indexOf("dienban-s2-sea"));
    assert.ok(order.indexOf("dienban-s2-sea")<order.indexOf("dienban-s2"));
    instance.zoom=16;instance.emit("move");
    assert.equal(instance.getLayoutProperty("dienban-s2-sea","visibility"),choice==="auto"?"visible":"none");
    assert.equal(instance.getLayoutProperty("dienban-s2","visibility"),choice==="sentinel"?"visible":"none");
    instance.zoom=12;instance.emit("move");
    assert.equal(instance.getLayoutProperty("dienban-s2","visibility"),choice==="wayback"?"none":"visible");
}
console.log("Ảnh ven biển: tùy chọn Wayback 10/08/2023, đúng thứ tự ô và đồng bộ đổi ảnh 2D, 3D, nền dự phòng.");
assert.ok(shadows.length>0);
for(const id of shadows) {
    assert.ok(layerOrder.indexOf(id)<layerOrder.indexOf("buildings"));
    assert.equal(instance.getLayer(id).source,"buildings");
    assert.equal(instance.getLayer(id).paint["fill-translate-anchor"],"map");
}
for (const [lower,upper] of [["line-service","route-casing"],["route-casing","line-route"],["line-route","line-detour"],["line-detour","line-closed"]]) {
    assert.ok(layerOrder.includes(lower) && layerOrder.indexOf(lower)<layerOrder.indexOf(upper),lower+" phải nằm dưới "+upper);
}
click('scene-align');assert.equal(instance.pitch,0);assert.equal(instance.getLayoutProperty('building-footprints','visibility'),'visible');assert.equal(instance.getLayoutProperty('buildings','visibility'),'none');
for(const id of shadows)assert.equal(visibility(id),"none");
click('scene-terrain');assert.ok(instance.getTerrain());assert.equal(instance.getLayoutProperty('buildings','visibility'),'visible');
for(const id of shadows)assert.equal(visibility(id),"visible");

const dayLight=instance.light, daySky=instance.sky;
assert.equal(dayLight.anchor,"map");
assert.equal(visibility("night-lights"),"none");
click("orbit-earth");
assert.ok(instance.zoom<3 && instance.pitch===0);
assert.equal(instance.getTerrain(),null);
assert.equal(element("orbit-earth").attrs["aria-current"],"true");
assert.equal(element("star-field").style.opacity,"1");
assert.equal(element("orbit-spin").attrs["aria-pressed"],"false");
click("orbit-night");
assert.equal(visibility("night-lights"),"visible");
checkPhoto();
assert.notDeepEqual(instance.sky,daySky);
assert.notDeepEqual(instance.light,dayLight);
assert.match(element("scene-credit").textContent,/Black Marble 2016/);
instance.emit("error",{sourceId:"night-lights",error:new Error("offline")});
assert.equal(visibility("night-lights"),"none");
assert.doesNotMatch(element("scene-credit").textContent,/Black Marble/);
assert.equal(visibility("wms"),"visible");
click("orbit-night");
assert.deepEqual(instance.sky,daySky);
checkPhoto();
assert.deepEqual(instance.light,dayLight);
click("orbit-vietnam");
assert.equal(element("orbit-vietnam").attrs["aria-current"],"true");
assert.equal(element("orbit-earth").attrs["aria-current"],undefined);
const easeTo = instance.easeTo;
instance.easeTo = function(options) { this.flightOptions=options; };
click("orbit-local");
assert.equal(instance.flightOptions.duration,12000);
assert.equal(element("orbit-local").span.textContent,"Dừng");
assert.equal(element("orbit-local").classList.has("playing"),true);
click("orbit-local");
assert.equal(element("orbit-local").span.textContent,"Điện Bàn");
assert.equal(element("orbit-local").classList.has("playing"),false);
instance.easeTo=easeTo;
click("orbit-local");
assert.ok(instance.zoom>15 && instance.pitch>0);
assert.equal(element("orbit-local").span.textContent,"Điện Bàn");
assert.equal(element("orbit-local").classList.has("playing"),false);
assert.equal(element("orbit-local").attrs["aria-current"],"true");
assert.equal(element("star-field").style.opacity,"0");
assert.equal(instance.getTerrain().source,"terrain");
element("btn-reset").dispatchEvent(new Event("click"));
assert.equal(instance.getZoom(),CONFIG.zoom-1);
console.log("Địa cầu, Việt Nam, trình diễn, bóng nhà, ngày/đêm và mất kết nối ảnh đêm đạt.");
buildings=false;rivers=false;flow=false;layers=[];scene.syncLayers();for(const id of ['wms','buildings','rivers','flow'])assert.equal(instance.getLayoutProperty(id,'visibility'),'none');
for(const id of shadows)assert.equal(visibility(id),"none");
click('mode-2d');assert.equal(scene.active(),false);assert.equal(zoom,13);assert.ok(Math.abs(ol.proj.toLonLat(center)[0]-CONFIG.center[0])<1e-8);console.log('Mock scene: 2D/3D, zoom, đối chiếu, DEM, đồng bộ 4 nhóm lớp, trở về 2D đạt.');

load('assets/js/data.js');
const testRoad=(properties)=>({geometry:{type:"LineString",coordinates:[[0,0],[1,1]]},properties});
const roads=GeoData.roads([{access:"no"},{access:"private"},{highway:"construction"},{highway:"residential"},{junction:"roundabout"},{junction:"roundabout",oneway:"no"},{oneway:"-1"}].map(testRoad));
assert.deepEqual(roads.directions,[0,1,0,-1]);
assert.equal(CONFIG.buildings.layer,"webgis:DanCu");
assert.equal(GeoData.nameOf({properties:{"Trường":"Trường Tiểu học Kim Đồng"}},CONFIG.facilityNames["webgis:truonghoc"]),"Trường Tiểu học Kim Đồng");
assert.equal(GeoData.normalized("Kim Đồng"),"kimdong");
scene.setBuildings(STUDY_BUILDINGS);
assert.deepEqual(instance.getSource("buildings").data,STUDY_BUILDINGS);
console.log("Đạt kiểm tra lớp nhà, tên cơ sở, đường cấm và chiều đi.");

// Giả lập các trang WFS để kiểm tra bộ lọc được dùng trong cả truy vấn hits và dữ liệu.
async function checkWfs() {
    const ring = STUDY_BUILDINGS.features[0].geometry.coordinates;
    const house = {type:"Feature", id:"DanCu.9", geometry:{type:"Polygon", coordinates:ring}, properties:{}};
    const makePoint = (id, field, name) => ({
        type:"Feature", id, geometry:{type:"Point",coordinates:[20,0]}, properties:{[field]:name}
    });
    const clinic = makePoint("benhvien.1", "Bệnh_Vi", "Trạm Y tế Điện Minh");
    const school = makePoint("truonghoc.1", "Trường", "Trường Tiểu học Kim Đồng");
    const responseData = new Map([[CONFIG.buildings.layer,[house]],["webgis:benhvien",[clinic]],["webgis:truonghoc",[school]]]);
    global.DOMParser = class {
        parseFromString(xml) {
            return {documentElement:{getAttribute:() => xml.match(/numberMatched="(\d+)"/)[1]}};
        }
    };
    global.fetch = async url => {
        const q = new URL(url).searchParams, layer = q.get("typeNames");
        const features = responseData.get(layer);
        if (layer === "webgis:benhvien") assert.equal(q.get("bbox"), CONFIG.facilityBounds[layer]);
        if (layer === CONFIG.buildings.layer) {
            assert.match(q.get("srsName"), /CRS84$/);
            assert.equal(q.get("propertyName"), "the_geom");
        }
        if (q.get("resultType") === "hits") return new Response('<FeatureCollection numberMatched="'+features.length+'"/>');
        const start = Number(q.get("startIndex")), count = Number(q.get("count"));
        return Response.json({features:features.slice(start, start + count)});
    };
    const data = await BuildingScope.load();
    assert.deepEqual(data.features[0].geometry.coordinates,ring);
    assert.equal(data.features[0].properties.height,5);
    load("assets/js/facilities.js");
    const nearest = await nearestFacility(graph,a,"webgis:benhvien");
    assert.equal(nearest.name, clinic.properties["Bệnh_Vi"]);
    const names = await GeoData.search("webgis:truonghoc","kim dong");
    assert.equal(names[0].label,school.properties["Trường"]);
    console.log("WFS mẫu: giữ nguyên đỉnh nhà, lọc bệnh viện, tìm cơ sở gần nhất, tìm tên không dấu.");
}
async function checkSkyTextures() {
    const source=instance.getSource("clouds");
    assert.equal(source.maxzoom,0);
    const url=source.tiles[0].replace(/\{[zxy]\}/g,"0");
    const tile=protocols.get(url.split(":")[0]);
    assert.equal(typeof tile,"function");
    CloudCover.register(maplibregl); // Không đăng ký lại giao thức trên cùng thư viện.
    const canceled=new AbortController();
    canceled.abort();
    await assert.rejects(tile({url},canceled),{name:"AbortError"});
    const [first,second]=await Promise.all([tile({url}),tile({url})]);
    assert.notEqual(first.data,second.data);
    assert.deepEqual(first.data,second.data);
    const pixels=new Uint8ClampedArray(first.data);
    assert.ok(pixels.some((v,i)=>i%4===3 && v===0),"Thiếu vùng trời quang");
    assert.ok(pixels.some((v,i)=>i%4===3 && v>0),"Thiếu mây");

    const stars=element("star-field");
    // Cosmos vẽ theo đợt, không phụ thuộc vào lúc tác vụ tạo mây kết thúc.
    if(!stars.image)await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error("Không vẽ được nền sao")),3000);
        stars.onDraw=()=>{clearTimeout(timer);resolve();};
    });
    assert.equal(stars.image.width,stars.clientWidth*window.devicePixelRatio);
    assert.equal(stars.image.height,stars.clientHeight*window.devicePixelRatio);
    assert.ok(stars.image.data.some((v,i)=>i%4!==3 && v>150),"Thiếu điểm sao sáng");
    assert.ok(stars.image.data.some((v,i)=>i%4!==3 && v<20),"Thiếu nền trời tối");
    console.log("Mây, nền sao, hủy yêu cầu và sao chép bộ đệm ảnh đạt.");
}
checkSkyTextures().then(checkWfs).catch(error => {console.error(error); process.exitCode=1;});
