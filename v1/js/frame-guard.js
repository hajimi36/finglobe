/* FinGlobe · 防止页面被嵌入到其他站点（CSP frame-ancestors 的兜底） */
(function () {
  'use strict';
  try {
    if (window.top !== window.self) {
      document.documentElement.style.visibility = 'hidden';
      try { window.top.location = window.self.location; } catch (_) {}
    }
  } catch (_) {
    document.documentElement.style.visibility = 'hidden';
  }
})();
