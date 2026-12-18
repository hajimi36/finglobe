/* ============================================================
 * FinGlobe · 开始界面 → 主页面 两页接力转场
 *
 *  封面（cover.html）：
 *    点击进入 → 封面 UI 收场 → 地图从当前视野推到主站 HOME_EXTENT
 *    → 写入 sessionStorage 标记并跳转主站。
 *
 *  主站（index.html）：
 *    <head> 的 entry-boot.js 已提前给 <html> 加上 .fg-entering（隐藏 UI）；
 *    本脚本等待地图节点出现 → 加 .fg-reveal → 左/右面板从两侧滑入；
 *    动画结束后移除状态类，之后所有交互恢复为站点原有逻辑。
 *
 * 不修改原 app.js / query.js / cover.js；只接管进入按钮的点击与入场状态。
 * ============================================================ */
(function () {
  'use strict';

  var KEY = 'fg:entering';
  var root = document.documentElement;
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduced() { return !!(reduceMq && reduceMq.matches); }

  // ------------------------------------------------------------
  // 封面：退场 + 地图推进 + 跳转
  // ------------------------------------------------------------
  function initCover() {
    var btn = document.getElementById('enter-btn');
    if (!btn) return;
    var M = window.MapView || null;
    var leaving = false;
    var originalReset = null;

    // cover.js 还会在 380ms 时调用 MapView.reset()。进入过程中用 wrapper 屏蔽它，
    // 避免它在 flyHome 之后把地图又拉回全球。
    (function guardMapReset() {
      if (!M || typeof M.reset !== 'function' || M.__fgEntryResetPatched) return;
      originalReset = M.reset;
      try {
        M.reset = function () {
          if (leaving) return;
          return originalReset.apply(M, arguments);
        };
        M.__fgEntryResetPatched = true;
      } catch (_) {}
    })();

    // 预取主站 HTML 及其 CSS/JS，缩短交接时等待首帧的时间。
    var prefetchStarted = false;
    function prefetchMain() {
      if (prefetchStarted) return;
      prefetchStarted = true;
      var href = btn.href;
      if (!href) return;
      try {
        var pre = document.createElement('link');
        pre.rel = 'prefetch'; pre.as = 'document'; pre.href = href;
        document.head.appendChild(pre);
      } catch (_) {}
      try {
        fetch(href, { credentials: 'same-origin' })
          .then(function (r) { return r.ok ? r.text() : ''; })
          .then(function (html) {
            if (!html) return;
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var seen = {};
            doc.querySelectorAll('script[src],link[rel="stylesheet"][href]').forEach(function (el) {
              var raw = el.getAttribute('src') || el.getAttribute('href');
              if (!raw) return;
              var url;
              try { url = new URL(raw, href).href; } catch (_) { return; }
              if (seen[url]) return;
              seen[url] = 1;
              var l = document.createElement('link');
              l.rel = 'prefetch'; l.href = url;
              document.head.appendChild(l);
            });
          })
          .catch(function () {});
      } catch (_) {}
    }
    try {
      btn.addEventListener('pointerenter', prefetchMain, { once: true, passive: true });
      btn.addEventListener('touchstart', prefetchMain, { once: true, passive: true });
      btn.addEventListener('focusin', prefetchMain, { once: true });
    } catch (_) {
      btn.addEventListener('pointerenter', prefetchMain, { once: true });
    }
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(function () { prefetchMain(); }, { timeout: 1800 });
    } else {
      setTimeout(prefetchMain, 1200);
    }

    function go(href, markEntering) {
      if (markEntering) {
        try { sessionStorage.setItem(KEY, '1'); } catch (_) {}
      }
      window.location.href = href;
    }

    function beginEntry() {
      if (leaving) return;
      leaving = true;
      var href = btn.href;
      btn.setAttribute('aria-disabled', 'true');
      // 用户要求减少动态：不隐藏 UI、不放大、直接进主站。
      if (reduced()) { go(href, false); return; }

      document.body.classList.add('fg-leaving');
      var navigated = false;
      function goNow() {
        if (navigated) return;
        navigated = true;
        go(href, true);
      }

      var zoomLead = 220;
      var zoomDuration = 620;

      function startZoom() {
        if (navigated) return;
        if (M && typeof M.flyHome === 'function') {
          try {
            // flyHome 的 end 回调与定时器互为兜底，只会导航一次。
            M.flyHome(zoomDuration, goNow);
            setTimeout(goNow, zoomDuration + 140);
          } catch (_) {
            setTimeout(goNow, zoomDuration + 40);
          }
        } else {
          // 如果 map.js 的 flyHome 补丁未生效：不让用户卡住，只跳转主站。
          console.warn('[entry] MapView.flyHome missing; using fallback');
          setTimeout(goNow, 420);
        }
      }

      setTimeout(function () {
        if (navigated) return;
        var t0 = performance.now();
        (function waitMap() {
          if (navigated) return;
          var ready = document.body.classList.contains('map-ready') || !M;
          if (ready || performance.now() - t0 > 1400) { startZoom(); return; }
          requestAnimationFrame(waitMap);
        })();
      }, zoomLead);

      // 总保险：任何异常都不把用户留在封面上。
      setTimeout(goNow, 2600);
    }

    // 捕获阶段先于 cover.js 原本的 click listener，阻止旧的 520ms 直接跳转。
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest) return;
      if (!e.target.closest('#enter-btn')) return;
      if (leaving) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (typeof e.button === 'number' && e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      prefetchMain();
      beginEntry();
    }, true);

    // 浏览器后退到封面时若命中 bfcache：复位离场状态与地图视野。
    window.addEventListener('pageshow', function (e) {
      if (!e.persisted) return;
      leaving = false;
      document.body.classList.remove('fg-leaving');
      btn.removeAttribute('aria-disabled');
      if (originalReset) {
        try { originalReset.call(M); } catch (_) {}
      }
    });
  }

  // ------------------------------------------------------------
  // 主站：等待地图就绪 → UI 从两侧滑入
  // ------------------------------------------------------------
  function initMain() {
    if (!root.classList.contains('fg-entering')) return;

    if (reduced()) {
      root.classList.remove('fg-entering', 'fg-reveal');
      root.style.backgroundColor = '';
      return;
    }

    var revealed = false;
    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      root.classList.remove('fg-entering', 'fg-reveal');
      root.style.backgroundColor = '';
    }
    function reveal() {
      if (revealed) return;
      revealed = true;
      // 两个 rAF 确保浏览器先提交第一帧隐藏状态，再开始 CSS transition。
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          root.classList.add('fg-reveal');
        });
      });
      // 最长延迟 200ms + 动画 560ms，留出余量后清除状态类。
      setTimeout(cleanup, 1050);
    }

    var started = performance.now();
    function waitForMap() {
      if (revealed) return;
      if (document.querySelector('#map g.node') || document.querySelector('#map .node-layer')) {
        setTimeout(reveal, 70);
        return;
      }
      if (performance.now() - started > 2200) { reveal(); return; }
      requestAnimationFrame(waitForMap);
    }
    requestAnimationFrame(waitForMap);
    // 极端情况（地图/脚本异常）下也不会让 UI 永久消失。
    setTimeout(reveal, 3000);

    window.addEventListener('pageshow', function (e) {
      if (e.persisted) cleanup();
    });
  }

  if (document.body && document.body.classList.contains('cover-body')) initCover();
  else initMain();

  // 仅用于调试/验收。
  window.FGEntryTransition = {
    isEntering: function () { return root.classList.contains('fg-entering'); },
    isRevealed: function () { return root.classList.contains('fg-reveal'); }
  };
})();
