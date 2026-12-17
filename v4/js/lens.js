/* ============================================================
 * 4 版的「液态透镜」：鼠标在地图上移动时，一枚圆形玻璃透镜跟随。
 * 折射/色散仍由现有 GlassFX WebGL 完成（不是 backdrop-filter），
 * 只增加一个 176px 的 scissor 区域，所以不会像整块 SVG 滤镜那样拖垮地图。
 * ============================================================ */
(() => {
  const lens = document.getElementById('liquid-lens');
  // 只在指针为粗粒度（触摸）时禁用；headless/自动化浏览器的 hover 媒体可能报告 none。
  if (!lens || window.matchMedia('(pointer: coarse)').matches) return;

  let x = innerWidth * 0.64;
  let y = innerHeight * 0.54;
  let shown = false;
  let raf = 0;
  let pendingX = x, pendingY = y;
  let pointerKnown = false;
  let pointerOnMap = false;

  function paint() {
    raf = 0;
    const w = lens.offsetWidth || 176;
    const h = lens.offsetHeight || 176;
    lens.style.transform = `translate3d(${Math.round(pendingX - w / 2)}px, ${Math.round(pendingY - h / 2)}px, 0)`;
    if (window.GlassFX) window.GlassFX.markDirty();
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(paint);
  }

  function show() {
    if (shown) return;
    shown = true;
    lens.classList.add('show');
    schedule();
  }

  function hide() {
    if (!shown) return;
    shown = false;
    lens.classList.remove('show');
    if (window.GlassFX) window.GlassFX.markDirty();
  }

  function onPointerMove(e) {
    // 触摸输入不显示透镜，避免挡住地图和侧栏
    if (e.pointerType === 'touch') { hide(); return; }
    const target = e.target;
    pointerKnown = true;
    pointerOnMap = !!(target && target.closest && target.closest('#map'));
    const overMap = pointerOnMap && !document.body.classList.contains('map-moving');
    if (!overMap) { hide(); return; }
    pendingX = e.clientX;
    pendingY = e.clientY;
    show();
    schedule();
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('fg:map-moving', e => {
    if (e.detail) hide();
    else if (!pointerKnown || pointerOnMap) show();
  });

  // 首次打开时给一个静态展示位（鼠标进入地图后立即跟随）。
  paint();
  show();
  // 等页面字体/面板布局稳定后再标记一次，确保 GlassFX 首帧包含透镜。
  requestAnimationFrame(() => { if (window.GlassFX) window.GlassFX.markDirty(); });
})();
