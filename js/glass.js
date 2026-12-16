/* ============================================================
 * 液态玻璃交互层：鼠标跟随高光
 * 只更新 CSS 变量 --mx/--my（伪元素 ::after 的镜面高光位置），
 * 不改布局、不动文字、不改 blur/backdrop-filter；prefers-reduced-motion 下停用。
 * ============================================================ */
(() => {
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  let active = null;
  let raf = 0;
  let px = 0, py = 0;

  function apply() {
    raf = 0;
    if (!active) return;
    const r = active.getBoundingClientRect();
    if (!r.width || !r.height) return;
    active.style.setProperty('--mx', (((px - r.left) / r.width) * 100).toFixed(1) + '%');
    active.style.setProperty('--my', (((py - r.top) / r.height) * 100).toFixed(1) + '%');
  }

  function clear() {
    if (active) active.classList.remove('glass-follow');
    active = null;
  }

  document.addEventListener('pointermove', e => {
    if (rm.matches || !fine.matches) return;
    const t = e.target;
    const el = t && t.closest ? t.closest('.glass') : null;
    if (el !== active) {
      if (active) active.classList.remove('glass-follow');
      active = el;
      if (active) active.classList.add('glass-follow');
    }
    if (!active) return;
    px = e.clientX;
    py = e.clientY;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });

  document.addEventListener('pointerleave', clear);
  window.addEventListener('blur', clear);
})();
