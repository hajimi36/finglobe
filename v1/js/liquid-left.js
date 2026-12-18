/* FinGlobe · 让左栏机构副栏也使用液态胶囊 */
(function () {
  'use strict';
  if (window.__fgLiquidLeftFix) return;
  window.__fgLiquidLeftFix = true;
  var STRETCH_PRESET = 'controlled';

  function initFlyoutList() {
    var list = document.getElementById('flyout-list');
    if (!list) return;
    list.setAttribute('data-liquid-axis', 'y');
    list.setAttribute('data-liquid-item-selector', '.agency-row');
    list.setAttribute('data-liquid-stretch', STRETCH_PRESET);
    list.setAttribute('data-liquid-tabs', '');
    if (window.FGLiquidTabs) {
      try { window.FGLiquidTabs.init(list); } catch (_) {}
    }
  }

  // Keep the country list and its agency flyout on the exact same spring preset.
  // The markup also carries the attribute so the engine sees it at init time.
  var entity = document.getElementById('entity-list');
  if (entity) {
    entity.setAttribute('data-liquid-axis', 'y');
    entity.setAttribute('data-liquid-stretch', STRETCH_PRESET);
  }

  initFlyoutList();
})();
