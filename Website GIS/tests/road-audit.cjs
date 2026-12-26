// node tests/road-audit.cjs [--live] — dữ liệu đóng gói và WFS chỉ đọc.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const R=require("../assets/js/routing.js");
const src=fs.readFileSync(path.join(__dirname,"../assets/data/road-audit.js"),"utf8");
const sites=structuredClone(vm.runInNewContext(src+"\nROAD_REVIEW.sites"));
const priority=new Set([1,9,11,21,25,46,51,58,63,67,71]);
const modes=["motorcycle","motorcar","foot"];
const rounded=p=>p.map(x=>+x.toFixed(4));
const key=p=>p.join(",");
const fid=id=>"DuongGT."+id;
const classes={ordinary:[null],bridge:["1","2"],tunnel:["-1"]};
const signature=groups=>groups.map(ids=>ids.slice().sort().join("+")).sort();
function levels(site){
    if(!priority.has(site.id))return [site.lines.map(l=>l[0])];
    return [true,false].map(normal=>site.lines.filter(l=>(l[1]==="ordinary")===normal).map(l=>l[0]));
}
// Kỳ vọng từ các thẻ DuongGT trước khi lọc. Không lấy kết quả thuật toán làm chuẩn.
function expected(site,mode){
    const car=mode==="motorcar",id=site.id;
    if(id===2)return {groups:[],label:"Loại khỏi mạng"};
    if(car&&id===53)return {groups:[[fid(28)]],label:"Chỉ còn một tầng"};
    if(car&&id===71)return {groups:[[fid(58),fid(65)]],label:"Chỉ còn một tầng"};
    return {groups:levels(site),label:priority.has(id)?"Tách tầng":"Nối theo đầu mút"};
}
function checkSites(){
    assert.deepEqual(sites.map(p=>p.id),Array.from({length:76},(_,i)=>i+1));
    assert.equal(new Set(sites.map(p=>key(p.xy))).size,76);
    assert.equal(new Set(sites.flatMap(p=>p.lines.map(l=>l[0]))).size,139);
    assert.equal(new Set(sites.flatMap(p=>p.ways)).size,107);
    assert.equal(new Set(sites.filter(p=>p.shared).map(p=>p.shared)).size,65);
    for(const site of sites){
        const {id,lines,xy,ways,shared}=site,msg="Vị trí "+id;
        assert.equal(site.priority,priority.has(id),msg);
        if(id===53){
            assert.match(site.notice,/^https:\/\/baodanang\.vn\//);
            assert.match(site.flag,/10 tấn/);
        }
        assert.deepEqual(site.verdict,modes.map(mode=>expected(site,mode).label),msg);
        assert.equal(lines.filter(l=>l[1]!=="ordinary").length,site.priority?2:1,msg);
        assert.equal(new Set(lines.map(l=>l[0])).size,lines.length,msg);
        assert.deepEqual([...new Set(lines.map(l=>l[3]))].sort(),ways.slice().sort(),msg);
        const at=key(rounded(xy));
        for(const [fid,type,line,way,level] of lines){
            assert.ok(/^DuongGT\.\d+$/.test(fid)&&Number.isSafeInteger(way)&&way>0,msg);
            assert.ok(classes[type]?.includes(level),msg);
            assert.ok(line.length>=2&&line.every(p=>p.length===2&&p.every(Number.isFinite)),msg);
            assert.equal([line[0],line.at(-1)].filter(p=>key(p)===at).length,1,msg);
        }
        if(site.priority){
            assert.equal(shared,null,msg);
            assert.equal(lines.length,4,msg);
            assert.equal(ways.length,2,msg);
            for(const way of ways){
                const pair=lines.filter(l=>l[3]===way);
                assert.equal(pair.length,2,msg);
                assert.equal(pair[0][1],pair[1][1],msg);
                assert.equal(pair[0][4],pair[1][4],msg);
                assert.equal(pair.filter(l=>key(l[2][0])===at).length,1,msg);
            }
        }else assert.ok(Number.isSafeInteger(shared)&&shared>0,msg);
        // Hình học đóng gói được làm tròn 4 chữ số. Chỉ xét tầng trước khi lọc phương tiện.
        const roads=lines.map(([id,type,,,level])=>({id,structure:type==="ordinary"?"":type,level:type==="ordinary"?0:type+":"+level}));
        const graph=R.buildGraph(lines.map(l=>l[2]),[rounded(xy)],{roads});
        assert.deepEqual(signature(incident(graph,at).map(g=>g.map(e=>e.id))),signature(levels(site)),msg);
    }
    console.log("76 vị trí đóng gói đạt kiểm tra hình học, 11 giao cắt tách tầng, 65 đầu công trình và phân loại 3 phương tiện.");
}
function incident(graph,at){
    const groups=new Map();
    for(let u=0;u<graph.nodeCount;u++)if(key([graph.nx[u],graph.ny[u]])===at)groups.set(u,[]);
    for(let e=0;e<graph.edgeCount;e++){
        const id=graph.roads[graph.roadIds[e]].id,d=graph.directions[e];
        groups.get(graph.eFrom[e])?.push({id,enter:d<=0,exit:d>=0});
        groups.get(graph.eTo[e])?.push({id,enter:d>=0,exit:d<=0});
    }
    return [...groups.values()];
}
async function live(){
    const {GeoData,networkFor,cfg,routeSnap}=require("./routing-audit.cjs");
    const [rows,nodes]=await Promise.all([cfg.roadLayer,cfg.nodeLayer].map(layer=>GeoData.allFeatures(layer)));
    const roads=new Map(rows.map(f=>[f.id,f]));
    for(const site of sites){
        const k=key(site.xy);
        assert.equal(nodes.filter(f=>key(f.geometry.coordinates)===k).length,1,"NutGT "+site.id);
        for(const [id,type,line,way,level] of site.lines){
            const f=roads.get(id),p=f?.properties;
            assert.equal(p?._id,"way/"+way,id);
            assert.equal(p.bridge?"bridge":p.tunnel?"tunnel":"ordinary",type,id);
            assert.equal(p.layer||null,level,id);
            const parts=f.geometry.type==="LineString"?[f.geometry.coordinates]:f.geometry.coordinates;
            assert.ok(parts.some(a=>(key(a[0])===k||key(a.at(-1))===k)&&JSON.stringify(a.map(rounded))===JSON.stringify(line)),id);
        }
    }
    for(const mode of modes){
        const graph=networkFor(rows,nodes,mode,cfg.speeds[mode]);
        assert.equal(!!graph.audit.oldBridgeConflict,mode==="motorcar");
        for(const site of sites){
            const msg=mode+" #"+site.id;
            const groups=incident(graph,key(site.xy)),want=expected(site,mode);
            assert.deepEqual(signature(groups.map(g=>g.map(e=>e.id))),signature(want.groups),msg);
            if(site.priority&&groups.length===2){
                // Tại giao cắt, không được chọn ngầm tầng trên hay tầng dưới.
                assert.equal(R.snapPoint(graph,...site.xy,1)?.ambiguous,true,msg);
                assert.throws(()=>routeSnap(graph,site.xy),/nhiều cách gắn/,msg);
            }
            const links=groups.flatMap(g=>g.flatMap(a=>g.filter(b=>a.id!==b.id&&a.enter&&b.exit).map(b=>a.id+">"+b.id)));
            const oneWay=mode!=="foot"&&[44,45].includes(site.id);
            if(oneWay)assert.deepEqual(links,[site.id===44?"DuongGT.1702>DuongGT.1700":"DuongGT.1701>DuongGT.1703"],msg);
            else assert.equal(links.length,want.groups.reduce((s,g)=>s+g.length*(g.length-1),0),msg);
        }
        console.log(mode+" đạt 76/76 đối chiếu nút và chiều trên WFS.");
        if(mode==="motorcycle"){
            // Tọa độ đọc từ hai điểm đã chọn trên Edge, bên dưới và trên cầu Câu Lâu.
            const xy=(lon,lat)=>[6378137*lon*Math.PI/180,6378137*Math.asinh(Math.tan(lat*Math.PI/180))];
            const a=routeSnap(graph,xy(108.27178,15.86418)),b=routeSnap(graph,xy(108.27185,15.86508));
            assert.deepEqual([a,b].map(p=>graph.roads[graph.roadIds[p.edge]].id),[fid(1),fid(58)]);
            const ref=R.destinationCost(graph,a,b,R.distancesFrom(graph,a)).meters;
            const paths=R.journeys(graph,[a,b]);
            assert.equal(paths.length,3);
            assert.ok(Math.abs(ref-paths[0].meters)<1e-6);
            assert.ok(Math.abs(ref-4404.6)<1,"Kiểm tra lại mạng ở cầu Câu Lâu nếu dữ liệu đã đổi");
            for(const path of paths){
                const ids=path.segments.map(x=>x.road.id);
                assert.ok(ids.some(id=>![fid(1),fid(7),fid(2),fid(58)].includes(id)));
                assert.ok(path.meters>=ref-1e-6);
            }
            console.log("Cầu Câu Lâu, độ dài ba phương án (m)",paths.map(p=>Math.round(p.meters)));
        }
    }
}
checkSites();
if(process.argv.includes("--live"))live().catch(e=>{console.error(e);process.exitCode=1;});
