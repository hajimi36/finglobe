/* ============================================================
 * GlassFX · 全站玻璃面板的实时背景折射（WebGL 位移采样，无高斯模糊）
 * ------------------------------------------------------------
 * 背景：CSS backdrop-filter + SVG 位移滤镜在 Chromium GPU 合成下会在底图重绘时
 *       出现黑块（且难以稳定根治），改为完全自绘的稳定方案：
 * 1) 地图是 d3 SVG（非 canvas 地图 SDK），由 map.js 把「当前样式的基础地图」
 *    （海洋/陆地/选中/悬停/热点，zoom=1 投影坐标）同步重绘到离屏 2D Canvas 快照；
 * 2) 本模块在 #map 之上、所有 .glass 面板之下放一张全视口 WebGL canvas（z-index:5,
 *    pointer-events:none）。对每个可见玻璃面板，按其实时 getBoundingClientRect()
 *    在片元着色器里采样地图快照：
 *      屏幕坐标 → 叠加静态位移场（波纹 + 边缘透镜 + R/B 色散，无 blur）
 *               → 按 d3 当前 zoom 变换反算回基础地图坐标 → 纹理采样
 *    → 地图平移/缩放/选中/悬停变化时，玻璃内画面逐帧同步做光学折射；
 * 3) 面板的半透明色调层（.glass-refract）位于本 canvas 之上，叠加出玻璃质感；
 * 4) 面板移动/淡出/抽屉尺寸弹簧期间由 app.js/map.js 调 markDirty() 触发重绘，
 *    用面板当前 opacity 衰减 alpha，避免淡出时出现矩形残影；
 * 5) WebGL 不可用时：html.glass-fx-off，隐藏本 canvas，面板保留色调+纹理静态降级
 *    （不引入 blur）。
 * ============================================================ */
