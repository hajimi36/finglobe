/* ==========================================================
   FinGlobe - 主页面应用逻辑
   数据加载 / 侧边栏热度榜 / 分类与搜索 / 悬停信息窗 /
   详情面板 / 地球交互联动
   ========================================================== */
(function () {
  "use strict";

  var DATA = window.NEWS_DATA || { items: [] };
  var ITEMS = DATA.items || [];

  var HEAT_COLORS = FinGlobe.HEAT_COLORS;
  var HEAT_LABELS = FinGlobe.HEAT_LABELS;

  var CATEGORIES = ["全部", "宏观", "股市", "公司", "国际", "大宗", "汇率"];

  var state = { category: "全部", query: "", selectedId: null };

  /* ---------- 工具函数 ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtTime(iso) {
    if (!iso) return "";
    return iso.replace("T", " ").slice(5, 16);
  }

  function heatColor(level) { return HEAT_COLORS[level] || HEAT_COLORS[0]; }
  function heatLabel(level) { return HEAT_LABELS[level] || HEAT_LABELS[0]; }

  /* ---------- DOM 引用 ---------- */
  var canvas = document.getElementById("globe-canvas");
  var listEl = document.getElementById("hot-list");
  var chipsEl = document.getElementById("cat-chips");
  var searchEl = document.getElementById("search");
  var tooltipEl = document.getElementById("tooltip");
  var detailMask = document.getElementById("detail-mask");
  var detailPanel = document.getElementById("detail-panel");
  var sidebar = document.getElementById("sidebar");
  var sidebarToggle = document.getElementById("sidebar-toggle");
  var itemCountEl = document.getElementById("item-count");

  /* ---------- 3D 地球 ---------- */
  var globe = new FinGlobe(canvas);
  globe.setHotspots(ITEMS);

  /* ---------- 侧边栏渲染 ---------- */
  function filteredItems() {
    var q = state.query.trim().toLowerCase();
    return ITEMS.filter(function (it) {
      if (state.category !== "全部" && it.category !== state.category) return false;
      if (q) {
        var hay = (it.title + " " + it.brief + " " + it.region.name + " " + it.source).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) { return b.heat - a.heat; });
  }

  function renderList() {
    var list = filteredItems();
    itemCountEl.textContent = list.length + " 条";
    if (!list.length) {
      listEl.innerHTML = '<div class="empty-tip">没有匹配的热点，换个关键词试试</div>';
      return;
    }
    var html = "";
    list.forEach(function (it, i) {
      var color = heatColor(it.heat_level);
      var newTag = it.is_new ? '<span class="tag new">新热点</span>' : "";
      html +=
        '<li class="hot-item' + (it.id === state.selectedId ? " active" : "") + '" data-id="' + esc(it.id) + '">' +
          '<div class="rank">' + (i + 1) + "</div>" +
          '<div class="item-main">' +
            '<div class="item-title">' + esc(it.title) + "</div>" +
            '<div class="item-meta">' +
              '<span class="heat-badge" style="color:' + color + '">' +
                '<span class="heat-bar"><i style="width:' + it.heat + '%;background:' + color + '"></i></span>' +
                it.heat + " · " + heatLabel(it.heat_level) +
              "</span>" +
              '<span class="tag">' + esc(it.category) + "</span>" + newTag +
              '<span class="region-tag">' + esc(it.region.name) + "</span>" +
              '<span>' + esc(it.source) + " · " + fmtTime(it.published_at) + "</span>" +
            "</div>" +
          "</div>" +
        "</li>";
    });
    listEl.innerHTML = html;

    listEl.querySelectorAll(".hot-item").forEach(function (el) {
      el.addEventListener("click", function () {
        var item = ITEMS.find(function (x) { return x.id === el.dataset.id; });
        if (item) selectItem(item);
      });
      el.addEventListener("mouseenter", function () {
        var item = ITEMS.find(function (x) { return x.id === el.dataset.id; });
        if (item) globe.setHovered(item.id);
      });
      el.addEventListener("mouseleave", function () {
        globe.setHovered(null);
      });
    });
  }

  /* ---------- 分类筛选 ---------- */
  function renderChips() {
    chipsEl.innerHTML = "";
    CATEGORIES.forEach(function (cat) {
      var btn = document.createElement("button");
      btn.className = "chip" + (state.category === cat ? " active" : "");
      btn.textContent = cat;
      btn.addEventListener("click", function () {
        state.category = cat;
        renderChips();
        renderList();
      });
      chipsEl.appendChild(btn);
    });
  }

  /* ---------- 悬停信息窗 ---------- */
  var hoverItem = null;

  function showTooltip(item) {
    if (hoverItem === item) { positionTooltip(); return; }
    hoverItem = item;
    tooltipEl.innerHTML =
      '<div class="tt-head">' +
        '<span class="tag">' + esc(item.category) + "</span>" +
        '<span class="heat-badge" style="color:' + heatColor(item.heat_level) + '">' +
          item.heat + " · " + heatLabel(item.heat_level) +
        "</span>" +
        '<span class="region-tag">' + esc(item.region.name) + "</span>" +
      "</div>" +
      '<div class="tt-title">' + esc(item.title) + "</div>" +
      '<div class="tt-brief">' + esc(item.brief) + "</div>" +
      '<div class="tt-foot">点击查看 AI 整理 · ' + esc(item.source) + " · " + fmtTime(item.published_at) + "</div>";
    tooltipEl.classList.remove("hidden");
    positionTooltip();
  }

  function positionTooltip() {
    if (!hoverItem) return;
    var pos = globe.projectToScreen(hoverItem);
    if (!pos || pos.behind) { hideTooltip(); return; }
    var w = tooltipEl.offsetWidth || 300;
    var h = tooltipEl.offsetHeight || 120;
    var x = pos.x + 16;
    var y = pos.y - h / 2;
    if (x + w > window.innerWidth - 12) x = pos.x - w - 16;
    if (x < 12) x = 12;
    y = Math.max(10, Math.min(y, window.innerHeight - h - 10));
    tooltipEl.style.left = x + "px";
    tooltipEl.style.top = y + "px";
  }

  function hideTooltip() {
    hoverItem = null;
    tooltipEl.classList.add("hidden");
  }

  /* ---------- 详情面板 ---------- */
  function selectItem(item) {
    state.selectedId = item.id;
    globe.setSelected(item.id);
    renderList();
    openDetail(item);
  }

  function openDetail(item) {
    detailPanel.querySelector(".dp-title").textContent = item.title;
    var meta = detailPanel.querySelector(".dp-meta");
    meta.innerHTML =
      '<span class="chip-line">' +
        '<span class="heat-badge" style="color:' + heatColor(item.heat_level) + '">' +
          "热度 " + item.heat + " · " + heatLabel(item.heat_level) +
        "</span>" +
        '<span class="tag">' + esc(item.category) + "</span>" +
        (item.is_new ? '<span class="tag new">新热点</span>' : "") +
        '<span class="region-tag">' + esc(item.region.name) + " · " + esc(item.region.country) + "</span>" +
        "<span>" + esc(item.source) + "</span>" +
        "<span>" + fmtTime(item.published_at) + "</span>" +
      "</span>";

    var a = item.analysis || {};
    detailPanel.querySelector(".dp-summary").innerHTML =
      "<p>" + esc(a.summary || item.brief) + "</p>";
    detailPanel.querySelector(".dp-impact").innerHTML =
      "<p>" + esc(a.impact || "暂无分析") + "</p>";

    var conceptsEl = detailPanel.querySelector(".dp-concepts");
    conceptsEl.innerHTML = "";
    (a.concepts || []).forEach(function (c) {
      var s = document.createElement("span");
      s.textContent = c;
      conceptsEl.appendChild(s);
    });

    detailPanel.querySelector(".dp-risk").innerHTML =
      "<p>" + esc(a.risk || "暂无风险提示") + "</p>";
    detailPanel.querySelector(".dp-brief").textContent = item.brief;

    detailPanel.classList.add("show");
    detailMask.classList.add("show");
    detailMask.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeDetail() {
    detailPanel.classList.remove("show");
    detailMask.classList.remove("show");
    state.selectedId = null;
    globe.setSelected(null);
    renderList();
    document.body.style.overflow = "";
    setTimeout(function () { detailMask.classList.add("hidden"); }, 260);
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    // 地球悬停 / 点击
    var rafPending = false;
    canvas.addEventListener("mousemove", function (e) {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        var res = globe.pickHit(e.clientX, e.clientY);
        if (res && res.item) {
          // 命中热点：信息窗 + 暂停自转
          canvas.classList.add("hovering");
          globe.setHovered(res.item.id);
          globe.setContinentFocus(null);
          globe.pauseAutoRotate();
          showTooltip(res.item);
        } else {
          canvas.classList.remove("hovering");
          globe.setHovered(null);
          hideTooltip();
          // 未命中热点：悬停哪个大洲，哪个大洲放大
          globe.setContinentFocus(res ? res.point : null);
        }
      });
    });

    canvas.addEventListener("click", function (e) {
      var item = globe.pick(e.clientX, e.clientY);
      if (item) selectItem(item);
    });

    canvas.addEventListener("mousedown", function () { canvas.classList.add("grabbing"); });
    window.addEventListener("mouseup", function () { canvas.classList.remove("grabbing"); });
    canvas.addEventListener("mouseleave", function () {
      canvas.classList.remove("hovering");
      globe.setHovered(null);
      globe.setContinentFocus(null);
      globe.resumeAutoRotate();
      hideTooltip();
    });

    // 详情面板
    detailMask.addEventListener("click", closeDetail);
    detailPanel.querySelector(".dp-close").addEventListener("click", closeDetail);
    document.getElementById("dp-close-2").addEventListener("click", closeDetail);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeDetail();
    });

    // 搜索
    searchEl.addEventListener("input", function () {
      state.query = searchEl.value;
      renderList();
    });

    // 移动端侧边栏
    sidebarToggle.addEventListener("click", function () {
      sidebar.classList.toggle("open");
    });

    // 点击侧边栏条目后自动收起（窄屏）
    if (window.innerWidth <= 960) {
      sidebar.addEventListener("click", function (e) {
        if (e.target.closest(".hot-item")) sidebar.classList.remove("open");
      });
    }

    window.addEventListener("resize", function () {
      globe.onResize();
      if (hoverItem) positionTooltip();
    });
  }

  /* ---------- 市场行情卡片 ---------- */
  function fmtPrice(n) {
    return Number(n).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderMarket() {
    var M = window.MARKET_DATA || { quotes: [], updated_at: "" };
    var el = document.getElementById("market-cards");
    var html = "";
    (M.quotes || []).forEach(function (q) {
      var cls = q.change_pct > 0 ? "up" : (q.change_pct < 0 ? "down" : "flat");
      var sign = q.change_pct > 0 ? "+" : "";
      html +=
        '<div class="mcard">' +
          '<div class="mc-name">' + esc(q.name) + "</div>" +
          '<div class="mc-price">' + fmtPrice(q.price) + "</div>" +
          '<div class="mc-chg ' + cls + '">' + sign + Number(q.change_pct).toFixed(2) + "%</div>" +
        "</div>";
    });
    el.innerHTML = html;
    document.getElementById("market-time").textContent = "更新 " + fmtTime(M.updated_at);
  }

  /* ---------- 初始化 ---------- */
  function init() {
    document.getElementById("update-time").textContent = fmtTime(DATA.updated_at);
    document.getElementById("update-window").textContent = DATA.last_window || "--";

    renderChips();
    renderList();
    renderMarket();
    bindEvents();
  }

  init();
})();
