/* ==========================================================
   FinGlobe · 主页面
   2D 地图联动 / 热点榜 / 筛选搜索 / 详情面板 / 可收起右栏
   ========================================================== */
(function () {
  "use strict";

  var DATA = window.NEWS_DATA || { items: [] };
  var ITEMS = (DATA.items || []).slice();

  var HEAT_COLORS = window.HEAT_COLORS;
  var HEAT_LABELS = window.HEAT_LABELS;
  var CATEGORIES = ["全部", "宏观", "股市", "公司", "国际", "大宗", "汇率"];

  var state = { category: "全部", query: "", selectedId: null, hoveredId: null };
  var mapApi = null;
  var lastPointer = null;

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtTime(iso) {
    if (!iso) return "--";
    return iso.replace("T", " ").slice(5, 16);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function heatColor(level) { return HEAT_COLORS[level] || HEAT_COLORS[0]; }
  function heatLabel(level) { return HEAT_LABELS[level] || HEAT_LABELS[0]; }

  /* ---------- DOM ---------- */
  var workspace = document.getElementById("workspace");
  var stage = document.getElementById("map-stage");
  var rail = document.getElementById("rail");
  var railToggle = document.getElementById("rail-toggle");
  var railTab = document.getElementById("rail-tab");
  var railTabCount = document.getElementById("rail-tab-count");
  var listEl = document.getElementById("hot-list");
  var chipsEl = document.getElementById("cat-chips");
  var searchEl = document.getElementById("search");
  var itemCountEl = document.getElementById("item-count");
  var mapTooltip = document.getElementById("map-tooltip");
  var countryTip = document.getElementById("country-tip");
  var ctZh = document.getElementById("ct-zh");
  var ctEn = document.getElementById("ct-en");
  var ctTag = document.getElementById("ct-tag");
  var detailMask = document.getElementById("detail-mask");
  var detailPanel = document.getElementById("detail-panel");

  /* ---------- 地图 ---------- */
  mapApi = window.createFinMap({
    svg: "#world-map",
    stage: "#map-stage",
    items: ITEMS,
    onSelect: function (item, evt) { selectItem(item, evt); },
    onSpotEnter: function (item, evt) {
      hideCountryTip();
      showMapTooltip(item, evt);
      state.hoveredId = item.id;
      linkRow(item.id, true);
    },
    onSpotMove: function (evt) { positionMapTooltip(evt); },
    onSpotLeave: function () {
      hideMapTooltip();
      linkRow(state.hoveredId, false);
      state.hoveredId = null;
      if (!state.selectedId && mapApi) mapApi.setHighlight(null);
    },
    onCountryEnter: function (zh, en, evt, isMajor) {
      hideMapTooltip();
      ctZh.textContent = zh;
      ctEn.textContent = en;
      ctTag.textContent = isMajor ? "主要金融市场" : "";
      countryTip.classList.add("show");
      countryTip.setAttribute("aria-hidden", "false");
      positionCountryTip(evt);
    },
    onCountryMove: function (evt) { positionCountryTip(evt); },
    onCountryLeave: hideCountryTip
  });

  function stagePoint(evt) {
    var r = stage.getBoundingClientRect();
    return { x: evt.clientX - r.left, y: evt.clientY - r.top, w: r.width, h: r.height };
  }

  function positionCountryTip(evt) {
    var p = stagePoint(evt);
    var tw = countryTip.offsetWidth || 120;
    var th = countryTip.offsetHeight || 28;
    var x = p.x + 14;
    var y = p.y - th - 10;
    if (x + tw > p.w - 6) x = p.x - tw - 12;
    if (y < 4) y = p.y + 16;
    countryTip.style.left = clamp(x, 4, p.w - tw - 4) + "px";
    countryTip.style.top = clamp(y, 4, p.h - th - 4) + "px";
  }
  function hideCountryTip() {
    countryTip.classList.remove("show");
    countryTip.setAttribute("aria-hidden", "true");
  }

  function showMapTooltip(item, evt) {
    if (!item) return;
    var color = heatColor(item.heat_level);
    mapTooltip.innerHTML =
      '<div class="mt-top">' +
        '<span class="mt-cat">' + esc(item.category) + '</span>' +
        '<span class="mt-heat" style="color:' + color + '">' +
          '<i style="background:' + color + '"></i>' + item.heat + " · " + heatLabel(item.heat_level) +
        "</span>" +
      "</div>" +
      '<div class="mt-title">' + esc(item.title) + "</div>" +
      '<div class="mt-foot">' + esc(item.region.name) + " · " + esc(item.source) + " · " + fmtTime(item.published_at) + "</div>";
    mapTooltip.classList.add("show");
    mapTooltip.setAttribute("aria-hidden", "false");
    positionMapTooltip(evt);
  }
  function positionMapTooltip(evt) {
    if (!evt) return;
    var p = stagePoint(evt);
    var tw = mapTooltip.offsetWidth || 288;
    var th = mapTooltip.offsetHeight || 96;
    var x = p.x + 16;
    var y = p.y - th - 12;
    if (x + tw > p.w - 8) x = p.x - tw - 16;
    if (y < 6) y = p.y + 18;
    mapTooltip.style.left = clamp(x, 6, p.w - tw - 6) + "px";
    mapTooltip.style.top = clamp(y, 6, p.h - th - 6) + "px";
  }
  function hideMapTooltip() {
    mapTooltip.classList.remove("show");
    mapTooltip.setAttribute("aria-hidden", "true");
  }

  /* ---------- 数据筛选 ---------- */
  function filteredItems() {
    var q = state.query.trim().toLowerCase();
    return ITEMS.filter(function (it) {
      if (state.category !== "全部" && it.category !== state.category) return false;
      if (q) {
        var hay = (it.title + " " + (it.brief || "") + " " + it.region.name + " " + it.region.country + " " + it.source).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) { return b.heat - a.heat; });
  }

  function linkRow(id, on) {
    if (!id) return;
    var row = listEl.querySelector('.hot-item[data-id="' + id + '"]');
    if (row) row.classList.toggle("is-linked", on);
  }

  /* ---------- 热点榜 ---------- */
  function renderList() {
    var list = filteredItems();
    itemCountEl.textContent = list.length + " 条";
    railTabCount.textContent = list.length;

    if (!list.length) {
      listEl.innerHTML = '<li class="empty-tip">没有匹配的热点，换个关键词试试</li>';
    } else {
      var html = "";
      list.forEach(function (it, i) {
        var color = heatColor(it.heat_level);
        html +=
          '<li class="hot-item' + (it.id === state.selectedId ? " active" : "") + '" data-id="' + esc(it.id) + '">' +
            '<div class="rank">' + String(i + 1).padStart(2, "0") + "</div>" +
            '<div class="item-main">' +
              '<div class="item-title">' + esc(it.title) + "</div>" +
              '<div class="item-meta">' +
                '<span class="heat-badge" style="color:' + color + '">' +
                  '<span class="heat-bar"><i style="width:' + it.heat + '%;background:' + color + '"></i></span>' +
                  it.heat + " · " + heatLabel(it.heat_level) +
                "</span>" +
                '<span class="tag">' + esc(it.category) + "</span>" +
                (it.is_new ? '<span class="tag new">NEW</span>' : "") +
                '<span class="region-tag">' + esc(it.region.name) + "</span>" +
                "<span>" + esc(it.source) + " · " + fmtTime(it.published_at) + "</span>" +
              "</div>" +
            "</div>" +
          "</li>";
      });
      listEl.innerHTML = html;
    }

    listEl.querySelectorAll(".hot-item").forEach(function (el) {
      var id = el.dataset.id;
      var item = ITEMS.find(function (x) { return x.id === id; });
      el.addEventListener("click", function (evt) {
        if (item) selectItem(item, evt);
      });
      el.addEventListener("mouseenter", function () {
        if (!item) return;
        state.hoveredId = id;
        if (mapApi) mapApi.setHighlight(id);
        el.classList.add("is-linked");
      });
      el.addEventListener("mouseleave", function () {
        el.classList.remove("is-linked");
        if (mapApi && !state.selectedId) mapApi.setHighlight(null);
        state.hoveredId = null;
      });
    });

    updateStats(list);
    if (mapApi) {
      mapApi.setVisibleIds(new Set(list.map(function (x) { return x.id; })));
    }
  }

  function updateStats(list) {
    var hot = 0, warm = 0, cool = 0;
    var markets = {}, countries = {};
    list.forEach(function (it) {
      var lv = it.heat_level || 0;
      if (lv >= 3) hot++;
      else if (lv === 2) warm++;
      else cool++;
      if (it.region) {
        markets[it.region.name] = 1;
        countries[it.region.country] = 1;
      }
    });
    document.getElementById("cnt-hot").textContent = hot;
    document.getElementById("cnt-warm").textContent = warm;
    document.getElementById("cnt-cool").textContent = cool;
    document.getElementById("stat-signals").textContent = list.length;
    document.getElementById("stat-markets").textContent = Object.keys(markets).length;
    document.getElementById("stat-countries").textContent = Object.keys(countries).length;
  }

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

  /* ---------- 详情面板 ---------- */
  var detailTimer = null;

  function selectItem(item, evt) {
    if (!item) return;
    state.selectedId = item.id;
    renderList();
    openDetail(item, evt);
    if (window.matchMedia("(max-width: 1080px)").matches) closeRail();
  }

  function openDetail(item, evt) {
    document.getElementById("dp-title").textContent = item.title;
    document.getElementById("dp-brief").textContent = item.brief || "";

    var color = heatColor(item.heat_level);
    document.getElementById("dp-tags").innerHTML =
      '<span class="heat-badge" style="color:' + color + '">' +
        "热度 " + item.heat + " · " + heatLabel(item.heat_level) +
      "</span>" +
      '<span class="tag">' + esc(item.category) + "</span>" +
      (item.is_new ? '<span class="tag new">NEW</span>' : "") +
      '<span class="tag">' + esc(item.region.name) + " · " + esc(item.region.country) + "</span>" +
      '<span class="tag">' + esc(item.source) + " · " + fmtTime(item.published_at) + "</span>";

    var a = item.analysis || {};
    document.getElementById("dp-summary").textContent = a.summary || item.brief || "暂无分析";
    document.getElementById("dp-impact").textContent = a.impact || "暂无分析";
    document.getElementById("dp-risk").textContent = a.risk || "暂无风险提示";
    document.getElementById("dp-source").textContent = item.brief || "";

    var conceptsEl = document.getElementById("dp-concepts");
    conceptsEl.innerHTML = "";
    (a.concepts || []).forEach(function (c) {
      var s = document.createElement("span");
      s.textContent = c;
      conceptsEl.appendChild(s);
    });

    var panelW = detailPanel.offsetWidth || 520;
    var rightGap = parseFloat(window.getComputedStyle(detailPanel).right) || 14;
    var left = window.innerWidth - panelW - rightGap;
    var ox = evt && typeof evt.clientX === "number" ? evt.clientX - left : panelW * 0.5;
    var oy = evt && typeof evt.clientY === "number" ? evt.clientY : window.innerHeight * 0.5;
    detailPanel.style.setProperty("--ox", clamp(ox, 0, panelW) + "px");
    detailPanel.style.setProperty("--oy", clamp(oy, 0, window.innerHeight) + "px");

    clearTimeout(detailTimer);
    detailPanel.classList.add("show");
    detailMask.classList.add("show");
    detailPanel.setAttribute("aria-hidden", "false");
    document.body.classList.add("locked");
    if (mapApi) mapApi.setHighlight(item.id);
  }

  function closeDetail() {
    detailPanel.classList.remove("show");
    detailMask.classList.remove("show");
    detailPanel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("locked");
    state.selectedId = null;
    renderList();
    if (mapApi) mapApi.setHighlight(state.hoveredId || null);
  }

  /* ---------- 右栏收起 / 展开 ---------- */
  var DESKTOP = window.matchMedia("(min-width: 1081px)");
  var STORE_KEY = "finglobe.rail.collapsed";

  function railIsOpen() {
    return DESKTOP.matches
      ? !workspace.classList.contains("rail-collapsed")
      : rail.classList.contains("open");
  }

  function syncRailUI() {
    var open = railIsOpen();
    if (railToggle) railToggle.setAttribute("aria-expanded", String(open));
    if (railTab) railTab.setAttribute("aria-expanded", String(open));
    railTab.querySelector(".rt-label").textContent = open ? "收起" : "热点榜";
  }

  function toggleRail() {
    if (DESKTOP.matches) {
      var collapsed = workspace.classList.toggle("rail-collapsed");
      try { localStorage.setItem(STORE_KEY, collapsed ? "1" : "0"); } catch (e) {}
    } else {
      rail.classList.toggle("open");
    }
    syncRailUI();
  }

  function closeRail() {
    if (!DESKTOP.matches) {
      rail.classList.remove("open");
      syncRailUI();
    }
  }

  function initRailState() {
    if (DESKTOP.matches) {
      var saved = "0";
      try { saved = localStorage.getItem(STORE_KEY) || "0"; } catch (e) {}
      workspace.classList.toggle("rail-collapsed", saved === "1");
    }
    syncRailUI();
  }

  /* ---------- 行情 ---------- */
  function fmtPrice(n) {
    return Number(n).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderMarket() {
    var M = window.MARKET_DATA || { quotes: [], updated_at: "" };
    var el = document.getElementById("market-cards");
    el.style.setProperty("--cols", Math.max(1, (M.quotes || []).length));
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

  /* ---------- 时钟 ---------- */
  function tickClock() {
    var now = new Date();
    document.getElementById("clock").textContent =
      String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    if (railToggle) railToggle.addEventListener("click", toggleRail);
    if (railTab) railTab.addEventListener("click", toggleRail);
    document.getElementById("rail-close").addEventListener("click", closeRail);

    searchEl.addEventListener("input", function () {
      state.query = searchEl.value;
      renderList();
    });

    detailMask.addEventListener("click", closeDetail);
    document.getElementById("dp-close").addEventListener("click", closeDetail);
    document.getElementById("dp-close-2").addEventListener("click", closeDetail);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (detailPanel.classList.contains("show")) closeDetail();
        else if (rail.classList.contains("open")) closeRail();
      }
    });

    stage.addEventListener("mouseleave", function () {
      hideMapTooltip();
      hideCountryTip();
    });

    window.addEventListener("resize", function () {
      hideMapTooltip();
      hideCountryTip();
    });

    DESKTOP.addEventListener("change", function () {
      rail.classList.remove("open");
      initRailState();
    });
  }

  /* ---------- 初始化 ---------- */
  function init() {
    var t = document.getElementById("update-time");
    var w = document.getElementById("update-window");
    t.textContent = fmtTime(DATA.updated_at);
    w.textContent = DATA.last_window || "--";

    renderChips();
    renderList();
    renderMarket();
    initRailState();
    bindEvents();
    tickClock();
    setInterval(tickClock, 30000);
  }

  init();
})();
