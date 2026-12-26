const fs=require("fs"),vm=require("vm"),path=require("path"),assert=require("node:assert/strict");
for(const f of ["js/ol","vendor/turf.min","js/spatial"])vm.runInThisContext(fs.readFileSync(path.join(__dirname,"../assets/"+f+".js"),"utf8"));
const feature=(geom,id)=>{const f=new ol.Feature(geom);f.setId(id);return f};
(async()=>{
 const ring=(a,b)=>[[a,a],[b,a],[b,b],[a,b],[a,a]];
 const shape=new ol.geom.Polygon([ring(0,100),ring(25,75)]);
 const line=(y,id)=>feature(new ol.geom.LineString([[-100,y],[200,y]]),id);
 const index=await Spatial.create({homes:[feature(new ol.geom.MultiPolygon([[ring(5,10)],[ring(85,90)]]),1)],
 schools:[[0,0],[10,10],[50,50],[200,200],[10,10]].map((p,i)=>feature(new ol.geom.Point(p),i===4?1:i)),
 health:[],roads:[line(50,1),line(50,1)],rivers:[line(0,2)]});
 const r=index.query(shape);
 assert.equal(r.values.homes,1);assert.equal(r.values.schools,2);assert.equal(r.values.health,0);
 assert.ok(Math.abs(r.values.roads-50)<.1);assert.ok(Math.abs(r.values.rivers-100)<.2);
 assert.ok(Math.abs(r.area-7500)<20);assert.ok(Math.abs(r.perimeter-600)<1);
 assert.equal(Spatial.geojson(r).features.length,6);
 assert.equal(r.selected.roads[0].getGeometry().getCoordinates().length,2);
 assert.ok(Math.abs(index.query().values.roads-300)<.5);
 const b=Spatial.buffer(new ol.geom.Point(ol.proj.fromLonLat([108.26,15.88])),500);
 assert.ok(Math.abs(ol.sphere.getArea(b)/(Math.PI*500**2)-1)<.001);
 assert.equal(index.nearest([30,48],["roads"],5).k,"roads");
 console.log("Đạt: biên, lỗ, đoạn cắt, đa phần, trùng ID, lớp rỗng, m², chu vi, đệm 500 m, GeoJSON.");
})().catch(e=>{console.error(e);process.exitCode=1});
