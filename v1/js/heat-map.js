/* ============================================================
 * FinGlobe v4.1 · 三层缓存世界地图
 * ------------------------------------------------------------
 * 性能架构（重点修复“经纬线卡顿”）：
 *   1. 底图层 #map-base  ：经纬网 + 纸质陆地 + 点阵大陆，全部烘焙在一张离屏高倍画布里，
 *     只在 resize 时绘制一次；拖拽 / 缩放期间只改 CSS transform（GPU 合成），零重绘。
 *   2. 氛围层 #map-atmo  ：交易时段光带 + 实时晨昏线（夜半球 / 城市灯光 / 太阳直射点），
 *     每分钟或交易状态变化时重绘一次，不参与逐帧动画。
 *   3. 动效层 #map (fx)  ：只画节点、脉冲、标签，屏幕坐标重绘，标记保持恒定大小。
 * 视觉升级：实时昼夜晨昏线、夜半球暖色城市灯光、太阳直射点光晕、纸雕明暗、点阵光晕、
 *          官方发布节点热度与脉冲、选中节点轨道环。不包含任何资金流向图层。
 * ============================================================ */
window.FGMap = (function () {
  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const FONT = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
  const FONT_NUM = '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif';

  const DOT_BASE = [178, 190, 206];
  const ACCENT = [47, 107, 255];

  function mix(a, b, t) {
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' +
      Math.round(a[1] + (b[1] - a[1]) * t) + ',' +
      Math.round(a[2] + (b[2] - a[2]) * t) + ')';
  }
  function normalizeLon(lon) {
    return ((lon + 540) % 360) - 180;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function hash01(x, y) {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // 太阳直射点：NOAA 近似公式（足够展示晨昏线）
  function solarPosition(date) {
    const now = date || new Date();
    const start = Date.UTC(now.getUTCFullYear(), 0, 0);
    const day = (now.getTime() - start) / 86400000;
    const utcH = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
    const gamma = (TAU / 365) * (day - 1 + (utcH - 12) / 24);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) -
      0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) -
      0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    return {
      lon: normalizeLon(15 * (12 - (utcH + eq / 60))),
      lat: decl / DEG,
    };
  }

  return function create(fx, stage, opts) {
    const D = window.FG_DATA;
    const hubs = D.hubs;
    const hubById = D.hubById;
    const sessions = D.sessions;
    const baseCanvas = document.getElementById('map-base');
    const atmoCanvas = document.getElementById('map-atmo');
    const layerRoot = fx.parentElement;

    const state = {
      selected: opts.initial || 'london',
      hover: null,
      period: '24H',
      t: d3.zoomIdentity,
      W: 0, H: 0,
      fxDpr: 1,
      B: 2.4, aB: 2.0,
      projection: null,
      hubPos: new Map(),
      dotGroups: [],
      night: null,
      openSet: new Set(),
      sun: { lon: 0, lat: 0 },
      introStart: 0,
      reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      down: null,
      moved: false,
      ready: false,
    };

    // ---------- 世界陆地（合并国家多边形，去掉南极洲与法属南部领地） ----------
    const topo = window.WORLD_TOPO;
    const geoms = topo.objects.countries.geometries.filter(g => {
      const id = String(g.id).padStart(3, '0');
      return id !== '010' && id !== '260';
    });
    const land = topojson.merge(topo, geoms);
    const graticule = d3.geoGraticule().step([15, 15])();
    const places = (window.FG_PLACES || []).map(c => ({
      lon: c.lon, lat: c.lat, p: c.p || 0,
    }));

    // 城市灯光柔光贴图（暖色）
    const lightSprite = document.createElement('canvas');
    (function makeSprite() {
      lightSprite.width = 48; lightSprite.height = 48;
      const c = lightSprite.getContext('2d');
      const g = c.createRadialGradient(24, 24, 0, 24, 24, 24);
      g.addColorStop(0, 'rgba(255,198,118,.70)');
      g.addColorStop(0.32, 'rgba(255,190,105,.26)');
      g.addColorStop(1, 'rgba(255,190,105,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 48, 48);
    })();

    // ---------- 布局与投影 ----------
    function layout() {
      const rect = stage.getBoundingClientRect();
      state.W = Math.max(300, Math.round(rect.width));
      state.H = Math.max(300, Math.round(rect.height));
      const W = state.W, H = state.H;
      state.fxDpr = Math.min(2, window.devicePixelRatio || 1);

      // 底图超采样：受总像素预算约束，最多约 900 万像素 / 层
      state.B = clamp(Math.sqrt(9e6 / (W * H)), 2.0, 2.8);
      state.aB = Math.min(2.0, Math.max(1.5, state.fxDpr * 1.2));

      fx.width = Math.round(W * state.fxDpr);
      fx.height = Math.round(H * state.fxDpr);
      fx.style.width = W + 'px';
      fx.style.height = H + 'px';
      for (const cv of [baseCanvas, atmoCanvas]) {
        cv.style.width = W + 'px';
        cv.style.height = H + 'px';
      }
      baseCanvas.width = Math.round(W * state.B);
      baseCanvas.height = Math.round(H * state.B);
      atmoCanvas.width = Math.round(W * state.aB);
      atmoCanvas.height = Math.round(H * state.aB);

      // 宽屏时把地图整体向右让出左侧文案区，右侧允许少量裁切
      const wide = W >= 1180;
      // 主站有左右玻璃侧栏：把世界地图 fitted 到两侧栏之间的可见区域，
      // 而不是让纽约、东京等节点落在侧栏下面。
      const padL = wide ? 286 : 70;
      const padR = wide ? 382 : 10;
      const padT = wide ? 92 : 38;
      const padB = wide ? Math.max(120, H - 104) : H - 30;
      state.projection = d3.geoEqualEarth()
        .fitExtent([[padL, padT], [W - padR, padB]], land);

      state.hubPos = new Map();
      for (const h of hubs) state.hubPos.set(h.id, state.projection([h.lon, h.lat]));

      state.sun = solarPosition(new Date());
      buildDots();
      buildNightField();
      drawBaseLayer();
      drawAtmoLayer();
      applyTransform();
      layerRoot.classList.add('is-ready');
      if (opts.onLayout) opts.onLayout();
    }

    // ---------- 点阵大陆（只在 resize 时生成） ----------
    function buildDots() {
      const W = state.W, H = state.H;
      const off = document.createElement('canvas');
      off.width = W; off.height = H;
      const octx = off.getContext('2d', { willReadFrequently: true });
      // 透明底：像素 alpha > 0 只出现在陆地上，确保点阵只铺在陆地（海洋保持干净）
      octx.clearRect(0, 0, W, H);
      octx.fillStyle = '#fff';
      octx.beginPath();
      d3.geoPath(state.projection, octx)(land);
      octx.fill();
      const data = octx.getImageData(0, 0, W, H).data;

      const gap = W < 1000 ? 5.1 : (W < 1300 ? 5.6 : 6.0);
      const haloR = gap * 10.2;
      const baseR = gap / 6.0 * 0.98;
      const hubPts = hubs.map(h => state.hubPos.get(h.id));

      const buckets = new Map();
      let col = 0;
      for (let y = gap * 0.5; y < H; y += gap, col++) {
        const iy = Math.floor(y);
        let row = 0;
        for (let x = gap * 0.5; x < W; x += gap, row++) {
          const ix = Math.floor(x);
          if (data[(iy * W + ix) * 4 + 3] < 120) continue;
          let dmin = Infinity;
          for (let i = 0; i < hubPts.length; i++) {
            const hp = hubPts[i];
            const dx = x - hp[0], dy = y - hp[1];
            const d = dx * dx + dy * dy;
            if (d < dmin) dmin = d;
          }
          let t = clamp(1 - Math.sqrt(dmin) / haloR, 0, 1);
          t = Math.pow(t, 1.9);
          const b = Math.round(t * 10);
          let bucket = buckets.get(b);
          if (!bucket) { bucket = []; buckets.set(b, bucket); }
          // 轻微颗粒抖动：像印刷网点而不是机械网格
          const jitter = 0.88 + hash01(col, row) * 0.24;
          const r = baseR * (0.94 + 1.12 * (b / 10)) * jitter;
          bucket.push([x, y, r]);
        }
      }
      state.dotGroups = [...buckets.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([b, dots]) => ({
          color: b === 0 ? mix(DOT_BASE, DOT_BASE, 0) : mix(DOT_BASE, ACCENT, 0.88 * b / 10),
          dots,
        }));
    }

    // ---------- 晨昏线遮罩：低分辨率反投影场，逐分钟更新，平滑插值放大 ----------
    function buildNightField() {
      const { W, H, projection } = state;
      const nW = 320;
      const nH = Math.max(120, Math.round(nW * H / W));
      const total = nW * nH;
      const sinLat = new Float32Array(total);
      const cosLat = new Float32Array(total);
      const lonRad = new Float32Array(total);
      const valid = new Uint8Array(total);
      for (let y = 0; y < nH; y++) {
        const cy = (y + 0.5) * H / nH;
        for (let x = 0; x < nW; x++) {
          const cx = (x + 0.5) * W / nW;
          const ll = projection.invert([cx, cy]);
          if (!ll || !isFinite(ll[0]) || !isFinite(ll[1]) || Math.abs(ll[1]) > 89.9) continue;
          const i = y * nW + x;
          const lat = ll[1] * DEG;
          valid[i] = 1;
          sinLat[i] = Math.sin(lat);
          cosLat[i] = Math.cos(lat);
          lonRad[i] = ll[0] * DEG;
        }
      }
      const cv = document.createElement('canvas');
      cv.width = nW; cv.height = nH;
      const ctx = cv.getContext('2d');
      const cv2 = document.createElement('canvas');
      cv2.width = nW; cv2.height = nH;
      const ctx2 = cv2.getContext('2d');
      state.night = {
        nW, nH, sinLat, cosLat, lonRad, valid,
        canvas: cv, ctx, image: ctx.createImageData(nW, nH),
        glowCanvas: cv2, glowCtx: ctx2, glowImage: ctx2.createImageData(nW, nH),
      };
    }

    // ---------- 底图：经纬网 + 纸雕陆地 + 点阵（只画一次） ----------
    function drawBaseLayer() {
      const { W, H, B, projection } = state;
      const ctx = baseCanvas.getContext('2d');
      ctx.setTransform(B, 0, 0, B, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const p = d3.geoPath(projection, ctx);

      // 15° 经纬网（预渲染在此层，缩放时不再重画）
      ctx.save();
      ctx.lineWidth = 0.55;
      ctx.strokeStyle = 'rgba(121, 147, 187, .36)';
      ctx.beginPath(); p(graticule); ctx.stroke();
      ctx.restore();

      // 纸张陆地：白色渐变 + 柔和外投影
      ctx.save();
      ctx.shadowColor = 'rgba(28, 48, 92, .17)';
      ctx.shadowBlur = 22 * B;      // shadow 不受 CTM 影响，按设备像素放大
      ctx.shadowOffsetY = 5 * B;
      const landGrad = ctx.createLinearGradient(0, 40, 0, H - 30);
      landGrad.addColorStop(0, 'rgba(255,255,255,.97)');
      landGrad.addColorStop(0.55, 'rgba(255,255,255,.88)');
      landGrad.addColorStop(1, 'rgba(243,247,255,.92)');
      ctx.fillStyle = landGrad;
      ctx.beginPath(); p(land); ctx.fill();
      ctx.restore();

      // 海岸线
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(121, 146, 184, .55)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); p(land); ctx.stroke();
      ctx.restore();

      // 点阵大陆（按颜色桶批量绘制）
      for (const g of state.dotGroups) {
        ctx.fillStyle = g.color;
        ctx.beginPath();
        for (let i = 0; i < g.dots.length; i++) {
          const d = g.dots[i];
          ctx.moveTo(d[0] + d[2], d[1]);
          ctx.arc(d[0], d[1], d[2], 0, TAU);
        }
        ctx.fill();
      }

      // 陆地左上受光、右下微暗的纸感暗角（极淡）
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const sheen = ctx.createLinearGradient(0, 0, W, H);
      sheen.addColorStop(0, 'rgba(255,255,255,.10)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(150,175,215,.07)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // ---------- 氛围层：交易时段光带 + 实时晨昏线 + 城市灯光 ----------
    function drawAtmoLayer() {
      const { W, H, aB: A, projection, sun } = state;
      const ctx = atmoCanvas.getContext('2d');
      ctx.setTransform(A, 0, 0, A, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const p = d3.geoPath(projection, ctx);
      // 只在地球投影范围内绘制氛围层，避免夜间遮罩 / 暖光带溢出投影外框
      ctx.save();
      ctx.beginPath();
      p({ type: 'Sphere' });
      ctx.clip();

      // 1) 三大交易时段经度带：开市者更亮，闭市保留极淡底纹
      for (const s of sessions) {
        const x0 = projection([s.band[0], 0])[0];
        const x1 = projection([s.band[1], 0])[0];
        if (x1 <= 0 || x0 >= W) continue;
        const open = state.openSet.has(s.id);
        const a = open ? 0.105 : 0.022;
        const g = ctx.createLinearGradient(x0, 0, x1, 0);
        g.addColorStop(0, 'rgba(47,107,255,0)');
        g.addColorStop(0.22, 'rgba(47,107,255,' + (a * 0.5).toFixed(4) + ')');
        g.addColorStop(0.5, 'rgba(47,107,255,' + a.toFixed(4) + ')');
        g.addColorStop(0.78, 'rgba(47,107,255,' + (a * 0.5).toFixed(4) + ')');
        g.addColorStop(1, 'rgba(47,107,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x0, 0, x1 - x0, H);
      }

      // 2) 夜半球：由低分辨率反投影场生成柔和渐变的“无边界”晨昏过渡
      //     （不再用 geoCircle 填充 + 描边：既避免边界生硬，也彻底绕开复杂多边形裁剪）
      const nf = state.night;
      if (nf) {
        const sinS = Math.sin(sun.lat * DEG), cosS = Math.cos(sun.lat * DEG);
        const lonS = sun.lon * DEG;
        const data = nf.image.data;
        const gdata = nf.glowImage.data;
        for (let i = 0; i < nf.valid.length; i++) {
          const o = i * 4;
          if (!nf.valid[i]) { data[o + 3] = 0; gdata[o + 3] = 0; continue; }
          const cosz = nf.sinLat[i] * sinS + nf.cosLat[i] * cosS * Math.cos(nf.lonRad[i] - lonS);
          let t = clamp((0.14 - cosz) / 0.48, 0, 1);
          t = t * t * (3 - 2 * t);
          const a = Math.pow(t, 1.25) * 0.17; // 深夜约 17% 蓝墨：浅色底上形成清晰的冷色夜半球
          data[o] = 30; data[o + 1] = 58; data[o + 2] = 135;
          data[o + 3] = Math.round(a * 255);
          // 晨昏线暖光带：cosz≈0 附近的一条柔和暖带，像日出/日落的地平线
          const band = Math.exp(-Math.pow((cosz - 0.04) / 0.075, 2));
          gdata[o] = 255; gdata[o + 1] = 194; gdata[o + 2] = 126;
          gdata[o + 3] = Math.round(band * 0.20 * 255);
        }
        nf.ctx.putImageData(nf.image, 0, 0);
        nf.glowCtx.putImageData(nf.glowImage, 0, 0);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(nf.canvas, 0, 0, W, H);
        ctx.drawImage(nf.glowCanvas, 0, 0, W, H);
        ctx.restore();
      }

      // 3) 夜半球城市灯光（暖色）——只在暗侧出现，随晨昏线移动
      const sinLatS = Math.sin(sun.lat * DEG), cosLatS = Math.cos(sun.lat * DEG);
      const lonS = sun.lon * DEG;
      for (const c of places) {
        const lat = c.lat * DEG;
        const dlon = c.lon * DEG - lonS;
        const cosz = Math.sin(lat) * sinLatS + Math.cos(lat) * cosLatS * Math.cos(dlon);
        if (cosz > 0.02) continue;
        const t = clamp((0.06 - cosz) / 0.30, 0, 1);
        const pt = projection([c.lon, c.lat]);
        if (!pt) continue;
        if (pt[0] < -4 || pt[0] > W + 4 || pt[1] < -4 || pt[1] > H + 4) continue;
        const rad = 0.62 + 1.05 * Math.sqrt(clamp(c.p / 35676000, 0, 1));
        ctx.globalAlpha = 0.22 + 0.70 * t;
        if (c.p > 900000) {
          const gs = rad * 8.5;
          ctx.drawImage(lightSprite, pt[0] - gs, pt[1] - gs, gs * 2, gs * 2);
        }
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], rad * (0.72 + 0.28 * t), 0, TAU);
        ctx.fillStyle = c.p > 6000000 ? 'rgba(255,222,165,.96)' : 'rgba(255,206,138,.88)';
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 4) 太阳直射点：柔和暖光
      const sp = projection([sun.lon, sun.lat]);
      if (sp) {
        const g2 = ctx.createRadialGradient(sp[0], sp[1], 0, sp[0], sp[1], 84);
        g2.addColorStop(0, 'rgba(255,199,104,.42)');
        g2.addColorStop(0.28, 'rgba(255,207,124,.16)');
        g2.addColorStop(1, 'rgba(255,212,145,0)');
        ctx.fillStyle = g2;
        ctx.beginPath(); ctx.arc(sp[0], sp[1], 84, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(sp[0], sp[1], 3.1, 0, TAU);
        ctx.fillStyle = 'rgba(255,216,146,.95)'; ctx.fill();
        ctx.beginPath(); ctx.arc(sp[0], sp[1], 7.2, 0, TAU);
        ctx.strokeStyle = 'rgba(255,201,112,.34)'; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.restore();
    }

    // ---------- 节点与标签 ----------
    function nodeRadius(hub) {
      const rel = Number((hub.releases && hub.releases[state.period]) || 0);
      const max = Math.max(1, Number(D.maxReleases[state.period]) || 1);
      return 2.4 + 3.6 * Math.sqrt(rel / max);
    }

    function drawNodes(ctx, now) {
      const { t, selected, hover } = state;
      const time = state.reduced ? 0 : now / 1000;
      hubs.forEach((h, idx) => {
        const bp = state.hubPos.get(h.id);
        if (!bp) return;
        const x = t.x + t.k * bp[0], y = t.y + t.k * bp[1];
        if (x < -30 || x > state.W + 30 || y < -30 || y > state.H + 30) return;
        const appear = state.reduced ? 1 : easeOut(clamp((now - state.introStart - 520 - idx * 55) / 420, 0, 1));
        if (appear <= 0) return;
        const isSel = h.id === selected;
        const isHover = h.id === hover;
        const baseR = nodeRadius(h);
        const r = baseR * (isHover ? 1.24 : 1);

        ctx.save();
        ctx.globalAlpha = appear;

        // 官方发布脉冲环：窗口内有官方发布时点亮（两圈，错相位）
        const relCount = Number((h.releases && h.releases[state.period]) || 0);
        if (relCount > 0 && !state.reduced) {
          const maxRel = Math.max(1, Number(D.maxReleases[state.period]) || 1);
          const strength = 0.55 + 0.45 * Math.sqrt(relCount / maxRel);
          for (let j = 0; j < 2; j++) {
            const ph = ((time / 2.9) + j * 0.5 + idx * 0.13) % 1;
            const rr = baseR + 5 + ph * 20;
            ctx.beginPath();
            ctx.arc(x, y, rr, 0, TAU);
            ctx.strokeStyle = 'rgba(47,107,255,' + (0.28 * strength * (1 - ph)).toFixed(3) + ')';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // 选中节点的缓慢旋转轨道环
        if (isSel) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(time * 0.32 + 0.4);
          ctx.strokeStyle = 'rgba(47,107,255,.36)';
          ctx.lineWidth = 1.1;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(0, 0, baseR + 10, 0, 1.7); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, baseR + 10, Math.PI, Math.PI + 1.7); ctx.stroke();
          ctx.restore();
        }

        // 柔和光晕
        const haloR = 24 + baseR * 2.6 + (isSel ? 6 : 0) + (isHover ? 5 : 0);
        const hAlpha = isSel ? 0.23 : 0.16;
        const g = ctx.createRadialGradient(x, y, 0, x, y, haloR);
        g.addColorStop(0, 'rgba(47,107,255,' + hAlpha + ')');
        g.addColorStop(0.45, 'rgba(47,107,255,' + (hAlpha * 0.42).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(47,107,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, haloR, 0, TAU); ctx.fill();

        // 白色描边 + 渐变蓝核心
        ctx.beginPath(); ctx.arc(x, y, r + 1.9, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,.97)'; ctx.fill();
        const cg = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
        cg.addColorStop(0, isSel ? '#7BA2FF' : '#7FA6FF');
        cg.addColorStop(1, isSel ? '#1B49D8' : '#2F6BFF');
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = cg; ctx.fill();

        ctx.restore();
      });
    }

    function drawLabels(ctx, now) {
      const { t, selected, hover } = state;
      ctx.save();
      ctx.textBaseline = 'middle';
      hubs.forEach((h, idx) => {
        if (!h.label.show && h.id !== hover) return;
        if (h.id === selected) return;
        const bp = state.hubPos.get(h.id);
        const x = t.x + t.k * bp[0], y = t.y + t.k * bp[1];
        const appear = state.reduced ? 1 : easeOut(clamp((now - state.introStart - 620 - idx * 55) / 420, 0, 1));
        if (appear <= 0) return;
        ctx.globalAlpha = appear;
        ctx.font = '600 12px ' + FONT;
        ctx.textAlign = h.label.align;
        const lx = x + h.label.dx + (h.id === hover ? 3 : 0);
        const ly = y + h.label.dy;
        ctx.lineWidth = 3.6;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(247,249,251,.94)';
        ctx.strokeText(h.name, lx, ly);
        ctx.fillStyle = h.id === hover ? '#0B1220' : '#445165';
        ctx.fillText(h.name, lx, ly);
      });

      // 选中城市胶囊
      const sel = hubById[selected];
      if (sel) {
        const bp = state.hubPos.get(selected);
        const x = t.x + t.k * bp[0], y = t.y + t.k * bp[1];
        const appear = state.reduced ? 1 : easeOut(clamp((now - state.introStart - 900) / 480, 0, 1));
        if (appear > 0 && x > -10 && x < state.W + 10 && y > -10 && y < state.H + 10) {
          ctx.globalAlpha = appear;
          drawChip(ctx, x, y, sel);
        }
      }
      ctx.restore();
    }

    function drawChip(ctx, x, y, hub) {
      const name = hub.name;
      const relText = ((hub.releases && hub.releases[state.period]) || 0) + ' 条';
      ctx.font = '650 11.5px ' + FONT;
      const w1 = ctx.measureText(name).width;
      ctx.font = '650 11.5px ' + FONT;
      const w2 = ctx.measureText(relText).width;
      const padX = 10, dotW = 5, gap1 = 6, gap2 = 6, h = 25;
      const w = padX + dotW + gap1 + w1 + gap2 + w2 + padX;
      let bx = x - w / 2;
      let by = y - 34 - h;
      if (by < 6) by = y + 20;
      if (bx < 672) bx = 672;
      if (bx + w > state.W - 8) bx = state.W - w - 8;

      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,.16)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 5;
      roundRect(ctx, bx, by, w, h, 8.5);
      ctx.fillStyle = 'rgba(255,255,255,.97)';
      ctx.fill();
      ctx.restore();

      roundRect(ctx, bx, by, w, h, 8.5);
      ctx.strokeStyle = 'rgba(220,228,239,.95)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx + padX + 1.5, by + h / 2, 2.6, 0, TAU);
      ctx.fillStyle = '#2F6BFF';
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tx = bx + padX + dotW + gap1;
      ctx.font = '650 11.5px ' + FONT;
      ctx.fillStyle = '#0B1220';
      ctx.fillText(name, tx, by + h / 2 + 0.6);
      ctx.font = '650 11.5px ' + FONT;
      ctx.fillStyle = '#2F6BFF';
      ctx.fillText(relText, tx + w1 + gap2, by + h / 2 + 0.6);
    }

    // ---------- 动效层渲染 ----------
    function render(now) {
      const ctx = fx.getContext('2d');
      const { W, H, fxDpr } = state;
      ctx.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      drawNodes(ctx, now);
      drawLabels(ctx, now);
    }

    // ---------- CSS transform（GPU 合成，不重画底图） ----------
    function applyTransform() {
      const t = state.t;
      const tf = 'translate3d(' + t.x + 'px,' + t.y + 'px,0) scale(' + t.k + ')';
      baseCanvas.style.transform = tf;
      atmoCanvas.style.transform = tf;
    }

    // ---------- 交互 ----------
    function pick(clientX, clientY) {
      const rect = fx.getBoundingClientRect();
      const x = clientX - rect.left, y = clientY - rect.top;
      let best = null, bd = 18 * 18;
      for (const h of hubs) {
        const bp = state.hubPos.get(h.id);
        if (!bp) continue;
        const sx = state.t.x + state.t.k * bp[0];
        const sy = state.t.y + state.t.k * bp[1];
        const d = (sx - x) * (sx - x) + (sy - y) * (sy - y);
        if (d < bd) { bd = d; best = h; }
      }
      return best;
    }

    function emitHover(hub, e) {
      if (opts.onHover) opts.onHover(hub, e);
    }

    fx.style.touchAction = 'none';
    fx.style.cursor = 'grab';

    const zoomBehavior = d3.zoom()
      .scaleExtent([1, 2.3])
      .on('start', e => {
        if (e.sourceEvent && e.sourceEvent.type !== 'wheel') {
          fx.style.cursor = 'grabbing';
          if (e.sourceEvent.clientX != null) state.down = { x: e.sourceEvent.clientX, y: e.sourceEvent.clientY };
        }
        emitHover(null, e);
      })
      .on('zoom', e => {
        state.t = e.transform;
        if (state.down && e.sourceEvent && e.sourceEvent.buttons) {
          const dx = e.sourceEvent.clientX - state.down.x;
          const dy = e.sourceEvent.clientY - state.down.y;
          if (dx * dx + dy * dy > 25) state.moved = true;
        }
        // 关键：这里只改 CSS transform，不再重绘经纬网 / 点阵
        applyTransform();
        if (opts.onViewChange) opts.onViewChange(state.t);
      })
      .on('end', e => {
        fx.style.cursor = state.hover ? 'pointer' : 'grab';
        if (e.sourceEvent && e.sourceEvent.type !== 'wheel') state.down = null;
      });

    d3.select(fx).call(zoomBehavior).on('dblclick.zoom', null);

    fx.addEventListener('pointerdown', e => {
      state.down = { x: e.clientX, y: e.clientY };
      state.moved = false;
    });

    fx.addEventListener('pointermove', e => {
      if (e.buttons) { emitHover(null, e); return; }
      const hit = pick(e.clientX, e.clientY);
      const id = hit ? hit.id : null;
      fx.style.cursor = hit ? 'pointer' : 'grab';
      if (id !== state.hover) state.hover = id;
      emitHover(hit, e);
    });

    fx.addEventListener('pointerleave', () => {
      state.hover = null;
      emitHover(null);
    });

    fx.addEventListener('click', e => {
      if (state.moved) { state.moved = false; return; }
      if (state.down) {
        const moved = Math.hypot(e.clientX - state.down.x, e.clientY - state.down.y);
        state.down = null;
        if (moved > 5) return;
      }
      if (e.defaultPrevented) return;
      const hit = pick(e.clientX, e.clientY);
      if (hit && opts.onSelect) opts.onSelect(hit.id);
    });

    // ---------- 启动 ----------
    state.ready = true;
    layout();

    let rzRaf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rzRaf);
      rzRaf = requestAnimationFrame(() => {
        layout();
        d3.select(fx).call(zoomBehavior.transform, d3.zoomIdentity);
        state.t = d3.zoomIdentity;
        applyTransform();
      });
    });
    ro.observe(stage);

    // 晨昏线每分钟更新一次（非逐帧）
    setInterval(() => {
      if (document.hidden || !state.ready) return;
      state.sun = solarPosition(new Date());
      drawAtmoLayer();
    }, 60000);

    function frame(now) {
      if (!state.introStart) state.introStart = now;
      render(now);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    function sameSet(a, b) {
      if (a.size !== b.size) return false;
      for (const v of a) if (!b.has(v)) return false;
      return true;
    }

    // ---------- 对外 API ----------
    return {
      select(id) { state.selected = id; },
      setPeriod(p) { state.period = p; },
      getTransform() { return state.t; },
      flyTo(id) {
        const bp = state.hubPos.get(id);
        if (!bp) return;
        const k = Math.max(1.3, Math.min(2.0, state.t.k));
        const tx = state.W / 2 - bp[0] * k;
        const ty = state.H / 2 - bp[1] * k;
        d3.select(fx).transition().duration(state.reduced ? 0 : 480)
          .call(zoomBehavior.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
      },
      setOpenSessions(ids) {
        const next = new Set(ids);
        if (sameSet(next, state.openSet)) return;
        state.openSet = next;
        drawAtmoLayer();
      },
      zoomIn() {
        d3.select(fx).transition().duration(state.reduced ? 0 : 280).call(zoomBehavior.scaleBy, 1.45);
      },
      zoomOut() {
        d3.select(fx).transition().duration(state.reduced ? 0 : 280).call(zoomBehavior.scaleBy, 1 / 1.45);
      },
      reset() {
        d3.select(fx).transition().duration(state.reduced ? 0 : 460).call(zoomBehavior.transform, d3.zoomIdentity);
      },
      hubScreenPoint(id) {
        const bp = state.hubPos.get(id);
        if (!bp) return null;
        return [state.t.x + state.t.k * bp[0], state.t.y + state.t.k * bp[1]];
      },
    };
  };
})();
