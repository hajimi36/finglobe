/* ============================================================
 * FinGlobe · Liquid Tab Indicator 小引擎
 *
 * 原理：指示层不做一个固定宽度胶囊整体平移，而是维护「左边缘 / 右边缘」
 * 两个独立弹簧。切换时领先边先走、滞后边晚到，宽度先被拉长再收拢；
 * 连续点击只更新两个目标，保留当前边缘位置与速度 —— 最后一次选择生效。
 *
 * 用法：
 *   - 给按钮组容器加 .tab-shell 或 [data-liquid-tabs]（默认：一行按钮，直接子元素）。
 *   - 纵向列表加 data-liquid-axis="y"；列表内任选子项可加 data-liquid-item-selector=".agency-row"。
 *   - 伸缩幅度：默认横向 normal、纵向 controlled；可显式设置 data-liquid-stretch="subtle|normal|controlled"。
 *   - 选中按钮带 .active 或 aria-selected="true"（或 aria-current="page"）。
 *   - 脚本在载入时会自动扫描并初始化；后来插入的组也会被 MutationObserver 发现。
 *   - 手动：FGLiquidTabs.init(container) / refresh(container) / destroy(container)
 *
 * 不改按钮状态、不拦截点击、不改变语义/键盘操作、不改文字与命中区域。
 * 现有 .tab-shell 的旧 .tab-ink 会被隐藏，由本引擎接管选中背景。
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.2.0';
  var AUTO_SELECTOR = '.tab-shell, [data-liquid-tabs]';
  var ITEM_SELECTOR = 'button, a, [role="tab"], [data-liquid-item]';
  var ACTIVE_CLASS = 'active';

  // 领先边更快、滞后边更慢：相同目标下形成「先拉长、再收拢」。
  var FAST = { k: 460, c: 30 };
  var SLOW = { k: 280, c: 30 };
  var MID  = { k: 380, c: 34 };

  // normal: 原横向胶囊的明显液态拉伸（不做限制）。
  // controlled: 纵向列表用。领先/滞后边保持足够差，相邻行也能看到拉伸；
  //             同时用 maxStretch 把长距离的最大长度锁在目标行长的 1.65 倍。
  // subtle: 旧版很轻的预设，保留给需要“几乎不拉伸”的组。
  var SPRINGS = {
    normal: { fast: FAST, slow: SLOW, mid: MID },
    controlled: {
      fast: { k: 560, c: 30 },
      slow: { k: 280, c: 34 },
      mid:  { k: 400, c: 36 },
      maxStretch: 1.65,
    },
    subtle: {
      fast: { k: 420, c: 42 },
      slow: { k: 380, c: 40 },
      mid:  { k: 400, c: 41 },
    },
  };

  var groups = new WeakMap();
  var allGroups = new Set();
  var rm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduced() { return !!(rm && rm.matches); }

  function isElement(node) { return !!(node && node.nodeType === 1); }
  function getItems(container) {
    var selector = container.getAttribute && container.getAttribute('data-liquid-item-selector');
    if (selector) {
      var matched = container.querySelectorAll(selector);
      var picked = [];
      for (var j = 0; j < matched.length; j++) {
        var item = matched[j];
        if (item.classList && item.classList.contains('fg-liquid-ink')) continue;
        // Do not pull in items of a nested liquid group.
        if (item.closest && item.closest('.fg-liquid-tabs') !== container) continue;
        picked.push(item);
      }
      return picked;
    }
    var items = [];
    for (var i = 0; i < container.children.length; i++) {
      var el = container.children[i];
      if (el.classList && el.classList.contains('fg-liquid-ink')) continue;
      if (el.matches && el.matches(ITEM_SELECTOR)) items.push(el);
    }
    return items;
  }
  function isActive(el) {
    return !!(el && (el.classList.contains(ACTIVE_CLASS) ||
      el.getAttribute('aria-selected') === 'true' ||
      el.getAttribute('aria-pressed') === 'true' ||
      el.getAttribute('aria-current') === 'page'));
  }
  function activeItem(items) {
    for (var i = 0; i < items.length; i++) if (isActive(items[i])) return items[i];
    return null;
  }
  function rectFor(container, el) {
    var cr = container.getBoundingClientRect();
    var br = el.getBoundingClientRect();
    return {
      x: br.left - cr.left - container.clientLeft,
      y: br.top - cr.top - container.clientTop,
      w: br.width, h: br.height,
    };
  }
  function readGeometry(group) {
    var container = group.container;
    var cr = container.getBoundingClientRect();
    var items = getItems(container);
    group.items = items;
    if (!items.length || cr.width < 2 || cr.height < 2 || !cr.bottom && !cr.right) return null;
    var active = activeItem(items);
    if (!active) return null;
    var ar = active.getBoundingClientRect();
    if (!ar.width || !ar.height) return null;
    var r = rectFor(container, active);
    var minX = Infinity, maxX = -Infinity;
    for (var i = 0; i < items.length; i++) {
      var ir = rectFor(container, items[i]);
      if (!ir.w) continue;
      if (ir.x < minX) minX = ir.x;
      if (ir.x + ir.w > maxX) maxX = ir.x + ir.w;
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || maxX - minX < 2) return null;
    if (group.axis === 'y') {
      var minY = Infinity, maxY = -Infinity;
      for (var j = 0; j < items.length; j++) {
        var yr = rectFor(container, items[j]);
        if (!yr.h) continue;
        if (yr.y < minY) minY = yr.y;
        if (yr.y + yr.h > maxY) maxY = yr.y + yr.h;
      }
      if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY - minY < 2) return null;
      return {
        active: active,
        x: r.x, y: r.y, w: r.w, h: r.h,
        targetL: r.y, targetR: r.y + r.h,
        minX: minY, maxX: maxY,
        crossX: r.x, crossW: r.w,
      };
    }
    return {
      active: active,
      x: r.x, y: r.y, w: r.w, h: r.h,
      targetL: r.x, targetR: r.x + r.w,
      minX: minX, maxX: maxX,
    };
  }

  function applyFrame(group) {
    var i = group.indicator;
    var minX = group.bounds ? group.bounds.minX : 0;
    var maxX = group.bounds ? group.bounds.maxX : 0;
    var l = group.L.x;
    var r = group.R.x;
    if (r < l) { var t = l; l = r; r = t; }
    if (group.maxStretch > 0) {
      // Keep the liquid stretch visible, but never longer than a fixed multiple
      // of the target row. This is the difference between “stretchy” and the
      // old 4–5x smear when jumping across a long list.
      var targetLen = Math.max(0, group.targetR - group.targetL);
      var maxLen = targetLen * group.maxStretch;
      if (maxLen > 0 && r - l > maxLen) {
        var mid = (l + r) * 0.5;
        l = mid - maxLen * 0.5;
        r = mid + maxLen * 0.5;
      }
      // Move the capped capsule back inside the track, preserving its length
      // wherever possible.
      if (l < minX) { r += minX - l; l = minX; }
      if (r > maxX) { l -= r - maxX; r = maxX; }
      if (l < minX) l = minX;
      if (r > maxX) r = maxX;
    } else {
      l = Math.min(maxX, Math.max(minX, l));
      r = Math.min(maxX, Math.max(minX, r));
    }
    if (r < l) { var tt = l; l = r; r = tt; }
    if (group.axis === 'y') {
      i.style.transform = 'translate3d(' + (group.crossX || 0).toFixed(2) + 'px,' + l.toFixed(2) + 'px,0)';
      i.style.width = Math.max(0, group.crossW || 0).toFixed(2) + 'px';
      i.style.height = Math.max(0, r - l).toFixed(2) + 'px';
    } else {
      i.style.transform = 'translate3d(' + l.toFixed(2) + 'px,0,0)';
      i.style.width = Math.max(0, r - l).toFixed(2) + 'px';
    }
  }
  function snap(group) {
    group.L.x = group.targetL; group.L.v = 0;
    group.R.x = group.targetR; group.R.v = 0;
    group.animating = false;
    group.lastT = 0;
    if (group.raf) { cancelAnimationFrame(group.raf); group.raf = 0; }
    applyFrame(group);
    if (group.active && group.active.classList) group.active.classList.add('fg-liquid-arrived');
  }
  function hide(group) {
    if (group.active && group.active.classList) group.active.classList.remove('fg-liquid-arrived');
    group.indicator.style.opacity = '0';
    group.active = null;
    group.initialized = false;
    if (group.raf) { cancelAnimationFrame(group.raf); group.raf = 0; }
    group.animating = false;
    group.lastT = 0;
  }
  function step(s, target, cfg, h) {
    var a = -cfg.k * (s.x - target) - cfg.c * s.v;
    s.v += a * h;
    s.x += s.v * h;
  }
  function tick(now) {
    var group = this;
    if (!group.animating) { group.raf = 0; return; }
    if (!group.lastT) group.lastT = now;
    var dt = Math.min(0.05, Math.max(0.001, (now - group.lastT) / 1000));
    group.lastT = now;
    // 固定小步长积分，保证高刷新率 / 掉帧下形态一致、不会炸开。
    var steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    var h = dt / steps;
    for (var n = 0; n < steps; n++) {
      step(group.L, group.targetL, group.cfgL, h);
      step(group.R, group.targetR, group.cfgR, h);
    }
    var done = Math.abs(group.L.x - group.targetL) < 0.25 &&
      Math.abs(group.R.x - group.targetR) < 0.25 &&
      Math.abs(group.L.v) < 1.6 && Math.abs(group.R.v) < 1.6;
    if (done) {
      snap(group);
      return;
    }
    applyFrame(group);
    group.raf = requestAnimationFrame(tick.bind(group));
  }
  function ensureAnimating(group) {
    if (!group.animating) {
      group.animating = true;
      group.lastT = 0;
      group.raf = requestAnimationFrame(tick.bind(group));
    }
  }
  function chooseConfig(group) {
    var sp = group.springs || SPRINGS.normal;
    var current = (group.L.x + group.R.x) * 0.5;
    var target = (group.targetL + group.targetR) * 0.5;
    if (target > current + 0.05) { group.cfgL = sp.slow; group.cfgR = sp.fast; }
    else if (target < current - 0.05) { group.cfgL = sp.fast; group.cfgR = sp.slow; }
    else { group.cfgL = sp.mid; group.cfgR = sp.mid; }
  }

  var scheduled = new WeakSet();
  function schedule(group) {
    if (scheduled.has(group)) return;
    scheduled.add(group);
    requestAnimationFrame(function () {
      scheduled.delete(group);
      sync(group);
    });
  }

  function sync(group) {
    if (group.destroyed) return;
    // 某些站点重绘会清空容器，把指示层带走了：这里补回来。
    if (!group.indicator.isConnected) {
      group.container.insertBefore(group.indicator, group.container.firstChild);
    }
    var geom = readGeometry(group);
    if (!geom) { hide(group); return; }

    group.indicator.style.opacity = '1';
    var prevCrossX = group.crossX;
    var prevCrossW = group.crossW;
    if (group.axis === 'y') {
      group.crossX = geom.crossX;
      group.crossW = geom.crossW;
      group.indicator.style.top = '0px';
      group.indicator.style.left = '0px';
    } else {
      group.indicator.style.top = geom.y.toFixed(2) + 'px';
      group.indicator.style.height = geom.h.toFixed(2) + 'px';
    }
    group.bounds = { minX: geom.minX, maxX: geom.maxX };
    var crossChanged = group.axis === 'y' && (
      Math.abs(prevCrossX - group.crossX) > 0.25 ||
      Math.abs(prevCrossW - group.crossW) > 0.25
    );

    var activeChanged = group.active !== geom.active;
    var targetChanged = Math.abs(group.targetL - geom.targetL) > 0.45 ||
      Math.abs(group.targetR - geom.targetR) > 0.45;
    if (activeChanged) {
      if (group.active && group.active.classList) group.active.classList.remove('fg-liquid-arrived');
      if (geom.active && geom.active.classList) geom.active.classList.remove('fg-liquid-arrived');
    }
    group.active = geom.active;
    group.targetL = geom.targetL;
    group.targetR = geom.targetR;

    if (!group.initialized) {
      snap(group);
      group.initialized = true;
      return;
    }
    if (activeChanged) {
      chooseConfig(group);
      if (reduced()) { snap(group); return; }
      ensureAnimating(group);
      return;
    }
    // 同一个选中项：可能是容器宽度变化、字体加载、或窗口缩放。
    if (targetChanged) {
      if (reduced() || !group.animating) snap(group);
      // 若动画正在跑（例如刚点到另一个标签时发生 resize），继续用新目标收拢。
    }
    if (crossChanged && !group.animating) snap(group);
  }

  function init(container, options) {
    if (!isElement(container)) return null;
    var existing = groups.get(container);
    if (existing) return existing;
    if (container.classList.contains('fg-liquid-ignore')) return null;

    container.classList.add('fg-liquid-tabs');
    if (options && options.style === 'glass') container.setAttribute('data-fg-liquid-style', 'glass');

    var indicator = document.createElement('i');
    indicator.className = 'fg-liquid-ink';
    indicator.setAttribute('aria-hidden', 'true');
    container.insertBefore(indicator, container.firstChild);

    var axis = container.getAttribute('data-liquid-axis') === 'y' ? 'y' : 'x';
    var stretch = container.getAttribute('data-liquid-stretch');
    if (stretch !== 'normal' && stretch !== 'subtle' && stretch !== 'controlled') {
      stretch = axis === 'y' ? 'controlled' : 'normal';
    }
    var springSet = SPRINGS[stretch];

    var group = {
      container: container, indicator: indicator, options: options || {},
      axis: axis, springs: springSet, stretch: stretch,
      items: [], active: null, initialized: false, destroyed: false,
      L: { x: 0, v: 0 }, R: { x: 0, v: 0 },
      targetL: 0, targetR: 0, bounds: null,
      maxStretch: springSet.maxStretch || 0,
      crossX: 0, crossW: 0,
      cfgL: springSet.mid, cfgR: springSet.mid, animating: false, lastT: 0, raf: 0,
      ro: null, mo: null, rescan: null,
    };
    groups.set(container, group);
    allGroups.add(group);

    try {
      if ('ResizeObserver' in window) {
        group.ro = new ResizeObserver(function () { schedule(group); });
        group.ro.observe(container);
        group.items.forEach(function (el) { /* observe items after first sync too */ });
        // active 按钮宽度变化的观察在 sync 后通过下面的 refreshObservers 补充
      }
      group.mo = new MutationObserver(function (records) {
        var relevant = false;
        for (var i = 0; i < records.length; i++) {
          var m = records[i];
          if (m.type === 'childList') { relevant = true; break; }
          if (m.type === 'attributes' && m.target !== container) { relevant = true; break; }
        }
        if (relevant) schedule(group);
      });
      group.mo.observe(container, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['class', 'aria-selected', 'aria-current', 'aria-pressed'],
      });
    } catch (_) {}

    // 初始同步一次（若字体稍后加载/容器由隐藏变可见，ResizeObserver 会再触发）。
    sync(group);
    requestAnimationFrame(function () {
      group.initialized = false;
      sync(group);
    });
    // 字体加载完后再校准一次，避免 fallback 字体宽度残留。
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { schedule(group); });
    }
    return group;
  }

  function initAll(root) {
    root = root || document;
    if (isElement(root) && root.matches(AUTO_SELECTOR)) init(root);
    if (root.querySelectorAll) {
      var nodes = root.querySelectorAll(AUTO_SELECTOR);
      for (var i = 0; i < nodes.length; i++) init(nodes[i]);
    }
  }
  function refresh(container) {
    var group = groups.get(container);
    if (group) { sync(group); return group; }
    return init(container);
  }
  function refreshAll() {
    allGroups.forEach(function (group) { if (!group.destroyed) sync(group); });
  }
  function destroy(container) {
    var group = groups.get(container);
    if (!group) return;
    group.destroyed = true;
    if (group.raf) cancelAnimationFrame(group.raf);
    try { if (group.ro) group.ro.disconnect(); } catch (_) {}
    try { if (group.mo) group.mo.disconnect(); } catch (_) {}
    if (group.indicator && group.indicator.parentNode) group.indicator.parentNode.removeChild(group.indicator);
    container.classList.remove('fg-liquid-tabs');
    container.removeAttribute('data-fg-liquid-style');
    groups.delete(container);
    allGroups.delete(group);
  }

  // 新插入的 .tab-shell / [data-liquid-tabs] 自动初始化（节流到一帧内只扫一次）。
  var scanRaf = 0;
  function scanSoon() {
    if (scanRaf) return;
    scanRaf = requestAnimationFrame(function () {
      scanRaf = 0;
      initAll(document);
    });
  }
  try {
    new MutationObserver(function (records) {
      var relevant = false;
      for (var i = 0; i < records.length && !relevant; i++) {
        var added = records[i].addedNodes || [];
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (!isElement(n)) continue;
          if ((n.matches && n.matches(AUTO_SELECTOR)) || (n.querySelector && n.querySelector(AUTO_SELECTOR))) {
            relevant = true; break;
          }
        }
      }
      if (relevant) scanSoon();
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (_) {}

  if (rm) {
    try {
      var snapAll = function () { allGroups.forEach(function (g) { if (g.initialized && !g.animating) applyFrame(g); }); };
      if (rm.addEventListener) rm.addEventListener('change', function () { if (rm.matches) { allGroups.forEach(function (g) { if (g.initialized) snap(g); }); } });
    } catch (_) {}
  }
  window.addEventListener('resize', function () {
    allGroups.forEach(function (g) { schedule(g); });
  }, { passive: true });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { initAll(document); });
  } else {
    initAll(document);
  }

  window.FGLiquidTabs = {
    version: VERSION,
    init: init,
    initAll: initAll,
    refresh: refresh,
    refreshAll: refreshAll,
    destroy: destroy,
  };
})();
