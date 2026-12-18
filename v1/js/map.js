/* ============================================================
 * 地图视图：纸雕底图 + 等积投影 + 单一强调色数据层
 * 底图：Natural Earth countries-110m (TopoJSON)
 * 视觉：白色陆地 / 浅灰海洋 / 仅海岸线 / 5°点阵经纬网 / 轻微投影
 * 数据：官方发布节点（半径映射指标）
 * ============================================================ */
window.MapView = (() => {
  const HOME_EXTENT = [[72, 0], [179, 72]]; // 初始视野：北半球亚太（裁掉南侧海洋，更多留给北极/北半球）
  const MAP_TOP = 66; // 地图内容在屏幕顶部预留：顶栏下方，优先把纵向空间给北半球/北极
  // 平移余量（屏幕 px）：左右各留出更大的海洋余量，方便把中国/美国拖到舒适位置；
  // 顶部也留出余量，拖到北极/高纬时不会被边界硬拉回。
  const PAN_MARGIN_X = () => Math.max(260, Math.round(W * 0.28));
  const PAN_MARGIN_TOP = () => Math.max(130, Math.round(H * 0.20));
  // 飞入目标的手动经纬度包围盒 [[西, 南], [东, 北]]，避免海外领地干扰
  const FLY_EXTENT = {
    'CN':             [[73, 17],   [135, 54]],
    'US':             [[-125, 24], [-66, 50]],
    'c:156':          [[73, 17],   [135, 54]],
    'c:840':          [[-125, 24], [-66, 50]],
    'c:344':          [[108.5, 18.5], [122.5, 27.5]],
    'c:702':          [[99.0, 0.0],  [108.0, 6.5]],
    'europe':         [[-11, 35],  [42, 70]],
    'asia':           [[26, -8],   [179, 76]],
    'africa':         [[-18, -35], [52, 38]],
    'north-america':  [[-168, 5],  [-52, 72]],
    'south-america':  [[-82, -56], [-34, 14]],
    'oceania':        [[112, -48], [179, 2]],
  };
  const COUNTRY_ENTITY = { '156': 'CN', '840': 'US' };
  const EXCLUDE_ISO = new Set(['010', '260']); // 南极洲、法属南部领地
  const NAME_OVERRIDES = {
    'N. Cyprus':  { n: '北塞浦路斯', c: 'europe' },
    'Somaliland': { n: '索马里兰',   c: 'africa' },
    'Kosovo':     { n: '科索沃',     c: 'europe' },
  };
  // 110m 地图没有独立面的地区，以及欧盟代表团驻地
  const COUNTRY_COORDS = {
    'c:344': [114.17, 22.32],   // 香港
    'c:702': [103.85, 1.29],    // 新加坡
    'c:eu': [4.35, 50.85],      // 布鲁塞尔
    'intl': [6.13, 46.23],      // 国际组织（日内瓦）
  };
  const socialCountries = (window.SOCIAL_DATA && Array.isArray(window.SOCIAL_DATA.countries))
    ? window.SOCIAL_DATA.countries : [];
  const socialHeatByKey = new Map(socialCountries.map(c => [String(c.key), Number(c.heat || 0)]));
  const socialMaxHeat = Math.max(1, ...socialHeatByKey.values());
  // 深圳与香港在地图上相距很近，轻微错开后减少点选误触
  const NODE_OFFSET = {
    '深圳': [-4.8, -3.6],
    '香港': [4.8, 3.6],
  };
  const sourceById = new Map(
    (((window.SOURCES_DATA || {}).items) || []).map(s => [s.id, s])
  );
  function sourceLabelForRelease(rel) {
    const s = rel && sourceById.get(rel.source_id);
    const name = (rel && rel.source_name) || (s && s.name) || '';
    return s && s.abbr ? `${name}（${s.abbr}）` : name;
  }

  let W, H, svg, gMap, gLand, gNodes, projection, path, zoom;
  let features = [];
  let featureByIso = {};
  let sourceIsos = new Set();
  let coastline = null;
  let coastlineD = '';
  let graticuleD = '';
  let mapBounds = null;   // 地图内容包围盒 [[x0,y0],[x1,y1]]（zoom=1 坐标），平移边界
  let selected = 'global';
  let curT = d3.zoomIdentity;
  let onSelect = () => {};
  let tooltip;
  let tipTimer = 0;
  let mapNodes = [];
  let chartDrawn = false;
  let baseSnapCache = null;   // 静态底图离屏缓存：缩放时只需重绘热点层，避免整幅底图重画
  let baseSnapKey = '';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function init(callbacks) {
    onSelect = callbacks.onSelect;
    tooltip = document.getElementById('tooltip');
    if (tooltip) {
      tooltip.addEventListener('mouseenter', () => clearTipTimer());
      tooltip.addEventListener('mouseleave', () => scheduleHideTip(70));
    }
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

      const landTopology = {
        type: 'Topology',
        arcs: topo.arcs,
        transform: topo.transform,
        objects: {
          land: {
            type: 'GeometryCollection',
            geometries: topo.objects.countries.geometries.filter(g => !EXCLUDE_ISO.has(String(g.id))),
          },
        },
      };
      coastline = topojson.mesh(landTopology, landTopology.objects.land, (a, b) => a === b);
      mapNodes = buildNodes();
      draw();
      if (window.FGQuery) {
        window.FGQuery.subscribe(() => {
          hideTip();
          mapNodes = buildNodes();
          if (!gNodes) return;
          renderNodes();
          bindNodeEvents();
          positionNodes(curT);
          setSelected(selected);
        });
      }
      window.addEventListener('mouseup', e => {
        requestAnimationFrame(() => updateDragTip(e.clientX, e.clientY));
      }, { passive: true });
      window.addEventListener('resize', debounce(() => { draw(); reset(); }, 150));
    });
  }

  function guessContinent(f) {
    const [lon, lat] = d3.geoCentroid(f);
    if (lat < -10) return lon > 100 ? 'oceania' : 'south-america';
    if (lon < -30) return lat >= 7 ? 'north-america' : 'south-america';
    if (lon < 60) return lat >= 35 ? 'europe' : 'africa';
    return lon > 100 && lat < 0 ? 'oceania' : 'asia';
  }

  function coordsForCountry(key) {
    if (COUNTRY_COORDS[key]) return COUNTRY_COORDS[key];
    if (key.startsWith('c:')) {
      const iso = key.slice(2).padStart(3, '0');
      const feature = featureByIso[iso];
      if (feature) return d3.geoCentroid(feature.f);
    }
    return null;
  }

  function buildNodes() {
    if (window.FGQuery) return buildQueryNodes();
    const heatByKey = socialHeatByKey;
    const base = (window.FG && window.FG.HOTSPOTS) || [];
    const baseTargets = new Set(base.map(h => h.target));
    const nodes = base.map(h => ({
      name: h.name,
      lon: h.lon,
      lat: h.lat,
      target: h.target,
      isCity: true,
      heat: heatByKey.get(h.target) || 0,
    }));
    // 有热度、但没有对应城市节点的国家/地区，补一个聚合节点
    for (const c of socialCountries) {
      const key = String(c.key || '');
      const heat = Number(c.heat || 0);
      if (!(heat > 0) || key === 'intl' || baseTargets.has(key)) continue;
      const coord = coordsForCountry(key);
      if (!coord) continue;
      nodes.push({
        name: c.name || key,
        lon: coord[0],
        lat: coord[1],
        target: key,
        isCity: false,
        heat,
      });
    }
    const maxHeat = Math.max(1, ...nodes.map(n => n.heat));
    for (const n of nodes) {
      n.r = 4 + 5.4 * Math.sqrt(Math.max(0, n.heat) / maxHeat);
      n.quiet = n.heat <= 0;
    }
    nodes.sort((a, b) => (a.r - b.r) || String(a.name).localeCompare(String(b.name)));
    return nodes;
  }

  function fmtAge(days) {
    if (!Number.isFinite(days)) return '';
    if (days < 1) return '今天';
    return `${Math.floor(days)} 天前`;
  }
  function signedDelta(value, digits = 0) {
    if (!Number.isFinite(value)) return '—';
    const abs = Math.abs(value).toFixed(digits);
    if (Math.abs(value) < 1e-9) return Number(abs).toString();
    return `${value > 0 ? '+' : '−'}${abs}`;
  }
  function periodZh(hours) {
    if (hours === 24) return '前24小时';
    if (hours === 168) return '前7天';
    if (hours === 720) return '前30天';
    return '';
  }
  function trendShort(trend, metric, withPeriod = false) {
    if (!trend) return '';
    const period = withPeriod && periodZh(trend.hours) ? `（${periodZh(trend.hours)}）` : '';
    if (!trend.available) return `较上期${period} · 覆盖不足`;
    if (metric === 'releases') return `较上期${period} ${signedDelta(trend.releaseDelta)} 条`;
    if (metric === 'sources') return `较上期${period}活跃 ${signedDelta(trend.sourceDelta)} 家`;
    if (metric === 'updated') {
      return trend.latestDeltaDays == null
        ? `较上期${period} —`
        : `较上期${period} ${signedDelta(trend.latestDeltaDays, 1)} 天`;
    }
    return '';
  }
  function trendDirection(trend, metric) {
    if (!trend || !trend.available) return '';
    const value = metric === 'releases' ? trend.releaseDelta
      : metric === 'sources' ? trend.sourceDelta
        : trend.latestDeltaDays;
    return value > 0 ? ' is-up' : value < 0 ? ' is-down' : '';
  }

  /* 主站查询模式：节点始终只按当前选中的官方指标定大小 */
  function buildQueryNodes() {
    const Q = window.FGQuery;
    const metric = Q.get().metric;
    const metrics = Q.countryMetrics();
    const base = (window.FG && window.FG.HOTSPOTS) || [];
    const nodes = [];
    const seenTargets = new Set();

    function addNode(name, lon, lat, target, isCity) {
      const m = metrics.get(target) || { sources: 0, releases: 0, latestTs: null, ageDays: null, latestText: '' };
      const heat = socialHeatByKey.get(target) || 0;
      const coverage = m.coverage || 0;
      const gap = metric === 'sources' && coverage > 0 && (m.releases || 0) === 0;
      const hasData = metric === 'releases'
        ? m.releases > 0
        : metric === 'sources'
          ? coverage > 0
          : m.latestTs != null;
      // 最近更新时间：越大 = 越近更新；越久未更新 → 值越小 → 节点越小
      const recencyValue = m.latestTs ? 1 / (1 + Math.max(0, m.ageDays || 0)) : 0;
      const value = metric === 'releases'
        ? m.releases
        : metric === 'sources'
          ? coverage
          : recencyValue;
      const ageText = m.latestTs ? fmtAge(m.ageDays) : '';
      let tip;
      if (metric === 'releases') {
        tip = `${name} · 官方发布 ${m.releases} 条${m.latestTs ? ` · 最近 ${m.latestText}` : ''}`;
      } else if (metric === 'sources') {
        tip = `${name} · 官方来源覆盖 ${coverage} 家${gap ? ' · 信息缺口：当前筛选下近期无发布' : ''}`;
      } else {
        tip = m.latestTs
          ? `${name} · 最近更新 ${m.latestText}（${ageText}）`
          : `${name} · 暂无匹配发布`;
      }
      const trendText = trendShort(m.trend, metric);
      if (trendText) tip += ` · ${trendText}`;
      if (heat > 0) tip += ` · 社区热度 ${heat}`;
      nodes.push({
        name, lon, lat, target, isCity,
        value, hasData,
        releaseCount: m.releases || 0,
        sourceCount: m.sources || 0,
        coverageCount: coverage,
        latestTs: m.latestTs || null,
        ageDays: m.ageDays,
        latestText: m.latestText || '',
        recent: m.recent || [],
        latestRel: m.latestRel || null,
        trend: m.trend || null,
        heat,
        gap,
        favorite: !!m.favorite,
        tip,
      });
    }

    for (const h of base) {
      if (Q.get().favoritesOnly && !metrics.has(h.target)) continue;
      addNode(h.name, h.lon, h.lat, h.target, true);
      seenTargets.add(h.target);
    }
    for (const [key, m] of metrics) {
      if (seenTargets.has(key)) continue;
      const coord = coordsForCountry(key);
      if (!coord) continue;
      addNode(m.name, coord[0], coord[1], key, false);
      seenTargets.add(key);
    }

    let maxValue = 0;
    for (const n of nodes) if (n.hasData) maxValue = Math.max(maxValue, n.value);
    for (const n of nodes) {
      n.r = n.hasData ? 3.9 + 8.0 * Math.sqrt(n.value / Math.max(1, maxValue)) : 3.2;
      n.heatRingR = n.heat > 0 ? n.r + 3.8 + 3.0 * Math.sqrt(n.heat / socialMaxHeat) : 0;
      n.quiet = !n.hasData || (metric !== 'updated' && n.value === 0);
      n.pulse = n.hasData && n.value > 0 && !n.gap;
    }
    nodes.sort((a, b) => (a.r - b.r) || String(a.name).localeCompare(String(b.name)));
    return nodes;
  }

  function projectedNodePoint(n) {
    const p = projection([n.lon, n.lat]);
    if (!p) return null;
    const off = NODE_OFFSET[n.name];
    return off ? [p[0] + off[0], p[1] + off[1]] : p;
  }

  function draw() {
    W = window.innerWidth;
    H = window.innerHeight;
    svg.attr('width', W).attr('height', H);
    const landFeatures = { type: 'FeatureCollection', features: features.map(f => f.f) };
    // 先按原方式适配陆地，再向北放大取景：裁掉最南端无用的南大洋空间，把纵向空间让给北极/北半球；
    // 顶部锚定在顶栏下方，地球底部贴住视口底边。两侧超出视口的部分会被左右玻璃面板自然遮住。
    const baseProj = d3.geoEqualEarth().fitExtent([[30, 48], [W - 30, H - 44]], landFeatures);
    const probePath = d3.geoPath(baseProj);
    const probeGrat = d3.geoGraticule().step([5, 5])();
    const landB = probePath.bounds(landFeatures);
    const globeB = probePath.bounds(probeGrat);
    const globeH = Math.max(1, globeB[1][1] - globeB[0][1]);
    const fitZ = Math.max(1.02, Math.min(1.5, (H - MAP_TOP) / globeH));
    const landCx = (landB[0][0] + landB[1][0]) / 2;
    const bt = baseProj.translate();
    projection = d3.geoEqualEarth()
      .scale(baseProj.scale() * fitZ)
      .translate([
        fitZ * bt[0] + W / 2 - fitZ * landCx,
        fitZ * bt[1] + MAP_TOP - fitZ * globeB[0][1],
      ]);
    path = d3.geoPath(projection);

    svg.selectAll('*').remove();

    svg.append('rect').attr('class', 'ocean').attr('width', W).attr('height', H);

    gMap = svg.append('g').attr('class', 'gmap');
    const graticule = d3.geoGraticule().step([5, 5])();
    // 地图内容（经纬网/球面轮廓）在 zoom=1 坐标下的包围盒：用作平移边界基础
    mapBounds = path.bounds(graticule);
    // 经纬网延伸覆盖平移余量区，但向外逐渐淡出，远处只保留纯海洋蓝（不再造出硬边界/“墙”）
    const gx0 = mapBounds[0][0] - PAN_MARGIN_X() - 80;
    const gx1 = mapBounds[1][0] + PAN_MARGIN_X() + 80;
    const gy0 = mapBounds[0][1] - PAN_MARGIN_TOP() - 80;
    const gy1 = mapBounds[1][1] + 80;
    graticuleD = buildExtendedGraticule(projection, gx0, gx1, gy0, gy1);
    const gcx = (mapBounds[0][0] + mapBounds[1][0]) / 2;
    const gcy = (mapBounds[0][1] + mapBounds[1][1]) / 2;
    const grx = Math.max(1, (mapBounds[1][0] - mapBounds[0][0]) / 2);
    const gry = Math.max(1, (mapBounds[1][1] - mapBounds[0][1]) / 2);
    const defs = gMap.append('defs');
    const fadeGrad = defs.append('radialGradient')
      .attr('id', 'fg-grat-fade')
      .attr('gradientUnits', 'userSpaceOnUse')
      .attr('cx', 0).attr('cy', 0).attr('r', 1)
      .attr('gradientTransform', `translate(${gcx.toFixed(2)},${gcy.toFixed(2)}) scale(${grx.toFixed(2)},${gry.toFixed(2)})`);
    [['0', '1'], ['0.63', '1'], ['0.81', '0.55'], ['1', '0']].forEach(([off, op]) => {
      fadeGrad.append('stop').attr('offset', off).attr('stop-color', '#fff').attr('stop-opacity', op);
    });
    const fadeMask = defs.append('mask')
      .attr('id', 'fg-grat-mask')
      .attr('maskUnits', 'userSpaceOnUse').attr('maskContentUnits', 'userSpaceOnUse')
      .attr('x', gx0 - 60).attr('y', gy0 - 60).attr('width', (gx1 - gx0) + 120).attr('height', (gy1 - gy0) + 120);
    fadeMask.append('rect')
      .attr('x', gx0 - 60).attr('y', gy0 - 60).attr('width', (gx1 - gx0) + 120).attr('height', (gy1 - gy0) + 120)
      .attr('fill', 'url(#fg-grat-fade)');
    gMap.append('path').attr('class', 'graticule').attr('d', graticuleD).attr('mask', 'url(#fg-grat-mask)');

    gLand = gMap.append('g').attr('class', 'land');
    gLand.selectAll('path').data(features).join('path')
      .attr('class', 'country')
      .attr('d', d => {
        d._d = path(d.f);
        d._p2d = null;
        return d._d;
      });

    coastlineD = coastline ? path(coastline) : '';
    gMap.append('path').attr('class', 'coastline').attr('d', coastlineD);

    gNodes = svg.append('g').attr('class', 'node-layer');
    renderNodes();

    zoom = d3.zoom()
      .scaleExtent([1, 6])
      .constrain(t => {
        const [nx, ny] = constrainView(t.x, t.y, t.k);
        return (Math.abs(nx - t.x) < 1e-6 && Math.abs(ny - t.y) < 1e-6) ? t : d3.zoomIdentity.translate(nx, ny).scale(t.k);
      })
      .on('start', () => setMapMoving(true))
      .on('zoom', e => {
        const prevK = curT.k;
        curT = e.transform;
        gMap.attr('transform', e.transform);
        positionNodes(e.transform);
        if (window.GlassFX) {
          // 缩放会改变屏幕等大节点的基准半径：合并到下一帧重建快照；纯平移只需重绘着色器
          if (Math.abs(curT.k - prevK) > 1e-4) window.GlassFX.invalidate();
          else window.GlassFX.markDirty();
        }
        if (e.sourceEvent && e.sourceEvent.buttons === 1) {
          updateDragTip(e.sourceEvent.clientX, e.sourceEvent.clientY);
        }
      })
      .on('end', e => {
        setMapMoving(false);
        if (e.sourceEvent && e.sourceEvent.type === 'mouseup') {
          updateDragTip(e.sourceEvent.clientX, e.sourceEvent.clientY);
        }
      });
    svg.call(zoom);

    svg.on('click', () => onSelect('global'));
    gMap.selectAll('path.country')
      .on('click', function (e, d) {
        e.stopPropagation();
        if (e.defaultPrevented) return;
        const iso = String(d.iso || '').padStart(3, '0');
        onSelect(sourceIsos.has(iso) ? `c:${iso}` : (COUNTRY_ENTITY[iso] || d.continent));
      })
      .on('mousemove', function (e, d) {
        if (!document.body.classList.contains('map-moving')) showTip(d.name, e.clientX, e.clientY);
      })
      .on('mouseleave', function (e) { if (!e.buttons) hideTip(); });

    bindNodeEvents();

    positionNodes(d3.zoomIdentity);
    curT = d3.zoomIdentity;
    setSelected(selected);
    if (!chartDrawn) {
      chartDrawn = true;
      const home = viewForExtent(HOME_EXTENT, 0.95);
      if (home) svg.call(zoom.transform, home);
      animateCoastline();
    }
    initGlassFX();
  }

  /* 生成覆盖扩展海洋区（左右 + 顶部平移余量）的经纬网路径：
     - 纬线：EqualEarth 的纬线是水平直线，直接贯穿整个扩展宽度；
     - 经线：x 与经度成线性关系，按各地纬的 x/度斜率延伸到 ±180° 之外；
     - 顶部：极点线上方按高纬间距补横向格线，并按极点经线间距向上延伸纵向格线。 */
  function buildExtendedGraticule(proj, gx0, gx1, gy0, gy1) {
    const center = proj([0, 0]);
    if (!center) return '';
    const rows = [];
    for (let lat = -90; lat <= 90; lat += 5) {
      const c = proj([0, lat]);
      if (!c || !isFinite(c[0]) || !isFinite(c[1])) continue;
      const pa = proj([10, lat]);
      const pb = proj([-10, lat]);
      const slope = (pa && pb && isFinite(pa[0]) && isFinite(pb[0])) ? (pa[0] - pb[0]) / 20 : 0;
      rows.push({ lat, x0: c[0], y: c[1], slope });
    }
    if (!rows.length) return '';
    const byLat = new Map(rows.map(r => [r.lat, r]));
    let d = '';
    const seg = (x1, y1, x2, y2) => { d += `M${x1.toFixed(1)},${y1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}`; };
    // 纬线（水平扩展贯穿到左右余量）
    for (const r of rows) {
      if (Math.abs(r.lat) > 85 || !(r.slope > 0)) continue;
      seg(gx0, r.y, gx1, r.y);
    }
    // 经线（向 ±180° 之外延伸，覆盖整个扩展宽度；极点处按比例收窄）
    const eq = byLat.get(0);
    const eqSlope = Math.max(0.001, Math.abs(eq ? eq.slope : 1));
    const halfSpan = Math.max(center[0] - gx0, gx1 - center[0]);
    let maxLon = Math.ceil((halfSpan / eqSlope + 15) / 5) * 5;
    maxLon = Math.min(maxLon, 480);
    for (let lon = -maxLon; lon <= maxLon; lon += 5) {
      let started = false;
      for (const r of rows) {
        const x = r.x0 + lon * r.slope;
        if (!isFinite(x)) continue;
        d += (started ? 'L' : 'M') + x.toFixed(1) + ',' + r.y.toFixed(1);
        started = true;
      }
    }
    // 不在极点外硬接矩形网格（会像一堵墙）；超出球面的部分统一交给渐隐遮罩淡出到纯海洋蓝
    return d;
  }

  function nearestNodeAtClient(x, y, fallback) {
    if (!gNodes) return fallback || null;
    let best = null;
    let bestDistance = Infinity;
    let bestCity = null;
    let bestCityDistance = Infinity;
    gNodes.selectAll('g.node').each(function (n) {
      const dot = this.querySelector('.node-dot');
      if (!dot) return;
      const r = dot.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height / 2);
      const distance = Math.sqrt(dx * dx + dy * dy);
      const hit = this.querySelector('.node-hit');
      const hitR = hit ? hit.getBoundingClientRect().width / 2 : 24;
      if (distance <= hitR && distance < bestDistance) {
        bestDistance = distance;
        best = n;
      }
      // 城市节点在自身光晕/圆点范围内优先命中，避免邻近的国家节点抢走城市点击
      if (n.isCity && distance <= Math.max((r.width / 2) * 2.4, 16) && distance < bestCityDistance) {
        bestCityDistance = distance;
        bestCity = n;
      }
    });
    return bestCity || best || fallback || null;
  }

  function bindNodeEvents() {
    if (!gNodes) return;
    gNodes.selectAll('g.node')
      .on('click', function (e, d) {
        e.stopPropagation();
        if (e.defaultPrevented) return;
        const picked = nearestNodeAtClient(e.clientX, e.clientY, d) || d;
        const city = picked.isCity && window.CITY_FINANCE && window.CITY_FINANCE[picked.name] ? picked.name : null;
        hideTip();
        onSelect(picked.target, city);
      })
      .on('mousemove', function (e, d) {
        if (document.body.classList.contains('map-moving')) return;
        if (window.FGQuery && d.tip) {
          showNodeTip(d, e.clientX, e.clientY);
          return;
        }
        showTip(d.tip || `${d.name}${d.heat > 0 ? ` · 社区热度 ${d.heat}` : ''}`, e.clientX, e.clientY);
      })
      .on('mouseleave', e => { if (!e.buttons) scheduleHideTip(); });
  }

  function renderNodes() {
    gNodes.selectAll('*').remove();
    const nodes = gNodes.selectAll('g.node').data(mapNodes).join('g')
      .attr('class', d => `node${d.isCity ? ' city' : ' country'}${d.quiet ? ' quiet' : ''}${d.gap ? ' gap' : ''}${d.favorite ? ' favorite' : ''}${(d.pulse || d.heat > 0) ? ' pulse' : ''}`)
      .attr('style', (d, i) => `--i:${i}`);
    nodes.each(function (d) {
      const g = d3.select(this);
      g.append('circle').attr('class', 'node-hit').attr('r', d.r + 14);
      g.append('circle').attr('class', 'node-halo').attr('r', d.r * 2.35);
      g.append('circle').attr('class', 'node-pulse').attr('r', d.r * 1.9);
      if (d.heat > 0) g.append('circle').attr('class', 'node-heatring').attr('r', d.heatRingR);
      g.append('circle').attr('class', 'node-dot').attr('r', d.r);
      g.append('text').attr('class', 'node-label').attr('x', d.r + (d.heat > 0 ? 15 : 7)).attr('y', 4).text(d.name);
      if (d.favorite) g.append('text').attr('class', 'node-favstar').attr('x', d.r + (d.heat > 0 ? 15 : 7)).attr('y', -4).text('★');
    });
  }

  /* ---------- GlassFX：背景折射快照 ---------- */
  function hotspotSnapshotData() {
    if (!mapNodes.length) return [];
    const hasSel = selected !== 'global' && selected !== 'intl';
    const out = [];
    for (const d of mapNodes) {
      const p = projectedNodePoint(d);
      if (!p) continue;
      const active = hasSel && d.target === selected;
      const dim = hasSel && d.target !== selected;
      out.push({
        x: p[0], y: p[1],
        r: d.r || 3.2,
        heat: d.heat || 0,
        heatRingR: d.heatRingR || 0,
        quiet: !!d.quiet,
        gap: !!d.gap,
        favorite: !!d.favorite,
        active, dim,
      });
    }
    return out;
  }

  function glassBaseRect() {
    if (!mapBounds) return { x0: 0, y0: 0, w: W, h: H };
    // 覆盖范围需包含平移余量（左右 + 顶部），否则拖到余量区时玻璃折射会采样到边缘
    const padX = PAN_MARGIN_X() + 56;
    const padTop = PAN_MARGIN_TOP() + 56;
    const padBottom = 56;
    const x0 = mapBounds[0][0] - padX;
    const y0 = mapBounds[0][1] - padTop;
    return {
      x0, y0,
      w: (mapBounds[1][0] - mapBounds[0][0]) + padX * 2,
      h: (mapBounds[1][1] - mapBounds[0][1]) + padTop + padBottom,
    };
  }

  function initGlassFX() {
    if (!window.GlassFX) return;
    const ok = window.GlassFX.attach({
      getView: () => curT,
      drawSnapshot: drawBaseSnapshot,
      getHotspots: hotspotSnapshotData,
      getBaseRect: glassBaseRect,
    });
    if (ok) window.GlassFX.rebuild();
  }

  function drawBaseSnapshot(ctx, w, h, rect) {
    // Read the same theme tokens the live map uses.
    const rootCS = getComputedStyle(document.documentElement);
    const token = (name, fallback) => rootCS.getPropertyValue(name).trim() || fallback;
    const ocean = token('--map-ocean', '#F4F6F8');
    const land = token('--map-land', '#FFFFFF');
    const coastColor = token('--map-coast', '#E4E8ED');
    const rx = rect && rect.x0 != null ? rect.x0 : 0;
    const ry = rect && rect.y0 != null ? rect.y0 : 0;
    const rw = rect && rect.w > 1 ? rect.w : w;
    const rh = rect && rect.h > 1 ? rect.h : h;

    // 底图（海洋/经纬网/陆地/海岸线）与热点分开：底图缓存到离屏 canvas，
    // 缩放时仅需重绘热点层，玻璃反射热点的开销很小。
    const tr = ctx.getTransform ? ctx.getTransform() : null;
    const px = (tr && tr.a) ? tr.a : 1;
    const cw = Math.max(1, Math.round(rw * px));
    const ch = Math.max(1, Math.round(rh * px));
    const key = `${cw}x${ch}|${rx.toFixed(1)},${ry.toFixed(1)}|${ocean}|${land}|${coastColor}`;
    if (!baseSnapCache) baseSnapCache = document.createElement('canvas');
    const cache = baseSnapCache;
    if (baseSnapKey !== key) {
      cache.width = cw;
      cache.height = ch;
      const bctx = cache.getContext('2d');
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.clearRect(0, 0, cw, ch);
      // 按快照覆盖的 base 矩形原点平移绘制（当地图向北放大、横向超出视口时仍完整采样）
      bctx.setTransform(px, 0, 0, px, -rx * px, -ry * px);
      bctx.globalAlpha = 1;
      // 先画经纬网并按椭圆径向渐隐（destination-in），再把海洋垫在下面：
      // 远处经纬线自然消失，只剩与主地图一致的海洋蓝。
      if (graticuleD) {
        bctx.strokeStyle = 'rgba(34, 60, 86, .10)';
        bctx.lineWidth = 0.28;
        bctx.stroke(new Path2D(graticuleD));
        if (mapBounds) {
          const gcx = (mapBounds[0][0] + mapBounds[1][0]) / 2;
          const gcy = (mapBounds[0][1] + mapBounds[1][1]) / 2;
          const grx = Math.max(1, (mapBounds[1][0] - mapBounds[0][0]) / 2);
          const gry = Math.max(1, (mapBounds[1][1] - mapBounds[0][1]) / 2);
          bctx.save();
          bctx.globalCompositeOperation = 'destination-in';
          bctx.translate(gcx, gcy);
          bctx.scale(grx, gry);
          // 半径 1.3 倍地球范围：0.82 之前完全保留，之后渐隐，1.3 处完全透明
          const grad = bctx.createRadialGradient(0, 0, 0, 0, 0, 1.3);
          grad.addColorStop(0, 'rgba(255,255,255,1)');
          grad.addColorStop(0.63, 'rgba(255,255,255,1)');
          grad.addColorStop(0.81, 'rgba(255,255,255,0.55)');
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          bctx.fillStyle = grad;
          bctx.fillRect(-5, -5, 10, 10);
          bctx.restore();
        }
      }
      bctx.globalCompositeOperation = 'destination-over';
      bctx.fillStyle = ocean;
      bctx.fillRect(rx, ry, rw, rh);
      bctx.globalCompositeOperation = 'source-over';
      for (const d of features) {
        if (!d._d) continue;
        const p = d._p2d || (d._p2d = new Path2D(d._d));
        bctx.fillStyle = land;
        bctx.fill(p);
      }
      if (coastlineD) {
        const coast = new Path2D(coastlineD);
        bctx.lineWidth = 1;
        bctx.strokeStyle = coastColor;
        bctx.stroke(coast);
      }
      baseSnapKey = key;
    }
    // 缓存像素与快照目标像素一一对应，按单位矩阵直接拷贝
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(cache, 0, 0);
    ctx.restore();

    // 热点圆点/光晕不再写入底层折射快照：统一由 GlassFX 面板内的反射层绘制，
    // 避免同一热点被底层快照与上层反射层各画一次产生重影。
  }

  /* 把地图热点节点（城市/国家圆点、光晕、热度环、标签）以 base 地图坐标画进快照，
     使玻璃面板能折射/反射热点而不是让热点在玻璃下消失。
     节点在玻璃上应保持屏幕等大：快照坐标按 k=1 存储、着色器按当前 zoom 放大 k 倍，
     所以 base 半径/线宽/字号需除以当前 k。 */
  function drawHotspotsSnapshot(ctx, w, h) {
    if (!mapNodes.length) return;
    const k = Math.max(0.001, (curT && curT.k) || 1);
    const inv = 1 / k;
    const rootCS = getComputedStyle(document.documentElement);
    const token = (name, fallback) => rootCS.getPropertyValue(name).trim() || fallback;
    // canvas 只接受真实颜色值：--map-accent 是 var(--brand) 引用，需直接取 --brand
    const accent = token('--brand', '#2F6BFF') || '#2F6BFF';
    const ink = token('--map-ink', '#1B2A3A');
    const hasSel = selected !== 'global' && selected !== 'intl';
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.textBaseline = 'alphabetic';
    for (const d of mapNodes) {
      const base = projectedNodePoint(d);
      if (!base) continue;
      const sx = base[0] * k + curT.x;
      const sy = base[1] * k + curT.y;
      if (sx < -90 || sy < -90 || sx > w + 90 || sy > h + 90) continue;
      const x = base[0], y = base[1];
      const active = hasSel && d.target === selected;
      const dim = hasSel && d.target !== selected;
      const alpha = active ? 1 : dim ? 0.34 : d.quiet ? 0.55 : 1;
      const r = Math.max(0.3, (d.r || 3.2) * inv);

      // 光晕
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.35, 0, Math.PI * 2);
      ctx.fillStyle = d.favorite ? 'rgba(245, 190, 80, .18)'
        : d.gap ? 'rgba(127, 145, 170, .10)'
        : d.quiet ? 'rgba(144, 156, 172, .10)'
        : active ? 'rgba(47, 107, 255, .18)'
        : 'rgba(47, 107, 255, .12)';
      ctx.fill();

      // 社区热度细环
      if (d.heat > 0 && d.heatRingR > 0) {
        ctx.globalAlpha = alpha * (d.quiet ? 0.5 : 0.9);
        ctx.beginPath();
        ctx.arc(x, y, d.heatRingR * inv, 0, Math.PI * 2);
        ctx.strokeStyle = '#EEA233';
        ctx.lineWidth = 1.25 * inv;
        ctx.stroke();
        ctx.globalAlpha = alpha;
      }

      // 实心点 + 描边
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.lineWidth = (d.gap ? 1.1 : 1) * inv;
      if (d.gap) {
        ctx.fillStyle = '#F5F8FD';
        ctx.fill();
        ctx.strokeStyle = '#6986B5';
        ctx.setLineDash([2 * inv, 2 * inv]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (d.quiet) {
        ctx.fillStyle = '#B5BECB';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, .85)';
        ctx.stroke();
      } else {
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.strokeStyle = d.favorite ? '#FFD27A' : '#FFFFFF';
        ctx.stroke();
      }

      // 城市标签（选中时全部显示；未选中且非 dim 时仅城市节点显示）
      const labelAlpha = active ? 1 : (d.isCity && !dim ? 0.64 : 0);
      if (labelAlpha > 0.01) {
        ctx.globalAlpha = alpha * labelAlpha;
        const lx = x + (r + (d.heat > 0 ? 15 : 7) * inv);
        const ly = y + 4 * inv;
        ctx.font = `600 ${(10.5 * inv).toFixed(2)}px Inter, "Microsoft YaHei UI", "Noto Sans SC", sans-serif`;
        ctx.lineWidth = 3 * inv;
        ctx.strokeStyle = 'rgba(255, 255, 255, .94)';
        ctx.strokeText(d.name, lx, ly);
        ctx.fillStyle = ink;
        ctx.fillText(d.name, lx, ly);
      }
    }
    ctx.restore();
  }

  function positionNodes(t) {
    if (!gNodes) return;
    gNodes.selectAll('g.node').attr('transform', d => {
      const p = t.apply(projectedNodePoint(d));
      return `translate(${p[0]},${p[1]})`;
    });
  }

  function animateCoastline() {
    if (reducedMotion) return;
    const el = gMap.select('path.coastline').node();
    if (!el) return;
    const len = el.getTotalLength();
    if (!Number.isFinite(len) || len <= 0) return;
    el.style.strokeDasharray = `${len} ${len}`;
    el.style.strokeDashoffset = len;
    el.getBoundingClientRect();
    el.style.transition = 'stroke-dashoffset 1500ms cubic-bezier(.2,.8,.2,1)';
    el.style.strokeDashoffset = '0';
  }

  function setMapMoving(on) {
    document.body.classList.toggle('map-moving', on);
    window.dispatchEvent(new CustomEvent('fg:map-moving', { detail: on }));
  }

  function clearTipTimer() {
    if (tipTimer) { clearTimeout(tipTimer); tipTimer = 0; }
  }
  function scheduleHideTip(delay = 260) {
    clearTipTimer();
    tipTimer = setTimeout(() => {
      if (!tooltip.matches(':hover')) hideTip();
    }, delay);
  }
  function placeTip(x, y) {
    const r = tooltip.getBoundingClientRect();
    let left = x + 8, top = y + 8;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 8;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 8;
    left = Math.max(8, left);
    top = Math.max(8, top);
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }
  function showTip(text, x, y) {
    clearTipTimer();
    tooltip.classList.remove('node-tip');
    tooltip.dataset.tipKey = '';
    tooltip.textContent = text;
    tooltip.classList.add('show');
    placeTip(x, y);
  }
  function hideTip() {
    clearTipTimer();
    tooltip.classList.remove('show');
    tooltip.dataset.tipKey = '';
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function safeHref(url) {
    try {
      const u = new URL(String(url || ''), window.location.href);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '#';
    } catch (_) {
      return '#';
    }
  }
  function fmtTipTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return String(iso).slice(0, 10);
    const t = new Date(d.getTime() + 8 * 3600e3);
    const p = n => String(n).padStart(2, '0');
    return `${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
  }
  function renderCityFinance(d, city) {
    return `<div class="nt-city">
        <div class="nt-city-head"><span>${escHtml(city.label || `${d.name}金融中心`)}</span><span>政府金融机构 · 数据 / 政策</span></div>
        <div class="nt-city-list">${city.institutions.map(inst => {
          const name = escHtml(inst.name);
          const abbr = inst.abbr ? `（${escHtml(inst.abbr)}）` : '';
          const site = inst.url
            ? `<a class="nt-city-name" href="${escHtml(safeHref(inst.url))}" target="_blank" rel="noopener noreferrer">${name}${abbr} ↗</a>`
            : `<span class="nt-city-name">${name}${abbr}</span>`;
          const links = (inst.links || []).map(l =>
            `<a class="nt-city-link" href="${escHtml(safeHref(l.url))}" target="_blank" rel="noopener noreferrer">${escHtml(l.label)} ↗</a>`
          ).join('');
          return `<div class="nt-city-inst"><div class="nt-city-top">${site}<span class="nt-city-kind">${escHtml(inst.kind || '')}</span></div>${links ? `<div class="nt-city-links">${links}</div>` : ''}</div>`;
        }).join('')}</div>
      </div>`;
  }
  function renderNodeTip(d) {
    const city = d.isCity && window.CITY_FINANCE && window.CITY_FINANCE[d.name];
    if (city && Array.isArray(city.institutions)) {
      return `<div class="nt-head">
          <span class="nt-name">${escHtml(d.name)}</span>
          <span class="nt-counts"><b>${city.institutions.length}</b> 家本地官方机构</span>
        </div>
        <div class="nt-city-only">金融中心城市 · 仅展示本地政府金融机构与数据 / 政策入口</div>
        ${renderCityFinance(d, city)}`;
    }
    const recent = Array.isArray(d.recent) ? d.recent.slice(0, 3) : [];
    const latest = d.latestRel || recent[0] || null;
    const heat = Number(d.heat || 0);
    const metric = window.FGQuery ? window.FGQuery.get().metric : 'releases';
    const headerCount = metric === 'sources' ? (d.coverageCount || 0) : (d.sourceCount || 0);
    const items = recent.map(r => `<a class="nt-item" href="${escHtml(safeHref(r.url))}" target="_blank" rel="noopener noreferrer" title="${escHtml(r.title || '')}">
        <span class="nt-item-title">${escHtml(r.title_zh || r.title || '官方发布')}</span>
        <span class="nt-item-meta"><span class="nt-item-source">${escHtml(sourceLabelForRelease(r))}</span><span class="nt-item-time">${escHtml(fmtTipTime(r.published_at))} <i aria-hidden="true">↗</i></span></span>
      </a>`).join('');
    const latestLine = latest
      ? `<div class="nt-latest"><span>最新机构</span><b>${escHtml(sourceLabelForRelease(latest))}</b><time>${escHtml(fmtTipTime(latest.published_at))}</time></div>`
      : '<div class="nt-latest nt-latest-empty">当前筛选下暂无官方发布</div>';
    const originLink = latest
      ? `<a class="nt-origin-link" href="${escHtml(safeHref(latest.url))}" target="_blank" rel="noopener noreferrer">原文入口 <i aria-hidden="true">↗</i></a>`
      : '';
    const gapLine = d.gap
      ? '<div class="nt-gap">信息缺口 · 有官方机构覆盖，但当前筛选下近期无发布</div>'
      : '';
    const trendText = trendShort(d.trend, metric, true);
    const trendLine = trendText
      ? `<div class="nt-trend${trendDirection(d.trend, metric)}${d.trend && d.trend.available ? '' : ' is-muted'}">${escHtml(trendText)}</div>`
      : '';
    return `<div class="nt-head">
        <span class="nt-name">${escHtml(d.name)}</span>
        <span class="nt-counts"><b>${headerCount}</b> 家官方来源</span>
      </div>
      <div class="nt-split" title="社区热度来自公开社区聚合，独立于官方发布与当前筛选"><span class="nt-split-item"><em>官方发布</em> <b>${d.releaseCount || 0}</b> 条</span><span class="nt-sep">/</span><span class="nt-split-item${heat > 0 ? ' is-hot' : ''}"><em>社区热度</em> <b>${heat}</b></span></div>
      ${trendLine}
      ${gapLine}
      ${latestLine}
      <div class="nt-section"><span>最近发布</span>${originLink}</div>
      ${items ? `<div class="nt-list">${items}</div>` : '<div class="nt-empty">当前筛选下暂无官方发布</div>'}`;
  }
  function showNodeTip(d, x, y) {
    if (!window.FGQuery) {
      showTip(d.name, x, y);
      return;
    }
    clearTipTimer();
    const key = `${d.target}|${d.name}`;
    if (tooltip.dataset.tipKey !== key) {
      tooltip.innerHTML = renderNodeTip(d);
      tooltip.dataset.tipKey = key;
    }
    tooltip.classList.add('node-tip', 'show');
    placeTip(x, y);
  }

  function updateDragTip(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest || !el.closest('#map')) { hideTip(); return; }
    const nodeEl = el.closest && el.closest('g.node');
    if (nodeEl) {
      const d = d3.select(nodeEl).datum();
      if (d) {
        showTip(d.tip || `${d.name}${d.heat > 0 ? ` · 社区热度 ${d.heat}` : ''}`, x, y);
        return;
      }
    }
    const countryEl = el.closest && el.closest('path.country');
    if (countryEl) {
      const d = d3.select(countryEl).datum();
      if (d) { showTip(d.name, x, y); return; }
    }
    if (document.body.classList.contains('map-moving') && tooltip.classList.contains('show')) {
      showTip(tooltip.textContent, x, y);
      return;
    }
    hideTip();
  }

  function viewForExtent(ext, fill = 0.72) {
    if (!ext) return null;
    const [[w, s], [e, n]] = ext;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = p => {
      if (!p) return;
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
    if (!Number.isFinite(x0) || !Number.isFinite(x1)) return null;
    const k = Math.max(1, Math.min(6, fill / Math.max((x1 - x0) / W, (y1 - y0) / H)));
    let tx = W / 2 - k * (x0 + x1) / 2;
    let ty = H / 2 - k * (y0 + y1) / 2;
    [tx, ty] = constrainView(tx, ty, k);
    return d3.zoomIdentity.translate(tx, ty).scale(k);
  }

  // 屏幕坐标（基准地图坐标）是否位于投影出的地图轮廓内（投影逆变换往返校验）
  function pointOnMap(x, y) {
    if (!projection) return false;
    const p = projection.invert([x, y]);
    if (!p || !isFinite(p[0]) || !isFinite(p[1])) return false;
    if (Math.abs(p[0]) > 180.0001 || Math.abs(p[1]) > 90.0001) return false;
    const q = projection(p);
    return !!q && Math.abs(q[0] - x) < 0.75 && Math.abs(q[1] - y) < 0.75;
  }

  function cornersOnMap(tx, ty, k) {
    const pts = [[0, 0], [W, 0], [W, H], [0, H]];
    for (const [sx, sy] of pts) {
      if (!pointOnMap((sx - tx) / k, (sy - ty) / k)) return false;
    }
    return true;
  }

  // 按地图内容包围盒 + 平移余量夹紧平移量；
  // 水平左右各留出余量（便于把中国/美国拖到中间），顶部也留出余量（便于看北极/北半球），底部不额外留白。
  function clampBBox(tx, ty, k) {
    const b = mapBounds || [[0, 0], [W, H]];
    const padX = PAN_MARGIN_X() / k;
    const padTop = PAN_MARGIN_TOP() / k;
    const x0 = b[0][0] - padX;
    const x1 = b[1][0] + padX;
    const y0 = b[0][1] - padTop;
    const y1 = b[1][1];
    const dx0 = (-tx) / k - x0;
    const dx1 = (W - tx) / k - x1;
    const dy0 = (-ty) / k - y0;
    const dy1 = (H - ty) / k - y1;
    return [
      dx1 > dx0 ? W / 2 - k * (x0 + x1) / 2
        : Math.min(-k * x0, Math.max(W - k * x1, tx)),
      dy1 > dy0 ? MAP_TOP - k * b[0][1]
        : Math.min(-k * y0, Math.max(H - k * y1, ty)),
    ];
  }

  /* 平移约束：以带余量的包围盒为界，允许在地图左右/上方多停留一段海洋余量，
     不再做四角硬回拉（伪圆柱弧形边缘会让拖向中国/美国时被提前吸回中心）。 */
  function constrainView(tx, ty, k) {
    return clampBBox(tx, ty, k);
  }

  function flyTo(id) {
    const ext = extentFor(id);
    if (!ext) return reset();
    const t = viewForExtent(ext);
    if (!t) return reset();
    svg.transition().duration(reducedMotion ? 0 : 560).ease(d3.easeBackOut.overshoot(1.04))
      .call(zoom.transform, t);
  }

  function reset() {
    // 复位到 k=1；若地图内容比视口小则居中
    const [tx, ty] = constrainView(0, 0, 1);
    const t0 = d3.zoomIdentity.translate(tx, ty).scale(1);
    svg.transition().duration(reducedMotion ? 0 : 520).ease(d3.easeBackOut.overshoot(1.04))
      .call(zoom.transform, t0);
  }

  function setSelected(id) {
    selected = id;
    if (!svg) return;
    const hasSelection = id !== 'global' && id !== 'intl';
    svg.selectAll('g.node')
      .classed('active', d => d.target === id)
      .classed('dim', d => hasSelection && d.target !== id);
    if (window.GlassFX) window.GlassFX.rebuild();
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

  function zoomIn() { svg.transition().duration(220).call(zoom.scaleBy, 1.5); }
  function zoomOut() { svg.transition().duration(220).call(zoom.scaleBy, 1 / 1.5); }

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  function flyHome(duration, onEnd) {
    const t = viewForExtent(HOME_EXTENT, 0.95);
    if (!t) {
      if (typeof onEnd === 'function') onEnd();
      return;
    }
    const transition = svg.transition()
      .duration(reducedMotion ? 0 : (duration == null ? 620 : duration))
      .ease(d3.easeCubicInOut)
      .call(zoom.transform, t);
    if (typeof onEnd === 'function') transition.on('end', onEnd);
  }

  return { init, flyTo, reset, setSelected, zoomIn, zoomOut, flyHome };
})();
