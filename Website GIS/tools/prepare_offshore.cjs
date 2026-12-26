// Xử lý mặt nạ hiển thị, không ghi vào dữ liệu GIS. Chạy từ thư mục làm việc chứa
// wide-scl.pgm (SCL, GDAL mode), wide-20261207.pgm (alpha khung tổng quan) và wide-alpha.tif.
// Khung EPSG:3857 và quy trình xem assets/data/SOURCES.md.
const fs=require("node:fs");
const w=2700,h=1920,n=w*h;
function band(name){
    const buf=fs.readFileSync(name+".pgm");
    if(!/^P5\s+2700\s+1920\s+255\s$/.test(buf.subarray(0,-n).toString()))throw Error("Khác lưới "+name);
    return buf.subarray(-n);
}
const scl=band("wide-scl"),edge=band("wide-20261207");
// Chỉ chọn thành phần liên thông nước biển chạm cạnh đông của cảnh.
const open=new Uint8Array(n), q=new Int32Array(n);
let end=0;
function visit(i){if(scl[i]===6&&!open[i]){open[i]=1;q[end++]=i;}}
for(let y=0;y<h;y++)visit((y+1)*w-1);
for(let j=0;j<end;j++){
    const i=q[j];
    if(i%w)visit(i-1);
    if(i%w<w-1)visit(i+1);
    if(i>=w)visit(i-w);
    if(i<n-w)visit(i+w);
}
if(end===0)throw Error("Không có mặt nước liên thông");
// Khoảng cách xấp xỉ (pixel) tới ô ngoài vùng nước. Giữ nguyên phần ảnh sát bờ.
const d=Float32Array.from(open,v=>v*50), k=Math.SQRT2;
for(let i=w+1;i<n-w-1;i++)if(d[i])d[i]=Math.min(d[i],d[i-1]+1,d[i-w]+1,d[i-w-1]+k,d[i-w+1]+k);
for(let i=n-w-2;i>w;i--)if(d[i])d[i]=Math.min(d[i],d[i+1]+1,d[i+w]+1,d[i+w-1]+k,d[i+w+1]+k);
const alpha=Buffer.alloc(n);
for(let i=0;i<n;i++){
    const t=Math.min(1,Math.max(0,(d[i]-1.5)/8));
    alpha[i]=Math.round(t*t*(3-2*t)*edge[i]);
}
// Chỉ đọc các kênh màu thực từ TCI gốc đã chiếu, tạo thêm kênh alpha.
fs.writeFileSync("sea-alpha.pgm",Buffer.concat([Buffer.from("P5\n2700 1920\n255\n"),alpha]));
fs.writeFileSync("sea.vrt",'<VRTDataset rasterXSize="2700" rasterYSize="1920">'+
    ["Red","Green","Blue","Alpha"].map((name,i)=>
    '<VRTRasterBand dataType="Byte" band="'+(i+1)+'"><ColorInterp>'+name+'</ColorInterp>'+
    '<SimpleSource><SourceFilename relativeToVRT="1">'+(i===3?"sea-alpha.pgm":"wide-alpha.tif")+
    '</SourceFilename><SourceBand>'+(i===3?1:i+1)+'</SourceBand></SimpleSource></VRTRasterBand>').join("")+'</VRTDataset>');
// Chỉ mục ô 1 km dùng để bỏ qua lớp ngoài biển khi khung nhìn ở đất liền.
const cells=Array.from({length:h/30},()=>Array(w/30).fill(0));
for(let i=0;i<n;i++)if(alpha[i])cells[Math.floor(i/(30*w))][Math.floor(i%w/30)]=1;
fs.writeFileSync("sea-grid.json",JSON.stringify(cells.map(r=>r.join(""))));
console.log("SCL 6 kết nối biển",end,"điểm. Vùng chuyển",alpha.reduce((a,b)=>a+(b>0&&b<255),0));
