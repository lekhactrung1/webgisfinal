const Workspace = (() => {
    const el=id=>document.getElementById(id);
    const titles={layers:"Lớp bản đồ",stats:"Thống kê",tools:"Phân tích không gian",journeys:"Chỉ đường",pdf:"Xuất bản đồ"};
    function title(key){
        el("page-name").textContent=titles[key];
        el("layer-count").hidden=key!=="layers";
    }
    function setupLayerList(){
        const controls=[...document.querySelectorAll(".map-layer input")];
        const badge=el("layer-count");
        function update(){
            const active=controls.filter(input=>input.checked).length;
            badge.querySelector("span").textContent=active+" / "+controls.length;
            badge.title="Đang hiển thị "+active+" trong "+controls.length+" lớp";
            badge.setAttribute("aria-label",badge.title);
        }
        controls.forEach(input=>{
            input.addEventListener("change", update);
            input.title=input.labels[0].title="Bật hoặc tắt lớp "+input.labels[0].textContent.trim();
        });
        update();
    }
    function setup(){
        const theme=el("theme");
        function apply(dark){
            document.documentElement.dataset.theme=dark?"dark":"light";
            theme.innerHTML=gisIcon(dark?"sun":"moon");
            theme.title=dark?"Chuyển sang giao diện sáng":"Chuyển sang giao diện tối";
            theme.setAttribute("aria-label",theme.title);
            window.dispatchEvent(new Event("gis-theme"));
        }
        let dark=false;
        try {dark=localStorage.getItem("dienban-theme")==="dark";}catch{}
        apply(dark);
        theme.onclick=()=>{
            apply(!dark);dark=!dark;
            try{localStorage.setItem("dienban-theme",dark?"dark":"light");}catch{}
        };
        for(const [id,name] of Object.entries({"collapse-panel":"panel-left-close","reload-buildings":"refresh-cw",
            "ol-popup-closer":"x",fullscreen:"maximize","zoom-in":"plus","zoom-out":"minus","quick-home":"house"})){
            el(id).innerHTML=gisIcon(name);
        }
        el("panel-toggle").insertAdjacentHTML("afterbegin",gisIcon("panel-left-open"));
        for(const [id,name] of Object.entries({"btn-locate":"locate-fixed","btn-reset":"house",
            "btn-measure-distance":"ruler","btn-measure-area":"land-plot","btn-clear-measure":"eraser",
            "btn-route":"map-pin","btn-route-clear":"trash-2"})){
            const b=el(id)?.querySelector("b"); if(b)b.outerHTML=gisIcon(name);
        }
        document.querySelectorAll("[data-glyph]").forEach(b=>b.insertAdjacentHTML("afterbegin",gisIcon(b.dataset.glyph)));
        setupLayerList();
        const find=document.querySelector(".search-wrap button");
        find.title=find.ariaLabel="Tìm kiếm"; find.innerHTML=gisIcon("search");
        document.querySelectorAll("button").forEach(b=>{
            if(!b.title)b.title=b.getAttribute("aria-label")||b.textContent.trim();
        });
        document.querySelectorAll(".ol-attribution button").forEach(b=>b.title="Nguồn bản đồ");
        document.querySelectorAll(".ol-rotate button").forEach(b=>b.title="Xoay về hướng Bắc");
    }
    return {setup,title};
})();