window.GlassFX = (() => {
  // 参与实时折射的玻璃表面（与 index.html 中 .glass 面板一一对应；.glass-plain 弹层与 .glass-sub 子层除外）
  const SURFACES = ['#topbar', '#left-panel', '#right-panel', '#compare-panel', '#capital-card', '#dock', '#drawer', '#legend',
    '#left-handle', '#right-handle', '#bottom-handle', '#agency-flyout'];
  // 按设备性能自适应：低配降低 DPR 与快照分辨率，并化简波纹噪声
  const PERF = (() => {
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4;
    const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced || cores <= 2 || mem <= 2) return { tier: 'low', dprCap: 1.0, snapScale: 1.0, simplify: true };
    if (cores <= 4 || mem <= 4) return { tier: 'mid', dprCap: 1.2, snapScale: 1.2, simplify: true };
    return { tier: 'high', dprCap: 1.5, snapScale: 1.5, simplify: false };
  })();

  const VERT = 'attribute vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }';
  const FRAG = `
precision mediump float;
uniform sampler2D uMap;
uniform vec2 uCanvas;   // 视口尺寸（CSS px）
uniform vec4 uBase;     // 基础地图快照覆盖的 base 坐标矩形 x0,y0,w,h（CSS px，zoom=1）
uniform vec4 uRect;     // 面板矩形 x,y,w,h（CSS px）
uniform vec4 uRadii;    // 面板四角圆角（CSS px，顺序：左上、右上、右下、左下）
uniform vec3 uView;     // d3 zoom 变换：translate x, translate y, scale k
uniform float uDpr;
uniform float uAlpha;   // 面板当前透明度
uniform float uSimplify; // 1 = 低性能设备：化简波纹噪声

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) { return 0.58 * noise(p) + 0.28 * noise(p * 2.03 + 17.0) + 0.14 * noise(p * 4.01 + 31.0); }

/* 玻璃表面位移场（固定于面板/屏幕，单位 CSS px）：大波 + 细波，非动画、无 blur */
vec2 wave(vec2 s) {
  if (uSimplify > 0.5) {
    // 低性能：单层噪声替代 3 层 fbm，噪声采样次数降到约 1/6，保留大波 + 一层细波
    float w1 = noise(s / 120.0 + vec2(3.1, 7.7));
    float w2 = noise(s / 120.0 + vec2(41.3, 12.9));
    float w3 = noise(s / 42.0 + vec2(1.7, 5.2));
    float w4 = noise(s / 42.0 + vec2(23.9, 8.4));
    return (vec2(w1, w2) - 0.5) * 40.0 + (vec2(w3, w4) - 0.5) * 10.0;
  }
  float w1 = fbm(s / 120.0 + vec2(3.1, 7.7));
  float w2 = fbm(s / 120.0 + vec2(41.3, 12.9));
  float w3 = fbm(s / 34.0 + vec2(1.7, 5.2));
  float w4 = fbm(s / 34.0 + vec2(23.9, 8.4));
  return (vec2(w1, w2) - 0.5) * 46.0 + (vec2(w3, w4) - 0.5) * 14.0;
}

/* 屏幕坐标（已含位移）→ 反算 d3 zoom → 采样基础地图快照；越界 clamp 到边缘（海洋色） */
vec3 sampleMap(vec2 screenPos) {
  vec2 base = (screenPos - uView.xy) / uView.z;
  vec2 uv = clamp((base - uBase.xy) / uBase.zw, 0.0, 1.0);
  return texture2D(uMap, uv).rgb;
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x / uDpr, uCanvas.y - gl_FragCoord.y / uDpr);
  /* 四角独立圆角遮罩（与面板 border-radius 逐角对齐，避免左侧收起把手等非对称圆角漏出方角折射） */
  vec2 p = screen - (uRect.xy + uRect.zw * 0.5);
  vec2 halfSize = uRect.zw * 0.5;
  float r = p.x >= 0.0
    ? (p.y >= 0.0 ? uRadii.z : uRadii.y)
    : (p.y >= 0.0 ? uRadii.w : uRadii.x);
  vec2 q = abs(p) - (halfSize - vec2(r));
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  if (sd > 0.75) discard;
  float edgeA = 1.0 - smoothstep(-0.75, 0.75, sd);

  vec2 disp = wave(screen);
  /* 边缘透镜：靠近面板边缘采样略向内折，形成玻璃厚度/放大感 */
  vec2 center = uRect.xy + uRect.zw * 0.5;
  vec2 e = (screen - center) / (uRect.zw * 0.5);
  float edgeF = smoothstep(0.55, 1.0, max(abs(e.x), abs(e.y)));
  disp += -e * 13.0 * edgeF;

  /* 轻微色散：R/B 通道位移幅度略不同 */
  vec3 col;
  col.r = sampleMap(screen + disp * 0.94).r;
  col.g = sampleMap(screen + disp).g;
  col.b = sampleMap(screen + disp * 1.06).b;

  float a = edgeA * uAlpha;
  gl_FragColor = vec4(col * a, a); // 预乘 alpha
}`;

  let canvas = null, gl = null, prog = null, buf = null, tex = null, uni = {};
  let snap = null, snapCtx = null;
  let state = null;          // { getView(): {x,y,k}, drawSnapshot(ctx, W, H) }
  let enabled = false, raf = 0;
  let W = 0, H = 0, snapW = 0, snapH = 0;
  let snapRect = { x0: 0, y0: 0, w: 0, h: 0 }; // 快照覆盖的 base 坐标矩形（可超出视口，支持地图北移/横向裁切）
  const stats = { draws: 0, lastMs: 0, maxMs: 0 };
  const hotLayers = new Map(); // 面板元素 → 面板内热点反射 canvas

  /* ---------- 热点反射层（位于玻璃蒙层之上、正文之下） ----------
     #glass-fx 在面板下方，折射快照会被约 85% 白色玻璃蒙层洗掉。
     这里在每个玻璃面板内部再叠一张 2D canvas，用与着色器一致的位移场把热点
     重绘到蒙层上方，使热点在玻璃里清晰可见且不遮挡面板文字。 */
  function fract(x) { return x - Math.floor(x); }
  function hash2(x, y) { return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453); }
  function noise2(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm2(x, y) {
    return 0.58 * noise2(x, y) + 0.28 * noise2(x * 2.03 + 17, y * 2.03 + 17) + 0.14 * noise2(x * 4.01 + 31, y * 4.01 + 31);
  }
  /* 与片元着色器 wave() 完全一致的位移场（CSS px） */
  function waveDisp(sx, sy) {
    if (PERF.simplify) {
      const w1 = noise2(sx / 120 + 3.1, sy / 120 + 7.7);
      const w2 = noise2(sx / 120 + 41.3, sy / 120 + 12.9);
      const w3 = noise2(sx / 42 + 1.7, sy / 42 + 5.2);
      const w4 = noise2(sx / 42 + 23.9, sy / 42 + 8.4);
      return [(w1 - 0.5) * 40 + (w3 - 0.5) * 10, (w2 - 0.5) * 40 + (w4 - 0.5) * 10];
    }
    const w1 = fbm2(sx / 120 + 3.1, sy / 120 + 7.7);
    const w2 = fbm2(sx / 120 + 41.3, sy / 120 + 12.9);
    const w3 = fbm2(sx / 34 + 1.7, sy / 34 + 5.2);
    const w4 = fbm2(sx / 34 + 23.9, sy / 34 + 8.4);
    return [(w1 - 0.5) * 46 + (w3 - 0.5) * 14, (w2 - 0.5) * 46 + (w4 - 0.5) * 14];
  }
  function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  function ensureHotLayers() {
    for (const sel of SURFACES) {
      const el = document.querySelector(sel);
      if (!el || hotLayers.has(el)) continue;
      // 只给 .glass 面板插入热点反射层：非 .glass 的自定义面板（如 #legend）没有定位上下文，
      // 插入带 width/height 属性的 canvas 会把容器撑大，并在重绘反馈循环中无限增长成巨大白色遮挡。
      if (!el.classList.contains('glass')) continue;
      const c = document.createElement('canvas');
      c.className = 'glass-hot-canvas';
      c.setAttribute('aria-hidden', 'true');
      const refract = el.querySelector(':scope > .glass-refract');
      if (refract && refract.parentElement === el) refract.insertAdjacentElement('afterend', c);
      else el.prepend(c);
      hotLayers.set(el, c);
    }
  }
  /* 面板内的总位移场（波纹 + 边缘透镜），与片元着色器一致 */
  function displacedPos(sx, sy, cx, cy, hx, hy) {
    const disp = waveDisp(sx, sy);
    const ex = (sx - cx) / hx;
    const ey = (sy - cy) / hy;
    const edgeF = smoothstep(0.55, 1.0, Math.max(Math.abs(ex), Math.abs(ey)));
    disp[0] -= ex * 13 * edgeF;
    disp[1] -= ey * 13 * edgeF;
    return [sx - disp[0], sy - disp[1]];
  }
  function drawReflectedHotspot(ctx, x, y, n) {
    const r = n.r;
    const alpha = n.active ? 1 : n.dim ? 0.42 : n.quiet ? 0.66 : 0.94;
    // 光晕：中心最亮为热点（圆点）颜色的 0.8，沿半径向外平滑变浅至透明，光晕半径不变（r*2.35）
    const haloRgb = n.favorite ? '245, 190, 80'
      : n.gap ? '105, 134, 181'
      : n.quiet ? '143, 160, 180'
      : '47, 107, 255';
    const haloR = r * 2.35;
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, haloR);
    halo.addColorStop(0, `rgba(${haloRgb}, 0.8)`);
    halo.addColorStop(0.45, `rgba(${haloRgb}, 0.38)`);
    halo.addColorStop(1, `rgba(${haloRgb}, 0)`);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, 0, haloR, 0, Math.PI * 2);
    ctx.fillStyle = halo;
    ctx.fill();
    // 热点圆点与热度环不在 UI 下方绘制：只保留光晕的折射扭曲，避免与底层快照形成重影
  }
  function drawHotReflections(view) {
    if (!state || !state.getHotspots) return;
    const nodes = state.getHotspots();
    const hotDpr = Math.min(window.devicePixelRatio || 1, PERF.dprCap);
    for (const [el, cnv] of hotLayers) {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (!(parseFloat(cs.opacity) > 0.01)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= W || rect.top >= H) continue;
      const cw = Math.max(1, Math.round(rect.width * hotDpr));
      const ch = Math.max(1, Math.round(rect.height * hotDpr));
      if (cnv.width !== cw || cnv.height !== ch) { cnv.width = cw; cnv.height = ch; }
      const ctx = cnv.getContext('2d');
      if (!ctx) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.setTransform(hotDpr, 0, 0, hotDpr, 0, 0);
      ctx.lineJoin = 'round';
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hx = rect.width / 2;
      const hy = rect.height / 2;
      for (const n of nodes) {
        const sx = n.x * view.k + view.x;
        const sy = n.y * view.k + view.y;
        if (sx < rect.left - 90 || sx > rect.right + 90 || sy < rect.top - 90 || sy > rect.bottom + 90) continue;
        // sampleMap(screen + disp) = base 点 → 热点显示在 screen - disp
        const p0 = displacedPos(sx, sy, cx, cy, hx, hy);
        const px = p0[0] - rect.left;
        const py = p0[1] - rect.top;
        if (px < -36 || py < -36 || px > rect.width + 36 || py > rect.height + 36) continue;
        // 局部形变：只取位移场雅可比的对称部分（纯拉伸/压缩，去掉旋转与剪切扭动），
        // 再向单位矩阵收 45%，让圆点像旧版着色器那样平滑变形而不是随意扭动。
        const eps = 2;
        const jx = displacedPos(sx + eps, sy, cx, cy, hx, hy);
        const jy = displacedPos(sx, sy + eps, cx, cy, hx, hy);
        const ja = (jx[0] - p0[0]) / eps;
        const jb = (jx[1] - p0[1]) / eps;
        const jc = (jy[0] - p0[0]) / eps;
        const jd = (jy[1] - p0[1]) / eps;
        const sym = (jb + jc) / 2;
        const blend = 0.42; // 比之前更柔和：略微减少光晕的晃动/扭曲幅度
        const ta = 1 + (ja - 1) * blend;
        const td = 1 + (jd - 1) * blend;
        const tb = sym * blend;
        ctx.save();
        ctx.translate(px, py);
        ctx.transform(ta, tb, tb, td, 0, 0);
        drawReflectedHotspot(ctx, 0, 0, n);
        ctx.restore();
      }
    }
  }

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('GlassFX shader:', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function setupGL() {
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('GlassFX link:', gl.getProgramInfoLog(prog));
      return false;
    }
    gl.useProgram(prog);
    ['uMap', 'uCanvas', 'uBase', 'uRect', 'uRadii', 'uView', 'uDpr', 'uAlpha', 'uSimplify'].forEach(n => {
      uni[n] = gl.getUniformLocation(prog, n);
    });
    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return true;
  }

  function initGL() {
    if (!canvas) canvas = document.getElementById('glass-fx');
    if (!canvas) return false;
    try {
      gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false })
        || canvas.getContext('experimental-webgl');
    } catch (_) { gl = null; }
    if (!gl) { document.documentElement.classList.add('glass-fx-off'); return false; }
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', () => {
      if (setupGL()) { resize(); rebuild(); }
    });
    return setupGL();
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, PERF.dprCap);
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  /* 重建基础地图快照并上传纹理（不触发重绘；由 rebuild / 下一帧 draw 调用） */
  let snapDirty = false;
  function doRebuild() {
    W = window.innerWidth; H = window.innerHeight;
    const rect = state.getBaseRect ? state.getBaseRect() : null;
    snapRect = rect || { x0: 0, y0: 0, w: W, h: H };
    if (!(snapRect.w > 1) || !(snapRect.h > 1)) snapRect = { x0: 0, y0: 0, w: W, h: H };
    snapW = Math.max(1, Math.round(snapRect.w * PERF.snapScale));
    snapH = Math.max(1, Math.round(snapRect.h * PERF.snapScale));
    if (!snap) { snap = document.createElement('canvas'); snapCtx = snap.getContext('2d'); }
    if (snap.width !== snapW || snap.height !== snapH) { snap.width = snapW; snap.height = snapH; }
    snapCtx.setTransform(1, 0, 0, 1, 0, 0);
    snapCtx.clearRect(0, 0, snapW, snapH);
    const sx = snapW / snapRect.w, sy = snapH / snapRect.h;
    snapCtx.setTransform(sx, 0, 0, sy, -snapRect.x0 * sx, -snapRect.y0 * sy);
    state.drawSnapshot(snapCtx, W, H, snapRect);
    snapCtx.setTransform(1, 0, 0, 1, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snap);
  }

  /* 立即重建快照（地图样式/选中/数据源变化时调用） */
  function rebuild() {
    if (!enabled || !state) return;
    doRebuild();
    markDirty();
  }

  /* 合并到下一帧 rAF 内重建快照（缩放等高频变化时用，避免一帧内多次重绘/上传） */
  function invalidate() {
    if (!enabled || !state) return;
    snapDirty = true;
    markDirty();
  }

  function draw() {
    raf = 0;
    if (!enabled || !state || !gl || gl.isContextLost()) return;
    if (snapDirty) { snapDirty = false; doRebuild(); }
    const t0 = performance.now();
    if (!W) resize();
    ensureHotLayers();
    const dpr = canvas.width / Math.max(1, W);
    const view = state.getView();
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(uni.uMap, 0);
    gl.uniform2f(uni.uCanvas, W, H);
    gl.uniform4f(uni.uBase, snapRect.x0, snapRect.y0, snapRect.w, snapRect.h);
    gl.uniform3f(uni.uView, view.x, view.y, view.k);
    gl.uniform1f(uni.uDpr, dpr);
    gl.uniform1f(uni.uSimplify, PERF.simplify ? 1 : 0);
    gl.enable(gl.SCISSOR_TEST);
    for (const sel of SURFACES) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const op = parseFloat(cs.opacity);
      if (!(op > 0.01)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) continue;
      /* 以面板实际不透明度衰减，面板淡入淡出/收起时不出现矩形残影 */
      const sx = Math.max(0, Math.floor(r.left * dpr));
      const sy = Math.max(0, Math.floor((H - r.bottom) * dpr));
      const sw = Math.min(canvas.width - sx, Math.ceil(r.width * dpr) + 1);
      const sh = Math.min(canvas.height - sy, Math.ceil(r.height * dpr) + 1);
      if (sw <= 0 || sh <= 0) continue;
      const clampR = v => Math.min(Math.max(0, parseFloat(v) || 0), Math.min(r.width, r.height) / 2);
      const radii = [
        clampR(cs.borderTopLeftRadius),
        clampR(cs.borderTopRightRadius),
        clampR(cs.borderBottomRightRadius),
        clampR(cs.borderBottomLeftRadius),
      ];
      gl.scissor(sx, sy, sw, sh);
      gl.uniform4f(uni.uRect, r.left, r.top, r.width, r.height);
      gl.uniform4f(uni.uRadii, radii[0], radii[1], radii[2], radii[3]);
      gl.uniform1f(uni.uAlpha, op);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    drawHotReflections(view);
    const ms = performance.now() - t0;
    stats.draws++;
    stats.lastMs = +ms.toFixed(2);
    if (ms > stats.maxMs) stats.maxMs = +ms.toFixed(2);
  }

  function markDirty() {
    if (!enabled || raf) return;
    raf = requestAnimationFrame(draw);
  }

  /* 由 map.js 在每次重绘图后调用：绑定数据源并立即重建快照 + 重绘 */
  function attach(src) {
    state = src;
    if (!enabled) {
      enabled = initGL();
      if (!enabled) return false;
      window.addEventListener('resize', () => {
        if (!enabled) return;
        W = 0;
        resize();
        markDirty();
      });
    }
    resize();
    ensureHotLayers();
    return true;
  }

  function isOn() { return enabled; }

  return { attach, rebuild, invalidate, markDirty, resize, stats, isOn };
})();
