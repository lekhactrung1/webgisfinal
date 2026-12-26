const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
for(const file of ["js/ol","data/sentinel-20261207","js/imagery"])
    vm.runInThisContext(fs.readFileSync(require.resolve("../assets/"+file+".js"),"utf8"),{filename:file});
const bytes=Buffer.from(DIENBAN_S2.webp,"base64");
assert.equal(bytes.toString("ascii",8,16),"WEBPVP8X");
assert.equal(bytes.readUIntLE(24,3)+1,4096);
assert.equal(bytes.readUIntLE(27,3)+1,4096);
assert.ok(bytes[20]&16,"Thiếu kênh alpha ở rìa khung");
const select=new EventTarget(),base=SatelliteImagery.create(select,{},new URLSearchParams(),()=>{});
assert.equal(base.get("imagery"),"auto");
const scene=SatelliteImagery.region(base,m=>assert.fail(m));
const [sea,wide,detail]=scene.layer.getLayers().getArray();
assert.deepEqual(sea.getExtent(),wide.getExtent());
assert.equal(DIENBAN_S2.sea.grid.length,64);
assert.ok(DIENBAN_S2.sea.grid.every(row=>/^[01]{90}$/.test(row)));
const ocean=Buffer.from(DIENBAN_S2.sea.webp,"base64");
assert.equal(ocean.readUIntLE(24,3)+1,2700);
assert.equal(ocean.readUIntLE(27,3)+1,1920);
assert.ok(ocean[20]&16);
const [w,s,e,n]=detail.getSource().getImageExtent();
assert.deepEqual([w,s,e,n],[12035000,1774000,12077000,1816000]);
assert.deepEqual(wide.getExtent(),[12018000,1766000,12108000,1830000]);
const overview=Buffer.from(DIENBAN_S2.overview.webp,"base64");
assert.equal(overview.readUIntLE(24,3)+1,2700);
assert.equal(overview.readUIntLE(27,3)+1,1920);
assert.ok(overview[20]&16);
for(const [id,image] of [["dienban-s2-sea",sea],["dienban-s2-wide",wide],["dienban-s2",detail]]){
    const src=scene.sources[id];
    assert.equal(src.type,"image");
    const [x1,y1,x2,y2]=image.getSource().getImageExtent();
    for(const [i,p] of [[x1,y2],[x2,y2],[x2,y1],[x1,y1]].entries()){
        const xy=ol.proj.fromLonLat(src.coordinates[i]);
        assert.ok(Math.hypot(xy[0]-p[0],xy[1]-p[1])<1e-6);
    }
}
for(const point of [[108.30,16.115],[108.53,15.95],[108.48,15.97]]){
    assert.ok(ol.extent.containsCoordinate(ol.extent.buffer(wide.getExtent(),-6400),ol.proj.fromLonLat(point)));
}
// Dải ngoài cùng 3 km chuyển sang nền thế giới. Hai khu vực phải ở phần đục hoàn toàn.
for(const point of [[108.29,15.96],[108.326,15.927],[108.35,15.90],[108.255,16.024]]){
    const [x,y]=ol.proj.fromLonLat(point);
    assert.ok(x>w+3000&&x<e-3000&&y>s+3000&&y<n-3000);
    const mix=z=>scene.weights(z,[x-500,y-500,x+500,y+500],new Set());
    for(const z of [11,12.3,13.3,14])assert.equal(mix(z)["dienban-s2"],1);
    assert.ok(mix(14.3)["dienban-s2"]>mix(15)["dienban-s2"]);
    for(const z of [15.25,17,19])assert.equal(mix(z)["dienban-s2"],undefined);
}
const view=new ol.View({zoom:13,center:ol.proj.fromLonLat([108.27,15.885])});
scene.connect({getView:()=>view,getSize:()=>[1100,640],on(){}});
assert.equal(scene.layer.getVisible(),true);
view.setZoom(17);
assert.equal(scene.layer.getVisible(),false);
view.setCenter(ol.proj.fromLonLat([108.329,15.922]));
assert.equal(detail.getVisible(),false);
assert.equal(sea.getVisible(),true);
scene.layer.set("printZoom",13);
assert.equal(detail.getVisible(),true);
scene.layer.unset("printZoom");
assert.equal(detail.getVisible(),false);
const switchTo=value=>{select.value=value;select.dispatchEvent(new Event("change"));};
switchTo("sentinel");assert.equal(scene.layer.getVisible(),true);
assert.equal(detail.getVisible(),true);
assert.equal(sea.getVisible(),false);
view.setZoom(4);assert.equal(scene.layer.getVisible(),false);
view.setZoom(13);
for(const v of ["live","wayback"]){switchTo(v);assert.equal(scene.layer.getVisible(),false);}
switchTo("auto");assert.equal(scene.layer.getVisible(),true);
base.setVisible(false);assert.equal(scene.layer.getVisible(),false);
base.setVisible(true);
view.setCenter(ol.proj.fromLonLat([108.55,15.95]));view.setZoom(16);
assert.equal(scene.layer.getVisible(),true);
view.setCenter(ol.proj.fromLonLat([105,21]));assert.equal(scene.layer.getVisible(),false);
for(const src of Object.values(scene.sources))URL.revokeObjectURL(src.url);
console.log("Sentinel-2C: 3 lớp khớp góc EPSG:3857, chuyển theo tỷ lệ, chi tiết ven bờ, ngoài khơi, bản in.");
