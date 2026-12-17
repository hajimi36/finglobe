/* ============================================================
 * FinGlobe · 开始封面逻辑
 *  - 复用官网的同一套数据（官方来源 / 官方发布 / 社区热度）与地图模块
 *  - 只负责：统计数字、北京时间、最新官方发布滚动、进入网站与离场动效
 * ============================================================ */
(() => {
  const $ = s => document.querySelector(s);
  const SRC = window.SOURCES_DATA || { items: [] };
  const REL = window.RELEASES_DATA || { items: [] };
  const SOCIAL = window.SOCIAL_DATA || { items: {} };
  const SOURCES = Array.isArray(SRC.items) ? SRC.items : [];
  const RELEASES = Array.isArray(REL.items) ? REL.items : [];

  const setText = (sel, value) => {
    const el = $(sel);
    if (el && value !== undefined && value !== null) el.textContent = String(value);
  };

  /* ---------------- 与官网一致的统计口径 ---------------- */
  const countryCount = new Set(
    SOURCES.filter(s => s.country && s.country !== '国际组织').map(s => s.country)
  ).size;
  const intlCount = SOURCES.filter(s => s.type === 'international').length;
  setText('#stat-sources', SOURCES.length);
  setText('#stat-countries', countryCount);
  setText('#stat-intl', intlCount);
  setText('#cover-updated', String(REL.updated_at || SRC.updated_at || '—').slice(0, 10));

  /* ---------------- 北京时间 ---------------- */
  function tickClock() {
    const d = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);
    const p = n => String(n).padStart(2, '0');
    setText('#cover-clock', `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`);
  }
  tickClock();
  setInterval(tickClock, 1000);

  /* ---------------- 官方发布：热度优先，无热度时按时间 ---------------- */
  const heatOf = rel => {
    const it = SOCIAL.items && SOCIAL.items[rel.id];
    return Number((it && it.heat) || 0);
  };
  const byTimeDesc = (a, b) => String(b.published_at || '').localeCompare(String(a.published_at || ''));

  let picks = RELEASES
    .filter(r => heatOf(r) > 0)
    .sort((a, b) => (heatOf(b) - heatOf(a)) || byTimeDesc(a, b))
    .slice(0, 5);
  let latestLabel = '官方发布热度榜';
  if (!picks.length) {
    picks = RELEASES.slice().sort(byTimeDesc).slice(0, 5);
    latestLabel = '最新官方发布';
  }
  setText('#latest-label', latestLabel);

  function showRelease(i) {
    const r = picks[i];
    if (!r) {
      setText('#latest-title', '官方发布数据准备中');
      setText('#latest-meta', '');
      return;
    }
    const title = String(r.title_zh || r.title || '').trim();
    setText('#latest-title', title || '（未命名发布）');
    const heat = heatOf(r);
    const date = String(r.published_at || '').slice(5, 10);
    setText('#latest-meta', heat > 0
      ? `${r.source_name || ''} · 热度 ${heat}`
      : `${r.source_name || ''} · ${date}`);
  }
  showRelease(0);

  if (picks.length > 1) {
    let idx = 0;
    const box = $('#cover-latest');
    setInterval(() => {
      if (document.hidden || !box) return;
      box.classList.add('is-switching');
      setTimeout(() => {
        idx = (idx + 1) % picks.length;
        showRelease(idx);
        box.classList.remove('is-switching');
      }, 260);
    }, 5200);
  }

  /* ---------------- 进入网站 ---------------- */
  let leaving = false;
  function enterSite() {
    if (leaving) return;
    leaving = true;
    document.body.classList.add('cover-leaving');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => { window.location.href = 'index.html?v=20261218a'; }, reduce ? 0 : 520);
  }

  // 点击封面任意处进入（顶栏本身除外），保留“进入 FinGlobe”链接的语义与键盘可访问性
  document.addEventListener('click', e => {
    if (leaving || e.button !== 0) return;
    const hitEnter = e.target.closest && e.target.closest('#enter-btn');
    const hitCover = e.target.closest && e.target.closest('#cover');
    if (!hitEnter && !hitCover) return;
    e.preventDefault();
    enterSite();
  });

  // 键盘：Enter / 空格也能进入；焦点在链接上时交给链接原生的 click
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.repeat) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target && e.target.closest && e.target.closest('#enter-btn')) return;
    e.preventDefault();
    enterSite();
  });

  // 从网站返回时若命中 bfcache，复位离场状态
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    leaving = false;
    document.body.classList.remove('cover-leaving');
  });

  /* ---------------- 复用官网地图作为封面背景 ---------------- */
  function initMap() {
    if (!window.MapView || !window.FG) {
      document.body.classList.add('map-ready');
      return;
    }
    try {
      Promise.resolve(window.MapView.init({ onSelect() {} }))
        .then(() => {
          requestAnimationFrame(() => document.body.classList.add('map-ready'));
          // 官网默认镜头在亚太；封面淡入后拉远到全球，再点击进入网站
          setTimeout(() => {
            try { window.MapView.reset(); } catch (e) { /* 忽略 */ }
          }, 380);
        })
        .catch(err => {
          console.warn('[cover] 地图初始化失败，保留浅色底图背景', err);
          document.body.classList.add('map-ready');
        });
    } catch (err) {
      console.warn('[cover] 地图初始化失败，保留浅色底图背景', err);
      document.body.classList.add('map-ready');
    }
  }
  initMap();
})();
