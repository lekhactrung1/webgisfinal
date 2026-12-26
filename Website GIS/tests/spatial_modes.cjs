// Hình học tổng hợp chỉ dùng trong kiểm thử. Chạy bằng node tests/spatial_modes.cjs.
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),assert=require("node:assert/strict");
for(const f of ["js/ol","vendor/turf.min","js/spatial"])
    vm.runInThisContext(fs.readFileSync(path.join(__dirname,"../assets/"+f+".js"),"utf8"));
const feature=(g,id)=>{const f=new ol.Feature(g);f.setId(id);return f;};
const rect=(x,y,w,h=w)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const polygon=(...rings)=>new ol.geom.Polygon(rings);
const home=(id,...rings)=>feature(polygon(...rings),id);
const multi=(id,...parts)=>feature(new ol.geom.MultiPolygon(parts),id);
const line=(id,...coords)=>feature(new ol.geom.LineString(coords),id);
const ids=(r,k="homes")=>r.selected[k].map(f=>f.getId()).sort();
const check=(actual,expected,tol=1e-6)=>assert.ok(Math.abs(actual-expected)<=tol,actual+" ≠ "+expected);
(async()=>{
    const outer=rect(0,0,100),hole=rect(30,30,40),shape=polygon(outer,hole);
    const db=await Spatial.create({homes:[
        home("inside",rect(5,5,10)),home("partial",rect(95,5,30)),home("touch",rect(100,5,4)),
        home("inHole",rect(32,32,10)),home("holeEdge",rect(30,40,8)),home("coversHole",rect(20,20,60)),
        home("matchingHole",rect(20,20,60),hole.slice().reverse()),
        multi("far",[rect(5,5,10)],[rect(150,150,10)]),
        multi("weighted",[rect(5,5,16)],[rect(150,150,1)]),
        home("outside",rect(-50,-50,200),rect(-5,-5,110))
    ],schools:[
        feature(new ol.geom.MultiPoint([[0,0],[200,0]]),"many"),
        feature(new ol.geom.Point([30,45]),"onHole"),feature(new ol.geom.Point([50,45]),"inHole")
    ]});
    const a=db.query(shape),b=db.query(shape,"within"),c=db.query(shape,"centroid");
    assert.deepEqual(ids(a),["coversHole","far","holeEdge","inside","matchingHole","partial","touch","weighted"]);
    assert.deepEqual(ids(b),["inside","matchingHole"]);
    assert.deepEqual(ids(c),["far","inside","weighted"]); // Tâm hai phần bằng nhau ở [82.5,82.5].
    assert.deepEqual(ids(a,"schools"),["many","onHole"]);
    assert.deepEqual(ids(b,"schools"),["onHole"]);
    assert.deepEqual(ids(c,"schools"),["many","onHole"]);
    assert.equal(a.values.homes,a.counts.homes);
    assert.equal(db.query().mode,"all");
    assert.throws(()=>db.query(shape,"unknown"),/Tiêu chí/);

    const u=polygon([[0,0],[100,0],[100,100],[65,100],[65,40],[35,40],[35,100],[0,100],[0,0]]);
    const tricky=await Spatial.create({homes:[home("notch",rect(20,60,60,5)),home("surrounds",rect(-5,-5,110)),
        home("cross",rect(-5,62,110,1)),home("none",rect(45,50,3))],
        roads:[line("bar",[20,50],[80,50])]});
    assert.deepEqual(ids(tricky.query(u)),["cross","notch","surrounds"]);
    assert.equal(tricky.query(u,"within").values.homes,0);
    assert.equal(tricky.query(u,"within").counts.roads,0);
    check(tricky.query(u).values.roads,30,.05);

    const islands=new ol.geom.MultiPolygon([[outer,hole],[rect(150,0,50)]]);
    const routes=await Spatial.create({roads:[
        line("touch",[-10,10],[10,-10]),line("along",[-10,30],[120,30]),
        line("across",[-1,50],[220,50]),line("inner",[30,40],[30,60]),
        feature(new ol.geom.MultiLineString([[[-20,20],[-20,25]],[[120,20],[120,25]]]),"apart")
    ],homes:[multi("both",[rect(2,2,3)],[rect(154,5,3)]),home("inHole",rect(35,35,10))]});
    const r=routes.query(islands),full=routes.query(islands,"within"),center=routes.query(islands,"centroid");
    assert.deepEqual(ids(full),["both"]);
    assert.deepEqual(ids(r,"roads"),["across","along","inner","touch"]);
    assert.deepEqual(ids(full,"roads"),["inner"]);
    assert.deepEqual(ids(center,"roads"),["along","apart","inner","touch"]);
    assert.equal(r.selected.roads.find(f=>f.getId()==="touch").getGeometry().getType(),"MultiPoint");
    check(r.values.roads,230,.3);
    check(full.values.roads,20,.03);
    check(center.values.roads,120,.15);
    const output=Spatial.geojson({...center,method:"m",sources:"s",accuracy:"a"});
    assert.equal(output.metadata.mode,"centroid");
    assert.equal(output.metadata.method,"m");
    assert.equal(output.metadata.sources,"s");
    assert.equal(output.metadata.accuracy,"a");
    assert.deepEqual(output.metadata.counts,center.counts);
    assert.equal(output.features.find(f=>f.id==="apart").properties.reference_only,true);
    check(output.features.reduce((s,f)=>s+(f.properties.clipped_m||0),0),center.values.roads);
    check(output.features[0].properties.area_m2,center.area);
    check(output.features[0].properties.perimeter_m,center.perimeter);
    assert.deepEqual(output.metadata.units,{homes:"count",roads:"m"});

    const noId=()=>feature(new ol.geom.Point([10,10])),other=noId();other.set("name","other");
    const invalid=polygon([[0,0],[3,3],[0,3],[4,0],[0,0]]);
    const dedup=await Spatial.create({nodes:[noId(),noId(),other,feature(new ol.geom.Point([5,5]),1),
        feature(new ol.geom.Point([5,5]),"1"),feature(new ol.geom.Point([NaN,0]),4)],
        schools:[feature(new ol.geom.Point([5,5]),1)],homes:[feature(invalid,"bad"),feature(null,"empty")]});
    const summary=dedup.query(shape);
    assert.deepEqual(summary.values,{nodes:3,schools:1,homes:0});
    assert.deepEqual(summary.skipped,{nodes:1,schools:0,homes:2});
    assert.equal(summary.duplicates.nodes,2);assert.equal(summary.missingIds.nodes,3);
    assert.equal(other.getGeometry().getType(),"Point");
    assert.equal(Spatial.validShape(islands),true);
    assert.equal(Spatial.validShape(new ol.geom.MultiPolygon([[outer],[rect(100,100,20)]])),true);
    for(const bad of [invalid,polygon(outer,rect(150,150,10)),polygon(outer,hole,rect(40,40,5)),
        new ol.geom.MultiPolygon([[outer],[rect(100,40,20)]]),
        new ol.geom.MultiPolygon([[outer],[rect(90,90,15)]])]){
        assert.equal(Spatial.validShape(bad),false);
        assert.throws(()=>db.query(bad),/không hợp lệ/);
    }
    // Diện tích độc lập của hình chữ nhật địa lý giữa hai vĩ tuyến (mặt cầu).
    const rad=Math.PI/180,R=6371008.8;
    const block=polygon(rect(108.26,15.88,.01).map(p=>ol.proj.fromLonLat(p)));
    const expected=R**2*.01*rad*(Math.sin(15.89*rad)-Math.sin(15.88*rad));
    const measured=db.query(block);
    check(measured.area,expected,.001);
    // PROJ +proj=cea +ellps=WGS84 +lat_ts=0, hiệu hai tọa độ nhân nhau.
    check(measured.areaWgs84,1185090.93418651,.001);
    const both=new ol.geom.MultiPolygon([[rect(0,0,100),rect(25,25,50)],[rect(200,0,50)]]);
    check(db.query(both).areaWgs84,db.query(polygon(rect(0,0,100))).areaWgs84,.00001);
    check(measured.area,Spatial.measure(block).area);
    assert.deepEqual(Spatial.geojson(measured).features[0].geometry.coordinates[0][0],[108.26,15.88]);
    const [x,y]=ol.proj.fromLonLat([108.26,15.88]);
    const weighted=await Spatial.create({homes:[home("holeCentroid",rect(x,y,10),rect(x+1,y+1,4,8))]});
    const target=polygon(rect(x+5.8,y+4.9,.2));
    assert.equal(weighted.query(target,"centroid").values.homes,1);
    assert.equal(weighted.query(polygon(rect(x+4.9,y+4.9,.2)),"centroid").values.homes,0);
    assert.ok(Spatial.validShape(Spatial.buffer(new ol.geom.Point([x,y]),500)));
    console.log("Đạt: ba tiêu chí, tiếp xúc, lõm, lỗ, nhiều phần, trùng/thiếu mã, hình học lỗi, tâm có trọng số, tọa độ và số đo GeoJSON.");
})().catch(e=>{console.error(e);process.exitCode=1;});
