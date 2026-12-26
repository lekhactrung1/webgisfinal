# Dữ liệu nền của WebGIS Điện Bàn

## Ảnh Sentinel-2C tại Điện Bàn

Contains modified Copernicus Sentinel data 2026.
[Cảnh L2A ngày 07/12/2026](https://earth-search.aws.element84.com/v1/collections/sentinel-2-c1-l2a/items/S2C_T48PZC_20261207T031332_L2A)
từ [Earth Search trên AWS](https://registry.opendata.aws/sentinel-2-l2a-cogs/).
Mã sản phẩm `S2C_MSIL2A_20261207T031121_N0513_R075_T48PZC_20261207T063436.SAFE`.

Tệp `sentinel-20261207.js` chứa ảnh màu thực TCI (B04, B03, B02, 10 m). GDAL chiếu song tuyến tính
từ EPSG:32648 sang EPSG:3857 trên khung [12035000, 1774000, 12077000, 1816000], 4096 × 4096 px,
nén WebP chất lượng 88. Độ trong suốt chỉ chuyển dần trong khoảng 3 km sát mép ngoài khung.
Hai đoạn bờ tại Điện Bàn đều dùng phần ảnh không trong suốt. Lớp tổng quan lấy cùng cảnh TCI
trên khung [12018000, 1766000, 12108000, 1830000] ở EPSG:3857, 2700 × 1920 px
(33,33 m mỗi pixel theo hệ chiếu), WebP chất lượng 85. Dải chuyển tiếp ngoài cùng rộng 6,4 km.
Lớp này bao phủ Sơn Trà và Cù Lao Chàm. Không tô màu biển hay dịch đường bờ.
Ảnh chỉ làm nền hiển thị, không dùng để đo địa chính hoặc xác định ranh giới.

Chọn ảnh theo mặt nạ SCL của 22 cảnh ô 48PZC từ 30/09 đến 22/12/2026.
Trong hai khung kiểm tra [108.245, 15.94, 108.345, 16.025] và [108.27, 15.885, 108.385, 15.96],
ngày 07/12 có khoảng 0,007% và 0,012% mẫu thuộc các lớp SCL 0, 1, 3, 8–11
(thiếu dữ liệu, điểm lỗi, bóng mây, mây, mây ti hoặc tuyết). Bốn cảnh sau đó đều trên 42% ở cả hai khung.
Đây là chỉ số sàng lọc mây, không phải sai số vị trí.

Chế độ **Tự động · S2 + Esri** dùng Esri hiện hành ngoài vùng ảnh, khi xem toàn cầu
và khi xem gần trên đất liền, sát bờ. Từ mức 14,15 đến 15,25, bản đồ chuyển dần sang ảnh
chi tiết. Phần mặt nước ngoài khơi vẫn dùng Sentinel-2C. Ngày chụp ảnh Esri có thể khác
với ngày chụp Sentinel. Chọn S2 để kiểm tra một thời điểm duy nhất trong vùng phủ.
Trình duyệt báo ngoại tuyến thì ưu tiên hai khung ảnh có sẵn trong dự án ở mọi tỷ lệ.

Khung ngoài khơi lấy màu TCI của chính khung tổng quan. GDAL chiếu lớp SCL cùng sản phẩm
về đúng khung tổng quan với `-r mode -ts 2700 1920`. Chỉ lấy lớp 6 liên thông bốn hướng
với mép đông. Độ trong suốt chuyển dần theo khoảng cách tới biên phân lớp, từ 1,5 đến
9,5 pixel của khung. Đây là cách chuyển nguồn hiển thị, không dùng làm đường bờ hoặc
dữ liệu phân tích. SCL có thể phân loại nhầm và mực nước thay đổi theo thời gian.
Tệp `tools/prepare_offshore.cjs` nhận lớp SCL đã chiếu và kênh alpha tổng quan dạng PGM,
tạo chỉ mục phủ và VRT tham chiếu ảnh màu TCI, sau đó GDAL nén WebP chất lượng 88.
Tất cả ảnh Sentinel trong tệp JavaScript được nhúng ở dạng base64 để đọc từ ổ đĩa.

## Sông

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ngày 17/12/2026.
Phần trích xuất trong `rivers.js` được cung cấp theo [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Giữ các đỉnh và chiều của đường tim sông, mã way, tên và cờ thủy triều. Mũi tên chỉ minh họa
chiều số hóa. Các đoạn chịu thủy triều có thể chảy ngược. Không dùng để dự báo.

Lưu phản hồi [Overpass](https://overpass-api.de/api/interpreter) thành `river-ways.json` với truy vấn

```
[out:json][timeout:35];way["waterway"="river"](15.68,107.91,16.10,108.48);out geom;
```

## Chiều cao minh họa

Pesaresi, M. và Politis, P. (2023). [GHS-BUILT-H R2023A](https://doi.org/10.2905/85005901-3A49-48DD-9D19-6261354F56FE),
European Commission, Joint Research Centre. [GHSL global building height estimates](https://registry.opendata.aws/ghs-built-h/)
truy cập ngày 17/12/2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Trích lưới ANBH năm 2018, WGS 84, 3 giây cung (xấp xỉ 90 m), làm tròn đến 0,1 m.
Giá trị của ô chứa tâm khung bao chân nhà chỉ là chiều cao trung bình khu vực.
Ưu tiên trường chiều cao tính bằng mét của GeoServer nếu được cấu hình. Nếu thiếu cả hai,
dùng chiều cao minh họa trong config.js. Tọa độ các đỉnh chân nhà vẫn lấy nguyên từ DanCu.

Tạo lại từ thư mục dự án với GDAL và Node.js

```
gdal_translate --config GDAL_DISABLE_READDIR_ON_OPEN EMPTY_DIR -of XYZ -projwin 108.233 15.908 108.316 15.861 -co SIGNIFICANT_DIGITS=11 /vsicurl/https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-h-anbh/r2023a/4326/3asec/2018/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss_V1_0.tif ghsl.xyz
node tools/prepare_context.cjs river-ways.json ghsl.xyz
```

## Đối chiếu giao thông ngày 25/12/2026

Tệp road-audit.js lưu 76 điểm, các đường tham chiếu và 7 chú thích về chiều đi. Nguồn gồm DuongGT, NutGT và [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Phần cơ sở dữ liệu dẫn xuất từ OpenStreetMap được cung cấp theo [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Tọa độ hiển thị là EPSG:3857. Lớp đối chiếu độc lập với đồ thị tìm đường. Mốc OSM là 07:31:45 UTC ngày 25/12/2026.

Xem [báo cáo và giới hạn sử dụng](../../kiem-chung/Bao-cao-76.md), [truy vấn Overpass](../../kiem-chung/osm.ql) và [bảng nguồn từng đoạn](../../kiem-chung/Thuoc-tinh-1745-doan.csv). Chạy lại truy vấn vào ngày khác có thể nhận dữ liệu đã cập nhật. Bảng Overture dùng bản phát hành 2026-12-16.0 và chỉ đối chiếu theo mã đường nguồn.
