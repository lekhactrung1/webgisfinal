// Kiểm thử ngoại tuyến bằng OpenLayers, jsPDF và phông nhúng thật.
// Khung hiển thị và phép đo trong kiểm thử chỉ nằm trong bộ nhớ.
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const assert=require("node:assert/strict"),{jsPDF}=require("../assets/js/jspdf.umd.min.js");
const load=name=>vm.runInThisContext(fs.readFileSync(path.join(__dirname,"../assets",name+".js"),"utf8"),{filename:name});
load("js/ol");
const noop=()=>{},elements=new Map(),texts=[],images=[],errors=[];
const el=id=>{
    if(!elements.has(id))elements.set(id,{style:{},value:"",innerHTML:id,classList:{add:noop,remove:noop},
        addEventListener(type,fn){this[type]=fn;}});
    return elements.get(id);
};
let packet,complete,size=[1260,735],fail=false;
global.window={};global.location={protocol:"file:"};
global.document={body:el("body"),getElementById:el,querySelector:el,createElement:()=>({
    getContext:()=>({fillRect:noop,setTransform:noop,drawImage:noop}),toDataURL:()=>"data:image/jpeg;base64,"
})};
for(const lib of ["js/config","vendor/print-inter","js/pdf"])load(lib);
const overview="data:image/webp;base64,";global.DIENBAN_S2={overview:{extent:[12018000,1766000,12108000,1830000],webp:""},sea:{webp:"mask"}};
global.Image=class{width=900;height=640;async decode(){assert.equal(this.src,overview);}};
window.jspdf={jsPDF:class extends jsPDF{
    constructor(options){
        super(options);
        const write=this.text;
        this.text=(s,x,y,opts)=>{
            const w=this.getTextWidth(s),l=opts?.align==="right"?x-w:opts?.align==="center"?x-w/2:x;
            assert.ok(l>=6&&l+w<=291&&y>=6&&y<=204,"Chữ ra ngoài khung in: "+s);
            assert.ok(this.getFont().fontName==="Atlas","Không dùng phông nhúng");
            texts.push(s);
            return write.call(this,s,x,y,opts);
        };
        this.addImage=(source,format,x,y,w,h)=>{images.push([x,y,w,h]);return this;};
        this.save=name=>{
            assert.equal(name,CONFIG.pdf.fileName);
            assert.ok(Math.abs(this.internal.pageSize.getWidth()-297)<.1);
            assert.ok(Math.abs(this.internal.pageSize.getHeight()-210)<.1);
            packet={pages:this.getNumberOfPages(),bytes:Buffer.from(this.output("arraybuffer"))};
        };
    }
}};
const view=new ol.View({center:ol.proj.fromLonLat(CONFIG.center),resolution:5,rotation:.3});
const oldCenter=view.getCenter(),oldResolution=view.getResolution();
const map={
    on:(k,fn)=>{complete=fn;},un:noop,getView:()=>view,getSize:()=>size,setSize:v=>{size=v;},
    getTargetElement:()=>el("map"),getViewport:()=>({querySelectorAll:()=>[]}),updateSize:noop,
    getCoordinateFromPixel:([px,py])=>{
        const x=(px-size[0]/2)*view.getResolution(),y=(size[1]/2-py)*view.getResolution(),[cx,cy]=view.getCenter();
        return [cx+x*Math.cos(.3)-y*Math.sin(.3),cy+x*Math.sin(.3)+y*Math.cos(.3)];
    },
    renderSync(){
        if(fail)base.getSource().dispatchEvent("tileloaderror");
        complete({frameState:{size}});
    }
};
const original=new ol.source.XYZ({url:"https://example.invalid/{z}/{x}/{y}"});
const base=new ol.layer.Tile({source:original,imagery:"auto",title:"Ảnh kiểm thử"});
const vector=()=>new ol.layer.Vector({source:new ol.source.Vector()});
const measureLayer=vector(),locationLayer=vector(),searchLayer=vector(),routeLayer=vector();
const geoServerLayer=vector();geoServerLayer.setVisible(false);
const poi={benhvien:vector(),truonghoc:vector()};
const sim={result:{meters:1900},alternative:2100};
installPdf({map,poi,baseLayerList:[base],geoServerLayer,measureLayer,locationLayer,routeLayer,searchLayer,
    scenario:()=>sim,getRouteMeters:()=>sim.alternative,activeDataLayers:()=>[],ensureBuildings:noop,
    clearPdfError:noop,showStatus:m=>errors.push(m)});
async function run(dpi,n,include,expectPages){
    const measurements=measureLayer.getSource();
    measurements.clear();
    for(let i=0;i<n;i++)measurements.addFeature(new ol.Feature({geometry:new ol.geom.Point(oldCenter),measureLabel:(i+1)+" m²"}));
    el("pdf-title").value="Bản đồ kết nối giữa các trường học và cơ sở y tế trên địa bàn Điện Bàn, Quảng Nam".slice(0,80);
    el("pdf-measure").checked=include;el("pdf-route").checked=include;el("pdf-dpi").value=dpi;
    texts.length=images.length=errors.length=0;packet=null;
    await el("btn-export").click();
    assert.deepEqual(size,[1260,735]);assert.deepEqual(view.getCenter(),oldCenter);
    assert.equal(view.getResolution(),oldResolution);assert.equal(base.getSource(),original);
    assert.ok([measureLayer,locationLayer,searchLayer,routeLayer].every(layer=>layer.getVisible()));
    assert.equal(el("btn-export").disabled,false);assert.equal(el("map").style.visibility,"");
    if(fail){assert.equal(packet,null);assert.match(errors[0],/Tải thiếu ô ảnh/);return;}
    assert.deepEqual(errors,[]);assert.equal(packet.pages,expectPages);
    assert.ok(packet.bytes.includes(Buffer.from("/FontFile2")));
    assert.equal(texts.includes("Kết quả"),include);
    assert.equal(texts.includes("Tuyến gốc"),include);
    assert.equal(texts.filter(s=>/^\d+ m²$/.test(s)).length,include?n:0);
    assert.deepEqual(images[0],[10,35,208,148]);
    if(!include){assert.equal(images.length,2);assert.ok(texts.includes("Vị trí khung in"));}
    assert.ok(texts.includes("Trang "+expectPages+" / "+expectPages));
    assert.ok(texts.includes("B")&&texts.some(s=>s.startsWith("1 : ")));
}
(async()=>{
    await run(96,2,false,1);
    await run(150,3,true,1);
    await run(300,4,true,2);
    await run(150,25,true,3);
    fail=true;
    const error=console.error;
    try{console.error=noop;await run(150,0,false,0);}finally{console.error=error;}
    console.log("PDF A4 đạt 96/150/300 dpi, phông nhúng, khung định vị, phân trang, tùy chọn và phục hồi sau lỗi tải ô.");
})().catch(e=>{console.error(e.stack.slice(-1200));process.exitCode=1;});
