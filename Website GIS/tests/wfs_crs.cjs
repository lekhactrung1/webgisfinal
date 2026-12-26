const {test}=require("node:test"), assert=require("node:assert/strict");
const vm=require("node:vm"), fs=require("node:fs");
const src=fs.readFileSync(require.resolve("../assets/js/data.js"),"utf8");
function fixture(axes,ids=[0,"F.1"]){
    const ctx={
        CONFIG:{wfsUrl:"http://localhost/wfs",facilityBounds:{},buildings:{layer:"homes"}},
        URLSearchParams,AbortSignal,
        DOMParser:class {parseFromString(){return {documentElement:{getAttribute:()=>"2"}};}},
        fetch:async url=>{
            const q=new URL(url).searchParams;
            if(q.get("resultType")==="hits")return new Response("");
            const i=Number(q.get("startIndex"));
            return Response.json({crs:i<2?{type:"name",properties:{name:axes[i]}}:null,
                features:i<2?[{id:ids[i]}]:[]});
        }
    };
    return vm.runInNewContext(src+"\nGeoData",ctx);
}
test("WFS kiểm tra CRS từng trang, phân biệt độ với mét, chấp nhận FID 0",async()=>{
    const meters="urn:ogc:def:crs:EPSG::3857", degrees="urn:ogc:def:crs:EPSG::4326";
    const rows=await fixture([meters,"EPSG:3857"]).allFeatures("roads");
    assert.equal(rows.length,2);
    assert.equal(rows[0].id,0);
    for(const crs of [[degrees,meters],[meters,degrees],[meters,""]])
        await assert.rejects(fixture(crs).allFeatures("roads"),/Sai hệ tọa độ/);
    await assert.rejects(fixture([meters,meters],[1,"1"]).allFeatures("roads"),/Trùng/);
    const opt={srsName:"urn:ogc:def:crs:OGC:1.3:CRS84"};
    assert.equal((await fixture([degrees,opt.srsName]).allFeatures("homes",opt)).length,2);
    await assert.rejects(fixture([meters,degrees]).allFeatures("homes",opt),/Sai hệ tọa độ/);
});
