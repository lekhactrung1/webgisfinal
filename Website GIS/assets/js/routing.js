// ==========================================
// WEBGIS PBL4 - TÌM ĐƯỜNG NGẮN NHẤT
// Module độc lập (không phụ thuộc OpenLayers). Toạ độ vào/ra là EPSG:3857.
//
// Quy trình:
//   1. buildGraph(lines, junctions, opts) : dựng đồ thị từ các đường (và nút giao)
//   2. snapPoint(graph, x, y, maxMeters)  : đưa điểm người dùng chọn về điểm gần nhất trên đường
//   3. shortestPath(graph, snapA, snapB)  : Dijkstra, trả về { coords, meters } hoặc null
// ==========================================
(function (root) {
    "use strict";

    const EARTH_RADIUS = 6378137;
    const CELL = 100;                 // kích thước ô lưới chỉ mục không gian (đơn vị bản đồ)
    const GRID_OFFSET = 524288;       // dịch chỉ số ô để luôn dương
    const GRID_SPAN = 1048576;
    // Chỉ khử sai số số thực khi chiếu lên đoạn. Không dịch đường hay gom hai làn gần nhau.
    const EPS = 1e-6;
    const pointKey = (x,y) => Math.round(x/EPS)+","+Math.round(y/EPS);
    const validPoint = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

    // Số đơn vị EPSG:3857 ứng với 1 mét thực tế tại tung độ y (độ méo của Web Mercator)
    function unitsPerMeter(y) {
        return Math.cosh(y / EARTH_RADIUS);
    }
    // EPSG:3857 → hệ số chiều dài theo hai trục trên ellipsoid WGS 84.
    // Lấy tại trung điểm từng đoạn ngắn, giữ nguyên các đỉnh của dữ liệu nguồn.
    const flattening=1/298.257223563, ecc2=flattening*(2-flattening);
    function axes(y){
        const cos=1/unitsPerMeter(y), q=1-ecc2*(1-cos*cos);
        const east=cos/Math.sqrt(q);
        return [east,east*(1-ecc2)/q];
    }

    // ---------- Hàng đợi ưu tiên (min-heap) ----------
    function MinHeap() {
        this.keys = [];
        this.vals = [];
        this.key = 0; // khoá của phần tử vừa pop
    }
    MinHeap.prototype.size = function () { return this.keys.length; };
    MinHeap.prototype.push = function (key, val) {
        const keys = this.keys, vals = this.vals;
        let i = keys.length;
        keys.push(key);
        vals.push(val);
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (keys[parent] <= key) break;
            keys[i] = keys[parent];
            vals[i] = vals[parent];
            i = parent;
        }
        keys[i] = key;
        vals[i] = val;
    };
    MinHeap.prototype.pop = function () {
        const keys = this.keys, vals = this.vals;
        const topKey = keys[0], topVal = vals[0];
        const lastKey = keys.pop(), lastVal = vals.pop();
        const n = keys.length;
        if (n > 0) {
            let i = 0;
            for (;;) {
                let child = 2 * i + 1;
                if (child >= n) break;
                if (child + 1 < n && keys[child + 1] < keys[child]) child++;
                if (keys[child] >= lastKey) break;
                keys[i] = keys[child];
                vals[i] = vals[child];
                i = child;
            }
            keys[i] = lastKey;
            vals[i] = lastVal;
        }
        this.key = topKey;
        return topVal;
    };

    // ---------- Lưới chỉ mục không gian ----------
    function Grid() {
        this.map = new Map();
    }
    Grid.prototype.keyOf = function (cx, cy) {
        return (cx + GRID_OFFSET) * GRID_SPAN + (cy + GRID_OFFSET);
    };
    Grid.prototype.add = function (id, minX, minY, maxX, maxY) {
        const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
        const y0 = Math.floor(minY / CELL), y1 = Math.floor(maxY / CELL);
        for (let cx = x0; cx <= x1; cx++) {
            for (let cy = y0; cy <= y1; cy++) {
                const k = this.keyOf(cx, cy);
                let list = this.map.get(k);
                if (!list) { list = []; this.map.set(k, list); }
                list.push(id);
            }
        }
    };
    Grid.prototype.get = function (cx, cy) {
        return this.map.get(this.keyOf(cx, cy));
    };

    // Hình chiếu điểm (px,py) lên đoạn A-B: trả về tham số t trong [0,1]
    function projectT(px, py, ax, ay, bx, by) {
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        if (len2 === 0) return 0;
        let t = ((px - ax) * dx + (py - ay) * dy) / len2;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        return t;
    }

    // ==========================================
    // 1. DỰNG ĐỒ THỊ
    // lines     : mảng các đường, mỗi đường là mảng [x, y, ...]
    // junctions : mảng điểm [x, y] (nút giao) dùng để nối các đường đi ngang qua nhau
    // Cần đầu mút tiếp xúc đúng hình học hoặc nút NutGT, đồng thời phải cùng tầng.
    // Hai đỉnh trung gian trùng XY chưa phải bằng chứng được phép rẽ.
    // ==========================================
    function buildGraph(lines, junctions, options) {
        options = options || {};
        const snapMeters = Math.max(0,options.snapMeters ?? 3);
        junctions = junctions || [];

        // --- 1a. Tách các đường thành đoạn thẳng ---
        const sax = [], say = [], sbx = [], sby = [];
        const segmentDirections = [], segmentRoad = [];
        const grade = i => options.roads?.[i]?.level ?? options.roads?.[i]?.grade ?? 0;
        const ends = new Map(), junctionKeys = new Set();
        const audit = {separated:0, transitions:0, unmatchedJunctions:0, nearbyJunctions:0};
        let refY = null;
        lines.forEach(function (line, lineIndex) {
            if(!Array.isArray(line)||line.length<2||!line.every(validPoint))return;
            const first=segmentRoad.length;
            for (let i = 0; i < line.length - 1; i++) {
                const a = line[i], b = line[i + 1];
                if (a[0] === b[0] && a[1] === b[1]) continue;
                segmentDirections.push(options.directions?.[lineIndex] || 0);
                segmentRoad.push(lineIndex);
                sax.push(a[0]); say.push(a[1]);
                sbx.push(b[0]); sby.push(b[1]);
                if (refY === null) refY = a[1];
            }
            if(segmentRoad.length===first)return;
            for(const p of [line[0],line.at(-1)]){
                const key=pointKey(...p);
                if(!ends.has(key))ends.set(key,{p,levels:new Set(),structural:[]});
                const entry=ends.get(key);
                entry.levels.add(grade(lineIndex));
                if(options.roads?.[lineIndex]?.structure)entry.structural.push(lineIndex);
            }
        });
        const segCount = sax.length;
        if (!segCount) {
            throw new Error("Không có đoạn đường nào để dựng mạng đường.");
        }
        const snapUnits = Math.max(EPS,snapMeters * unitsPerMeter(refY));

        // --- 1b. Chỉ mục không gian cho các đoạn (mở rộng theo ngưỡng snap) ---
        const segGrid = new Grid();
        for (let s = 0; s < segCount; s++) {
            segGrid.add(
                s,
                Math.min(sax[s], sbx[s]) - snapUnits, Math.min(say[s], sby[s]) - snapUnits,
                Math.max(sax[s], sbx[s]) + snapUnits, Math.max(say[s], sby[s]) + snapUnits
            );
        }

        // --- 1c. Truy vấn lân cận để kiểm tra, không dùng ngưỡng 3 m làm cạnh nối.
        // Cầu/hầm tách nhiều bản ghi vẫn liên tục đúng tầng. Chỉ hạ tại đầu công
        // trình duy nhất trùng đầu đường mặt đất, không hạ giữa hai mảnh cầu/hầm.
        const splits = new Array(segCount);
        function inspect(p,levels,fromNode){
            const px = p[0], py = p[1];
            const list = segGrid.get(Math.floor(px / CELL), Math.floor(py / CELL))||[];
            let onLine=false,near=false;
            for (let k = 0; k < list.length; k++) {
                const s = list[k];
                if (!levels.has(grade(segmentRoad[s]))) continue;
                const ax = sax[s], ay = say[s], bx = sbx[s], by = sby[s];
                const t = projectT(px, py, ax, ay, bx, by);
                const qx = ax + t * (bx - ax), qy = ay + t * (by - ay);
                const dx = px - qx, dy = py - qy;
                const sq=dx*dx+dy*dy;
                if(sq>EPS*EPS){if(sq<=snapUnits*snapUnits)near=true;continue;}
                onLine=true;
                if(t===0||t===1)continue;
                (splits[s] || (splits[s] = [])).push({ t: t, x: px, y: py });
            }
            if(fromNode&&!onLine){audit.unmatchedJunctions++;if(near)audit.nearbyJunctions++;}
        }
        for(const [key,entry] of ends){
            const {p,levels,structural}=entry;
            if(levels.size>1){
                if(levels.size===2 && levels.has(0) && structural.length===1 &&
                   (options.structureEnds?.get(key)??1)===1){
                    entry.portal=structural[0];
                    audit.transitions++;
                }else audit.separated++;
            }
            inspect(p,levels,false);
        }
        // NutGT thiếu cao độ không chứng minh có kết nối giữa hai tầng.
        const ground=new Set([0]);
        for(const p of junctions){
            if(!validPoint(p))continue;
            const key=pointKey(...p);
            if(junctionKeys.has(key))continue;
            junctionKeys.add(key);
            if(!ends.get(key)?.levels.has(0))inspect(p,ground,true);
        }

        // --- 1d. Tạo nút và cạnh ---
        const nodeIndex = new Map();
        const nx = [], ny = [];
        function nodeAt(x,y,road,endpoint=false) {
            const pos=pointKey(x,y), entry=ends.get(pos), level=grade(road);
            const common=entry?.levels.has(level)||(level===0&&junctionKeys.has(pos));
            const layer=endpoint&&entry?.portal===road?0:level;
            const key=pos+","+layer+(common?"":",road"+road);
            let id = nodeIndex.get(key);
            if (id === undefined) {
                id = nx.length;
                nx.push(x);
                ny.push(y);
                nodeIndex.set(key, id);
            }
            return id;
        }

        const eFrom = [], eTo = [], eLen = [], directions = [], roadIds = [];
        function addEdge(u, v, segment) {
            const dx = nx[v] - nx[u], dy = ny[v] - ny[u];
            const planar = Math.sqrt(dx * dx + dy * dy);
            const mid=(ny[u]+ny[v])/2;
            directions.push(segmentDirections[segment]);
            roadIds.push(segmentRoad[segment]);
            eFrom.push(u);
            eTo.push(v);
            if(options.ellipsoid){
                const [east,north]=axes(mid);
                eLen.push(Math.hypot(dx*east,dy*north));
            }else eLen.push(planar/unitsPerMeter(mid));
        }

        for (let s = 0; s < segCount; s++) {
            const road=segmentRoad[s];
            let prev = nodeAt(sax[s], say[s], road, segmentRoad[s-1] !== road);
            const cuts = splits[s];
            if (cuts) {
                cuts.sort(function (p, q) { return p.t - q.t; });
                for (let c = 0; c < cuts.length; c++) {
                    const cur = nodeAt(cuts[c].x, cuts[c].y, road);
                    if (cur !== prev) addEdge(prev, cur, s);
                    prev = cur;
                }
            }
            const last = nodeAt(sbx[s], sby[s], road, segmentRoad[s+1] !== road);
            if (last !== prev) addEdge(prev, last, s);
        }

        const nodeCount = nx.length;
        const edgeCount = eFrom.length;

        // --- 1e. Danh sách kề dạng CSR ---
        const adjStart = new Int32Array(nodeCount + 1);
        // Thành phần liên thông yếu chỉ dùng để loại truy vấn chắc chắn không có đường.
        // Đường một chiều vẫn được kiểm tra theo từng cung khi tìm tuyến.
        const component=Int32Array.from({length:nodeCount},(_,i)=>i);
        function rootOf(u){
            while(component[u]!==u){component[u]=component[component[u]];u=component[u];}
            return u;
        }
        for (let e = 0; e < edgeCount; e++) {
            component[rootOf(eFrom[e])]=rootOf(eTo[e]);
            if (directions[e] >= 0) adjStart[eFrom[e] + 1]++;
            if (directions[e] <= 0) adjStart[eTo[e] + 1]++;
        }
        for(let u=0;u<nodeCount;u++)component[u]=rootOf(u);
        audit.components=new Set(component).size;
        const firstEdge=new Map(),duplicates=new Map();
        for(let e=0;e<edgeCount;e++){
            const a=eFrom[e],b=eTo[e],key=Math.min(a,b)*nodeCount+Math.max(a,b);
            if(!firstEdge.has(key)){firstEdge.set(key,e);continue;}
            const first=firstEdge.get(key),group=duplicates.get(first)||[first];
            group.push(e);duplicates.set(first,group);duplicates.set(e,group);
        }
        for (let i = 0; i < nodeCount; i++) adjStart[i + 1] += adjStart[i];
        const fill = adjStart.slice(0, nodeCount);
        const adjTo = new Int32Array(edgeCount * 2);
        const adjLen = new Float64Array(edgeCount * 2);
        const adjEdge = new Int32Array(edgeCount * 2);
        const incoming = Array.from({length: nodeCount}, () => []);
        const seconds = new Float64Array(edgeCount);
        let maxSpeed = 0, scale = 1;
        for (let e = 0; e < edgeCount; e++) {
            const u = eFrom[e], v = eTo[e];
            const speed = (options.roads?.[roadIds[e]]?.speed || 30) / 3.6;
            maxSpeed = Math.max(speed, maxSpeed);
            // Cận dưới không vượt chi phí trên bất kỳ cạnh nào, cả khi cắt cạnh.
            scale = Math.max(scale, Math.hypot(nx[u]-nx[v],ny[u]-ny[v])/eLen[e]);
            seconds[e] = eLen[e] / speed;
            if (directions[e] >= 0) { incoming[v].push(e); adjEdge[fill[u]]=e; adjTo[fill[u]] = v; adjLen[fill[u]++] = eLen[e]; }
            if (directions[e] <= 0) { incoming[u].push(e); adjEdge[fill[v]]=e; adjTo[fill[v]] = u; adjLen[fill[v]++] = eLen[e]; }
        }

        // --- 1f. Chỉ mục không gian cho cạnh (dùng khi snap điểm người dùng chọn) ---
        const edgeGrid = new Grid();
        for (let e = 0; e < edgeCount; e++) {
            const u = eFrom[e], v = eTo[e];
            edgeGrid.add(
                e,
                Math.min(nx[u], nx[v]), Math.min(ny[u], ny[v]),
                Math.max(nx[u], nx[v]), Math.max(ny[u], ny[v])
            );
        }

        return {
            nx: nx, ny: ny, directions: Int8Array.from(directions),
            eFrom: Int32Array.from(eFrom), eTo: Int32Array.from(eTo), eLen: Float64Array.from(eLen),
            adjStart: adjStart, adjTo: adjTo, adjLen: adjLen,
            adjEdge, incoming, seconds, maxSpeed, scale, roads:options.roads || [], roadIds,
            edgeGrid: edgeGrid,
            seen: new Int32Array(edgeCount), stamp: 0,
            nodeCount: nodeCount, edgeCount: edgeCount, component, duplicates, audit,
            ellipsoid:!!options.ellipsoid
        };
    }

    // ==========================================
    // 2. ĐƯA ĐIỂM CHỌN VỀ ĐIỂM GẦN NHẤT TRÊN ĐƯỜNG
    // Trả về { edge, t, x, y, meters } hoặc null nếu không có đường trong maxMeters.
    //   t      : vị trí trên cạnh, 0 = nút eFrom, 1 = nút eTo
    //   meters : khoảng cách từ điểm chọn đến đường
    // ==========================================
    function snapPoint(graph, x, y, maxMeters) {
        const [east,north]=graph.ellipsoid?axes(y):[1/unitsPerMeter(y),1/unitsPerMeter(y)];
        const k = 1/Math.min(east,north);
        const maxUnits = maxMeters * k;
        const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
        const maxRing = Math.ceil(maxUnits / CELL) + 1;
        if(graph.stamp>=0x7ffffffe){graph.seen.fill(0);graph.stamp=0;}
        const stamp = ++graph.stamp;
        let best = null, other=null, conflict=false;

        for (let r = 0; r <= maxRing; r++) {
            for (let dx = -r; dx <= r; dx++) {
                const edgeOfRing = Math.abs(dx) === r;
                for (let dy = -r; dy <= r; dy += (edgeOfRing || r === 0 ? 1 : 2 * r)) {
                    const list = graph.edgeGrid.get(cx + dx, cy + dy);
                    if (!list) continue;
                    for (let i = 0; i < list.length; i++) {
                        const e = list[i];
                        if (graph.seen[e] === stamp) continue;
                        graph.seen[e] = stamp;
                        const u = graph.eFrom[e], v = graph.eTo[e];
                        const ax = graph.nx[u], ay = graph.ny[u], bx = graph.nx[v], by = graph.ny[v];
                        const t = graph.ellipsoid?projectT((x-ax)*east,(y-ay)*north,0,0,(bx-ax)*east,(by-ay)*north)
                            :projectT(x, y, ax, ay, bx, by);
                        const qx = ax + t * (bx - ax), qy = ay + t * (by - ay);
                        const ddx = (x - qx)*east, ddy = (y - qy)*north;
                        const d = Math.sqrt(ddx * ddx + ddy * ddy);
                        if(best&&d>best.d+EPS)continue;
                        const node=t===0?u:t===1?v:-1;
                        // Hai phép chiếu trùng nhau không chứng minh có giao lộ.
                        if(!best||d<best.d-EPS){
                            best={edge:e,t,x:qx,y:qy,d,node};
                            other=null;conflict=false;
                        }else if(node<0||best.node!==node){
                            const j=best.edge;
                            if(!graph.duplicates.get(e)?.includes(j))other=e;
                            else{
                                const sign=graph.eFrom[e]===graph.eFrom[j]?1:-1;
                                if(sign*graph.directions[e]!==graph.directions[j]||
                                   Math.abs(graph.seconds[e]-graph.seconds[j])>1e-8){
                                    other=e;conflict=true;
                                }
                            }
                        }
                    }
                }
            }
            // Mọi đoạn chưa xét đều cách điểm chọn ít nhất r * CELL => đã chắc chắn là gần nhất
            if (best && (best.d+EPS)*k < r * CELL) break;
        }

        if (!best || best.d > maxMeters) return null;
        return {edge:best.edge,t:best.t,x:best.x,y:best.y,meters:best.d,
            ...(other===null?{}:{ambiguous:true,otherEdge:other,conflict})};
    }

    // ==========================================
    // 3. DIJKSTRA GIỮA HAI ĐIỂM ĐÃ SNAP
    // Mỗi điểm nằm GIỮA một cạnh nên khởi tạo từ hai đầu cạnh với chi phí tương ứng,
    // và kết thúc ở hai đầu cạnh chứa điểm đích. Trường hợp cùng một cạnh được xét riêng.
    // Trả về { coords: [[x, y], ...], meters } hoặc null nếu hai điểm không thông nhau.
    // ==========================================
    function distancesFrom(graph, origin, limit = Infinity, closed = null) {
        const dist = new Float64Array(graph.nodeCount).fill(Infinity);
        const prev = new Int32Array(graph.nodeCount).fill(-1);
        const heap = new MinHeap();
        const edge = origin.edge, dir = graph.directions[edge];
        const blocked=e=>closed && (typeof closed.has==="function"?closed.has(e):
            ((graph.eFrom[e]===closed[0]&&graph.eTo[e]===closed[1])||
             (graph.eFrom[e]===closed[1]&&graph.eTo[e]===closed[0])));
        function seed(node, cost) {
            if(cost>limit||(cost>0&&blocked(edge)))return;
            dist[node] = cost;
            heap.push(cost, node);
        }
        if (dir <= 0 || origin.t === 0) seed(graph.eFrom[edge], origin.t * graph.eLen[edge]);
        if (dir >= 0 || origin.t === 1) seed(graph.eTo[edge], (1 - origin.t) * graph.eLen[edge]);
        while (heap.size()) {
            const u = heap.pop(), cost = heap.key;
            if (cost > limit) break;
            if (cost !== dist[u]) continue;
            for (let i = graph.adjStart[u]; i < graph.adjStart[u + 1]; i++) {
                const v = graph.adjTo[i], d = cost + graph.adjLen[i];
                if(blocked(graph.adjEdge[i]))continue;
                if (d > limit || d >= dist[v]) continue;
                prev[v] = u;
                dist[v] = d;
                heap.push(d, v);
            }
        }
        return {dist, prev, blocked, limit};
    }

    function destinationCost(graph, a, b, tree) {
        const e = b.edge, dir = graph.directions[e], len = graph.eLen[e];
        let meters = Infinity, via = -1;
        const blocked=tree.blocked?.(e);
        if (!blocked && a.edge === e && (dir === 0 || dir * (b.t - a.t) >= 0)) {
            meters = Math.abs(a.t - b.t) * len;
        }
        function consider(node, offset) {
            if(blocked && offset>0)return;
            const d = tree.dist[node] + offset * len;
            if (d < meters) { meters = d; via = node; }
        }
        if (dir >= 0 || b.t === 0) consider(graph.eFrom[e], b.t);
        if (dir <= 0 || b.t === 1) consider(graph.eTo[e], 1 - b.t);
        return meters>tree.limit ? {meters:Infinity,via:-1} : {meters, via};
    }

    function shortestPath(graph, a, b, tree = distancesFrom(graph, a)) {
        const {meters, via} = destinationCost(graph, a, b, tree);
        if (!Number.isFinite(meters)) return null;
        const coords = [[b.x, b.y]];
        for (let u = via; u >= 0; u = tree.prev[u]) coords.push([graph.nx[u], graph.ny[u]]);
        coords.push([a.x, a.y]);
        return {coords: coords.reverse(), meters};
    }

    // Cắt từng cạnh đúng tại giới hạn quãng đường, kể cả cạnh chứa điểm xuất phát.
    function reachableLines(graph, origin, limit) {
        const {dist} = distancesFrom(graph, origin, limit);
        const lines = [];
        for (let e = 0; e < graph.edgeCount; e++) {
            const u = graph.eFrom[e], v = graph.eTo[e], len = graph.eLen[e], dir = graph.directions[e];
            const intervals = [];
            if (dir >= 0 && dist[u] < limit) intervals.push([0, Math.min(1, (limit - dist[u]) / len)]);
            if (dir <= 0 && dist[v] < limit) intervals.push([Math.max(0, 1 - (limit - dist[v]) / len), 1]);
            if (e === origin.edge) intervals.push([
                Math.max(0, origin.t - (dir <= 0 ? limit / len : 0)),
                Math.min(1, origin.t + (dir >= 0 ? limit / len : 0))
            ]);
            const merged = [];
            for (const span of intervals.sort((a, b) => a[0] - b[0])) {
                const last = merged[merged.length - 1];
                if (last && last[1] >= span[0]) last[1] = Math.max(last[1], span[1]);
                else merged.push(span);
            }
            for (const [left, right] of merged) {
                if (right <= left) continue;
                lines.push([left, right].map(t => [graph.nx[u] + t * (graph.nx[v] - graph.nx[u]),
                    graph.ny[u] + t * (graph.ny[v] - graph.ny[u])]));
            }
        }
        return lines;
    }

    // Tái dùng mảng khi thử nhiều phương án. Dấu lượt tránh khởi tạo toàn bộ mạng
    // cho từng chặng. Số âm đánh dấu đỉnh đã chốt bằng cận dưới nhất quán.
    const searches=new WeakMap();
    function workspace(g){
        if(!searches.has(g)){
            const n=g.nodeCount;
            searches.set(g,{ds:new Float64Array(n),via:new Int32Array(n),edge:new Int32Array(n),
                seen:new Int32Array(n),turn:0});
        }
        const w=searches.get(g);
        if(++w.turn>0x7fffffff){w.seen.fill(0);w.turn=1;}
        return w;
    }
    // A* trên cạnh có hướng. Điểm ảo đầu/cuối giữ chính xác phần cạnh đã đi.
    // Cận dưới là khoảng cách phẳng chia hệ số Mercator lớn nhất (và tốc độ lớn nhất).
    function astar(g,a,b,fast=false,closed=new Set(),penalty=new Map()){
        if(g.component[g.eFrom[a.edge]]!==g.component[g.eFrom[b.edge]])return null;
        const weight=fast?g.seconds:g.eLen, heap=new MinHeap(),scale=g.scale*(fast?g.maxSpeed:1);
        const penalized=penalty.size>0, blocked=closed.size>0;
        const cost=(e,f=1)=>penalized?f*weight[e]*Math.max(1,penalty.get(e)||1):f*weight[e];
        const {ds,via,edge,seen,turn}=workspace(g);
        let best=Infinity,end=-1;
        const source=a.edge,target=b.edge,da=g.directions[source],db=g.directions[target];
        if(source===target&&!closed.has(source)&&da*(b.t-a.t)>=0)best=cost(source,Math.abs(a.t-b.t));
        function relax(node,d,from,e){
            if(seen[node]===-turn||(seen[node]===turn&&d>=ds[node])||d>=best)return;
            const dx=g.nx[node]-b.x,dy=g.ny[node]-b.y;
            const h=Math.sqrt(dx*dx+dy*dy)/scale;
            if(d+h>=best)return;
            ds[node]=d;via[node]=from;edge[node]=e;seen[node]=turn;
            heap.push(d+h,node);
        }
        if(a.t===0||(da<=0&&!closed.has(source)))relax(g.eFrom[source],cost(source,a.t),-1,source);
        if(a.t===1||(da>=0&&!closed.has(source)))relax(g.eTo[source],cost(source,1-a.t),-1,source);
        while(heap.size()){
            const u=heap.pop(),d=ds[u];
            if(heap.key>=best)break;
            if(seen[u]===-turn)continue;
            seen[u]=-turn;
            let f=Infinity;
            if(u===g.eFrom[target]&&(db>=0||b.t===0))f=b.t;
            if(u===g.eTo[target]&&(db<=0||b.t===1))f=1-b.t;
            if(f===0||(f<Infinity&&!closed.has(target))){
                const candidate=d+cost(target,f);
                if(candidate<best){best=candidate;end=u;}
            }
            for(let i=g.adjStart[u];i<g.adjStart[u+1];i++){
                const e=g.adjEdge[i],v=g.adjTo[i];
                if(seen[v]!==-turn&&(!blocked||!closed.has(e)))relax(v,d+cost(e),u,e);
            }
        }
        if(!Number.isFinite(best))return null;
        const nodes=[];
        for(let u=end;u>=0;u=via[u])nodes.push(u);
        nodes.reverse();
        const coords=[[a.x,a.y]],edges=[],segments=[];let meters=0,seconds=0;
        const append=(e,p,fraction)=>{
            if(fraction<1e-10)return;
            edges.push(e);coords.push(p);
            const len=g.eLen[e]*fraction;
            segments.push({e,len,road:g.roads[g.roadIds[e]]});
            meters+=len;seconds+=fraction*g.seconds[e];
        };
        nodes.forEach((u,i)=>append(edge[u],[g.nx[u],g.ny[u]],i?1:u===g.eFrom[source]?a.t:1-a.t));
        append(target,[b.x,b.y],end<0?Math.abs(a.t-b.t):end===g.eFrom[target]?b.t:1-b.t);
        return {coords,edges,segments,meters,seconds};
    }

    function journeys(g,stops,fast=false,closed=new Set()){
        const penalty=new Map(),results=[];
        const corridor=e=>g.duplicates.get(e)||[e];
        if(closed.size)closed=new Set([...closed].flatMap(corridor));
        function solve(blocked){
            const path={coords:[],edges:[],segments:[],meters:0,seconds:0,via:[]};
            for(let i=1;i<stops.length;i++){
                const leg=astar(g,stops[i-1],stops[i],fast,blocked,penalty);
                if(!leg)return null;
                if(i>1)path.via.push(path.segments.length);
                path.coords.push(...leg.coords.slice(i>1?1:0));path.edges.push(...leg.edges);
                path.segments.push(...leg.segments);path.meters+=leg.meters;path.seconds+=leg.seconds;
            }
            return path;
        }
        const original=solve(closed);
        if(!original||!original.meters)return [];
        results.push(original);
        const score=p=>fast?p.seconds:p.meters;
        // So sánh chiều dài thực đi, kể cả đoạn lặp, cạnh đầu/cuối và bản ghi
        // trùng hình học. Hai cạnh thẳng chung cặp đỉnh là cùng hành lang.
        const profiles=new Map();
        function profile(p){
            if(profiles.has(p))return profiles.get(p);
            const lengths=new Map();
            for(const {e,len} of p.segments){
                const a=g.eFrom[e],b=g.eTo[e],key=Math.min(a,b)*g.nodeCount+Math.max(a,b);
                lengths.set(key,(lengths.get(key)||0)+len);
            }
            profiles.set(p,lengths);
            return lengths;
        }
        const unique=p=>results.every(q=>{
            const shared=profile(q);
            let overlap=0;
            for(const [key,len] of profile(p))overlap+=Math.min(len,shared.get(key)||0);
            return overlap/Math.min(q.meters,p.meters)<.87;
        });
        // Ưu tiên hành lang khác biệt. Tránh liệt kê hàng loạt biến thể chỉ khác một đỉnh.
        const corridors=new Map();
        for(let i=0;i<8&&results.length<3;i++){
            for(const p of results){
                if(!corridors.has(p))corridors.set(p,new Set(p.edges.flatMap(corridor)));
                for(const e of corridors.get(p))penalty.set(e,(penalty.get(e)||1)+.45);
            }
            const p=solve(closed);
            if(p&&score(p)<score(original)*2.2&&unique(p))results.push(p);
        }
        penalty.clear();
        const taken=new Set(stops.filter(s=>s.t>0&&s.t<1).map(s=>s.edge));
        for(const f of [.5,.25,.75,.12,.88]){
            if(results.length>=3)break;
            // Lấy mẫu theo chiều dài thay vì số đoạn do cách số hoá quyết định.
            let remaining=original.meters*f;
            const edge=original.segments.find(x=>(remaining-=x.len)<=0)?.e;
            if(edge===undefined)continue;
            if(taken.has(edge))continue;
            taken.add(edge);
            const p=solve(new Set([...closed,...corridor(edge)]));
            if(p&&score(p)<score(original)*2.2&&unique(p))results.push(p);
        }
        return results.sort((a,b)=>score(a)-score(b));
    }

    // Dijkstra đa nguồn trên đồ thị đảo để đo từ từng điểm ĐẾN cơ sở.
    // Khi reverse=false, kết quả là hành lang có thể đi RA từ các cơ sở.
    function coverage(g,snaps,limit,timed=false,reverse=false){
        const lengths=timed?g.seconds:g.eLen,dir=e=>g.directions[e]*(reverse?-1:1);
        const d=new Float64Array(g.nodeCount).fill(Infinity),heap=new MinHeap(),intervals=new Map();
        function add(u,v){if(v<=limit&&v<d[u]){d[u]=v;heap.push(v,u);}}
        for(const {edge:e,t} of snaps){
            const l=lengths[e];
            if(dir(e)<=0||t===0)add(g.eFrom[e],l*t);
            if(dir(e)>=0||t===1)add(g.eTo[e],l*(1-t));
            if(!intervals.has(e))intervals.set(e,[]);
            intervals.get(e).push([Math.max(0,t-(dir(e)<=0?limit/l:0)),Math.min(1,t+(dir(e)>=0?limit/l:0))]);
        }
        while(heap.size()){
            const u=heap.pop();if(heap.key!==d[u])continue;
            if(reverse)for(const e of g.incoming[u])add(g.eFrom[e]===u?g.eTo[e]:g.eFrom[e],d[u]+lengths[e]);
            else for(let i=g.adjStart[u];i<g.adjStart[u+1];i++)add(g.adjTo[i],d[u]+lengths[g.adjEdge[i]]);
        }
        const served=[],low=[];
        for(let e=0;e<g.edgeCount;e++){
            const u=g.eFrom[e],v=g.eTo[e],l=lengths[e],parts=intervals.get(e)||[];
            if(dir(e)>=0&&d[u]<limit)parts.push([0,Math.min(1,(limit-d[u])/l)]);
            if(dir(e)<=0&&d[v]<limit)parts.push([Math.max(0,1-(limit-d[v])/l),1]);
            const point=t=>[g.nx[u]+(g.nx[v]-g.nx[u])*t,g.ny[u]+(g.ny[v]-g.ny[u])*t];
            let right=0;
            for(const [a,b] of parts.sort((x,y)=>x[0]-y[0])){
                if(a>right)low.push([point(right),point(a)]);
                if(b>Math.max(a,right))served.push([point(Math.max(right,a)),point(b)]);
                right=Math.max(right,b);
            }
            if(right<1)low.push([point(right),point(1)]);
        }
        return {served,low};
    }


    const api = {
        astar,journeys,coverage,pointKey,validPoint,
        distancesFrom, destinationCost, reachableLines,
        buildGraph: buildGraph,
        snapPoint: snapPoint,
        shortestPath: shortestPath,
        unitsPerMeter: unitsPerMeter
    };
    root.RoadRouter = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
