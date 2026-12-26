// node tests/direction-data.cjs --live
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const {GeoData,networkFor,cfg,roadDirectionEvidence}=require("./routing-audit.cjs");
const data=vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../assets/data/road-audit.js"),"utf8")+"\nROAD_REVIEW");
const ids=Object.keys(data.evidence);
assert.equal(ids.length,7);
assert.deepEqual(ids.filter(id=>data.evidence[id].kind==="lanes").sort(),["DuongGT.1682","DuongGT.244"]);
assert.equal(ids.filter(id=>data.evidence[id].kind==="roundabout").length,5);
async function live(){
    const [rows,nodes]=await Promise.all([cfg.roadLayer,cfg.nodeLayer].map(layer=>GeoData.allFeatures(layer)));
    const hits=rows.filter(roadDirectionEvidence);
    assert.deepEqual(Array.from(hits,r=>r.id).sort(),ids.sort());
    const graph=networkFor(rows,nodes,"motorcar",cfg.speeds.motorcar);
    const a=graph.audit;
    assert.deepEqual([a.features,a.blankOneway,a.blankSpeed,a.laneHints,a.roundaboutHints],[1745,1619,1688,2,5]);
    for(const f of hits){
        const h=roadDirectionEvidence(f),ring=h==="roundabout";
        const edges=Array.from(graph.roadIds,(road,i)=>[graph.roads[road],graph.directions[i]]).filter(([r])=>r.id===f.id);
        assert.ok(edges.length>0,f.id);
        for(const [road,direction] of edges){
            assert.equal(direction,ring?1:0,f.id);
            assert.equal(road.assumedDirection,!ring,f.id);
            assert.equal(road.directionEvidence,h);
        }
        // Các biến thể kiểm tra chỉ ở bộ nhớ. Không lưu hay gửi đến máy chủ.
        const changed=structuredClone(f);
        changed.geometry.coordinates[0].reverse();
        assert.equal(roadDirectionEvidence(changed),"",f.id);
        for(const key of ["_id",ring?"junction":"lanes_forw"]){
            const stale=structuredClone(f);delete stale.properties[key];
            assert.equal(roadDirectionEvidence(stale),"",f.id);
        }
        const explicit=structuredClone(f);explicit.properties.oneway="yes";
        assert.equal(roadDirectionEvidence(explicit),"",f.id);
    }
    console.log("WFS đạt 7/7 hồ sơ chiều, từ chối bằng chứng cũ khi đổi thuộc tính hoặc hình học.");
}
if(process.argv.includes("--live"))live().catch(e=>{console.error(e);process.exitCode=1;});
