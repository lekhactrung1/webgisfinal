// Chạy với Node.js, không cần máy chủ hoặc thư viện ngoài.
const assert=require("node:assert/strict");
const fs=require("node:fs"), vm=require("node:vm"), path=require("node:path");
function load(name) {
    vm.runInThisContext(fs.readFileSync(path.join(__dirname,"..","assets",name+".js"),"utf8"),{filename:name});
}
global.window={};
global.location={protocol:"file:",search:""};
for(const file of ["js/config","js/pdf","js/data","js/building-scope","data/heights","data/rivers"]) load(file);

const paper=[1211,909], center=[12051000,1792000];
for (const angle of [0,Math.PI/4,Math.PI/2,-1.2]) {
    const [x,y]=center, c=Math.cos(angle),s=Math.sin(angle);
    for(const size of [[320,600],[1270,620]]) {
        const [w,h]=size;
        const old=pdfFrame(center,size,1,angle,paper,[Infinity,Infinity,-Infinity,-Infinity]);
        assert.deepEqual(old.center,center);
        assert.equal(old.resolution,Math.max(w/paper[0],h/paper[1]));
        const box=[x-1400,y-740,x+200,y+400];
        const frame=pdfFrame(center,size,1,angle,paper,box);
        const points=[];
        for (const a of [-w/2,w/2]) for(const b of [-h/2,h/2]) points.push([x+a*c-b*s,y+a*s+b*c]);
        for(const a of [box[0],box[2]]) for(const b of [box[1],box[3]]) points.push([a,b]);
        for(const [u,v] of points) {
            const dx=u-frame.center[0],dy=v-frame.center[1];
            assert.ok(Math.abs(dx*c+dy*s) <= paper[0]*frame.resolution/2+1e-7);
            assert.ok(Math.abs(dy*c-dx*s) <= paper[1]*frame.resolution/2+1e-7);
        }
    }
}
console.log("PDF: đủ khung cũ và vùng dịch vụ ở 4 góc xoay, 2 tỷ lệ màn hình.");
assert.ok(STUDY_RIVERS.features.some(f=>f.properties.name==="Sông Thu Bồn"));
assert.ok(STUDY_RIVERS.features.some(f=>f.properties.name==="Sông Vĩnh Điện"));
assert.equal(new Set(STUDY_RIVERS.features.map(f=>f.id)).size,STUDY_RIVERS.features.length);
const {west,north,cols,dx,dy,values}=HEIGHT_GRID;
assert.equal(values.length%cols,0);
assert.equal(BuildingScope.gridHeight([[west-dx,north-dy]]),0);
for (let i=0;i<values.length;i++) {
    assert.equal(BuildingScope.gridHeight([[west+(i%cols)*dx,north-Math.floor(i/cols)*dy]]),values[i]/10);
}
console.log("Lưới độ cao: kiểm tra đúng tâm tất cả các ô và ngoài phạm vi.");

global.DOMParser=class {parseFromString(count) {return {documentElement:{getAttribute:()=>count}};}};
function mockWFS(rows,limit,reported=rows.length) {
    global.fetch=async url=>{
        const q=new URL(url).searchParams;
        if(q.get("resultType")==="hits")return new Response(String(reported));
        const start=Number(q.get("startIndex"));
        return Response.json({features:rows.slice(start,start+Math.min(limit,Number(q.get("count"))))});
    };
}
async function verify() {
    load("js/journeys");
    const cfg=CONFIG.routing;
    let calls=0;
    global.fetch=async()=>{throw Error("Tạm mất WFS");};
    await assert.rejects(networkData(cfg),/Tạm mất WFS/);
    mockWFS([{id:"test.1"}],3);
    const fetchPage=global.fetch;
    global.fetch=async url=>{calls++;return fetchPage(url);};
    const [loaded,shared]=await Promise.all([networkData(cfg),networkData(cfg)]);
    assert.equal(calls,6); // hits, trang đầu và kiểm tra trang cuối cho mỗi lớp
    assert.equal(loaded[0],shared[0]);assert.equal(loaded[1],shared[1]);
    await networkData(cfg);assert.equal(calls,6);
    const layer=CONFIG.buildings.layer, data=Array.from({length:11},(_,i)=>({id:"D."+i}));
    mockWFS(data,3);
    assert.deepEqual(await GeoData.allFeatures(layer),data);
    mockWFS(data,3,10);
    await assert.rejects(GeoData.allFeatures(layer),/giới hạn/);
    mockWFS(data,3,0);
    await assert.rejects(GeoData.allFeatures(layer),/giới hạn/);
    mockWFS([...data,data[0]],3);
    await assert.rejects(GeoData.allFeatures(layer),/Trùng/);
    mockWFS([],3);
    assert.deepEqual(await GeoData.allFeatures(layer),[]);
    const cell=values.findIndex(v=>v>0);
    const x=west+dx*(cell%cols),y=north-dy*Math.floor(cell/cols);
    const ring=[[x,y],[x+.0001,y],[x,y+.0001],[x,y]];
    const home={id:"D.1",properties:{height_m:11},geometry:{type:"Polygon",coordinates:[ring]}};
    mockWFS([home],10);
    let result=(await BuildingScope.load()).features[0];
    assert.equal(result.properties.heightSource,"grid");
    assert.equal(result.properties.height,values[cell]/10);
    assert.deepEqual(result.geometry.coordinates,[ring]);
    CONFIG.buildings.heightField="height_m";
    result=(await BuildingScope.load()).features[0];
    assert.equal(result.properties.height,11);
    assert.equal(result.properties.heightSource,"attribute");
    console.log("WFS: giới hạn từng trang, trùng mã, dữ liệu rỗng, thiếu trang, ưu tiên chiều cao thuộc tính đều đạt.");
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
