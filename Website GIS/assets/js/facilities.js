// Tính khoảng cách từ điểm xuất phát đến tất cả cơ sở bằng một lần chạy Dijkstra.
async function nearestFacility(graph, origin, layer) {
    const features = await GeoData.facilityList(layer);
    const sample = features.find(f => f.properties);
    const fields = CONFIG.facilityNames[layer] || Object.keys(sample?.properties || {})
        .filter(key => /^(ten|name)|name$/.test(GeoData.normalized(key)));
    const tree = RoadRouter.distancesFrom(graph, origin);
    let best = null, ambiguousCount=0; const ranked=[];
    for (const feature of features) {
        let candidate=null; for (const coordinate of GeoData.locations(feature)) {
            const snap = RoadRouter.snapPoint(graph, ...coordinate.slice(0,2), CONFIG.routing.maxClickMeters);
            if (!snap) continue;
            if(snap.ambiguous){ambiguousCount++;continue;}
            const {meters} = RoadRouter.destinationCost(graph, origin, snap, tree);
            if (!Number.isFinite(meters) || (candidate && candidate.meters <= meters)) continue;
            candidate = {coordinate, snap, meters, name: GeoData.nameOf(feature, fields)};
        }
        if(candidate) ranked.push(candidate);
    }
    ranked.sort((a,b)=>a.meters-b.meters);
    best=ranked[0];
    if (!best) throw new Error("Không có cơ sở nối với điểm xuất phát trên mạng đường.");
    best.ambiguousCount=ambiguousCount;
    best.ranking=ranked.slice(0,3).map(x=>({name:x.name,meters:x.meters,link:x.snap.meters})); best.path = RoadRouter.shortestPath(graph, origin, best.snap, tree);
    return best;
}
