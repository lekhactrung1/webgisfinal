# Rà soát mạng đường Điện Bàn · 25/12/2026

**76 vị trí, 139 đoạn DuongGT, 107 mã đường OSM.** Đồ thị không nối sai tầng tại 11 giao cắt ưu tiên trong lần kiểm tra này. Kết quả phản ánh tính nhất quán giữa các bộ dữ liệu và thuật toán. Chưa có khảo sát thực địa để xác nhận tất cả biển báo.

Trong **Bản đồ → Rà soát 76 vị trí giao thông**, chọn một điểm, rồi chọn **Xem trên bản đồ**. Đường thường có màu xanh, cầu có màu cam, hầm có nét đứt. Vòng trắng đánh dấu vị trí đối chiếu. Đóng mục này để ẩn lớp. Dữ liệu rà soát được chốt theo ngày, tách biệt với dữ liệu lấy trực tiếp từ GeoServer.

## Giao cắt và quyền đi lại

| Nhóm | Mã vị trí | Kết quả |
|---|---|---|
| Cầu cắt đường khác | 1, 25, 58, 71 | Hai đường không chung nút OSM. Ở điểm 71, mạng ô tô loại đường dưới cầu vì chỉ cho xe đến đích. |
| Hầm cắt đường khác | 9, 11, 21, 46, 51, 63, 67 | Hai đường không chung nút OSM. Mạng giữ tách tầng. |
| Đầu cầu hoặc hầm | 65 vị trí còn lại | Mỗi vị trí có một nút OSM chung. Xe máy và đi bộ nối được tại 64 điểm, ô tô tại 63 điểm. |
| Cần kiểm tra biển | 2, 4, 6, 44, 45, 53, 54, 55 | Điểm 2 có đường xây dựng và cầu cấm vào. Điểm 44, 45 có chiều đi riêng. Cần kiểm tra cấm rẽ tại 4, 6, 54, 55. |

