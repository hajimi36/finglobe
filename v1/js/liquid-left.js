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
    list.setAttribute('data-liquid-stretch', 'controlled');
    list.setAttribute('data-liquid-tabs', '');
    if (window.FGLiquidTabs) {
      try { window.FGLiquidTabs.init(list); } catch (_) {}
    }
  }

  // The entity list already exists; the engine defaults vertical lists to
  // controlled. Keep the explicit attribute for future re-initialisation.
  var entity = document.getElementById('entity-list');
  if (entity) entity.setAttribute('data-liquid-stretch', 'controlled');

  initFlyoutList();
})();
