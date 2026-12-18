/* FinGlobe · 让左栏机构副栏也使用液态胶囊 */
(function () {
  'use strict';
  if (window.__fgLiquidLeftFix) return;
  window.__fgLiquidLeftFix = true;

  function initFlyoutList() {
    var list = document.getElementById('flyout-list');
    if (!list) return;
    list.setAttribute('data-liquid-axis', 'y');
    list.setAttribute('data-liquid-item-selector', '.agency-row');
    list.setAttribute('data-liquid-stretch', 'subtle');
    list.setAttribute('data-liquid-tabs', '');
    if (window.FGLiquidTabs) {
      try { window.FGLiquidTabs.init(list); } catch (_) {}
    }
  }

  // The entity list already exists; make the desired stretch explicit.
  // (The engine falls back to subtle for y automatically; this also covers
  // any future ordering where init runs again after attributes change.)
  var entity = document.getElementById('entity-list');
  if (entity) entity.setAttribute('data-liquid-stretch', 'subtle');

  initFlyoutList();
})();