**Điểm 53, cầu Câu Lâu cũ.** [Thông báo được Báo Đà Nẵng đăng](https://baodanang.vn/thong-xe-qua-cau-cau-lau-cu-bat-dau-tu-0-gio-ngay-11-10-2025-3305934.html) cho phép ô tô có tổng khối lượng cả xe và hàng đến 10 tấn từ 11/10/2025. DuongGT.20 vẫn ghi cấm ô tô. [OSM phiên bản 12](https://www.openstreetmap.org/way/81206727/history/12) không ghi hạn chế này. Mạng trong phạm vi nghiên cứu chỉ có khoảng 372 m của cầu. Ứng dụng chưa xét khối lượng xe nên vẫn loại đoạn này ở chế độ ô tô. Cần xác minh biển hiện hành, bổ sung phần đường nối và thuộc tính khối lượng trước khi điều chỉnh.

## Chiều đi và tốc độ

| Phạm vi | Số đoạn | Trống chiều | Trống tốc độ |
|---|---:|---:|---:|
| Toàn mạng | 1.745 | 1.619 | 1.688 |
| Liên quan đến 76 vị trí | 139 | 133 | 136 |

Không tìm được giá trị một chiều hoặc giới hạn tốc độ mới đủ căn cứ để điền. Các thẻ hiện có trên 126 đoạn có chiều và 57 đoạn có tốc độ khớp OSM. Trong nhóm 139 đoạn, ba đoạn có tốc độ là DuongGT.2, 58, 65. Giá trị 80 km/h ở các đoạn này đã có trong dữ liệu, chưa kiểm chứng bằng biển báo.

- Năm đoạn 1526, 1528, 1529, 1540, 1541 cùng thuộc [một vòng xuyến](https://www.openstreetmap.org/way/584939214). Mạng xe cơ giới đã xử lý theo [quy ước OSM về vòng xuyến](https://wiki.openstreetmap.org/wiki/Tag:junction%3Droundabout).
- [Hùng Vương, đoạn 244](https://www.openstreetmap.org/way/715426598) có 3 làn xuôi và 2 làn ngược. [Phan Thúc Duyện, đoạn 1682](https://www.openstreetmap.org/way/1339163459) có 1 làn mỗi hướng. [Thông tin làn đường](https://wiki.openstreetmap.org/wiki/Key:lanes) chỉ dùng để chú thích, chưa xác nhận quyền đi từng chiều. Chú thích tự bỏ nếu mã, thuộc tính hoặc hình học tương ứng thay đổi.
- Các đoạn 1609, 1640, 1642, 1644, 1649, 1668 vừa có thẻ một chiều vừa có số làn ở hai hướng. Vẫn áp dụng thẻ một chiều. Phân loại đường ở 563, 582, 657, 755 khác OSM, cần xác minh trước khi điều chỉnh hệ số thời gian.
- Ưu tiên xin hồ sơ tổ chức giao thông và biển báo của Sở Xây dựng Đà Nẵng hoặc đơn vị quản lý tuyến. Cần mốc đầu và cuối, hướng, loại xe, thời gian hiệu lực và ảnh định vị nếu có. [Thông tin biển khu đông dân cư](https://baodanang.vn/dat-bien-bao-khu-dong-dan-cu-tren-nhieu-tuyen-duong-qua-hoi-an-va-dien-ban-3050811.html) chưa đủ để gán tốc độ từng đoạn. Thời gian trên giao diện là ước tính.

## Phương pháp và độ tin cậy

Đọc WFS DuongGT và NutGT ở EPSG:3857. Đối chiếu theo mã OSM gốc trước khi so hình học trong WGS 84 / UTM 49N (EPSG:32649). Dùng các đỉnh và mẫu dọc tuyến cách nhau tối đa 4 m. Ngưỡng sàng lọc là 2 m, chiều dài sai khác dưới mức lớn hơn giữa 0,25 m và 1,5%, thứ tự hình chiếu có dung sai 0,05 m. Hai đoạn 319 và 371 qua một nút lặp khớp duy nhất theo toàn bộ chuỗi đỉnh liền nhau, dung sai 1 cm. Tổng cộng 1.744/1.745 đoạn đạt. [Đoạn 582](https://www.openstreetmap.org/way/828072560) lệch mẫu tối đa 4,35 m. Giữ nguyên hình học. Các ngưỡng này dùng để tìm sai khác giữa phiên bản, không biểu thị sai số đo đạc thực địa.

Mỗi điểm kiểm tra có một NutGT. Đối chiếu thêm các nút dùng chung, thẻ cầu, hầm, tầng, chiều và quyền truy cập. Tọa độ bằng nhau chưa đủ để cho phép rẽ. Kết quả GeoJSON dùng kinh độ và vĩ độ WGS 84.

Dữ liệu dẫn xuất từ [© OpenStreetMap contributors, ODbL 1.0](https://www.openstreetmap.org/copyright). Mốc dữ liệu Overpass là 25/12/2026 lúc 07:31:45 UTC. Đối chiếu thêm [Overture Transportation](https://docs.overturemaps.org/guides/transportation/) trong [bản phát hành 16/12/2026](https://stac.overturemaps.org/2026-12-16.0/transportation/segment/collection.json). Có 1.685 đoạn dự án tìm thấy cùng mã đường nguồn. Nhiều bản ghi dùng chung OSM nên đây không phải xác nhận độc lập. Cùng mã nguồn cũng chưa bảo đảm hai đoạn cùng phạm vi.

## Kiểm thử

- 16/16 bộ đạt, gồm kiểm thử hồi quy ảnh nền, tìm đường, phân tích không gian và hai bộ mới. Kiểm tra trực tiếp WFS đạt 228/228 trường hợp ghép nút và chiều đi. So sánh A* với phép tính đối chứng trên 120 cặp theo chiều dài và 120 cặp theo thời gian. Đã kiểm tra việc từ chối gắn điểm ngay trên giao cắt khi có hai tầng khả dụng.
- Microsoft Edge đã mở đủ 11 vị trí ưu tiên, các điểm 2, 53, 54 và những đầu công trình khác. Đồ thị xe máy ở hai bản đều có 4.839 đỉnh, 5.149 cạnh, tổng khoảng 165 km.
- Tuyến xe máy thử từ đường dưới lên cầu Câu Lâu mới, A (108.27178, 15.86418) đến B (108.27185, 15.86508). Edge hiển thị 4,40 km, 4,58 km và 5,84 km. Đồ thị cho kết quả tuyến ngắn nhất khoảng 4.405 m, khớp Dijkstra. Tuyến không chuyển tầng trực tiếp. Khoảng 4,18 km trên tuyến ngắn nhất thiếu giới hạn tốc độ.

Bảng Kiem-tra-76-vi-tri.csv và lớp Doi-chieu-76-vi-tri.geojson dùng cùng số thứ tự với giao diện. Bảng Thuoc-tinh-1745-doan.csv có mã, phiên bản, ngày sửa, độ lệch, cảnh báo và liên kết nguồn cho từng đoạn. Hai kiểm thử mới chạy bằng `node tests/road-audit.cjs --live` và `node tests/direction-data.cjs --live` khi GeoServer cục bộ hoạt động.
