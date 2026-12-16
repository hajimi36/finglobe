/* ============================================================
 * 液态玻璃交互层：鼠标跟随高光（只作用于指针所在的玻璃面板）
 * - 每个 .glass 元素独立监听 pointerenter / pointermove / pointerleave，
 *   不再使用全局 document pointermove → 地图上的指针事件不可能改动侧栏的任何 CSS 变量/位置
 * - 高光只在指针进入该面板内部时生效；pointerleave 立即移除高光并复位 --mx/--my
 * - 地图拖动/缩放/镜头飞行期间（body.map-moving）不激活高光，并复位全部面板高光
 * - 只改 CSS 变量（伪元素 ::after 的镜面高光位置），不改布局/文字/transform；
 *   prefers-reduced-motion 下停用
 * ============================================================ */
(() => {
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const mapMoving = () => document.body.classList.contains('map-moving');

  function reset(el) {
    el.classList.remove('glass-follow');
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
  }

  function attach(el) {
    let raf = 0;
    let inside = false;
    let px = 0, py = 0;

    function apply() {
      raf = 0;
      if (!inside || rm.matches || mapMoving()) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      el.style.setProperty('--mx', (((px - r.left) / r.width) * 100).toFixed(1) + '%');
      el.style.setProperty('--my', (((py - r.top) / r.height) * 100).toFixed(1) + '%');
    }
    function leave() {
      inside = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      reset(el);
    }
    function onEnter(e) {
      if (rm.matches || !fine.matches || mapMoving()) return;
      inside = true;
      px = e.clientX;
      py = e.clientY;
      el.classList.add('glass-follow');
      if (!raf) raf = requestAnimationFrame(apply);
    }
    function onMove(e) {
      if (!inside || rm.matches || !fine.matches || mapMoving()) return;
      px = e.clientX;
      py = e.clientY;
      if (!raf) raf = requestAnimationFrame(apply);
    }
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', leave);
  }

  document.querySelectorAll('.glass').forEach(attach);

  /* 地图开始拖动/缩放/镜头飞行：立即复位所有面板高光（不允许地图上的指针驱动侧栏高光） */
  window.addEventListener('fg:map-moving', e => {
    if (!e.detail) return;
    document.querySelectorAll('.glass').forEach(reset);
  });
})();
