/* ==========================================================
   FinGlobe · 2D 平面世界地图（SVG + d3-geo + TopoJSON）
   真实国界 / 中文国名 / 热点精准投影 / 自适应尺寸
   ========================================================== */
(function () {
  "use strict";

  window.HEAT_COLORS = ["#4f86f7", "#4f86f7", "#f0a020", "#e5484d", "#e5484d"];
  window.HEAT_LABELS = ["平静", "关注", "升温", "火热", "极热"];

  /* 主要金融市场（ISO 3166-1 数字码） */
  var MAJOR = {
    "840": 1, "156": 1, "392": 1, "826": 1, "276": 1, "250": 1,
    "356": 1, "076": 1, "124": 1, "036": 1, "643": 1, "410": 1,
    "380": 1, "724": 1, "484": 1, "360": 1, "682": 1, "792": 1,
    "756": 1, "528": 1, "702": 1, "344": 1, "710": 1, "032": 1
  };

  /* 金融市场中心注记（不是热点） */
  var CITIES = [
    { code: "NYC", lat: 40.71, lng: -74.01, dx: 7, dy: 3 },
    { code: "TOR", lat: 43.65, lng: -79.38, dx: -25, dy: 11 },
    { code: "SAO", lat: -23.55, lng: -46.63, dx: 7, dy: 3 },
    { code: "LDN", lat: 51.51, lng: -0.13, dx: -23, dy: -7 },
    { code: "FRA", lat: 50.11, lng: 8.68, dx: 7, dy: -7 },
    { code: "BOM", lat: 19.08, lng: 72.88, dx: 7, dy: 3 },
    { code: "DXB", lat: 25.20, lng: 55.27, dx: 7, dy: 3 },
    { code: "SEL", lat: 37.57, lng: 126.98, dx: -24, dy: -7 },
    { code: "TYO", lat: 35.68, lng: 139.69, dx: 7, dy: 3 },
    { code: "SHA", lat: 31.23, lng: 121.47, dx: -27, dy: 11 },
    { code: "HKG", lat: 22.32, lng: 114.17, dx: 7, dy: 11 },
    { code: "SGP", lat: 1.35, lng: 103.82, dx: 7, dy: 3 },
    { code: "SYD", lat: -33.87, lng: 151.21, dx: 7, dy: 3 }
  ];

  function svgEl(name, attrs) {
    var el = document.createElementNS("http://www.w3.org/2000/svg", name);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    }
    return el;
  }

  function heatColor(level) {
    return window.HEAT_COLORS[level] || window.HEAT_COLORS[0];
  }

  window.createFinMap = function (opts) {
    var svg = document.querySelector(opts.svg);
    var stage = document.querySelector(opts.stage);
    if (!svg || !stage) return null;
    if (!window.d3 || !window.topojson || !window.WORLD_TOPO) return null;

    var W = 0;
    var H = 0;
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    var topo = window.WORLD_TOPO;
    var features = topojson.feature(topo, topo.objects.countries).features
      .filter(function (f) { return String(f.id) !== "010"; }); // 去掉南极洲
    var collection = { type: "FeatureCollection", features: features };

    var ocean = svgEl("rect", { class: "ocean", x: 0, y: 0, width: 10, height: 10 });
    svg.appendChild(ocean);

    var gGrid = svgEl("g", { class: "map-grid" });
    var gratPath = svgEl("path", { class: "graticule" });
    gGrid.appendChild(gratPath);
    svg.appendChild(gGrid);

    var gCountries = svgEl("g", { class: "countries" });
    var countryList = [];
    var countryNames = window.COUNTRY_ZH || {};

    features.forEach(function (f) {
      var id = String(f.id || "");
      var en = (f.properties && f.properties.name) || "";
      var zh = countryNames[id] || en;
      var p = svgEl("path", {
        class: "country" + (MAJOR[id] ? " major" : ""),
        "data-id": id
      });
      p.addEventListener("mouseenter", function (e) {
        if (opts.onCountryEnter) opts.onCountryEnter(zh, en, e, !!MAJOR[id]);
      });
      p.addEventListener("mousemove", function (e) {
        if (opts.onCountryMove) opts.onCountryMove(e);
      });
      p.addEventListener("mouseleave", function () {
        if (opts.onCountryLeave) opts.onCountryLeave();
      });
      gCountries.appendChild(p);
      countryList.push({ feature: f, el: p });
    });
    svg.appendChild(gCountries);

    var gCities = svgEl("g", { class: "cities" });
    var cityList = [];
    CITIES.forEach(function (c) {
      var g = svgEl("g", { class: "city-mark" });
      g.appendChild(svgEl("line", { x1: -3.2, y1: 0, x2: 3.2, y2: 0 }));
      g.appendChild(svgEl("line", { x1: 0, y1: -3.2, x2: 0, y2: 3.2 }));
      var t = svgEl("text", { x: c.dx, y: c.dy });
      t.textContent = c.code;
      g.appendChild(t);
      gCities.appendChild(g);
      cityList.push({ data: c, el: g });
    });
    svg.appendChild(gCities);

    var gSpots = svgEl("g", { class: "spots" });
    var spotList = [];
    var spotById = {};
    var items = opts.items || [];

    function select(item, evt) {
      if (!opts.onSelect) return;
      if (evt && typeof evt.clientX === "number") {
        opts.onSelect(item, evt);
        return;
      }
      var r = evt && evt.currentTarget ? evt.currentTarget.getBoundingClientRect() : null;
      opts.onSelect(item, r ? { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 } : null);
    }

    items.forEach(function (it) {
      var region = it.region || {};
      var lat = Number(region.lat);
      var lng = Number(region.lng);
      if (!isFinite(lat) || !isFinite(lng)) return;

      var level = it.heat_level || 0;
      var r = [5.5, 6.5, 7.5, 8.5, 9.5][level] || 6.5;
      var color = heatColor(level);
      var g = svgEl("g", {
        class: "spot" + (it.is_new ? " is-new" : ""),
        "data-id": it.id,
        tabindex: "0",
        role: "button",
        "aria-label": it.title
      });
      g.style.color = color;
      g.appendChild(svgEl("circle", { class: "halo", r: r + 2.5, stroke: color }));
      g.appendChild(svgEl("circle", { class: "hit", r: Math.max(14, r + 6) }));
      g.appendChild(svgEl("circle", { class: "dot", r: r, fill: color }));

      g.addEventListener("mouseenter", function (e) {
        g.classList.add("is-hot");
        if (opts.onSpotEnter) opts.onSpotEnter(it, e);
      });
      g.addEventListener("mousemove", function (e) {
        if (opts.onSpotMove) opts.onSpotMove(e);
      });
      g.addEventListener("mouseleave", function () {
        g.classList.remove("is-hot");
        if (opts.onSpotLeave) opts.onSpotLeave();
      });
      g.addEventListener("click", function (e) {
        e.stopPropagation();
        select(it, e);
      });
      g.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select(it, e);
        }
      });

      gSpots.appendChild(g);
      spotList.push({ item: it, el: g });
      spotById[it.id] = g;
    });
    svg.appendChild(gSpots);

    var path = null;
    var proj = null;

    function layout() {
      var rect = stage.getBoundingClientRect();
      W = Math.max(320, Math.round(rect.width));
      H = Math.max(220, Math.round(rect.height));
      svg.setAttribute("viewBox", "0 0 " + W + " " + H);

      proj = d3.geoEquirectangular().fitExtent(
        [[18, 12], [W - 18, H - 20]],
        collection
      );
      path = d3.geoPath(proj);

      ocean.setAttribute("width", W);
      ocean.setAttribute("height", H);
      gratPath.setAttribute("d", path(d3.geoGraticule10()) || "");

      countryList.forEach(function (c) {
        c.el.setAttribute("d", path(c.feature) || "");
      });

      cityList.forEach(function (c) {
        var xy = proj([c.data.lng, c.data.lat]);
        if (!xy) { c.el.setAttribute("display", "none"); return; }
        c.el.removeAttribute("display");
        c.el.setAttribute("transform", "translate(" + xy[0].toFixed(1) + "," + xy[1].toFixed(1) + ")");
      });

      spotList.forEach(function (s) {
        var xy = proj([Number(s.item.region.lng), Number(s.item.region.lat)]);
        if (!xy) { s.el.setAttribute("display", "none"); return; }
        s.el.removeAttribute("display");
        s.el.setAttribute("transform", "translate(" + xy[0].toFixed(1) + "," + xy[1].toFixed(1) + ")");
      });
    }

    layout();

    var resizeTimer = null;
    function scheduleLayout() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(layout, 140);
    }
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(scheduleLayout);
      ro.observe(stage);
    }
    window.addEventListener("resize", scheduleLayout);

    return {
      projection: function () { return proj; },
      setVisibleIds: function (idSet) {
        Object.keys(spotById).forEach(function (id) {
          spotById[id].classList.toggle("is-dim", !idSet.has(id));
        });
      },
      setHighlight: function (id) {
        Object.keys(spotById).forEach(function (k) {
          spotById[k].classList.toggle("is-hot", k === id);
        });
      },
      focusSpot: function (id) {
        var g = spotById[id];
        if (g) g.focus({ preventScroll: true });
      },
      layout: layout
    };
  };
})();
