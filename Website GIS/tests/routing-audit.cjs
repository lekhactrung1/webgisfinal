// node tests/routing-audit.cjs --live   (chỉ đọc, GeoServer cục bộ)
const assert = require("node:assert/strict");
const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const R = require("../assets/js/routing.js");
const ctx = vm.createContext({window:{}, location:{protocol:"file:"}, RoadRouter:R, URLSearchParams,
    fetch, AbortSignal, DOMParser:class {
        parseFromString(xml) {
            const hits = xml.match(/\bnumberMatched="(\d+)"/)?.[1];
            return {documentElement:{getAttribute:name=>name==="numberMatched" ? hits : null}};
        }
    }
});
vm.runInContext(fs.readFileSync(path.join(__dirname,"../assets/data/road-audit.js"),"utf8"),ctx);
for(const name of ["config","data","journeys"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,"../assets/js/"+name+".js"),"utf8"),ctx);
}
const {GeoData,networkFor,cfg} = vm.runInContext("({GeoData,networkFor,cfg:CONFIG.routing})",ctx);
module.exports={networkFor,cfg,GeoData,...vm.runInContext("({routeEvidence,routeSnap,roadDirectionEvidence})",ctx)};

// Đối chiếu độc lập theo thời gian bằng thư giãn cạnh với hàng đợi FIFO.
// Dựng cung từ hai đầu và chiều của từng cạnh, không dùng CSR hoặc hàm chi phí A*.
function timeReference(g){
    const out=Array.from({length:g.nodeCount},()=>[]);
    for(let e=0;e<g.edgeCount;e++){
        const a=g.eFrom[e],b=g.eTo[e],d=g.directions[e];
        if(d>=0)out[a].push([b,e]);
        if(d<=0)out[b].push([a,e]);
    }
    return (p,q,closed)=>{
        const d=new Float64Array(g.nodeCount).fill(Infinity),pending=new Uint8Array(d.length),queue=[];
        const update=(u,x)=>{
            if(x>=d[u])return;
            d[u]=x;
            if(!pending[u]){pending[u]=1;queue.push(u);}
        };
        const a=p.edge,b=q.edge;
        const seconds=i=>3.6*g.eLen[i]/g.roads[g.roadIds[i]].speed;
        if(p.t===0||(!closed.has(a)&&g.directions[a]<=0))update(g.eFrom[a],p.t*seconds(a));
        if(p.t===1||(!closed.has(a)&&g.directions[a]>=0))update(g.eTo[a],(1-p.t)*seconds(a));
        for(let i=0;i<queue.length;i++){
            const u=queue[i];pending[u]=0;
            for(const [v,e] of out[u])if(!closed.has(e))update(v,d[u]+seconds(e));
        }
        return Math.min(
            a===b&&!closed.has(a)&&g.directions[a]*(q.t-p.t)>=0?seconds(a)*Math.abs(q.t-p.t):Infinity,
            q.t===0||(!closed.has(b)&&g.directions[b]>=0)?d[g.eFrom[b]]+q.t*seconds(b):Infinity,
            q.t===1||(!closed.has(b)&&g.directions[b]<=0)?d[g.eTo[b]]+(1-q.t)*seconds(b):Infinity);
    };
}
function inspect(g) {
    const components=[], marked=new Uint8Array(g.nodeCount);
    let sourceNodes=0, sinkNodes=0;
    for(let i=0;i<g.nodeCount;i++){
        if(!g.incoming[i].length)sourceNodes++;
        if(g.adjStart[i]===g.adjStart[i+1])sinkNodes++;
        if(marked[i])continue;
        const todo=[i]; marked[i]=1;
        const add=v=>{if(!marked[v]){marked[v]=1;todo.push(v);}};
        for(let j=0;j<todo.length;j++){
            const u=todo[j];
            for(let k=g.adjStart[u];k<g.adjStart[u+1];k++)add(g.adjTo[k]);
            for(const e of g.incoming[u])add(g.eFrom[e]===u?g.eTo[e]:g.eFrom[e]);
        }
        components.push(todo.length);
    }
    assert.ok(g.eLen.every(x=>Number.isFinite(x)&&x>0));
    assert.ok(g.seconds.every(x=>Number.isFinite(x)&&x>0));
    assert.equal(components.length,g.audit.components);
    let comparisons=0,reachable=0;
    const between=(e,t)=>{
        const u=g.eFrom[e],v=g.eTo[e];
        return {edge:e,t,x:g.nx[u]+t*(g.nx[v]-g.nx[u]),y:g.ny[u]+t*(g.ny[v]-g.ny[u])};
    };
    const timeCheck=timeReference(g);
    for(let i=0;i<40;i++){
        const a=between((i*1337+17)%g.edgeCount,.37),b=between((i*173+53)%g.edgeCount,.79);
        const expected=R.destinationCost(g,a,b,R.distancesFrom(g,a)).meters;
        const result=R.astar(g,a,b),actual=result?.meters??Infinity;
        assert.ok(actual===expected||Math.abs(expected-actual)<1e-6);
        const blocked=new Set(i%2&&result?.edges.length?[result.edges[Math.floor(result.edges.length/2)]]:[]);
        const ref=timeCheck(a,b,blocked),fast=R.astar(g,a,b,true,blocked);
        const time=fast?.seconds??Infinity;
        assert.ok(time===ref||Math.abs(time-ref)<1e-6);
        assert.ok(!fast||fast.edges.every(e=>!blocked.has(e)));
        if(result){
            if(reachable===0){
                const choices=R.journeys(g,[a,b]);
                assert.ok(choices.length>=1&&choices.length<=3);
                assert.ok(Math.abs(choices[0].meters-expected)<1e-6);
            }
            reachable++;
        }
        comparisons++;
    }
    return {parts:g.roads.length,nodes:g.nodeCount,edges:g.edgeCount,oneway:g.directions.filter(d=>d!==0).length,
        weakComponents:components.length,largest:Math.max(...components),sourceNodes,sinkNodes,comparisons,timeChecks:comparisons,reachable};
}
async function live(){
    const [rows,nodes] = await Promise.all([cfg.roadLayer,cfg.nodeLayer].map(layer=>GeoData.allFeatures(layer)));
    const tally={};
    for(const k of ["oneway","bridge","tunnel","layer","junction","access","motorcar","motorcycle","maxspeed"]){
        tally[k]={};for(const f of rows){const v=f.properties[k]||"trống";tally[k][v]=(tally[k][v]||0)+1;}
    }
    const points=new Map();
    for(const f of rows)for(const line of f.geometry.type==="LineString"?[f.geometry.coordinates]:f.geometry.coordinates)for(const [j,p] of line.entries()){
        const key=String(p),a=points.get(key)||[];
        a.push({end:!j||j===line.length-1,grade:f.properties.layer||"0",id:f.id});
        points.set(key,a);
    }
    const joints=[...points.values()].filter(a=>new Set(a.map(p=>p.id)).size>1);
    const transitions=joints.filter(a=>new Set(a.map(p=>p.grade)).size>1);
    console.log(JSON.stringify({roads:rows.length,nodes:nodes.length,nodeFields:Object.keys(nodes[0]?.properties||{}),
        tally,joints:joints.length,interiorOnly:joints.filter(a=>a.every(p=>!p.end)).length,
        transitions:transitions.length,transitionsAllEnds:transitions.filter(a=>a.every(p=>p.end)).length,
        nodesOnVertex:nodes.filter(n=>points.has(String(n.geometry.coordinates))).length}));
    for(const [mode,speed] of Object.entries(cfg.speeds)){
        const g=networkFor(rows,nodes,mode,speed);
        console.log(mode,JSON.stringify(inspect(g)),JSON.stringify(g.audit||{}));
    }
}
if(require.main===module) {
    if(process.argv.includes("--live")) live().catch(e=>{console.error(e);process.exitCode=1;});
    else console.log("Kiểm tra GeoServer cục bộ bằng node tests/routing-audit.cjs --live");
}
