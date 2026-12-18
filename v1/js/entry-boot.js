/* ============================================================
 * FinGlobe · 入场转场 boot（放在 <head>，必须早于首帧）
 * 只消费一次 sessionStorage 标记，给主站根元素加上 fg-entering；
 * 这样 index 的首帧就是“地图可见、UI 隐藏”，不会闪一下完整主站。
 * ============================================================ */
(function () {
  'use strict';
  var KEY = 'fg:entering';
  try {
    if (sessionStorage.getItem(KEY) === '1') {
      sessionStorage.removeItem(KEY);
      document.documentElement.classList.add('fg-entering');
      // 主站样式尚未解析时，至少让页面的第一帧是地图的冰蓝底色，而不是白屏。
      document.documentElement.style.backgroundColor = '#EAF3FB';
      // 最后保险：无论 entry-transition.js 是否异常，5 秒后都恢复主站 UI。
      setTimeout(function () {
        var root = document.documentElement;
        if (root.classList.contains('fg-entering')) {
          root.classList.remove('fg-entering', 'fg-reveal');
          root.style.backgroundColor = '';
        }
      }, 5000);
    }
  } catch (_) {}
  // 加载遮罩兜底：任何异常/超时都不让遮罩永久挡住页面
  setTimeout(function () {
    try { document.documentElement.classList.add('boot-done'); } catch (_) {}
  }, 9000);
})();
