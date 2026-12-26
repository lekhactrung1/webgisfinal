const assert=require("node:assert/strict");
const R=require("../assets/js/routing.js");
const {networkFor,routeEvidence,routeSnap}=require("./routing-audit.cjs");
const road=(coords,properties={})=>({geometry:{type:"LineString",coordinates:coords},properties});
const graph=(...rows)=>networkFor(rows,[],"motorcar",35);
const project=(lon,lat)=>[lon*Math.PI/180*6378137,Math.asinh(Math.tan(lat*Math.PI/180))*6378137];
const point=(g,p)=>R.snapPoint(g,...p,1);
const a=project(108.32,15.90),b=project(108.32,15.91);
const g=graph(road([a,b]));
assert.throws(()=>routeSnap(g,[a[0]+500,a[1]],"B"),/Điểm B .*300 m/);
// Référence PROJ geod -I +ellps=WGS84 -F %.9f, 15.90 108.32 15.91 108.32.
assert.ok(Math.abs(g.eLen[0]-1106.577143473)<.00001);
const path=R.astar(g,point(g,a),point(g,b));
assert.equal(routeEvidence(path).assumed,path.meters);
assert.equal(routeEvidence(path).missing,path.meters);
const x=[0,0],w=[-60,0],e=[60,0],s=[0,-60],n=[0,60];
for(const extra of [{},{bridge:"yes",layer:"1"},{tunnel:"yes",layer:"-1"}]){
    const cross=graph(road([w,e],extra),road([s,n]));
    assert.equal(point(cross,x).ambiguous,true);
    assert.throws(()=>routeSnap(cross,x,"A"),/Điểm A .*giao cắt/);
    assert.equal(R.astar(cross,point(cross,w),point(cross,n)),null);
}
const join=graph(road([w,x]),road([x,n]));
assert.ok(!point(join,x).ambiguous);
const one=graph(road([w,e],{"motorcar:backward":"no",maxspeed:"15"}));
assert.equal(R.astar(one,point(one,e),point(one,w)),null);
const allowed=R.astar(one,point(one,w),point(one,e));
assert.ok(Math.abs(allowed.seconds-28.8)<1e-8);
assert.deepEqual({...routeEvidence(allowed)},{assumed:0,missing:0});
const filters=graph(road([w,e],{oneway:"yes","access:forward":"no"}),
    road([s,n],{"motorcar:conditional":"no @ (Mo-Fr)"}),road([w,n],{access:"no","motorcar:forward":"yes"}));
assert.equal(filters.audit.unsupported,1);
assert.equal(filters.audit.excluded,1);
assert.deepEqual([...filters.directions],[1]);
const conditional=graph(road([w,e],{"motorcar:forward:conditional":"no @ (Mo-Fr)"}),road([s,n]));
assert.equal(conditional.audit.unsupported,1);
const conflict=graph(road([w,e],{oneway:"yes"}),road([e,w],{oneway:"yes"}));
assert.throws(()=>routeSnap(conflict,x,"B"),/trùng hình học/);
const same=graph(road([w,e],{oneway:"yes"}),road([e,w],{oneway:"-1"}));
assert.ok(!routeSnap(same,x).ambiguous);
console.log("Đạt WGS 84, chọn điểm trùng XY, một chiều theo phương tiện, điều kiện và chiều dài thiếu thông tin.");
