/* ============================================================
 * 地图视图：SVG + d3.geoNaturalEarth1 + d3.zoom
 * 国界数据：world-atlas countries-110m（真实 TopoJSON）
 * 国家中文名 / 大洲映射：data/geo/country-index.json（由 world-countries 生成）
 * ============================================================ */
window.MapView = (() => {
  // 飞入目标的手动经纬度包围盒 [[西, 南], [东, 北]]，避免海外领地干扰（如美国阿拉斯加、法属圭亚那）
  const FLY_EXTENT = {
    'CN':             [[73, 17],   [135, 54]],
    'US':             [[-125, 24], [-66, 50]],
    'c:156':          [[73, 17],   [135, 54]],
    'c:840':          [[-125, 24], [-66, 50]],
    'c:344':          [[108.5, 18.5], [122.5, 27.5]],   // 香港（110m 地图无独立面，取华南区域）
    'c:702':          [[99.0, 0.0],  [108.0, 6.5]],     // 新加坡（110m 地图无独立面，取马来半岛区域）
    'europe':         [[-11, 35],  [42, 70]],
    'asia':           [[26, -8],   [179, 76]],
    'africa':         [[-18, -35], [52, 38]],
    'north-america':  [[-168, 5],  [-52, 72]],
    'south-america':  [[-82, -56], [-34, 14]],
    'oceania':        [[112, -48], [179, 2]],
  };
  const COUNTRY_ENTITY = { '156': 'CN', '840': 'US' }; // 中国 / 美国 选中国家本身
  // 110m 地图没有独立面的地区，以及欧盟代表团驻地，给动态热度点一个可用坐标
  const HEAT_COORDS = {
    'c:344': [114.17, 22.32],   // 香港
    'c:702': [103.85, 1.29],    // 新加坡
    'c:eu': [4.35, 50.85],      // 布鲁塞尔
  };
  const EXCLUDE_ISO = new Set(['010', '260']); // 南极洲、法属南部领地（非大洲经济体）
  // world-atlas 中无 ISO 数字码的地区，按英文名补映射，保证任何国家都有大洲归属
  const NAME_OVERRIDES = {
    'N. Cyprus':  { n: '北塞浦路斯', c: 'europe' },
    'Somaliland': { n: '索马里兰',   c: 'africa' },
    'Kosovo':     { n: '科索沃',     c: 'europe' },
  };

  let W, H, svg, gMap, gHeat, gHot, projection, path, zoom;
  let heatSpots = [];
  let features = [];
  let featureByIso = {};
  let sourceIsos = new Set();
  let selected = 'global';
  let hoverIso = null;            // 当前悬停国家 iso（用于玻璃折射快照同步）
  let curT = d3.zoomIdentity;     // 当前 d3 zoom 变换（供 GlassFX 实时反算采样坐标）
  let onSelect = () => {};
  let tooltip;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function init(callbacks) {
    onSelect = callbacks.onSelect;
    tooltip = document.getElementById('tooltip');
    svg = d3.select('#map');
    return Promise.all([
      fetch('data/geo/countries-110m.json').then(r => r.json()),
      fetch('data/geo/country-index.json').then(r => r.json()),
    ]).then(([topo, index]) => {
      const fc = topojson.feature(topo, topo.objects.countries);
      features = fc.features
        .filter(f => !EXCLUDE_ISO.has(String(f.id)))
        .map(f => {
          const iso = String(f.id).padStart(3, '0');
          const en = (f.properties && f.properties.name) || '';
          const meta = NAME_OVERRIDES[en] || index[iso];
          if (!meta) console.warn('未匹配国家：', iso, en);
          return {
            f, iso,
            name: meta ? meta.n : (en || '未知地区'),
            continent: meta ? meta.c : guessContinent(f),
          };
        });
      featureByIso = Object.fromEntries(features.map(f => [f.iso, f]));
      const srcItems = (window.SOURCES_DATA && window.SOURCES_DATA.items) || [];
      sourceIsos = new Set(srcItems.map(s => s.iso).filter(Boolean));
      heatSpots = buildHeatSpots();
      draw();
      window.addEventListener('resize', debounce(() => { draw(); reset(); }, 150));
    });
  }

  // 兜底：未匹配到 world-countries 时按质心经纬度粗分大洲，保证任何国家都有归属
  function guessContinent(f) {
    const [lon, lat] = d3.geoCentroid(f);
    if (lat < -10) return lon > 100 ? 'oceania' : 'south-america';
    if (lon < -30) return lat >= 7 ? 'north-america' : 'south-america';
    if (lon < 60) return lat >= 35 ? 'europe' : 'africa';
    return lon > 100 && lat < 0 ? 'oceania' : 'asia';
  }

  function draw() {
    W = window.innerWidth;
    H = window.innerHeight;
    svg.attr('width', W).attr('height', H);
    projection = d3.geoNaturalEarth1().fitSize([W, H], { type: 'Sphere' });
    path = d3.geoPath(projection);

    svg.selectAll('*').remove();

    svg.append('rect').attr('class', 'ocean').attr('width', W).attr('height', H);

    gMap = svg.append('g').attr('class', 'gmap');

    gMap.append('g').attr('class', 'countries')
      .selectAll('path').data(features).join('path')
      .attr('class', 'country')
      .attr('d', d => { d._d = path(d.f); d._p2d = null; return d._d; });

    gHeat = svg.append('g').attr('class', 'heat-spots');
    gHeat.selectAll('g.heat-spot').data(heatSpots).join('g')
      .attr('class', 'heat-spot')
      .each(function (d) {
        const g = d3.select(this);
        g.append('circle').attr('class', 'heat-hit').attr('r', d.r + 14);
        g.append('circle').attr('class', 'heat-halo').attr('r', d.r + 7);
        g.append('circle').attr('class', 'heat-core').attr('r', d.r);
      });

    gHot = svg.append('g').attr('class', 'hotspots');
    gHot.selectAll('g.hotspot').data(window.FG.HOTSPOTS).join('g')
      .attr('class', 'hotspot')
      .each(function () {
        const g = d3.select(this);
        g.append('circle').attr('class', 'hit').attr('r', 14); // 命中区域 28px
        g.append('circle').attr('class', 'dot').attr('r', 4);
        g.append('text').attr('class', 'hotspot-label').attr('x', 9).attr('y', 4).text(d => d.name);
      });

    zoom = d3.zoom()
      .scaleExtent([1, 6])
      .translateExtent([[0, 0], [W, H]])
      .on('start', () => setMapMoving(true))
      .on('zoom', e => {
        curT = e.transform;
        gMap.attr('transform', e.transform);
        positionHotspots(e.transform);
        if (window.GlassFX) window.GlassFX.markDirty(); // 玻璃内折射实时跟随地图平移/缩放
      })
      .on('end', () => setMapMoving(false));
    svg.call(zoom);

    // 事件
    svg.on('click', () => onSelect('global')); // 点击海洋 / 空白
    gMap.selectAll('path.country')
      .on('click', function (e, d) {
        e.stopPropagation();
        if (e.defaultPrevented) return; // 拖拽结束时抑制 click
        const iso = String(d.iso || '').padStart(3, '0');
        onSelect(sourceIsos.has(iso) ? `c:${iso}` : (COUNTRY_ENTITY[iso] || d.continent));
      })
      .on('mouseenter', function (e, d) { hoverIso = d.iso; if (window.GlassFX) window.GlassFX.rebuild(); })
      .on('mousemove', function (e, d) { showTip(d.name, e.clientX, e.clientY); })
      .on('mouseleave', function (e, d) {
        if (hoverIso !== null) { hoverIso = null; if (window.GlassFX) window.GlassFX.rebuild(); }
        hideTip();
      });
    gHot.selectAll('g.hotspot')
      .on('click', function (e, d) {
        e.stopPropagation();
        if (e.defaultPrevented) return;
        onSelect(d.target);
      })
      .on('mousemove', function (e, d) { showTip(d.name, e.clientX, e.clientY); })
      .on('mouseleave', hideTip);
    gHeat.selectAll('g.heat-spot')
      .on('click', function (e, d) {
        e.stopPropagation();
        if (e.defaultPrevented) return;
        onSelect(d.key);
      })
      .on('mousemove', function (e, d) { showTip(`${d.name} · 社区讨论热度 ${d.heat}`, e.clientX, e.clientY); })
      .on('mouseleave', hideTip);

    positionHotspots(d3.zoomIdentity);
    curT = d3.zoomIdentity;
    setSelected(selected);
    initGlassFX();
  }

  /* ---------- GlassFX：实时背景折射（自绘离屏地图快照 + WebGL 位移采样，无 blur） ---------- */
  function initGlassFX() {
    if (!window.GlassFX) return;
    const ok = window.GlassFX.attach({
      getView: () => curT,
      drawSnapshot: drawBaseSnapshot,
    });
    if (ok) window.GlassFX.rebuild();
  }

  /* 绘制基础地图快照（zoom=1 投影坐标，CSS px）：颜色/状态与页面 SVG 一致，供玻璃面板实时采样折射。
     仅在地图样式（选中/悬停/尺寸）变化时重建；平移/缩放由着色器按 curT 反算，不需要重建。 */
  function drawBaseSnapshot(ctx, w, h) {
    ctx.fillStyle = '#DCE6EE';
    ctx.fillRect(0, 0, w, h);
    const isSel = iso => isSelectedCountry(iso, (featureByIso[iso] || {}).continent);
    for (const d of features) {
      if (!d._d) continue;
      const p = d._p2d || (d._p2d = new Path2D(d._d));
      const sel = isSel(d.iso);
      ctx.fillStyle = '#F4F7FA';
      ctx.fill(p);
      if (d.iso === hoverIso) { ctx.fillStyle = '#FFFFFF'; ctx.fill(p); }
      if (sel) { ctx.fillStyle = 'rgba(76,141,255,.20)'; ctx.fill(p); }
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = sel ? '#4C8DFF' : (d.iso === hoverIso ? 'rgba(21,38,58,.48)' : 'rgba(21,38,58,.16)');
      ctx.stroke(p);
    }
    for (const s of heatSpots) {
      const p = projection([s.lon, s.lat]);
      if (!p) continue;
      const active = s.key === selected;
      ctx.beginPath();
      ctx.arc(p[0], p[1], s.r + 7, 0, Math.PI * 2);
      ctx.fillStyle = active ? 'rgba(76,141,255,.16)' : 'rgba(245,165,36,.14)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p[0], p[1], s.r, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#4C8DFF' : '#F5A524';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }
    for (const s of (window.FG && window.FG.HOTSPOTS) || []) {
      const p = projection([s.lon, s.lat]);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 4, 0, Math.PI * 2);
      ctx.fillStyle = s.target === selected ? '#4C8DFF' : '#5A6C80';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }
  }

  function buildHeatSpots() {
    const data = window.SOCIAL_DATA || {};
    if (!data.available) return [];
    const rows = Array.isArray(data.countries) ? data.countries : [];
    const spots = [];
    for (const row of rows) {
      const heat = Number(row.heat || 0);
      const key = String(row.key || '');
      if (!(heat > 0) || !key || key === 'intl') continue;
      let lonLat = HEAT_COORDS[key] || null;
      if (!lonLat && key.startsWith('c:')) {
        const iso = key.slice(2).padStart(3, '0');
        const feature = featureByIso[iso];
        if (feature) lonLat = d3.geoCentroid(feature.f);
      }
      if (!lonLat || !Number.isFinite(lonLat[0]) || !Number.isFinite(lonLat[1])) continue;
      spots.push({
        key,
        name: row.name || '',
        heat,
        lon: lonLat[0],
        lat: lonLat[1],
      });
    }
    spots.sort((a, b) => (b.heat - a.heat) || String(a.name).localeCompare(String(b.name)));
    const top = spots.slice(0, 12);
    const max = top.length ? Math.max(...top.map(s => s.heat)) : 1;
    for (const spot of top) {
      spot.r = 6 + 10 * Math.sqrt(Math.max(0, spot.heat) / max);
    }
    return top;
  }

  function positionHotspots(t) {
    gHot.selectAll('g.hotspot').attr('transform', d => {
      const p = t.apply(projection([d.lon, d.lat]));
      return `translate(${p[0]},${p[1]})`;
    });
    if (gHeat) {
      gHeat.selectAll('g.heat-spot').attr('transform', d => {
        const p = t.apply(projection([d.lon, d.lat]));
        return `translate(${p[0]},${p[1]})`;
      });
    }
  }

  /* 底图重绘期间（拖动 / 滚轮缩放 / 镜头飞行）：给 body 加 map-moving，
     玻璃折射层临时降级为无折射色调层（静止后恢复），并通知玻璃高光层复位。 */
  function setMapMoving(on) {
    document.body.classList.toggle('map-moving', on);
    window.dispatchEvent(new CustomEvent('fg:map-moving', { detail: on }));
  }

  /* Tooltip 显隐：用 .show 类驱动（进入 decelerate 300ms / 退出 accelerate 200ms，CSS motion token） */
  function showTip(text, x, y) {
    tooltip.textContent = text;
    tooltip.classList.add('show');
    const r = tooltip.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }
  function hideTip() { tooltip.classList.remove('show'); }

  // 镜头飞行：450ms ease-out；全球 = 复位
  function flyTo(id) {
    const ext = extentFor(id);
    if (!ext) return reset();
    // 对包围盒边缘采样投影点求像素包围盒（避免球面多边形绕向问题）
    const [[w, s], [e, n]] = ext;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = p => {
      if (p[0] < x0) x0 = p[0];
      if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
    };
    for (let i = 0; i <= 32; i++) {
      const lon = w + (e - w) * i / 32;
      add(projection([lon, s]));
      add(projection([lon, n]));
    }
    for (let i = 1; i < 16; i++) {
      const lat = s + (n - s) * i / 16;
      add(projection([w, lat]));
      add(projection([e, lat]));
    }
    const k = Math.max(1, Math.min(6, 0.72 / Math.max((x1 - x0) / W, (y1 - y0) / H)));
    let tx = W / 2 - k * (x0 + x1) / 2;
    let ty = H / 2 - k * (y0 + y1) / 2;
    tx = Math.min(0, Math.max(W - k * W, tx)); // 夹紧在视口内
    ty = Math.min(0, Math.max(H - k * H, ty));
    // d3 ZoomTransform：translate 的平移量就是最终屏幕平移（scale 不会再乘它）
    const t = d3.zoomIdentity.translate(tx, ty).scale(k);
    svg.transition().duration(reducedMotion ? 0 : 450).ease(d3.easeCubicOut).call(zoom.transform, t);
  }

  function reset() {
    svg.transition().duration(reducedMotion ? 0 : 450).ease(d3.easeCubicOut)
      .call(zoom.transform, d3.zoomIdentity);
  }

  function setSelected(id) {
    selected = id;
    if (!svg) return;
    svg.selectAll('path.country').classed('sel', d => isSelectedCountry(d.iso, d.continent));
    svg.selectAll('g.hotspot').classed('active', d => d.target === id);
    svg.selectAll('g.heat-spot').classed('active', d => d.key === id);
    if (window.GlassFX) window.GlassFX.rebuild(); // 选中态变化 → 重建折射快照
  }

  function isSelectedCountry(iso, continent) {
    if (selected === 'global') return false;
    if (selected.startsWith('c:')) {
      const code = selected.slice(2);
      if (code === 'eu') return false;
      return iso === code;
    }
    if (selected === 'intl') return false;
    if (selected === 'CN') return iso === '156';
    if (selected === 'US') return iso === '840';
    return continent === selected;
  }

  function extentFor(id) {
    if (id.startsWith('c:')) {
      const iso = id.slice(2);
      if (iso === 'eu') return FLY_EXTENT['europe'];
      if (FLY_EXTENT[id]) return FLY_EXTENT[id];
      const f = featureByIso[iso];
      return f ? d3.geoBounds(f.f) : null;
    }
    return FLY_EXTENT[id] || null;
  }

  function zoomIn() { svg.transition().duration(200).call(zoom.scaleBy, 1.5); }
  function zoomOut() { svg.transition().duration(200).call(zoom.scaleBy, 1 / 1.5); }

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  return { init, flyTo, reset, setSelected, zoomIn, zoomOut };
})();
