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
  const SURFACES = ['#topbar', '#left-panel', '#right-panel', '#dock', '#drawer', '#legend',
    '#left-handle', '#right-handle', '#bottom-handle', '#agency-flyout', '#liquid-lens'];
  const DPR_CAP = 1.5;   // 叠加层像素比上限（性能）
  const SNAP_S = 1.5;    // 地图快照分辨率倍数（清晰度 vs 显存）

  const VERT = 'attribute vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }';
  const FRAG = `
precision mediump float;
uniform sampler2D uMap;
uniform vec2 uCanvas;   // 视口尺寸（CSS px）
uniform vec2 uSnap;     // 基础地图快照对应尺寸（CSS px，zoom=1）
uniform vec4 uRect;     // 面板矩形 x,y,w,h（CSS px）
uniform vec4 uRadii;    // 面板四角圆角（CSS px，顺序：左上、右上、右下、左下）
uniform vec3 uView;     // d3 zoom 变换：translate x, translate y, scale k
uniform float uDpr;
uniform float uAlpha;   // 面板当前透明度
uniform float uLens;    // 1 = 地图上的液态透镜（中心轻放大）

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
  float w1 = fbm(s / 120.0 + vec2(3.1, 7.7));
  float w2 = fbm(s / 120.0 + vec2(41.3, 12.9));
  float w3 = fbm(s / 34.0 + vec2(1.7, 5.2));
  float w4 = fbm(s / 34.0 + vec2(23.9, 8.4));
  return (vec2(w1, w2) - 0.5) * 26.0 + (vec2(w3, w4) - 0.5) * 9.0;
}

/* 屏幕坐标（已含位移）→ 反算 d3 zoom → 采样基础地图快照；越界 clamp 到边缘（海洋色） */
vec3 sampleMap(vec2 screenPos) {
  vec2 base = (screenPos - uView.xy) / uView.z;
  vec2 uv = clamp(base / uSnap, 0.0, 1.0);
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
  /* 圆角 SDF 边缘折射：参考 xiaofangstudio/liquid-glass-web（shuding/liquid-glass）的 roundedRectSDF 边缘镜头 */
  float edgeF = 1.0 - smoothstep(0.0, max(8.0, min(halfSize.x, halfSize.y) * 0.55), -sd);
  disp += -e * (16.0 + 6.0 * uLens) * edgeF;
  /* 透镜中心轻微放大：采样点向中心收，地图在镜内约放大 14% */
  disp += (screen - center) * (1.0 - 1.0 / (1.0 + 0.14 * uLens));

  /* 边缘色散：越靠近玻璃边缘，R/B 折射率差越大，产生可见的冷暖彩边 */
  float chroma = 0.025 + (0.11 + 0.06 * uLens) * edgeF;
  vec3 col;
  col.r = sampleMap(screen + disp * (1.0 - chroma)).r;
  col.g = sampleMap(screen + disp).g;
  col.b = sampleMap(screen + disp * (1.0 + chroma)).b;

  float a = edgeA * uAlpha;
  gl_FragColor = vec4(col * a, a); // 预乘 alpha
}`;

  let canvas = null, gl = null, prog = null, buf = null, tex = null, uni = {};
  let snap = null, snapCtx = null;
  let state = null;          // { getView(): {x,y,k}, drawSnapshot(ctx, W, H) }
  let enabled = false, raf = 0;
  let W = 0, H = 0, snapW = 0, snapH = 0;
  const stats = { draws: 0, lastMs: 0, maxMs: 0 };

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
  ['uMap', 'uCanvas', 'uSnap', 'uRect', 'uRadii', 'uView', 'uDpr', 'uAlpha', 'uLens'].forEach(n => {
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
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  /* 重建基础地图快照（仅在地图样式/选中/悬停/尺寸变化时调用，不随平移缩放重建）并上传纹理 */
  function rebuild() {
    if (!enabled || !state) return;
    W = window.innerWidth; H = window.innerHeight;
    snapW = Math.max(1, Math.round(W * SNAP_S));
    snapH = Math.max(1, Math.round(H * SNAP_S));
    if (!snap) { snap = document.createElement('canvas'); snapCtx = snap.getContext('2d'); }
    if (snap.width !== snapW || snap.height !== snapH) { snap.width = snapW; snap.height = snapH; }
    snapCtx.setTransform(1, 0, 0, 1, 0, 0);
    snapCtx.clearRect(0, 0, snapW, snapH);
    snapCtx.setTransform(snapW / W, 0, 0, snapH / H, 0, 0);
    state.drawSnapshot(snapCtx, W, H);
    snapCtx.setTransform(1, 0, 0, 1, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snap);
    markDirty();
  }

  function draw() {
    raf = 0;
    if (!enabled || !state || !gl || gl.isContextLost()) return;
    const t0 = performance.now();
    if (!W) resize();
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
    gl.uniform2f(uni.uSnap, W, H);
    gl.uniform3f(uni.uView, view.x, view.y, view.k);
    gl.uniform1f(uni.uDpr, dpr);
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
      gl.uniform1f(uni.uLens, sel === '#liquid-lens' ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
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
    return true;
  }

  function isOn() { return enabled; }

  return { attach, rebuild, markDirty, resize, stats, isOn };
})();
