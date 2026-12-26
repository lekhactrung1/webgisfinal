// node tools/prepare_context.cjs river-ways.json ghsl.xyz
// Nguồn, phạm vi và tham số truy vấn ở assets/data/SOURCES.md.
const fs = require("node:fs");
const path = require("node:path");
const [riverFile, gridFile] = process.argv.slice(2);
const input = JSON.parse(fs.readFileSync(riverFile, "utf8"));
if (input.remark || !input.elements.length) throw Error("Trích xuất OSM chưa hoàn tất");
const features = input.elements.filter(w => w.type === "way" && w.tags.waterway === "river").map(w => {
    const coordinates = w.geometry.map(p => [p.lon, p.lat]);
    if (coordinates.length < 2 || !coordinates.every(p => p.every(Number.isFinite))) throw Error("OSM " + w.id);
    const properties = {name:w.tags.name || "", tidal:w.tags.tidal === "yes",
        directed:!["both","reversible","unknown"].includes(w.tags.flow_direction)};
    return {type:"Feature", id:w.id, properties, geometry:{type:"LineString", coordinates}};
});
if (!features.some(f => f.properties.name === "Sông Thu Bồn")) throw Error("Thiếu sông Thu Bồn");
const rivers = {type:"FeatureCollection", timestamp:input.osm3s.timestamp_osm_base, features};
const rows = fs.readFileSync(gridFile, "utf8").trim().split(/\r?\n/).map(l => l.trim().split(/\s+/).map(Number));
const cols = rows.findIndex(r => r[1] !== rows[0][1]);
const [west, north] = rows[0];
const dx = rows[1][0]-west, dy = north-rows[cols][1];
if (cols < 2 || rows.length % cols || dx <= 0 || dy <= 0) throw Error("Lưới XYZ không hợp lệ");
const values = rows.map(([x,y,h], i) => {
    if (!Number.isFinite(x+y+h) || Math.abs(x-west-i%cols*dx)>1e-5 ||
        Math.abs(y-north+Math.floor(i/cols)*dy)>1e-5) throw Error("Sai tọa độ ô " + i);
    return h <= 0 || h === 255 ? 0 : Math.round(h*10);
});
const write = (file, name, value, credit) => fs.writeFileSync(path.join(__dirname,"../assets/data",file),
    "// " + credit + " · assets/data/SOURCES.md\nconst " + name + " = " + JSON.stringify(value) + ";\n");
write("rivers.js","STUDY_RIVERS",rivers,"© OpenStreetMap contributors · ODbL 1.0");
write("heights.js","HEIGHT_GRID",{west,north,dx,dy,cols,values},"EC JRC · GHS-BUILT-H ANBH 2018 R2023A · CC BY 4.0");
console.log(features.length, "đoạn sông,", values.length, "ô độ cao.");
