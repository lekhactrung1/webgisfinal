// Chỉ dùng hình học giả lập trong bộ kiểm thử, không ghi vào GeoServer.
const assert=require("node:assert/strict"),R=require("../assets/js/routing.js");
const {networkFor}=require("./routing-audit.cjs");
const road=(coordinates,properties={})=>({geometry:{type:"LineString",coordinates},properties});
const nut=coordinates=>({geometry:{type:"Point",coordinates}});
const graph=(rows,nodes=[],mode="motorcycle")=>networkFor(rows,nodes,mode,30);
const pt=(g,p)=>R.snapPoint(g,...p,0.01);
const path=(g,a,b)=>R.astar(g,pt(g,a),pt(g,b));
const x=[0,0],w=[-60,0],e=[60,0],s=[0,-60],n=[0,60];
for(const cross of [[road([w,e]),road([s,n])],[road([w,x,e]),road([s,x,n])]]){
    assert.equal(path(graph(cross),w,n),null);
    assert.ok(path(graph(cross,[nut(x)]),w,n));
}
assert.equal(path(graph([road([w,e]),road([[0,1],n])],[nut(x)]),w,n),null);
assert.equal(path(graph([road([w,e]),road([s,n])],[nut([1,1])]),w,n),null);
// PROJ geod -I +ellps=WGS84 sau khi nghịch chiếu hai đoạn 60 đơn vị EPSG:3857.
assert.ok(Math.abs(path(graph([road([w,e]),road([x,n])]),w,n).meters-119.5983371997)<1e-7);
assert.equal(path(graph([road([w,x],{layer:1}),road([x,n])],[nut(x)]),w,n),null);
for(const props of [{bridge:"yes",layer:"2"},{tunnel:"yes",layer:"-1"},{bridge:"viaduct"},{tunnel:"yes",layer:0}]){
    const parts=[road([w,x],props),road([x,e],props),road([s,x]),road([x,n])];
    const g=graph(parts,[nut(x)]);
    assert.equal(path(g,w,n),null);
    assert.ok(path(g,w,e)&&path(g,s,n));
    assert.equal(g.audit.separated,1);
    assert.equal(g.audit.components,2);
    assert.ok(path(graph([parts[0],road([x,e])]),w,e));
    assert.equal(path(graph([parts[0],road([x,e],{...props,access:"no"}),parts[2]]),w,s),null);
}
const reverse=graph([road([w,e],{oneway:"-1"})]);
assert.ok(path(reverse,e,w));assert.equal(path(reverse,w,e),null);
const rows=[{access:"private"},{access:"no"},{motor_vehi:"no"},{highway:"construction"},
    {motorcycle:"no"},{oneway:"reversible"},{highway:"footway"},{motorcar:"destination"},
    {junction:"roundabout"},{junction:"roundabout",oneway:0},{oneway:" YES ","oneway:motorcycle":"no"}]
    .map((properties,i)=>road([[0,i*10],[100,i*10]],properties));
assert.deepEqual([...graph(rows).directions],[0,1,0,0]);
assert.deepEqual([...graph(rows,[],"motorcar").directions],[0,1,0,1]);
assert.deepEqual([...graph(rows,[],"foot").directions],new Array(8).fill(0));
assert.ok(path(graph([road([w,e],{access:"no",motorcycle:"yes"})]),e,w));

// Dijkstra độc lập O(V²) đọc từng cạnh gốc, không dùng CSR, cận dưới hoặc đống của A*.
function reference(g,a,b,fast,closed){
    const N=g.nodeCount,start=N,end=N+1,adj=Array.from({length:N+2},()=>[]);
    const add=(u,v,d)=>adj[u].push([v,d]),cost=fast?g.seconds:g.eLen;
    for(let i=0;i<g.edgeCount;i++){
        const u=g.eFrom[i],v=g.eTo[i],d=g.directions[i],l=cost[i],open=!closed.has(i);
        if(open&&d>=0)add(u,v,l);
        if(open&&d<=0)add(v,u,l);
        if(i===a.edge){
            if((open&&d<=0)||!a.t)add(start,u,a.t*l);
            if((open&&d>=0)||a.t===1)add(start,v,(1-a.t)*l);
            if(open&&i===b.edge&&(b.t-a.t)*d>=0)add(start,end,Math.abs(b.t-a.t)*l);
        }
        if(i===b.edge){
            if((open&&d>=0)||!b.t)add(u,end,b.t*l);
            if((open&&d<=0)||b.t===1)add(v,end,(1-b.t)*l);
        }
    }
    const dist=adj.map(()=>Infinity),seen=new Set();
    dist[start]=0;
    for(;;){
        let u=-1;
        for(let i=0;i<adj.length;i++)if(!seen.has(i)&&dist[i]<(u<0?Infinity:dist[u]))u=i;
        if(u===end||u<0)return dist[end];
        seen.add(u);
        for(const [v,d] of adj[u])dist[v]=Math.min(dist[v],dist[u]+d);
    }
}
const lines=[];
for(let i=0;i<4;i++)for(let j=0;j<4;j++){
    const p=[i*100,1790000+j*100];
    if(i<3)lines.push([p,[p[0]+100,p[1]]]);
    if(j<3)lines.push([p,[p[0],p[1]+100]]);
}
const g=R.buildGraph(lines,[],{directions:lines.map((_,i)=>[1,0,0,-1,0][i%5]),roads:lines.map((_,i)=>({speed:10+i}))});
const at=(edge,t)=>({edge,t,x:lines[edge][0][0]*(1-t)+lines[edge][1][0]*t,y:lines[edge][0][1]*(1-t)+lines[edge][1][1]*t});
let count=0;
for(let i=0;i<lines.length;i++)for(let j=0;j<lines.length;j++)for(const fast of [false,true]){
    const a=at(i,[0,.2,.3,1][j%4]),b=at(j,[.8,1,.1,0][i%4]);
    const closed=new Set((i+j)%3===0?[i]:[Math.abs(i-j)]);
    const expected=reference(g,a,b,fast,closed);
    const best=R.astar(g,a,b,fast,closed),value=best?(fast?best.seconds:best.meters):Infinity;
    assert.ok(value===expected||Math.abs(expected-value)<1e-7);
    if(best)assert.ok(best.edges.every(e=>!closed.has(e)));
    if(!fast){
        const {meters}=R.destinationCost(g,a,b,R.distancesFrom(g,a,Infinity,closed));
        assert.ok(meters===expected||Math.abs(expected-meters)<1e-7);
    }
    count++;
}
const dup=R.buildGraph([[w,x],[w,x],[x,e],[x,e],[w,n,e]],[]);
const routes=R.journeys(dup,[pt(dup,w),pt(dup,e)]);
assert.equal(routes.length,2);
assert.ok(routes[0].meters<routes[1].meters);
console.log("Đạt kiểm tra tầng, cấm đường, chiều đi, tuyến trùng và "+count+" đối chiếu A* với Dijkstra độc lập.");
