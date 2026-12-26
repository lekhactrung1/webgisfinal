// Giữ máy chủ gốc khi mở file; khi chạy HTTP qua LAN, dùng IP/hostname của máy chủ web.
// Có thể đặt window.WEBGIS_GEOSERVER trước config.js để dùng reverse proxy / máy chủ riêng.
const GEOSERVER_ROOT = (window.WEBGIS_GEOSERVER || (location.protocol === "file:" ? "http://localhost:8080/geoserver" : location.protocol + "//" + location.hostname + ":8080/geoserver")).replace(/\/$/, "");
const CONFIG = {
    // Mở HTML trên chính laptop đang chạy GeoServer ở cổng 8080.
    wmsUrl: GEOSERVER_ROOT + "/wms",
    // Dịch vụ WFS dùng để lấy hình học đường cho chức năng tìm đường (cùng máy chủ với WMS)
    wfsUrl: GEOSERVER_ROOT + "/wfs",
    // Năm lớp dữ liệu, KHỚP với trang Stores và Styles của workspace webgis trên GeoServer.
    // THỨ TỰ Ở ĐÂY = THỨ TỰ VẼ (lớp đầu vẽ dưới cùng, lớp cuối vẽ trên cùng):
    // vùng (Dân cư) ở dưới, rồi đường, nút giao, và Bệnh viện / Trường học vẽ trên cùng
    // để không bị Dân cư hay Đường che mất.
    //   name : tên layer (cột Name ở GeoServer > Layers)
    //   store: tên store chứa dữ liệu (GeoServer > Stores)
    //   style: style đã publish trong workspace webgis (GeoServer > Styles)
    dataLayers: [
        { key: "dancu",     name: "webgis:DanCu",        store: "DanCu",        title: "Dân cư",           style: "webgis:style.sld_DanCu" },
        { key: "duong",     name: "webgis:DuongGT",      store: "DuongGT",      title: "Đường giao thông", style: "webgis:style.sld_DuongGT" },
        { key: "nutgiao",   name: "webgis:NutGT",        store: "NutGT",        title: "Nút giao thông",   style: "webgis:style.sld_NutGT" },
        { key: "benhvien",  name: "webgis:benhvien",    store: "BenhVienData", title: "Cơ sở y tế",        style: "webgis:sld_nha va duong.sld_BenhVien" },
        { key: "truonghoc", name: "webgis:truonghoc",    store: "TruongHoc",    title: "Trường học",       style: "webgis:sld_nha va duong.sld_truonghoc" }
    ],
    // Tìm đường ngắn nhất: dựng mạng đường từ layer đường (và layer nút giao nếu có)
    facilityNames: {"webgis:benhvien": ["Bệnh_Vi"], "webgis:truonghoc": ["Trường"]}, // Ví dụ {"webgis:benhvien": ["TenBV"]} nếu tên cột khác quy ước.
    routing: {
        speeds: {motorcycle: 30, motorcar: 35, foot: 5}, // km/h, vận tốc tham khảo trước khi áp dụng giới hạn.
        roadClassField: "",
        allowedRoadClasses: [], // Danh sách mã loại đường được phép đi theo dữ liệu thực tế.
        onewayField: "", // Tự nhận cột oneway. Với schema khác, đặt tên và ánh xạ bên dưới.
        onewayValues: {"yes": 1, "true": 1, "1": 1, "-1": -1, "reverse": -1, "no": 0, "0": 0},
        roadLayer: "webgis:DuongGT",
        nodeLayer: "webgis:NutGT",   // để "" nếu không muốn dùng nút giao
        snapMeters: 3,               // ngưỡng tra cứu ứng viên NutGT, không nối chỉ vì ở gần
        maxClickMeters: 300          // điểm chọn cách đường xa hơn mức này thì báo lỗi
    },
    wmsTitle: "Bản đồ tổng hợp",
    center: [108.2706, 15.8851], // [kinh độ, vĩ độ]
    zoom: 13,
    buildings: {layer: "webgis:DanCu", geometryField: "the_geom", heightField: "", defaultHeight: 5},
    // Lọc trong hệ tọa độ gốc trước khi GeoServer chiếu sang EPSG:3857.
    facilityBounds: {"webgis:benhvien": "0,0,1000000,10000000,EPSG:32649"},
    scene: { terrain: false, maxFlowPoints: 160, flowIntervalMs: 180 },
    // Email liên hệ BẮT BUỘC theo usage policy của Nominatim
    nominatimEmail: "lktrungdut@gmail.com",
    pdf: {
        dpi: 150,
        // Tiêu đề PDF = chuỗi này + tên các lớp đang bật
        title: "Bản đồ tổng hợp",
        footer: "WebGIS PBL4 - Bản quyền thuộc Lê Khắc Trung",
        fileName: "BanDo_BanDoTongHop.pdf",
        renderTimeoutMs: 30000
    }
};

// Mỗi thư viện chỉ nạp khi người dùng mở chức năng tương ứng.
const loadMapScript = (() => {
    const loading = new Map();
    return function load(url) {
        if (!loading.has(url)) {
            const promise = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = url;
                script.onload = resolve;
                script.onerror = () => {
                    loading.delete(url);
                    script.remove();
                    reject(new Error("Không tải được " + url));
                };
                document.head.append(script);
            });
            loading.set(url, promise);
        }
        return loading.get(url);
    };
})();
