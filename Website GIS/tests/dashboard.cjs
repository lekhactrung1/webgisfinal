// Chạy với Node. Dùng OpenLayers thật, thay giao diện và bộ ghi tệp bằng đối tượng kiểm thử.
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),assert=require("node:assert/strict");
const {jsPDF}=require("../assets/js/jspdf.umd.min.js");
const load=name=>vm.runInThisContext(fs.readFileSync(path.join(__dirname,"../assets/"+name+".js"),"utf8"),{filename:name});
for(const lib of ["js/ol","vendor/turf.min","js/spatial"])load(lib);
const noop=()=>{}, el=id=>elements.get(id)||elements.set(id,new Element()).get(id);
const elements=new Map(),groups={},pdfText=[],downloads={},view=new ol.View(),layers=[],sections=[],handlers={};
const mapImages=[];
const ctx=new Proxy({},{get:(obj,k)=>obj[k]??noop});
class Element extends EventTarget{
    constructor(dataset={}){
        super();this.dataset=dataset;this.style={};this.parentNode={};this.textContent="";
        this.classList={add:noop,remove:noop,toggle:noop};
    }
    querySelector(k){return this[k]??=new Element();}
    querySelectorAll(k){return groups[k]||[];}
    before(){} after(){} insertAdjacentHTML(){} setAttribute(){} replaceChildren(){}
    append(...items){this.textContent+=items.filter(x=>typeof x==="string").join("");}
    getContext(){return ctx;}
    insertRow(){return {insertCell:()=>({})};}
    click(){downloads[this.download]=this.href;}
}
global.document=Object.assign(new Element(),{getElementById:el,createElement:tag=>{
    const element=new Element();
    if(tag==="section")sections.push(element);
    return element;
},fonts:{ready:Promise.resolve()}});
global.window=new EventTarget();global.location={protocol:"file:"};
// jsPDF trả về đối tượng API riêng, nên phải chuyển tiếp text trên chính đối tượng đó.
class ReportPDF extends jsPDF{
    constructor(...options){
        super(...options);
        const writeText=this.text;
        this.text=(value,...args)=>{
            const result=writeText.call(this,value,...args);
            for(const line of Array.isArray(value)?value:[value])pdfText.push(Array.isArray(line)?line[0]:line);
            return result;
        };
        this.addImage=image=>{mapImages.push(image);return this;};
        this.save=()=>{
            downloads.bytes=this.output("arraybuffer");
            downloads.pdf=true;
            return this;
        };
    }
}
global.jspdf=window.jspdf={jsPDF:ReportPDF};
load("vendor/print-inter");
assert.ok(window.DBPrintFonts?.normal);
global.gisIcon=()=>"";global.getComputedStyle=()=>({getPropertyValue:()=>"#555"});
let chartValues;
global.Chart=class{constructor(_,options){chartValues=options.data.datasets[0].data;}destroy(){}};
URL.createObjectURL=blob=>blob;URL.revokeObjectURL=noop;
const later=setTimeout;global.setTimeout=(fn,ms,...args)=>ms===60000?null:later(fn,ms,...args);
let label,interaction,ui,cancelled=0;
ol.Overlay=class{constructor(opts){label=opts.element;}setPosition(){}};
for(const lib of ["config","dashboard","pdf","analysis-report"])load("js/"+lib);
const cards=groups["[data-key-stat]"]=Object.keys(Metrics).map(keyStat=>new Element({keyStat}));
const [all,viewport]=groups["[data-scope]"]=["all","view","draw"].map(scope=>new Element({scope}));
const [csv,pdf,geo]=groups["[data-export]"]=["CSV","PDF","GeoJSON"].map(type=>new Element({export:type}));
const [x,y]=ol.proj.fromLonLat([108.27,15.88]),pt=(a,b)=>[x+a,y+b];
const square=(a,b)=>[pt(a,a),pt(b,a),pt(b,b),pt(a,b)];
const home=(a,b,id)=>{
    const ring=square(a,b),f=new ol.Feature(new ol.geom.Polygon([[...ring,ring[0]]]));
    f.setId(id);return f;
};
const buildings=new ol.layer.Vector({source:new ol.source.Vector({features:[home(10,20,1),home(90,120,2),home(85,105,3)]})});
const roads=[[pt(-50,-50),pt(0,0)],[pt(-60,50),pt(160,50)]].map((coordinates,i)=>({
    type:"Feature",id:"r"+i,geometry:{type:"LineString",coordinates},properties:{}
}));
global.GeoData={cached:async layer=>layer===CONFIG.routing.roadLayer?roads:[]};
const map={
    getView:()=>view,getTargetElement:()=>el("target"),getPixelFromCoordinate:p=>p,addLayer:l=>layers.push(l),
    addInteraction:d=>{interaction=d;d.getMap=()=>map;},removeInteraction:d=>{assert.equal(d,interaction);interaction=null;},
    on:(k,fn)=>handlers[k]=fn,addOverlay:noop,getSize:()=>[100,100],getCoordinateFromPixel:p=>pt(...p)
};
const openTab=key=>{sections.forEach(s=>s.hidden=s.dataset.page!==key);ui.onTab(key);};
const draw=async coords=>{
    openTab("tools");el("polygon").onclick();assert.ok(ui.busy());
    interaction.appendCoordinates(coords);interaction.finishDrawing();
    await new Promise(resolve=>setImmediate(resolve));assert.equal(interaction,null);
};
(async()=>{
    ui=installDashboard({map,landscape:{buildings,ensureBuildings:noop,rivers:new ol.layer.Vector({source:new ol.source.Vector()})},
        openTab,closePanel:noop,feedback:el("feedback"),stopMeasure:noop,cancelRoutePick:()=>cancelled++,closePopup:noop,
        mobile:{matches:false},scene:{active:()=>false,attachZone:noop},setPanel:noop});
    await draw(square(0,100));
    assert.equal(cancelled,1);
    assert.equal(el("stats-body").hidden,false,el("stats-message").textContent);
    const selector=el("spatial-mode");
    for(const [mode,n] of [["intersects",3],["within",1],["centroid",2],["intersects",3]]){
        selector.value=mode;await selector.onchange();
        assert.equal(cards[0].querySelector("b").textContent,String(n));
        assert.equal(chartValues[0],n);
        cards[0].onclick();
        assert.equal(layers[1].getSource().getFeatures().length,n);
        assert.ok(label.textContent.includes("Nhà và công trình · "+n));
        assert.ok(el("stats-method").textContent.includes(Spatial.modes[mode]));
    }
    await Promise.all([csv.onclick(),geo.onclick(),pdf.onclick()]);
    const table=(await downloads["Dien-Ban.csv"].text()).split("\r\n").map(row=>row.slice(1,-1).split('","'));
    const json=JSON.parse(await downloads["Dien-Ban.geojson"].text()),m=json.metadata;
    assert.equal(downloads.pdf,true);assert.equal(m.mode,"intersects");assert.equal(m.counts.roads,2);
    assert.ok(downloads.bytes instanceof ArrayBuffer);
    const bytes=Buffer.from(downloads.bytes);
    assert.equal(bytes.toString("ascii",0,5),"%PDF-");
    assert.match(bytes.subarray(-32).toString("ascii"),/%%EOF\s*$/);
    assert.ok(mapImages.length>0,"Thiếu ảnh bản đồ chuyên đề trong báo cáo");
    assert.ok(pdfText.includes("B")&&pdfText.some(s=>/^[\d.,]+ (km|m)$/.test(s)),"Thiếu hướng Bắc hoặc thước tỷ lệ vector");
    const normalize=text=>text.normalize("NFC").replace(/\s+/gu," ").trim();
    const report=normalize(pdfText.join(" "));
    assert.equal(json.features.filter(f=>f.properties.layer==="homes").length,3);
    assert.equal(json.features.filter(f=>f.properties.layer==="roads"&&f.properties.clipped_m===0).length,1);
    assert.equal(m.area_m2,Number(table[7][2]));assert.equal(m.perimeter_m,Number(table[8][2]));
    assert.ok(m.area_wgs84_m2>0);
    assert.equal(m.area_wgs84_m2,Number(table[9][2]));
    assert.ok(m.accuracy.includes("WGS 84"));
    assert.ok(label.textContent.includes(pretty(m.area_m2," m²")));
    for(const [i,key] of Object.keys(Metrics).entries()){
        assert.equal(Number(table[i+1][2]),m.values[key]);
        assert.equal(Number(table[i+1][5]),m.counts[key]);
        assert.equal(table[i+1][9],m.method);
        const value=normalize(cards[i].querySelector("b").textContent);
        assert.ok((" "+report+" ").includes(" "+value+" "),"Thiếu giá trị trên PDF của "+key+" · "+value);
    }
    assert.ok(report.includes(normalize(m.method)),"Phương pháp trên PDF khác với GeoJSON");
    assert.ok(report.includes(normalize(m.sources)),"Nguồn của PDF khác với GeoJSON");
    assert.ok(m.accuracy.includes("EPSG:3857"));
    await draw(square(1,25));assert.equal(cards[0].querySelector("b").textContent,"1");
    await draw([pt(0,0),pt(50,50),pt(0,50),pt(50,0)]);
    assert.match(el("draw-note").textContent,/không hợp lệ/);
    el("undo").onclick();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(cards[0].querySelector("b").textContent,"3");
    openTab("tools");el("polygon").onclick();
    interaction.appendCoordinates(square(1,25));interaction.finishDrawing();ui.stop();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(interaction,null);assert.equal(sections[0].hidden,true);
    openTab("stats");viewport.onclick();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(cards[0].querySelector("b").textContent,"3");
    handlers.movestart();assert.equal(el("stats-body").hidden,true);
    map.getSize=()=>[25,25];handlers.moveend();await new Promise(resolve=>later(resolve,280));
    assert.equal(cards[0].querySelector("b").textContent,"1");
    all.onclick();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(el("criterion-field").hidden,true);assert.equal(cards[0].querySelector("b").textContent,"3");
    buildings.setSource(new ol.source.Vector({features:[home(10,20,1)]}));
    await new Promise(resolve=>setImmediate(resolve));assert.equal(cards[0].querySelector("b").textContent,"1");
    console.log("Đạt: vẽ, hủy, hoàn tác, khung nhìn, đổi nguồn, 3 tiêu chí, tô sáng, biểu đồ, dashboard, CSV, GeoJSON và nội dung PDF.");
})().catch(e=>{console.error(e.stack.slice(-1200));process.exitCode=1;});
