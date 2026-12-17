/* ============================================================
 * 主站地图适配层：用 map-upgrade 的三层 canvas 引擎替换旧 SVG 地图
 * 同时保留 v1 app.js 使用的 MapView API（init / flyTo / setSelected / zoom）
 * 浅色主题使用 CSS backdrop-filter 高斯模糊；HTML 上的 glass-fx-off 会关闭 GlassFX
 * ============================================================ */
(() => {
  let map = null;
  let onSelect = () => {};
  let glassReady = false;

  function normIso(v) {
    const s = String(v || '').trim();
    return /^\d+$/.test(s) ? s.padStart(3, '0') : s.toUpperCase();
  }
  function countryHub(id) {
    if (!id ||
      id === 'global' || id === 'intl' ||
      id === 'asia' || id === 'europe' || id === 'africa' ||
      id === 'north-america' || id === 'south-america' || id === 'oceania') return null;
    if (window.FG_DATA.hubById[id]) return window.FG_DATA.hubById[id];
    if (!String(id).startsWith('c:')) return null;
    const iso = normIso(String(id).slice(2));
    return (window.FG_DATA.hubs || []).find(h => normIso(h.iso) === iso) || null;
  }

  function init(callbacks) {
    onSelect = (callbacks && callbacks.onSelect) || (() => {});
    const stage = document.getElementById('map-stage');
    const fx = document.getElementById('map');
    if (!stage || !fx || !window.FGMap || !window.FG_DATA) {
      return Promise.reject(new Error('地图引擎或官方数据未加载'));
    }

    const initial = window.FGHeat ? window.FGHeat.initialHubId(new Date()) : 'london';
    const useGlassFX = !!window.GlassFX && !document.documentElement.classList.contains('glass-fx-off');
    map = window.FGMap(fx, stage, {
      initial,
      onSelect(hubId) {
        const hub = window.FG_DATA.hubById[hubId];
        if (!hub) return;
        if (window.FGHeat) window.FGHeat.setHub(hubId);
        onSelect('c:' + normIso(hub.iso));
      },
      onHover(hub, e) {
        if (window.FGHeat) window.FGHeat.onHover(hub, e);
      },
      onViewChange() {
        if (useGlassFX) window.GlassFX.markDirty();
      },
      onLayout() {
        if (glassReady && useGlassFX) window.GlassFX.rebuild();
      },
    });

    if (window.FGHeat) {
      window.FGHeat.init(map, {
        initial,
        onSelectCountry(id) { onSelect(id); },
      });
    }

    if (useGlassFX) {
      const drawSnapshot = (ctx, W, H) => {
        const base = document.getElementById('map-base');
        if (base) ctx.drawImage(base, 0, 0, W, H);
      };
      const ok = window.GlassFX.attach({
        getView: () => map.getTransform(),
        drawSnapshot,
      });
      if (ok) {
        glassReady = true;
        window.GlassFX.rebuild();
      }
    }
    return Promise.resolve();
  }

  function setSelected(id) {
    if (!map) return;
    const hub = countryHub(id);
    // 保留焦点市场：global / 非金融中心国家不清空已选中的 hub
    if (!hub) return;
    map.select(hub.id);
    if (window.FGHeat) window.FGHeat.setHub(hub.id);
  }

  function flyTo(id) {
    if (!map) return;
    const hub = countryHub(id);
    if (hub) map.flyTo(hub.id);
    else map.reset();
  }

  window.MapView = {
    init,
    flyTo,
    setSelected,
    zoomIn() { if (map) map.zoomIn(); },
    zoomOut() { if (map) map.zoomOut(); },
    reset() { if (map) map.reset(); },
  };
})();
