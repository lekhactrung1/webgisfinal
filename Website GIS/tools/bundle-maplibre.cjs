// Nhận thư mục package đã giải nén từ maplibre-gl 6.23.1 (npm). Không cần bundler hay máy chủ HTTP.
const fs=require("node:fs"),path=require("node:path");
const pkg=path.resolve(process.argv[2]),dest=path.resolve(__dirname,"../assets/vendor");
const read=file=>fs.readFileSync(path.join(pkg,"dist",file+".mjs"),"utf8").replace(/\/\/# sourceMappingURL=.*$/gm,"");
const main=read("maplibre-gl"),worker=read("maplibre-gl-worker");
if(!main.includes("v6.23.1")||!worker.includes("v6.23.1"))throw Error("Sai phiên bản");
const wrapper=`// MapLibre GL JS 6.23.1 · BSD 3-Clause · LICENSE.txt. Đóng gói bằng tools/bundle-maplibre.cjs
window.maplibreReady=(async()=>{
    const source=text=>URL.createObjectURL(new Blob([text],{type:"text/javascript"}));
    const moduleUrl=source(${JSON.stringify(main)});
    const api=await import(moduleUrl);
    URL.revokeObjectURL(moduleUrl);
    api.setWorkerUrl(source(${JSON.stringify(worker)}));
    window.maplibregl=api;
})();\n`;
fs.writeFileSync(path.join(dest,"maplibre-gl.js"),wrapper);
fs.copyFileSync(path.join(pkg,"dist/maplibre-gl.css"),path.join(dest,"maplibre-gl.css"));
fs.copyFileSync(path.join(pkg,"LICENSE.txt"),path.join(dest,"LICENSE.txt"));
