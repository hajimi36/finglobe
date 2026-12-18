/* ============================================================
 * Finglobe 主逻辑：单一 state 驱动所有 UI
 * state = { selected, flyoutCountry, subpanel, modalAgency, marketDrawerOpen,
 *           marketType, marketRegion, leftCollapsed, rightCollapsed, bottomCollapsed }
 * 右栏只能收起/展开（rightCollapsed），没有“关闭”操作
 * 地图视角 / 左栏高亮 / 左侧机构浮层 / 右侧副栏 / 底栏 / 市场抽屉全部由它派生
 *
 * 数据来源：
 * - 官方来源目录（data/sources.js → window.SOURCES_DATA）：国家 / 机构 / 职能简介
 * - 官方近期发布（data/releases.js → window.RELEASES_DATA）：国家 / 机构副栏
 * - 公开社区讨论热度（data/social.js → window.SOCIAL_DATA）：仅用于官方发布排序与地图节点半径
 * - 官方指数行情（data/market.js → window.MARKET_DATA）：纳斯达克等官方公开行情
 * - 市场明细表格为示例数据（js/data.js → window.FG，标注“示例数据”）
 * ============================================================ */
(() => {
  const D = window.FG;
  const $ = s => document.querySelector(s);

  const SRC = window.SOURCES_DATA || { items: [], updated_at: '' };
  const REL = window.RELEASES_DATA || { items: [], configured_sources: [] };
  const SOCIAL = window.SOCIAL_DATA || { items: {}, countries: [], available: false };
  const MKT = window.MARKET_DATA || { quotes: [] };
  const SOURCES = Array.isArray(SRC.items) ? SRC.items : [];
  const RELEASES = Array.isArray(REL.items) ? REL.items : [];
  const QUOTES = MKT.quotes || [];
  const SOURCE_BY_ID = new Map(SOURCES.map(s => [s.id, s]));
  const CONFIGURED_FEEDS = new Set(Array.isArray(REL.configured_sources) ? REL.configured_sources : []);
  const SOCIAL_ITEMS = SOCIAL.items && typeof SOCIAL.items === 'object' ? SOCIAL.items : {};
  const QUERY = window.FGQuery;

  const state = {
    selected: 'global',
    selectedCity: null,
    flyoutCountry: null,
    subpanel: null,            // { kind:'country'|'agency'|'city', country:'c:156', city:null|'上海', agencyId:null|'cn-nbs' }
    modalAgency: null,          // 当前弹出的机构简介
    marketDrawerOpen: false,
    marketType: 'stock',
    marketRegion: 'global',
    // 收起状态独立存放：只改可见性，不改数据状态
    leftCollapsed: false,
    rightCollapsed: false,
    bottomCollapsed: false,
    favoritesOnly: false,
    compareMode: false,
    compareKeys: [],
    dataCardCollapsed: false,
  };
  let searchResults = [];
  let searchActive = -1;
  const FAVORITES_KEY = 'finglobe.favorites.v1';
  const favorites = { places: new Set(), sources: new Set() };
  let favoritesRev = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) || 'null');
    if (saved && Array.isArray(saved.places)) saved.places.forEach(id => favorites.places.add(String(id)));
    if (saved && Array.isArray(saved.sources)) saved.sources.forEach(id => favorites.sources.add(String(id)));
  } catch (_) {}

  const FINANCE_ORDER = Array.isArray(SRC.finance_order) ? SRC.finance_order : [];
  const FINANCE_RANK = new Map(FINANCE_ORDER.map((name, i) => [name, i]));
  const SOURCE_TYPE_ORDER = ['statistics', 'central-bank', 'policy', 'regulator', 'international'];
  const TYPE_LABEL = {
    global: '全球官方来源', country: '国家官方来源',
    continent: '大洲官方来源', international: '国际组织',
  };
  const SOURCE_TYPE_LABEL = {
    international: '国际组织',
    statistics: '统计机构',
    'central-bank': '中央银行',
    policy: '政策/法规',
    regulator: '监管机构',
  };
  const RELEASE_KIND_LABEL = { data: '数据', policy: '政策', news: '新闻' };
  // 分享链接里用易读的 ISO alpha-2（如 US / GB），解析时再还原成 c:840 / c:826
  const ISO_ALPHA2 = {
    '032': 'AR', '036': 'AU', '076': 'BR', '124': 'CA', '156': 'CN',
    '250': 'FR', '276': 'DE', '344': 'HK', '356': 'IN', '360': 'ID',
    '372': 'IE', '380': 'IT', '392': 'JP', '404': 'KE', '410': 'KR',
    '442': 'LU', '458': 'MY', '484': 'MX', '528': 'NL', '554': 'NZ',
    '566': 'NG', '608': 'PH', '616': 'PL', '643': 'RU', '682': 'SA',
    '702': 'SG', '704': 'VN', '710': 'ZA', '724': 'ES', '752': 'SE',
    '756': 'CH', '764': 'TH', '784': 'AE', '792': 'TR', '818': 'EG',
    '826': 'GB', '840': 'US',
  };
  const ALPHA2_ISO = Object.fromEntries(Object.entries(ISO_ALPHA2).map(([iso, a2]) => [a2, iso]));
  const SEARCH_ALIASES = [
    ['美联储', ['联邦储备', 'federal reserve']],
    ['联准会', ['联邦储备', 'federal reserve']],
    ['欧洲央行', ['欧洲中央', 'european central bank', 'ecb']],
    ['欧央行', ['欧洲中央', 'european central bank', 'ecb']],
    ['日本央行', ['日本银行', 'bank of japan', 'boj']],
    ['英国央行', ['英格兰银行', 'bank of england', 'boe']],
    ['中国人民银行', ['人民银行', "people's bank of china", 'pboc']],
    ['上交所', ['上海证券交易所', 'shanghai stock exchange']],
    ['深交所', ['深圳证券交易所', 'shenzhen stock exchange']],
    ['北交所', ['北京证券交易所', 'beijing stock exchange']],
    ['纽交所', ['纽约证券交易所', 'new york stock exchange']],
    ['伦交所', ['伦敦证券交易所', 'london stock exchange']],
    ['东交所', ['东京证券交易所', 'tokyo stock exchange']],
    ['澳交所', ['澳大利亚证券交易所', 'australian securities exchange']],
    ['德交所', ['法兰克福证券交易所', 'frankfurt stock exchange', 'börse frankfurt']],
  ];
  function agencyLabel(s) {
    if (!s) return '';
    const abbr = String(s.abbr || '').trim();
    return abbr ? `${s.name}（${abbr}）` : s.name;
  }
  function releaseSourceLabel(rel) {
    const s = rel && SOURCE_BY_ID.get(rel.source_id);
    return s ? agencyLabel(s) : ((rel && rel.source_name) || '');
  }

  function normalizePlace(id) {
    if (id === 'CN') return 'c:156';
    if (id === 'US') return 'c:840';
    return id;
  }

  function countryParam(id) {
    id = normalizePlace(id);
    if (!id || id === 'global') return '';
    if (id === 'intl') return 'INTL';
    if (id === 'c:eu') return 'EU';
    const m = /^c:(\d{3})$/.exec(id);
    if (m) return ISO_ALPHA2[m[1]] || m[1];
    return id;
  }

  function paramToCountry(raw) {
    if (!raw) return 'global';
    const text = String(raw).trim();
    const up = text.toUpperCase();
    if (up === 'GLOBAL') return 'global';
    if (up === 'INTL') return 'intl';
    if (up === 'EU') return 'c:eu';
    if (ALPHA2_ISO[up]) return 'c:' + ALPHA2_ISO[up];
    if (/^\d{1,3}$/.test(up)) return 'c:' + up.padStart(3, '0');
    if (text.startsWith('c:')) return text;
    if (COUNTRY_MAP.has(text)) return text;
    return null;
  }

  // 把地址栏的 #country=US&window=7D&kind=policy 还原为页面状态
  function applyHashView() {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    const patch = {};
    if (QUERY) {
      if (params.has('window')) {
        const w = String(params.get('window') || '').toUpperCase();
        if (QUERY.WINDOWS.some(o => o.value === w)) patch.window = w;
      }
      if (params.has('kind')) {
        const k = String(params.get('kind') || '').toLowerCase();
        if (QUERY.KINDS.some(o => o.value === k)) patch.kind = k;
      }
      const rawType = params.get('type') || params.get('sourceType');
      if (rawType) {
        const t = String(rawType).trim();
        if (QUERY.SOURCE_TYPES.some(o => o.value === t)) patch.sourceType = t;
      }
      if (params.has('metric')) {
        const m = String(params.get('metric') || '').toLowerCase();
        if (QUERY.METRICS.some(o => o.value === m)) patch.metric = m;
      }
    }

    let hasCountry = params.has('country');
    let country = 'global';
    if (hasCountry) {
      country = paramToCountry(params.get('country'));
      if (!country || (country !== 'global' && !COUNTRY_MAP.has(country))) {
        country = 'global';
        hasCountry = false;
      }
    }
    state.selected = country;
    state.selectedCity = null;
    state.modalAgency = null;
    if (isCountryPlace(country)) {
      state.leftCollapsed = false;
      state.rightCollapsed = false;
      state.flyoutCountry = country;
      state.subpanel = { kind: 'country', country, agencyId: null };
    } else {
      state.flyoutCountry = null;
      state.subpanel = null;
    }

    if (QUERY && Object.keys(patch).length) QUERY.set(patch);
    return { hasCountry, country };
  }

  function syncViewHash() {
    if (!QUERY) return;
    const q = QUERY.get();
    const params = new URLSearchParams();
    const country = countryParam(state.selected);
    if (country) params.set('country', country);
    if (q.window !== 'all') params.set('window', q.window);
    if (q.kind !== 'all') params.set('kind', q.kind);
    if (q.sourceType !== 'all') params.set('type', q.sourceType);
    if (q.metric !== 'releases') params.set('metric', q.metric);
    const text = params.toString();
    const next = text ? '#' + text : '';
    if (location.hash !== next) {
      try { history.replaceState(null, '', location.pathname + location.search + next); } catch (_) {}
    }
  }

  function resetToGlobalView() {
    state.selected = 'global';
    state.selectedCity = null;
    state.flyoutCountry = null;
    state.subpanel = null;
    state.modalAgency = null;
    if (window.MapView) window.MapView.flyTo('global');
    update();
  }

  /* ---------- 本地关注（星标）与对比模式 ---------- */
  function saveFavorites() {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify({
        places: [...favorites.places],
        sources: [...favorites.sources],
      }));
    } catch (_) {}
  }
  function countryHasFavoriteSource(key) {
    for (const id of favorites.sources) {
      const s = SOURCE_BY_ID.get(id);
      if (s && countryKeyOf(s) === key) return true;
    }
    return false;
  }
  function isCountryFavoriteEffective(key) {
    key = normalizePlace(key);
    return favorites.places.has(key) || countryHasFavoriteSource(key);
  }
  function applyFavoritesToQuery() {
    if (!QUERY) return;
    QUERY.setFavorites({
      places: [...favorites.places],
      sources: [...favorites.sources],
      only: state.favoritesOnly,
    });
  }
  function favoritePlaceSummary() {
    const places = [...favorites.places].filter(k => k !== 'intl').length;
    return `${places} 个国家/地区${favorites.places.has('intl') ? '、国际组织' : ''}`;
  }
  function refreshFavoritesUI() {
    document.querySelectorAll('[data-fav-place]').forEach(btn => {
      const id = normalizePlace(btn.dataset.favPlace);
      const on = favorites.places.has(id);
      const name = COUNTRY_MAP.get(id) ? COUNTRY_MAP.get(id).name : id;
      btn.textContent = on ? '★' : '☆';
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', `${on ? '取消关注' : '关注'}${name}`);
      btn.title = on ? `取消关注${name}` : `关注${name}`;
    });
    document.querySelectorAll('[data-fav-source]').forEach(btn => {
      const id = btn.dataset.favSource;
      const on = favorites.sources.has(id);
      const name = SOURCE_BY_ID.get(id) ? SOURCE_BY_ID.get(id).name : id;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      if (btn.classList.contains('agency-fav')) btn.textContent = on ? '★ 已关注' : '☆ 关注';
      else btn.textContent = on ? '★' : '☆';
      btn.setAttribute('aria-label', `${on ? '取消关注' : '关注'}${name}`);
      btn.title = on ? `取消关注${name}` : `关注${name}`;
    });
    document.querySelectorAll('#entity-list .entity-row').forEach(li => {
      const key = normalizePlace(li.dataset.place);
      const fav = key !== 'global' && isCountryFavoriteEffective(key);
      li.classList.toggle('favorite', fav);
      li.classList.toggle('fav-hidden', state.favoritesOnly && key !== 'global' && !fav);
    });
    const favOnly = $('#fav-only-toggle');
    if (favOnly) {
      favOnly.setAttribute('aria-pressed', String(state.favoritesOnly));
      favOnly.classList.toggle('active', state.favoritesOnly);
      favOnly.title = `只看已关注（${favoritePlaceSummary()}，${favorites.sources.size} 家机构）`;
    }
  }
  function commitFavoritesChange() {
    favoritesRev += 1;
    saveFavorites();
    if (state.favoritesOnly) {
      state.compareKeys = state.compareKeys.filter(k => isCountryFavoriteEffective(k));
      if (isCountryPlace(state.selected) && !isCountryFavoriteEffective(state.selected)) {
        state.selected = 'global';
        state.selectedCity = null;
        state.flyoutCountry = null;
        state.subpanel = null;
        state.modalAgency = null;
      }
    }
    applyFavoritesToQuery();
    refreshFavoritesUI();
    renderCompare();
  }
  function toggleFavoritePlace(id) {
    id = normalizePlace(id);
    if (!id || id === 'global') return;
    if (favorites.places.has(id)) favorites.places.delete(id);
    else favorites.places.add(id);
    commitFavoritesChange();
  }
  function toggleFavoriteSource(id) {
    if (!id) return;
    if (favorites.sources.has(id)) favorites.sources.delete(id);
    else favorites.sources.add(id);
    commitFavoritesChange();
  }
  function setFavoritesOnly(on) {
    state.favoritesOnly = !!on;
    if (state.favoritesOnly) {
      state.compareKeys = state.compareKeys.filter(k => isCountryFavoriteEffective(k));
    }
    if (state.favoritesOnly && isCountryPlace(state.selected) && !isCountryFavoriteEffective(state.selected)) {
      state.selected = 'global';
      state.selectedCity = null;
      state.flyoutCountry = null;
      state.subpanel = null;
      state.modalAgency = null;
    }
    favoritesRev += 1;
    applyFavoritesToQuery();
    refreshFavoritesUI();
    renderCompare();
  }
  function toggleCompareMode() {
    state.compareMode = !state.compareMode;
    if (!state.compareMode) state.compareKeys = [];
    renderCompare();
  }
  function toggleCompareKey(key) {
    key = normalizePlace(key);
    if (!state.compareMode || !key || key === 'global' || key === 'intl') return;
    const at = state.compareKeys.indexOf(key);
    if (at >= 0) state.compareKeys.splice(at, 1);
    else if (state.compareKeys.length >= 3) return;
    else state.compareKeys.push(key);
    renderCompare();
  }
  function renderCompare() {
    const panel = $('#compare-panel');
    if (!panel) return;
    const toggle = $('#compare-toggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(state.compareMode));
      toggle.classList.toggle('active', state.compareMode);
      toggle.textContent = state.compareMode ? `对比中 ${state.compareKeys.length}` : '对比';
    }
    document.querySelectorAll('#entity-list .entity-row').forEach(li => {
      const place = li.dataset.place;
      li.classList.toggle('compare-selected', state.compareMode && state.compareKeys.includes(place));
      li.classList.toggle('compare-disabled', state.compareMode && (place === 'global' || place === 'intl'));
    });
    const hint = $('#left-hint');
    if (hint) {
      if (state.compareMode) hint.textContent = `对比模式：已选 ${state.compareKeys.length}/3 · 点击国家或地区选择`;
      else if (state.favoritesOnly) hint.textContent = `只看关注 · 已收藏 ${favoritePlaceSummary()}、${favorites.sources.size} 家机构`;
      else hint.textContent = '按金融中心重要性排序 · 点击国家查看机构';
    }
    panel.hidden = !state.compareMode;
    // 对比面板与右侧来源栏占据同一位置：对比开启时让来源栏完全隐藏（含把手），退出后恢复原状态
    document.body.classList.toggle('compare-mode', state.compareMode);
    document.body.classList.toggle('right-visible', !state.rightCollapsed && !state.compareMode);
    syncMotion();
    if (window.GlassFX) window.GlassFX.markDirty(); // 对比面板显隐后立即重绘折射/反射层
    if (!state.compareMode) {
      $('#compare-body').innerHTML = '';
      return;
    }
    const q = QUERY.get();
    $('#compare-note').textContent = `当前筛选：${QUERY.labelOf(QUERY.WINDOWS, q.window)} · ${QUERY.labelOf(QUERY.KINDS, q.kind)} · ${QUERY.labelOf(QUERY.SOURCE_TYPES, q.sourceType)}。数字与结构按同一筛选范围计算。`;
    const body = $('#compare-body');
    if (state.compareKeys.length < 2) {
      body.innerHTML = '<div class="cmp-empty glass-sub">请从左侧选择 2–3 个国家或地区（国际组织不参与国家对比）。<br>选好后，这里会并排显示发布数、来源数、类型结构和最新发布。</div>';
      return;
    }
    const metrics = QUERY.countryMetrics();
    const pool = QUERY.releases();
    const kindOrder = ['policy', 'data', 'news'];
    const cards = state.compareKeys.map(key => {
      const g = COUNTRY_MAP.get(key);
      if (!g) return '';
      const m = metrics.get(key) || { releases: 0, sources: 0, coverage: 0, latestText: '', latestRel: null };
      const rels = pool.filter(r => QUERY.releaseCountryKey(r) === key);
      const counts = { policy: 0, data: 0, news: 0 };
      for (const r of rels) {
        const k = r.kind || 'news';
        if (counts[k] === undefined) counts[k] = 0;
        counts[k] += 1;
      }
      const total = rels.length;
      const pct = n => total ? `${(n / total * 100).toFixed(1)}%` : '0%';
      const segments = total
        ? kindOrder.filter(k => counts[k]).map(k => `<i class="cmp-seg cmp-${k}" style="width:${(counts[k] / total * 100).toFixed(2)}%"></i>`).join('')
        : '';
      const legend = kindOrder.map(k => `<span class="cmp-kind"><i class="cmp-dot cmp-${k}"></i>${esc(RELEASE_KIND_LABEL[k] || k)} <b>${counts[k]}</b><em>${pct(counts[k])}</em></span>`).join('');
      const latest = m.latestRel;
      const latestHtml = latest
        ? `<div class="cmp-latest"><div class="cmp-latest-top"><span>最新发布</span><time>${esc(m.latestText || fmtDate(latest.published_at))}</time></div><b>${esc(releaseSourceLabel(latest))}</b><p>${esc(latest.title_zh || latest.title || '')}</p></div>`
        : '<div class="cmp-latest is-empty">当前筛选下暂无发布</div>';
      return `<article class="cmp-card glass-sub">
        <header class="cmp-card-head">
          <div><span class="cmp-name">${esc(g.name)}</span><span class="cmp-card-sub">当前筛选窗口</span></div>
          <button type="button" class="cmp-remove" data-compare-remove="${esc(key)}" aria-label="移除${esc(g.name)}" title="移除">×</button>
        </header>
        <div class="cmp-kpis">
          <div><span>发布数</span><b>${total}</b></div>
          <div><span>来源数</span><b>${m.sources || 0}</b><small>覆盖 ${m.coverage || 0} 家</small></div>
        </div>
        <div class="cmp-bar${total ? '' : ' is-empty'}" aria-label="${esc(g.name)}发布类型结构">${segments}</div>
        <div class="cmp-kinds">${legend}</div>
        ${latestHtml}
      </article>`;
    }).join('');
    body.innerHTML = `<div class="cmp-list">${cards}</div>`;
  }

  function countryKeyOf(s) {
    if (s.country === '国际组织') return 'intl';
    if (s.country === '欧盟') return 'c:eu';
    if (s.iso) return 'c:' + String(s.iso).padStart(3, '0');
    return 'c:name:' + s.country;
  }

  function buildCountryMap() {
    const map = new Map();
    for (const s of SOURCES) {
      const key = countryKeyOf(s);
      if (!map.has(key)) {
        map.set(key, { key, name: s.country, region: s.region, iso: s.iso || '', sources: [] });
      }
      map.get(key).sources.push(s);
    }
    for (const g of map.values()) {
      g.sources.sort((a, b) =>
        (SOURCE_TYPE_ORDER.indexOf(a.type) - SOURCE_TYPE_ORDER.indexOf(b.type)) ||
        String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'));
    }
    return map;
  }

  const COUNTRY_MAP = buildCountryMap();

  function sourcesFor(id) {
    id = normalizePlace(id);
    let list;
    if (id === 'global') list = SOURCES;
    else if (COUNTRY_MAP.has(id)) list = COUNTRY_MAP.get(id).sources;
    else list = SOURCES.filter(s => s.region === id);
    return QUERY ? list.filter(QUERY.sourcePass) : list;
  }
  function coverageSourcesFor(id) {
    id = normalizePlace(id);
    let list;
    if (id === 'global') list = SOURCES;
    else if (COUNTRY_MAP.has(id)) list = COUNTRY_MAP.get(id).sources;
    else list = SOURCES.filter(s => s.region === id);
    return QUERY ? list.filter(s => QUERY.coverageSources().includes(s)) : list;
  }
  function displaySourcesFor(id) {
    return QUERY && QUERY.get().metric === 'sources' ? coverageSourcesFor(id) : sourcesFor(id);
  }

  function placeInfo(id) {
    id = normalizePlace(id);
    if (COUNTRY_MAP.has(id)) {
      const g = COUNTRY_MAP.get(id);
      return {
        id: g.key,
        name: g.name,
        type: g.key === 'intl' ? 'international' : 'country',
        continent: g.region === 'global' ? null : g.region,
        iso: g.iso,
      };
    }
    const e = D.ENTITIES[id];
    return e ? { ...e } : { id: 'global', name: '全球', type: 'global', continent: null };
  }

  function isCountryPlace(id) {
    id = normalizePlace(id);
    return id === 'intl' || id.startsWith('c:');
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch (_) {
      return String(url || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    }
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    const t = new Date(d.getTime() + (d.getTimezoneOffset() + 480) * 60000);
    const p = n => String(n).padStart(2, '0');
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  }

  function fmtUpdate(s) {
    if (!s) return '';
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return String(s).replace('T', ' ').slice(5, 16);
    const t = new Date(d.getTime() + (d.getTimezoneOffset() + 480) * 60000);
    const p = n => String(n).padStart(2, '0');
    return `${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
  }

  function releaseCountryKey(rel) {
    const s = SOURCE_BY_ID.get(rel.source_id);
    return s ? countryKeyOf(s) : (rel.iso ? 'c:' + rel.iso : '');
  }
  function heatOf(rel) {
    return Number((SOCIAL_ITEMS[rel.id] || {}).heat || 0);
  }
  function heatTier(rel) {
    const rank = Number((SOCIAL_ITEMS[rel.id] || {}).rank || 0);
    if (rank && rank <= 3) return 'h4';
    if (rank && rank <= 10) return 'h3';
    if (rank && rank <= 25) return 'h2';
    return 'h1';
  }
  function sortReleasesByHeat(items) {
    return items.slice().sort((a, b) => {
      const heatDiff = heatOf(b) - heatOf(a);
      if (heatDiff) return heatDiff;
      return String(b.published_at || '').localeCompare(String(a.published_at || ''));
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function safeHref(url) {
    try {
      const u = new URL(String(url || ''), window.location.href);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '#';
    } catch (_) {
      return '#';
    }
  }
  // 真实指数 → 当前 5 个地区（用于点击卡片定位）
  const QUOTE_REGION = {
    '000001': 'CN', '399001': 'CN', '399006': 'CN', '000300': 'CN', '000688': 'CN',
    'NDX': 'US', 'COMP': 'US', 'GDAXI': 'DE', 'N225': 'JP',
  };
  const QUOTE_REGION_MEMBERS = {
    US: ['US'], CN: ['CN'], HK: ['HK'], JP: ['JP'], UK: ['UK'],
    DE: ['DE'], FR: ['FR'], SG: ['SG'], AU: ['AU'], CH: ['CH'],
    europe: ['UK', 'DE', 'FR', 'CH'],
    asia: ['CN', 'HK', 'JP', 'SG', 'AU'],
  };
  function quoteInMarketRegion(q, region) {
    if (region === 'global') return true;
    const primary = QUOTE_REGION[q.code] || '';
    const members = QUOTE_REGION_MEMBERS[region];
    return members ? members.includes(primary) : primary === region;
  }

  /* 地区 tab 过长时的横向滚动提示：只在确实有溢出时给边缘加渐隐。 */
  function syncRegionTabOverflow() {
    const rt = $('#region-tabs');
    if (!rt) return;
    const max = rt.scrollWidth - rt.clientWidth;
    const can = max > 1;
    rt.classList.toggle('has-overflow-left', can && rt.scrollLeft > 1);
    rt.classList.toggle('has-overflow-right', can && rt.scrollLeft < max - 1);
  }

  /* 通过指数卡片定位到屏幕外地区时，把 active tab 带入可见区域。 */
  function revealActiveRegionTab() {
    const rt = $('#region-tabs');
    if (!rt) return;
    const active = rt.querySelector('.region-tab.active');
    if (!active) return;
    const rr = rt.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    if (ar.width <= 0) return;
    const pad = 16;
    let delta = 0;
    if (ar.left < rr.left + pad) delta = ar.left - rr.left - pad;
    else if (ar.right > rr.right - pad) delta = ar.right - rr.right + pad;
    if (delta) rt.scrollLeft += delta;
    syncRegionTabOverflow();
  }

  /* ---------- 手机端拦截：手机/平板不适配完整地图交互 ---------- */

  function setupMobileGate() {
    const coarse = window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 768;
    const mobileUA = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    if (!coarse && !mobileUA) return false;
    const gate = document.createElement('div');
    gate.id = 'mobile-gate';
    gate.innerHTML = `
      <div class="gate-card glass glass-strong glass-plain">
        <div class="gate-logo"><span class="brand-dot"></span><strong>Finglobe</strong></div>
        <p>Finglobe 的完整交互面向桌面端设计。<br>手机端不适合查看完整地图，<br>请在电脑浏览器打开。</p>
        <button id="gate-ok" class="gate-btn">我知道了</button>
      </div>`;
    document.body.appendChild(gate);
    $('#gate-ok').addEventListener('click', () => gate.classList.add('static'));
    return true;
  }

  /* ---------- 状态变更入口 ---------- */

  function selectEntity(id, cityName) {
    id = normalizePlace(id);
    const selectedCity = cityName && window.CITY_FINANCE && window.CITY_FINANCE[cityName] ? cityName : null;
    state.selected = id;
    state.selectedCity = selectedCity;
    state.rightCollapsed = false; // 右栏收起时，点击国家/热点/左栏自动展开
    state.modalAgency = null;
    if (isCountryPlace(id)) {
      state.leftCollapsed = false; // 从地图点国家时，左栏展开
      if (selectedCity) {
        // 金融中心城市：右侧展示本地机构政策数据，不混入国家级机构列表
        state.flyoutCountry = null;
        state.subpanel = { kind: 'city', city: selectedCity, country: id, agencyId: null };
      } else {
        state.flyoutCountry = id;
        state.subpanel = { kind: 'country', country: id, agencyId: null };
      }
    } else {
      state.flyoutCountry = null;
      state.subpanel = null;
    }
    window.MapView.flyTo(id);
    const sc = $('#rp-scroll');
    if (sc) sc.scrollTop = 0;
    const subSc = $('#rp-sub-scroll');
    if (subSc) subSc.scrollTop = 0;
    update();
  }

  function openAgency(id, from) {
    const s = SOURCE_BY_ID.get(id);
    if (!s) return;
    const country = countryKeyOf(s);
    const changed = normalizePlace(state.selected) !== country;
    state.selected = country;
    state.selectedCity = null;
    if (from === 'flyout' || state.flyoutCountry) state.flyoutCountry = country;
    state.subpanel = { kind: 'agency', country, agencyId: id };
    // 机构简介在右侧副栏展示，不再打开居中弹窗
    state.modalAgency = null;
    state.rightCollapsed = false;
    if (changed) window.MapView.flyTo(country);
    const subSc = $('#rp-sub-scroll');
    if (subSc) subSc.scrollTop = 0;
    update();
  }

  function closeAgencyModal() {
    if (!state.modalAgency) return;
    state.modalAgency = null;
    update();
  }

  function closeFlyout() {
    if (!state.flyoutCountry) return;
    state.flyoutCountry = null;
    update();
  }

  function closeSubpanel() {
    if (!state.subpanel) return;
    state.subpanel = null;
    state.selectedCity = null;
    update();
  }

  function toggleMarket(type) {
    if (state.marketDrawerOpen && state.marketType === type) {
      state.marketDrawerOpen = false; // 同一按钮再次点击：收起（保持现状）
      update();
      return;
    }
    if (state.marketDrawerOpen && state.marketType !== type) {
      // 已展开时点击另一个底部按钮：同一宿主内直接过渡（内容交叉淡入淡出 + 尺寸弹簧）
      const from = state.marketType;
      state.marketType = type;
      paneSwitchInProgress = true; // update() 内不立即切 active 面板，由 switchPane 接管动画
      update();                    // 数据 / 底部按钮激活态 / 内容立即更新，不等待动画
      switchPane(from, type);
      paneSwitchInProgress = false;
      return;
    }
    state.marketType = type;
    state.marketDrawerOpen = true;
    update();
  }

  function selectMarketRegion(region) {
    const M = window.Motion;
    const drawer = $('#drawer');
    const animateResize = !!(M && drawer && drawer.classList.contains('open') && !M.reduced());
    let fromW = 0, fromH = 0, vW = 0, vH = 0;
    if (animateResize) {
      ensureSizeSprings();
      const rect = drawer.getBoundingClientRect();
      fromW = sizeW.active ? sizeW.value : rect.width;
      fromH = sizeH.active ? sizeH.value : rect.height;
      vW = sizeW.active ? sizeW.velocity : 0;
      vH = sizeH.active ? sizeH.velocity : 0;
    }
    state.marketRegion = region;
    state.selected = normalizePlace(D.REGION_TO_ENTITY[region]); // 地图镜头 / 左栏 / 右栏同步
    state.selectedCity = null;
    state.flyoutCountry = null;
    state.subpanel = null;
    state.modalAgency = null;
    state.rightCollapsed = false;
    window.MapView.flyTo(state.selected); // 抽屉保持展开
    update();
    requestAnimationFrame(revealActiveRegionTab);
    if (!animateResize) return;
    // 地区切换前先记下当前视觉高度；内容更新后从该高度/速度弹簧过渡到新的自然高度。
    drawer.style.width = '';
    drawer.style.height = '';
    const targetW = drawer.offsetWidth;
    const targetH = drawer.offsetHeight;
    const sizeChanged = Math.abs(targetW - fromW) > 0.5 || Math.abs(targetH - fromH) > 0.5;
    if (!sizeChanged && !sizeW.active && !sizeH.active) return;
    drawer.classList.add('is-moving');
    sizeW.value = fromW;
    sizeH.value = fromH;
    applyDrawerSize();
    sizeW.setTarget(targetW, vW);
    sizeH.setTarget(targetH, vH);
  }

  /* ---------- 一次性构建 ---------- */

  function buildTop() {
    renderTopStats();
    $('#upd-win').textContent = String(REL.updated_at || SRC.updated_at || '—').slice(0, 10);
    tickClock();
    setInterval(tickClock, 1000);
  }

  function renderTopStats() {
    const activeSources = QUERY
      ? (QUERY.get().metric === 'sources' ? QUERY.coverageSources() : QUERY.sources())
      : SOURCES;
    const countryCount = new Set(
      activeSources.filter(s => s.country && s.country !== '国际组织').map(s => s.country)
    ).size;
    const intlCount = activeSources.filter(s => s.type === 'international').length;
    $('#top-stats').innerHTML = `
      <span class="chip glass-sub">官方来源 <b>${activeSources.length}</b></span>
      <span class="chip glass-sub">国家/地区 <b>${countryCount}</b></span>
      <span class="chip glass-sub">国际组织 <b>${intlCount}</b></span>`;
  }

  function tickClock() {
    const d = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000); // 北京时间
    const p = n => String(n).padStart(2, '0');
    $('#clock').textContent = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  function fmtNewsTime(s) { return s ? String(s).replace('T', ' ').slice(5, 16) : ''; }

  function buildLeft() {
    const collator = new Intl.Collator('zh-Hans-CN');
    const globalCount = displaySourcesFor('global').length;
    let html = `<li data-liquid-item class="entity-row global-row glass-sub gh${state.selected === 'global' ? ' active' : ''}"
      data-place="global" tabindex="0" role="button" aria-label="查看全球官方来源，共 ${globalCount} 个">
      <span class="fav-spacer" aria-hidden="true"></span>
      <span class="er-name">全球</span>
      <span class="er-right"><b>${globalCount}</b><i class="er-cnt">机构</i></span>
    </li>`;
    const intl = COUNTRY_MAP.get('intl');
    if (intl) {
      const intlCount = displaySourcesFor('intl').length;
      html += `<li data-liquid-item class="entity-row country-row intl-row glass-sub gh" data-place="intl"
        tabindex="0" role="button" aria-label="查看国际组织政府机构，共 ${intlCount} 家">
        <button type="button" class="fav-btn gh" data-fav-place="intl" aria-pressed="false" aria-label="关注国际组织">☆</button>
        <span class="er-name">国际组织</span>
        <span class="er-right"><b>${intlCount}</b><i class="er-cnt">机构</i></span>
      </li>`;
      html += '<li class="left-separator" role="presentation"></li>';
    }
    const rows = Array.from(COUNTRY_MAP.values()).filter(g => g.key !== 'intl');
    rows.sort((a, b) => {
      const ra = FINANCE_RANK.has(a.name) ? FINANCE_RANK.get(a.name) : 10000;
      const rb = FINANCE_RANK.has(b.name) ? FINANCE_RANK.get(b.name) : 10000;
      return (ra - rb) || collator.compare(a.name, b.name);
    });
    html += rows.map(g => {
      const n = displaySourcesFor(g.key).length;
      return `<li data-liquid-item class="entity-row country-row glass-sub gh" data-place="${g.key}"
      tabindex="0" role="button" aria-label="查看${g.name}的政府机构，共 ${n} 家">
      <button type="button" class="fav-btn gh" data-fav-place="${esc(g.key)}" aria-pressed="false" aria-label="关注${esc(g.name)}">☆</button>
      <span class="er-name">${g.name}</span>
      <span class="er-right"><b>${n}</b><i class="er-cnt">机构</i></span>
    </li>`;
    }).join('');
    $('#entity-list').innerHTML = html;
    $('#entity-list').addEventListener('click', e => {
      const star = e.target.closest('.fav-btn');
      if (star) { e.stopPropagation(); toggleFavoritePlace(star.dataset.favPlace); return; }
      const li = e.target.closest('.entity-row');
      if (!li) return;
      if (state.compareMode) {
        if (li.dataset.place !== 'global') toggleCompareKey(li.dataset.place);
        return;
      }
      selectEntity(li.dataset.place);
    });
    $('#entity-list').addEventListener('keydown', e => {
      if (e.target.closest('.fav-btn')) return;
      const li = e.target.closest('.entity-row');
      if (li && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (state.compareMode) {
          if (li.dataset.place !== 'global') toggleCompareKey(li.dataset.place);
        } else {
          selectEntity(li.dataset.place);
        }
      }
    });
  }

  function refreshLeftCounts() {
    document.querySelectorAll('#entity-list .entity-row').forEach(li => {
      const b = li.querySelector('.er-right b');
      if (b) b.textContent = String(displaySourcesFor(li.dataset.place).length);
    });
  }

  /* 极简地图图例：来源总数、当前节点指标 */
  function buildLegend() {
    const sum = QUERY ? QUERY.summary() : { sourceCount: SOURCES.length };
    const q = QUERY ? QUERY.get() : { metric: 'releases' };
    $('#lg-total').textContent = displaySourcesFor('global').length;
    const metric = $('#lg-metric');
    if (metric) metric.textContent = QUERY ? QUERY.labelOf(QUERY.METRICS, q.metric) : '官方发布数';
  }

  function buildCapitalCard() {
    const card = $('#capital-card');
    if (!card) return;
    card.title = '按发布时间窗口、发布类型与机构类型筛选官方发布数据';
    card.hidden = false;
    card.setAttribute('aria-label', '官方发布数据筛选');
    card.innerHTML = `
      <i class="glass-refract" aria-hidden="true"></i>
      <div class="cc-content">
      <div class="cc-context"><span class="cc-window" id="cc-window"></span></div>
      <div class="cc-batch" id="cc-batch" title="数据每天 07:00 更新">
        <div class="cc-batch-head"><span class="cc-batch-label">本轮更新</span><span class="cc-batch-time" id="cc-batch-time"></span><span class="cc-batch-cadence" title="每天早晨 07:00 定时更新">每日 07:00 更新</span></div>
        <div class="cc-batch-detail" id="cc-batch-detail"></div>
      </div>
      <div class="cc-metric-label">官方发布数</div>
      <div class="cc-main"><strong id="cc-value">—</strong><span id="cc-unit"></span><span id="cc-delta" class="cc-delta"></span></div>
      <div class="cc-metric-note" id="cc-metric-note"></div>
      <div class="cc-filter">
        <span class="cc-filter-label">时间窗口</span>
        <div class="cc-chips" role="group" aria-label="按发布时间窗口筛选" data-liquid-tabs>
          ${QUERY.WINDOWS.map(o => `<button type="button" class="cc-chip" data-query="window" data-value="${o.value}" aria-pressed="false">${o.label}</button>`).join('')}
        </div>
      </div>
      <div class="cc-filter">
        <span class="cc-filter-label">发布类型</span>
        <div class="cc-chips" role="group" aria-label="按发布类型筛选" data-liquid-tabs>
          ${QUERY.KINDS.map(o => `<button type="button" class="cc-chip" data-query="kind" data-value="${o.value}" aria-pressed="false">${o.label}</button>`).join('')}
        </div>
      </div>
      <div class="cc-filter">
        <span class="cc-filter-label">机构类型</span>
        <div class="cc-chips" role="group" aria-label="按机构类型筛选" data-liquid-tabs>
          ${QUERY.SOURCE_TYPES.map(o => `<button type="button" class="cc-chip" data-query="sourceType" data-value="${o.value}" aria-pressed="false">${o.label}</button>`).join('')}
        </div>
      </div>
      <div class="cc-actions">
        <button type="button" class="cc-world-btn" id="cc-world-view">全球视图 <span aria-hidden="true">↺</span></button>
        <span class="cc-action-note">缩放后可一键复位</span>
      </div>
      <div class="cc-social-note"><i class="cc-heat-swatch" aria-hidden="true"></i>外圈细环 = 社区热度，独立于节点大小</div>
      <div class="cc-export-actions">
        <button type="button" id="export-map-png" class="cc-export-btn gh">导出地图 PNG</button>
      </div>
      <div class="cc-note" id="cc-note"></div>
      </div>`;
    card.addEventListener('click', e => {
      const b = e.target.closest('button[data-query]');
      if (!b || !QUERY) return;
      QUERY.set({ [b.dataset.query]: b.dataset.value });
    });
    const worldBtn = $('#cc-world-view');
    if (worldBtn) worldBtn.addEventListener('click', resetToGlobalView);
    const exportBtn = $('#export-map-png');
    if (exportBtn) exportBtn.addEventListener('click', exportMapPNG);
    renderQueryCard();
    if (QUERY) {
      QUERY.subscribe(() => {
        renderQueryCard();
        renderTopStats();
        refreshLeftCounts();
        buildLegend();
        update();
      });
    }
  }

  function signedNumber(value, digits = 0) {
    if (!Number.isFinite(value)) return '—';
    const abs = Math.abs(value).toFixed(digits);
    if (Math.abs(value) < 1e-9) return Number(abs).toString();
    return `${value > 0 ? '+' : '−'}${abs}`;
  }
  function deltaTextFor(trend, metric) {
    if (!trend) return '';
    if (!trend.available) return '较上期 · 覆盖不足';
    if (metric === 'releases') return `较上期 ${signedNumber(trend.releaseDelta)} 条`;
    if (metric === 'sources') return `较上期活跃 ${signedNumber(trend.sourceDelta)} 家`;
    if (metric === 'updated') {
      return trend.latestDeltaDays == null ? '较上期 —' : `较上期 ${signedNumber(trend.latestDeltaDays, 1)} 天`;
    }
    return '';
  }
  function deltaClassFor(trend, metric) {
    if (!trend || !trend.available) return ' is-muted';
    const value = metric === 'releases' ? trend.releaseDelta
      : metric === 'sources' ? trend.sourceDelta
        : trend.latestDeltaDays;
    return value > 0 ? ' is-up' : value < 0 ? ' is-down' : '';
  }
  function batchCountriesText(countries) {
    const names = [...new Set((countries || []).map(c => String(c).trim()).filter(Boolean))];
    if (!names.length) return '无新增国家';
    if (names.length <= 4) return names.join(' / ');
    return `${names.slice(0, 4).join(' / ')} 等 ${names.length} 国`;
  }
  function fmtBeijingDateTime(ts) {
    if (!Number.isFinite(ts)) return '—';
    const d = new Date(ts + 8 * 3600e3);
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  }
  function citationWindowText(q) {
    if (q.window === 'all') return '全部时间';
    const hours = { '24H': 24, '7D': 168, '30D': 720 }[q.window];
    const anchor = QUERY.summary().anchor;
    const start = anchor - hours * 3600e3;
    return `${QUERY.labelOf(QUERY.WINDOWS, q.window)}（${fmtBeijingDateTime(start)} 至 ${fmtBeijingDateTime(anchor)}，北京时间）`;
  }
  function flashButton(btn, text) {
    if (!btn) return;
    const old = btn.dataset.originalText || btn.textContent;
    btn.dataset.originalText = old;
    btn.textContent = text;
    clearTimeout(Number(btn.dataset.flashTimer || 0));
    btn.dataset.flashTimer = String(setTimeout(() => {
      btn.textContent = old;
      delete btn.dataset.flashTimer;
    }, 1600));
  }
  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('SVG export image failed'));
      img.src = url;
    });
  }
  function exportMapSvgMarkup(width, height) {
    const source = document.getElementById('map');
    if (!source) throw new Error('map not found');
    const clone = source.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    const rootStyle = getComputedStyle(document.documentElement);
    for (let i = 0; i < rootStyle.length; i++) {
      const prop = rootStyle[i];
      if (prop.startsWith('--')) clone.style.setProperty(prop, rootStyle.getPropertyValue(prop));
    }
    const bg = getComputedStyle(source).backgroundColor;
    if (bg) clone.style.background = bg;
    let css = '';
    for (const sheet of document.styleSheets) {
      try {
        css += [...sheet.cssRules].map(rule => rule.cssText).join('\n') + '\n';
      } catch (_) {}
    }
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = css + '\n* { animation: none !important; transition: none !important; }\n';
    clone.insertBefore(style, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  }
  async function exportMapPNG() {
    const btn = $('#export-map-png');
    if (btn) {
      btn.dataset.originalText = btn.dataset.originalText || btn.textContent;
      btn.disabled = true;
      btn.textContent = '生成中…';
    }
    let svgUrl = '';
    try {
      const q = QUERY.get();
      const sum = QUERY.summary();
      const batch = QUERY.batch();
      const W = window.innerWidth;
      const H = window.innerHeight;
      const headerH = 54;
      const footerH = 78;
      const scale = 2;
      const xml = exportMapSvgMarkup(W, H);
      const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      svgUrl = URL.createObjectURL(svgBlob);
      const img = await loadImage(svgUrl);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round((headerH + H + footerH) * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas unavailable');
      ctx.scale(scale, scale);
      const base = '#F4F6F8';
      const ink = '#17253B';
      const muted = '#627185';
      const font = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", Arial, sans-serif';
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, W, headerH + H + footerH);
      ctx.fillStyle = ink;
      ctx.font = `600 21px ${font}`;
      ctx.fillText(`FinGlobe · ${QUERY.labelOf(QUERY.METRICS, q.metric)}地图`, 26, 27);
      ctx.fillStyle = muted;
      ctx.font = `11px ${font}`;
      const filterLine = `${citationWindowText(q)} · 发布类型 ${QUERY.labelOf(QUERY.KINDS, q.kind)} · 机构类型 ${QUERY.labelOf(QUERY.SOURCE_TYPES, q.sourceType)}`;
      ctx.fillText(filterLine, 26, 45);
      ctx.drawImage(img, 0, headerH, W, H);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, headerH + H, W, footerH);
      ctx.strokeStyle = '#D9E1EB';
      ctx.beginPath();
      ctx.moveTo(0, headerH + H + .5);
      ctx.lineTo(W, headerH + H + .5);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.font = `600 12px ${font}`;
      ctx.fillText(`统计时间 ${fmtBeijingDateTime(sum.anchor)}（北京时间） · 官方发布 ${sum.releaseCount} 条 · 官方来源覆盖 ${sum.coverageSourceCount} 家`, 26, headerH + H + 24);
      ctx.fillStyle = muted;
      ctx.font = `11px ${font}`;
      ctx.fillText(`当前筛选活跃来源 ${sum.sourceCount} 家 · 来源目录 ${SOURCES.length} 家 · 本轮更新 ${batch.updatedText || '—'} 新增 ${batch.available ? batch.newCount : '—'} 条`, 26, headerH + H + 43);
      ctx.fillStyle = '#8190A3';
      ctx.font = `10px ${font}`;
      ctx.fillText('官方发布来自各机构官网公开 RSS/API · 社区热度为公开社区聚合 · 仅供学习科研', 26, headerH + H + 63);
      const pngBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!pngBlob) throw new Error('png encode failed');
      const outUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      link.href = outUrl;
      link.download = `finglobe-${q.metric}-${stamp}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(outUrl), 1500);
      flashButton(btn, '已导出 ✓');
      if (btn) btn.disabled = false;
    } catch (err) {
      console.error(err);
      flashButton(btn, '导出失败');
      if (btn) btn.disabled = false;
    } finally {
      if (svgUrl) URL.revokeObjectURL(svgUrl);
    }
  }

  function renderQueryCard() {
    if (!QUERY) return;
    const q = QUERY.get();
    const sum = QUERY.summary();
    const metricLabel = QUERY.labelOf(QUERY.METRICS, q.metric);
    document.querySelectorAll('#capital-card [data-query]').forEach(btn => {
      const on = q[btn.dataset.query] === btn.dataset.value;
      btn.classList.toggle('active', on);
      if (btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed', String(on));
      if (btn.hasAttribute('aria-selected')) btn.setAttribute('aria-selected', String(on));
    });
    const valueEl = $('#cc-value');
    const unitEl = $('#cc-unit');
    const noteEl = $('#cc-metric-note');
    if (!valueEl || !unitEl || !noteEl) return;
    valueEl.classList.remove('is-date');
    if (q.metric === 'releases') {
      valueEl.textContent = String(sum.releaseCount);
      unitEl.textContent = '条官方发布';
      noteEl.textContent = '节点越大 = 匹配发布的条数越多';
    } else if (q.metric === 'sources') {
      valueEl.textContent = String(sum.coverageSourceCount);
      unitEl.textContent = '家官方来源';
      noteEl.textContent = '节点越大 = 官方机构覆盖越多；虚线空心节点 = 当前筛选下近期无发布';
    } else {
      valueEl.textContent = sum.latestText || '—';
      valueEl.classList.add('is-date');
      unitEl.textContent = '最近更新';
      noteEl.textContent = '节点越大 = 离上次更新越近；小灰点 = 暂无匹配发布';
    }
    $('#cc-window').textContent =
      `${QUERY.labelOf(QUERY.WINDOWS, q.window)} · ${QUERY.labelOf(QUERY.KINDS, q.kind)} · ${QUERY.labelOf(QUERY.SOURCE_TYPES, q.sourceType)}`;
    $('#cc-note').textContent = q.metric === 'sources'
      ? '来源覆盖按机构类型统计，不受时间窗口/发布类型影响；节点只按来源覆盖数定大小。'
      : (q.kind !== 'all' || q.sourceType !== 'all')
        ? '筛选同时作用于节点、数字和右侧列表；节点只按当前指标定大小。'
        : '发布类型 × 机构类型联合筛选；每次只按一个指标定节点大小。';
    const deltaEl = $('#cc-delta');
    if (deltaEl) {
      const deltaText = deltaTextFor(sum.trend, q.metric);
      deltaEl.textContent = deltaText;
      deltaEl.className = 'cc-delta' + deltaClassFor(sum.trend, q.metric);
      deltaEl.hidden = !deltaText;
    }
    const batchEl = $('#cc-batch');
    if (batchEl) {
      const b = QUERY.batch();
      const timeEl = $('#cc-batch-time');
      const detailEl = $('#cc-batch-detail');
      if (timeEl) timeEl.textContent = b.updatedText || '';
      if (detailEl) detailEl.textContent = b.available
        ? `新增 ${b.newCount} 条 · 涉及 ${batchCountriesText(b.countries)}`
        : '本轮新增明细暂不可用';
      batchEl.title = `数据每天 07:00 更新${b.previousUpdatedText ? `；上次更新 ${b.previousUpdatedText}` : ''}`;
    }
  }

  /* ---------- 顶部搜索：国家 / 机构 / 官方发布标题 ---------- */
  function normSearch(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/\s+/g, '');
  }

  function searchTerms(raw) {
    const q = normSearch(raw);
    const terms = new Set([q]);
    for (const [alias, list] of SEARCH_ALIASES) {
      const a = normSearch(alias);
      if (q.includes(a) || a.includes(q)) {
        for (const t of list) terms.add(normSearch(t));
      }
    }
    return { q, terms: [...terms].filter(Boolean) };
  }

  function buildSearchResults(raw) {
    const { q, terms } = searchTerms(raw);
    if (!q) return [];
    const items = [];
    function match(label, extra) {
      const nl = normSearch(label);
      const ne = normSearch(extra);
      let score = 0;
      if (nl === q) score = 100;
      else if (nl.startsWith(q)) score = 90;
      else if (nl.includes(q)) score = 80;
      else if (terms.some(t => nl.includes(t))) score = 70;
      else if (terms.some(t => ne.includes(t))) score = 50;
      return score;
    }
    const globalScore = match('全球', '世界 world global');
    if (globalScore) items.push({ type: 'place', id: 'global', label: '全球', sub: '全球官方来源', score: globalScore });
    const favoritesOnly = !!(QUERY && QUERY.get().favoritesOnly);
    for (const g of COUNTRY_MAP.values()) {
      if (favoritesOnly && !isCountryFavoriteEffective(g.key)) continue;
      const score = match(g.name, `${g.name} ${g.key} ${g.iso || ''} ${g.key === 'intl' ? '国际组织' : '国家地区 country'}`);
      if (score) items.push({ type: 'place', id: g.key, label: g.name, sub: g.key === 'intl' ? '国际组织' : '国家 / 地区', score });
    }
    const sourcePool = QUERY
      ? (QUERY.get().metric === 'sources' ? QUERY.coverageSources() : QUERY.sources())
      : SOURCES;
    for (const s of sourcePool) {
      const label = agencyLabel(s);
      const score = match(label, `${label} ${s.name} ${s.name_en || ''} ${s.abbr || ''} ${s.id} ${s.country || ''} ${s.city || ''}`);
      if (score) items.push({
        type: 'agency', id: s.id, label,
        sub: `${SOURCE_TYPE_LABEL[s.type] || '官方来源'} · ${s.city || s.country || ''}`,
        score: score + 2,
      });
    }
    const releasePool = QUERY ? QUERY.releases() : RELEASES;
    for (const r of releasePool) {
      const title = r.title_zh || r.title || '官方发布';
      const score = match(title, `${r.title || ''} ${r.title_zh || ''} ${r.source_name || ''}`);
      if (score) items.push({
        type: 'release', id: r.id, rel: r, label: title,
        sub: `${releaseSourceLabel(r)} · ${fmtDate(r.published_at)}`, score,
      });
    }
    const order = { place: 0, agency: 1, release: 2 };
    items.sort((a, b) => (b.score - a.score) || (order[a.type] - order[b.type]) || a.label.localeCompare(b.label, 'zh-Hans-CN'));
    return items.slice(0, 10);
  }

  function positionSearchPanel() {
    const box = $('#map-search');
    const panel = $('#map-search-results');
    if (!box || !panel) return;
    const r = box.getBoundingClientRect();
    const width = Math.min(380, window.innerWidth - 16);
    panel.style.width = width + 'px';
    panel.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
    panel.style.top = (r.bottom + 8) + 'px';
  }

  function closeSearchResults() {
    const panel = $('#map-search-results');
    const input = $('#map-search-input');
    if (panel) panel.hidden = true;
    if (input) input.setAttribute('aria-expanded', 'false');
    searchActive = -1;
  }

  function setSearchActive(index) {
    const panel = $('#map-search-results');
    if (!panel) return;
    const buttons = [...panel.querySelectorAll('[data-ms-index]')];
    if (!buttons.length) { searchActive = -1; return; }
    searchActive = Math.max(0, Math.min(buttons.length - 1, index));
    buttons.forEach((b, i) => b.classList.toggle('active', i === searchActive));
    buttons[searchActive].scrollIntoView({ block: 'nearest' });
  }

  function renderSearchResults() {
    const input = $('#map-search-input');
    const panel = $('#map-search-results');
    if (!input || !panel) return;
    const raw = input.value.trim();
    searchResults = raw ? buildSearchResults(raw) : [];
    searchActive = -1;
    if (!raw) { closeSearchResults(); panel.innerHTML = ''; return; }
    if (!searchResults.length) {
      panel.innerHTML = '<div class="ms-empty">没有找到匹配项</div>';
    } else {
      const typeLabel = { place: '位置', agency: '机构', release: '发布' };
      panel.innerHTML = searchResults.map((it, i) => `<button type="button" class="ms-result" role="option" data-ms-index="${i}">
        <span class="ms-kind ms-kind-${it.type}">${typeLabel[it.type]}</span>
        <span class="ms-result-body">
          <span class="ms-result-title">${esc(it.label)}</span>
          <span class="ms-result-sub">${esc(it.sub)}</span>
        </span>
      </button>`).join('');
    }
    panel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    positionSearchPanel();
  }

  function chooseSearchResult(index) {
    const it = searchResults[index];
    if (!it) return;
    const input = $('#map-search-input');
    if (input) { input.value = it.label; input.blur(); }
    closeSearchResults();
    if (it.type === 'place') {
      if (it.id === 'global') resetToGlobalView();
      else selectEntity(it.id);
      return;
    }
    if (it.type === 'agency') {
      const s = SOURCE_BY_ID.get(it.id);
      if (!s) return;
      const country = countryKeyOf(s);
      openAgency(it.id, 'search');
      window.MapView.flyTo(country);
      return;
    }
    if (it.type === 'release') {
      const rel = it.rel;
      const s = rel && SOURCE_BY_ID.get(rel.source_id);
      if (!s) return;
      const country = countryKeyOf(s);
      state.selected = country;
      state.selectedCity = null;
      state.flyoutCountry = null;
      state.subpanel = { kind: 'agency', country, agencyId: s.id };
      state.modalAgency = null;
      state.rightCollapsed = false;
      window.MapView.flyTo(country);
      update();
      setTimeout(() => {
        const card = document.querySelector(`#release-list .release-card[data-release-id="${rel.id}"]`);
        if (!card) return;
        card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        card.classList.add('search-hit');
        setTimeout(() => card.classList.remove('search-hit'), 2600);
      }, 520);
    }
  }

  function buildSearch() {
    const topbar = $('#topbar');
    const stats = $('#top-stats');
    if (!topbar || $('#map-search')) return;
    const box = document.createElement('div');
    box.id = 'map-search';
    box.className = 'map-search';
    box.setAttribute('role', 'search');
    box.innerHTML = `<span class="ms-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.8" cy="10.8" r="6.2"></circle><path d="m15.5 15.5 4.7 4.7"></path></svg></span>
      <input id="map-search-input" type="search" autocomplete="off" spellcheck="false"
        placeholder="搜索国家、机构或官方标题" aria-label="搜索国家、机构和官方发布标题"
        aria-controls="map-search-results" aria-expanded="false" />
      <button type="button" id="map-search-clear" class="ms-clear" aria-label="清除搜索" title="清除搜索" hidden>×</button>`;
    if (stats) stats.insertAdjacentElement('afterend', box); else topbar.appendChild(box);
    const panel = document.createElement('div');
    panel.id = 'map-search-results';
    panel.className = 'map-search-results glass glass-strong glass-plain';
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', '搜索结果');
    panel.hidden = true;
    document.body.appendChild(panel);
    const input = $('#map-search-input');
    const clear = $('#map-search-clear');
    input.addEventListener('input', () => {
      clear.hidden = !input.value;
      renderSearchResults();
    });
    input.addEventListener('focus', () => { if (input.value.trim()) renderSearchResults(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if ($('#map-search-results').hidden) renderSearchResults();
        setSearchActive(searchActive + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSearchActive(searchActive - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (searchActive < 0 && searchResults.length) chooseSearchResult(0);
        else chooseSearchResult(searchActive);
      } else if (e.key === 'Escape') {
        closeSearchResults();
        input.blur();
      }
    });
    clear.addEventListener('click', () => {
      input.value = '';
      clear.hidden = true;
      searchResults = [];
      closeSearchResults();
      input.focus();
    });
    panel.addEventListener('click', e => {
      const b = e.target.closest('[data-ms-index]');
      if (b) chooseSearchResult(Number(b.dataset.msIndex));
    });
    document.addEventListener('pointerdown', e => {
      if (e.target.closest && (e.target.closest('#map-search') || e.target.closest('#map-search-results'))) return;
      closeSearchResults();
    });
    window.addEventListener('resize', () => {
      if (!panel.hidden) positionSearchPanel();
    });
  }

  function buildDock() {
    $('#market-entries').innerHTML = D.MARKET_TYPES.map(t =>
      `<button class="dock-entry gh" data-type="${t.id}">${t.name}</button>`).join('');
    $('#market-entries').addEventListener('click', e => {
      const b = e.target.closest('.dock-entry');
      if (b) toggleMarket(b.dataset.type);
    });
    $('#dock-time').textContent = `更新 ${fmtNewsTime(MKT.updated_at) || D.UPDATE_TIME}`;
  }

  function buildDrawer() {
    const rt = $('#region-tabs');
    rt.innerHTML = D.MARKET_REGIONS.map(r => {
      const tip = r.scope ? `${r.name} · 含 ${r.scope}` : '';
      return `<button class="region-tab" data-region="${r.id}"${tip ? ` title="${esc(tip)}" aria-label="${esc(tip)}"` : ''}>${r.name}</button>`;
    }).join('');
    ensureInk(rt);
    rt.addEventListener('click', e => {
      const b = e.target.closest('.region-tab');
      if (b) selectMarketRegion(b.dataset.region);
    });
    rt.addEventListener('scroll', syncRegionTabOverflow, { passive: true });
    rt.addEventListener('wheel', e => {
      if (rt.scrollWidth <= rt.clientWidth + 1) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        rt.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
    let rtResizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rtResizeTimer);
      rtResizeTimer = setTimeout(() => {
        syncRegionTabOverflow();
        revealActiveRegionTab();
      }, 120);
    });
    if (window.ResizeObserver) new ResizeObserver(syncRegionTabOverflow).observe(rt);
    requestAnimationFrame(syncRegionTabOverflow);
    $('#drawer-close').addEventListener('click', () => { state.marketDrawerOpen = false; update(); });
    $('#drawer-collapse').addEventListener('click', () => { state.marketDrawerOpen = false; update(); });
    // 同一宿主 #drawer 内为每个市场类型保留一个内容面板（常驻 DOM，切换不销毁，保留各自状态）
    $('#drawer-body').innerHTML = D.MARKET_TYPES.map(t => `
      <div class="market-pane" data-type="${t.id}" aria-hidden="true">
        <table class="quote-table" data-role="quote"></table>
        ${t.id === 'stock' ? '<div id="real-quotes" class="real-quotes"></div>' : ''}
      </div>`).join('');
    // 实时指数卡片：点击定位到对应地区（恢复 v3 分组定位）
    $('#real-quotes').addEventListener('click', e => {
      const b = e.target.closest('.rq-card');
      if (b && b.dataset.region) selectMarketRegion(b.dataset.region);
    });
  }

  function bindChrome() {
    $('#zoom-in').addEventListener('click', () => window.MapView.zoomIn());
    $('#zoom-out').addEventListener('click', () => window.MapView.zoomOut());
    $('#zoom-reset').addEventListener('click', resetToGlobalView);
    const favOnlyToggle = $('#fav-only-toggle');
    if (favOnlyToggle) favOnlyToggle.addEventListener('click', () => setFavoritesOnly(!state.favoritesOnly));
    const compareToggle = $('#compare-toggle');
    if (compareToggle) compareToggle.addEventListener('click', toggleCompareMode);
    const capitalCardToggle = $('#capital-card-toggle');
    if (capitalCardToggle) capitalCardToggle.addEventListener('click', () => {
      state.dataCardCollapsed = !state.dataCardCollapsed;
      update();
    });
    const compareClose = $('#compare-close');
    if (compareClose) compareClose.addEventListener('click', () => { state.compareMode = false; state.compareKeys = []; renderCompare(); });
    const compareBody = $('#compare-body');
    if (compareBody) compareBody.addEventListener('click', e => {
      const remove = e.target.closest('[data-compare-remove]');
      if (!remove) return;
      const key = remove.dataset.compareRemove;
      state.compareKeys = state.compareKeys.filter(k => k !== key);
      renderCompare();
    });
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-fav-place], [data-fav-source]');
      if (!b) return;
      if (b.dataset.favSource) toggleFavoriteSource(b.dataset.favSource);
      else if (b.dataset.favPlace) toggleFavoritePlace(b.dataset.favPlace);
    });
    // 收起/展开：只切换可见性，不动数据状态
    $('#left-collapse').addEventListener('click', () => { state.leftCollapsed = true; state.flyoutCountry = null; update(); });
    $('#right-collapse').addEventListener('click', () => { state.rightCollapsed = true; update(); });
    $('#bottom-collapse').addEventListener('click', () => { state.bottomCollapsed = true; update(); });
    $('#left-handle').addEventListener('click', () => { state.leftCollapsed = false; update(); });
    $('#right-handle').addEventListener('click', () => { state.rightCollapsed = false; update(); });
    $('#bottom-handle').addEventListener('click', () => { state.bottomCollapsed = false; update(); });
    // 国家机构浮层
    $('#flyout-close').addEventListener('click', closeFlyout);
    $('#flyout-list').addEventListener('click', e => {
      const b = e.target.closest('.agency-row');
      if (b) openAgency(b.dataset.source, 'flyout');
    });
    // 右侧来源列表：点击机构 → 简介 + 机构近期发布
    $('#src-list').addEventListener('click', e => {
      const b = e.target.closest('.src-item');
      if (b) openAgency(b.dataset.source, 'source');
    });
    // 右侧副栏：返回来源列表 / 收起右栏
    $('#rp-sub-back').addEventListener('click', closeSubpanel);
    $('#rp-sub-collapse').addEventListener('click', () => { state.rightCollapsed = true; update(); });
    // 机构简介弹层
    $('#agency-close').addEventListener('click', closeAgencyModal);
    $('#agency-backdrop').addEventListener('click', closeAgencyModal);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (state.modalAgency) { closeAgencyModal(); return; }
      if (state.flyoutCountry) { closeFlyout(); return; }
      if (state.subpanel) { closeSubpanel(); }
    });
    // 点击左栏与机构浮层之外：收起机构浮层（地图点国家会由 selectEntity 重新打开）
    document.addEventListener('pointerdown', e => {
      if (!state.flyoutCountry) return;
      if (e.target.closest('#agency-flyout, #left-panel, #agency-modal, #right-panel, #compare-panel')) return;
      state.flyoutCountry = null;
      update();
    });
  }

  function hideReleaseTranslation() {
    const panel = $('#release-translation');
    if (!panel) return;
    panel.classList.remove('show');
    panel.setAttribute('aria-hidden', 'true');
  }

  function showReleaseTranslation(card) {
    const panel = $('#release-translation');
    if (!panel) return;
    const zh = (card.dataset.titleZh || '').trim();
    const original = (card.dataset.titleOriginal || '').trim();
    const source = (card.dataset.sourceName || '').trim();
    const isChinese = /[\u3400-\u9fff]/.test(original)
      && !/[\u3040-\u30ff\u1100-\u11ff\uac00-\ud7af]/.test(original);
    if (isChinese) {
      $('#rt-eyebrow').textContent = '官方标题 · OFFICIAL TITLE';
      $('#rt-zh').textContent = original || '暂无标题';
      $('#rt-original').textContent = '';
      $('#rt-note').textContent = '标题原文为中文，无需翻译';
    } else {
      $('#rt-eyebrow').textContent = '标题中文翻译 · TITLE TRANSLATION';
      $('#rt-zh').textContent = zh || '暂无中文翻译';
      $('#rt-original').textContent = original ? `原文：${original}` : '';
      $('#rt-note').textContent = '机器翻译，仅供阅读参考 · 以官方原文为准';
    }
    $('#rt-source').textContent = source;
    panel.classList.add('show');
    panel.setAttribute('aria-hidden', 'false');
    const rect = card.getBoundingClientRect();
    const h = panel.offsetHeight;
    const top = Math.max(88, Math.min(window.innerHeight - h - 18, rect.top));
    panel.style.top = `${top}px`;
  }

  function bindReleaseTranslation() {
    const panel = $('#release-translation');
    if (!panel) return;
    document.addEventListener('mouseover', e => {
      const card = e.target.closest('#right-panel .release-card');
      if (card) showReleaseTranslation(card);
    });
    document.addEventListener('mouseout', e => {
      const card = e.target.closest('#right-panel .release-card');
      if (card && !card.contains(e.relatedTarget)) hideReleaseTranslation();
    });
    document.addEventListener('focusin', e => {
      const card = e.target.closest('#right-panel .release-card');
      if (card) showReleaseTranslation(card);
    });
    document.addEventListener('focusout', e => {
      if (e.target.closest('#right-panel .release-card')) hideReleaseTranslation();
    });
    const rightPanel = $('#right-panel');
    if (rightPanel) rightPanel.addEventListener('scroll', hideReleaseTranslation, true);
    window.addEventListener('resize', hideReleaseTranslation);
  }

  /* ---------- 渲染（全部由 state 派生） ---------- */

  function update() {
    if (state.leftCollapsed && state.flyoutCountry) state.flyoutCountry = null;
    const capitalCardToggle = $('#capital-card-toggle');
    if (capitalCardToggle) {
      capitalCardToggle.setAttribute('aria-expanded', String(!state.dataCardCollapsed));
      capitalCardToggle.textContent = state.dataCardCollapsed ? '发布卡 ▸' : '发布卡 ▾';
    }
    hideReleaseTranslation();
    renderLeft();
    renderFlyout();
    renderRight();
    renderModal();
    renderCompare();
    refreshFavoritesUI();
    renderDock();
    renderDrawer();
    renderCollapsed();
    syncMotion();
    window.MapView.setSelected(state.selected);
    moveInk($('#region-tabs'));
    syncViewHash();
    if (window.GlassFX) window.GlassFX.markDirty(); // 状态/可见性变化后同步重绘玻璃折射
  }

  /* 收起状态 → 可见性/透明度；selected / marketType / marketRegion 等保持不变
     （面板外层位移由 Motion.Panel 弹簧驱动，把手与所属面板弹簧同步，见 setupMotion） */
  function renderCollapsed() {
    $('#left-panel').classList.toggle('collapsed', state.leftCollapsed);
    $('#right-panel').classList.toggle('collapsed', state.rightCollapsed);
    document.body.classList.toggle('bottom-collapsed', state.bottomCollapsed);
    // 右栏展开时，市场抽屉收进中带，避免两块折射玻璃互相覆盖
    document.body.classList.toggle('right-visible', !state.rightCollapsed && !state.compareMode);
    const pairs = [
      ['#left-collapse', state.leftCollapsed], ['#left-handle', state.leftCollapsed],
      ['#right-collapse', state.rightCollapsed], ['#right-handle', state.rightCollapsed],
      ['#bottom-collapse', state.bottomCollapsed], ['#bottom-handle', state.bottomCollapsed],
    ];
    for (const [sel, collapsed] of pairs) $(sel).setAttribute('aria-expanded', String(!collapsed));
  }

  function renderLeft() {
    document.querySelectorAll('.entity-row').forEach(li =>
      li.classList.toggle('active', normalizePlace(li.dataset.place) === state.selected));
  }

  function renderRight() {
    // 右栏只可收起/展开：收起时仍持续渲染，展开后内容与状态立即就是最新的
    renderEntity(placeInfo(state.selected));
    renderSubpanel();

    // 内容切换：Android decelerate 300ms 淡入 + 轻微上移（只作用于内容层，不动面板外层）
    const key = state.selected;
    if (key !== rpViewKey) {
      const first = rpViewKey === '';
      rpViewKey = key;
      if (!first && !state.rightCollapsed) {
        const box = $('#rp-entity');
        box.classList.remove('content-enter');
        void box.offsetWidth; // 重启动画
        box.classList.add('content-enter');
      }
    }
  }

  function renderEntity(e) {
    $('#rp-eyebrow').textContent = (TYPE_LABEL[e.type] || '官方来源') +
      (e.continent ? ` · ${D.CONTINENT_NAME[e.continent]}` : '');
    $('#rp-title').textContent = e.name;
    renderSources();
    renderGlobalHeat();
  }

  function renderGlobalHeat() {
    const sec = $('#rp-global-heat');
    if (!sec) return;
    const pool = QUERY ? QUERY.releases() : RELEASES;
    const hot = state.selected === 'global'
      ? sortReleasesByHeat(pool.filter(rel => heatOf(rel) > 0)).slice(0, 5)
      : [];
    sec.hidden = !hot.length;
    if (!hot.length) return;
    $('#global-heat-count').textContent = `${hot.length} 条`;
    $('#global-heat-list').innerHTML = hot.map(rel => releaseCard(rel, true)).join('');
  }

  function emptySourcesHtml() {
    const watchOnly = QUERY && QUERY.get().favoritesOnly;
    return `<div class="ev-empty ev-empty-rich">
      <strong>暂无官方机构</strong>
      <span>${watchOnly ? '当前处于“只看关注”，还没有符合筛选的已关注机构。' : '当前筛选下没有可展示的机构，或该地区尚未收录。'}</span>
      <span>官方来源目录共 ${SOURCES.length} 家；可切换左侧其他地区，${watchOnly ? '或取消“只看关注”' : '或清空筛选'}后再查看。</span>
    </div>`;
  }

  function renderSources() {
    const list = displaySourcesFor(state.selected);
    $('#src-count').textContent = `${list.length} 个来源`;
    $('#src-list').innerHTML = list.length
      ? list.map(s => `<div class="src-row">
          <button type="button" class="ev-item glass-sub gh src-item"
            data-source="${esc(s.id)}" title="${esc(s.name_en || s.name)}">
            <span class="src-name">${esc(agencyLabel(s))}</span>
            <span class="ev-meta">
              <span class="chip-tag">${esc(SOURCE_TYPE_LABEL[s.type] || '官方来源')}</span>
              <span>${esc(s.country === '国际组织' ? '全球' : (s.country || ''))}</span>
              <span>${esc(s.language || '')}</span>
            </span>
          </button>
          <button type="button" class="fav-btn src-fav gh" data-fav-source="${esc(s.id)}" aria-pressed="false" aria-label="关注${esc(s.name)}" title="关注${esc(s.name)}">☆</button>
        </div>`).join('')
      : emptySourcesHtml();
  }

  function renderFlyout() {
    const place = state.flyoutCountry;
    if (!place) return;
    const g = COUNTRY_MAP.get(place);
    if (!g) return;
    const list = displaySourcesFor(place);
    const q = QUERY ? QUERY.get() : { kind: 'all', sourceType: 'all' };
    $('#flyout-title').textContent = g.name;
    $('#flyout-count').textContent = `${list.length} 家`;
    $('#flyout-eyebrow').textContent = g.key === 'intl' ? '国际组织 · AGENCIES' : '政府机构 · AGENCIES';
    const key = `${g.key}|${q.kind}|${q.sourceType}|${q.metric}|${q.favoritesOnly}|${favoritesRev}`;
    if (key !== flyViewKey) {
      const first = flyViewKey === '';
      flyViewKey = key;
      $('#flyout-list').innerHTML = list.length ? list.map(s => `
        <div class="flyout-row">
          <button type="button" class="agency-row glass-sub gh" data-source="${esc(s.id)}"
            title="${esc(s.name_en || s.name)}">
            <span class="agency-main">
              <span class="agency-name">${esc(agencyLabel(s))}</span>
              <span class="agency-domain">${esc(hostOf(s.url))}</span>
            </span>
            <span class="agency-side">
              <span class="chip-tag">${esc(SOURCE_TYPE_LABEL[s.type] || '官方来源')}</span>
              <span class="agency-arrow">›</span>
            </span>
          </button>
          <button type="button" class="fav-btn flyout-fav gh" data-fav-source="${esc(s.id)}" aria-pressed="false" aria-label="关注${esc(s.name)}" title="关注${esc(s.name)}">☆</button>
        </div>`).join('') : '<div class="ev-empty">该地区暂未收录官方机构</div>';
      const body = $('#flyout-body');
      if (!first && !state.leftCollapsed) {
        body.classList.remove('content-enter');
        void body.offsetWidth;
        body.classList.add('content-enter');
      }
      if (body) body.scrollTop = 0;
    }
    document.querySelectorAll('#flyout-list .agency-row').forEach(b =>
      b.classList.toggle('active', !!state.subpanel && state.subpanel.agencyId === b.dataset.source));
  }

  function releaseCard(rel, showSource) {
    const kind = rel.kind || 'news';
    const heat = heatOf(rel);
    const heatBadge = heat > 0
      ? `<span class="heat-badge ${heatTier(rel)}" title="社区讨论热度（仅用于给官方发布排序）" aria-label="社区讨论热度 ${heat}">热度 ${heat}</span>`
      : '';
    return `<a class="release-card glass-sub gh" data-selectable draggable="false" href="${esc(safeHref(rel.url))}"
      data-release-id="${esc(rel.id || '')}"
      data-title-zh="${esc(rel.title_zh || '')}" data-title-original="${esc(rel.title || '')}"
      data-source-name="${esc(rel.source_name || '')}"
      target="_blank" rel="noopener noreferrer">
      <span class="release-kicker">
        <span class="chip-tag rel-${esc(kind)}">${esc(RELEASE_KIND_LABEL[kind] || '发布')}</span>
        ${showSource ? `<span class="release-source">${esc(releaseSourceLabel(rel))}</span>` : ''}
        ${heatBadge}
        <time>${esc(rel.cityEntry ? '官方入口' : fmtDate(rel.published_at))}</time>
        <span class="release-go">↗</span>
      </span>
      <span class="release-title">${esc(rel.title)}</span>
    </a>`;
  }

  function fallbackLink(s) {
    return `<a class="fallback-link glass-sub gh" href="${esc(safeHref(s.url))}"
      target="_blank" rel="noopener noreferrer">
        <span class="fallback-name">${esc(agencyLabel(s))}</span>
      <span class="fallback-domain">${esc(hostOf(s.url))}</span>
      <span class="release-go">↗</span>
    </a>`;
  }

  function cityPolicyCard(inst) {
    const links = Array.isArray(inst.links) ? inst.links : [];
    const linkHtml = links.map(l =>
      `<a class="city-policy-link" href="${esc(safeHref(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.label)} <span aria-hidden="true">↗</span></a>`
    ).join('');
    const abbr = inst.abbr ? `<span class="city-policy-name-abbr">（${esc(inst.abbr)}）</span>` : '';
    return `<div class="city-policy-card glass-sub">
      <div class="city-policy-top">
        <span class="chip-tag">${esc(inst.kind || '官方机构')}</span>
        <span class="city-policy-domain">${esc(hostOf(inst.url || ''))}</span>
      </div>
      <a class="city-policy-name" href="${esc(safeHref(inst.url || '#'))}" target="_blank" rel="noopener noreferrer">${esc(inst.name)}${abbr} <span aria-hidden="true">↗</span></a>
      ${linkHtml ? `<div class="city-policy-links">${linkHtml}</div>` : ''}
    </div>`;
  }

  function cityInstitutionSource(inst) {
    return SOURCES.find(s => s.name === inst.name) ||
      SOURCES.find(s => inst.abbr && s.abbr === inst.abbr) || null;
  }

  function cityOfficialEntries(cityName, institutions, releasedSourceIds) {
    const entries = [];
    institutions.forEach(inst => {
      const s = cityInstitutionSource(inst);
      if (!s || releasedSourceIds.has(s.id)) return;
      const links = Array.isArray(inst.links) && inst.links.length
        ? inst.links
        : [{ label: '官方网站', url: inst.url }];
      links.forEach((link, index) => {
        if (!link || !link.url) return;
        const label = link.label || '官方入口';
        entries.push({
          id: `city-entry:${cityName}:${s.id}:${index}`,
          source_id: s.id,
          source_name: inst.name,
          title: `${inst.name} · ${label}`,
          url: link.url,
          published_at: '',
          kind: /数据|统计/.test(label) ? 'data' : 'policy',
          cityEntry: true,
        });
      });
    });
    return entries;
  }

  function renderCitySubpanel(sp, g, city) {
    $('#rp-sub-eyebrow').textContent = '金融中心城市 · FINANCE CENTER';
    $('#rp-sub-title').textContent = `${city.label || sp.city} · 机构政策与数据`;
    const profile = $('#rp-sub-profile');
    if (profile) {
      profile.hidden = true;
      profile.innerHTML = '';
    }
    const subFav = $('#rp-sub-fav');
    if (subFav) {
      subFav.hidden = true;
      delete subFav.dataset.favPlace;
      delete subFav.dataset.favSource;
    }
    const institutions = Array.isArray(city.institutions) ? city.institutions : [];
    const pool = QUERY ? QUERY.releases() : RELEASES;
    const citySourceIds = new Set(institutions.map(inst => {
      const s = cityInstitutionSource(inst);
      return s ? s.id : '';
    }).filter(Boolean));
    const localReleases = sortReleasesByHeat(pool.filter(r => citySourceIds.has(r.source_id)));
    const releasedSourceIds = new Set(localReleases.map(r => r.source_id));
    const recent = localReleases.concat(cityOfficialEntries(sp.city, institutions, releasedSourceIds));
    const q = QUERY ? QUERY.get() : { kind: 'all', sourceType: 'all', window: 'all' };
    $('#rp-sub-kicker').textContent = '金融中心机构 · LOCAL INSTITUTIONS';
    $('#release-count').textContent = `${institutions.length} 家机构`;
    const noteEl = $('#release-note');
    noteEl.textContent = '本地政府金融机构、交易所与监管部门；下方优先展示机构最新官方发布，无 RSS 的机构展示其政策与数据入口。';
    noteEl.hidden = false;
    const heatNoteEl = $('#heat-note');
    if (heatNoteEl) {
      heatNoteEl.textContent = '';
      heatNoteEl.hidden = true;
    }
    const key = `city|${sp.country}|${sp.city}|${recent.length}|${q.kind}|${q.sourceType}|${q.window}|${q.favoritesOnly}|${favoritesRev}`;
    if (key !== subViewKey) {
      const first = subViewKey === '';
      subViewKey = key;
      const instHtml = institutions.length
        ? institutions.map(cityPolicyCard).join('')
        : '<div class="release-empty glass-sub"><p>暂无可展示的本地机构信息。</p></div>';
      const recentHtml = recent.length
        ? recent.map(rel => releaseCard(rel, true)).join('')
        : '<div class="release-empty glass-sub"><p>当前筛选下暂无近期官方发布。</p></div>';
      $('#release-list').innerHTML = `<div class="city-inst-list">${instHtml}</div>
        <div class="rp-events-head city-releases-head"><span class="eyebrow">近期发布 · RELEASES</span><span class="ev-count">${recent.length} 条</span></div>
        <p class="rp-src-note city-releases-note">仅展示该城市本地机构的近期官方发布与政策/数据入口；有 RSS 的机构按社区热度与时间排序。</p>
        <div class="release-list city-release-list">${recentHtml}</div>`;
      const box = $('#rp-sub-inner');
      if (!first && !state.rightCollapsed) {
        box.classList.remove('content-enter');
        void box.offsetWidth;
        box.classList.add('content-enter');
      }
      const sc = $('#rp-sub-scroll');
      if (sc) sc.scrollTop = 0;
    }
  }

  function renderSubpanel() {
    const sp = state.subpanel;
    if (!sp) return;
    const g = COUNTRY_MAP.get(sp.country);
    if (!g) return;
    if (sp.kind === 'city') {
      const city = window.CITY_FINANCE && window.CITY_FINANCE[sp.city];
      if (!city) return;
      renderCitySubpanel(sp, g, city);
      return;
    }
    const s = sp.kind === 'agency' ? SOURCE_BY_ID.get(sp.agencyId) : null;
    if (sp.kind === 'agency' && !s) return;

    const scopedSources = displaySourcesFor(sp.country);
    const pool = QUERY ? QUERY.releases() : RELEASES;
    const q = QUERY ? QUERY.get() : { kind: 'all', sourceType: 'all' };
    const rawItems = sp.kind === 'agency'
      ? pool.filter(r => r.source_id === sp.agencyId)
      : pool.filter(r => releaseCountryKey(r) === sp.country);
    const items = sortReleasesByHeat(rawItems);
    const stamp = fmtUpdate(REL.updated_at);
    const feedTotal = Number(REL.feed_count || 0);
    const stampText = stamp ? `更新 ${stamp}` : '';
    $('#rp-sub-eyebrow').textContent = sp.kind === 'agency'
      ? `机构简介 · ${s.country === '国际组织' ? '国际组织' : s.country}`
      : `${g.key === 'intl' ? '国际组织' : (g.key === 'c:eu' ? '地区' : '国家')}近期发布 · OFFICIAL RELEASES`;
    $('#rp-sub-title').textContent = sp.kind === 'agency'
      ? agencyLabel(s)
      : `${g.name} · 近期数据与政策`;
    const profile = $('#rp-sub-profile');
    if (profile) {
      if (sp.kind === 'agency') {
        const feedText = CONFIGURED_FEEDS.has(s.id)
          ? (items.length
            ? `已接入官方 RSS/API · 当前显示 ${items.length} 条近期发布`
            : '已接入官方 RSS/API · 当前筛选下没有可显示的近期条目')
          : '暂未提供可用的官方 RSS/API；可前往官网查看最新发布。';
        profile.innerHTML = `<div class="sub-profile-en">${esc(s.name_en || '')}</div>
          <div class="sub-profile-tags">
            <span class="chip-tag">${esc(SOURCE_TYPE_LABEL[s.type] || '官方来源')}</span>
            <span class="chip-tag">${esc(s.country === '国际组织' ? '国际组织' : (s.country || ''))}</span>
            <span class="chip-tag">${esc(s.language || '')}</span>
            <span class="chip-tag">${esc(hostOf(s.url))}</span>
          </div>
          <p class="sub-profile-label">职能简介 · ROLE</p>
          <p class="sub-profile-role">${esc(s.role || '暂无职能简介')}</p>
          <p class="sub-profile-feed">${esc(feedText)}</p>
    <a class="sub-profile-link gh" href="${esc(safeHref(s.url))}" target="_blank" rel="noopener noreferrer">前往官网 <span aria-hidden="true">↗</span></a>`;
        profile.hidden = false;
      } else {
        profile.hidden = true;
        profile.innerHTML = '';
      }
    }
    const subFav = $('#rp-sub-fav');
    if (subFav) {
      subFav.hidden = false;
      if (sp.kind === 'agency') {
        subFav.dataset.favSource = sp.agencyId;
        delete subFav.dataset.favPlace;
      } else {
        subFav.dataset.favPlace = sp.country;
        delete subFav.dataset.favSource;
      }
    }
    $('#rp-sub-kicker').textContent = '官方发布 · RELEASES';
    $('#release-count').textContent = items.length ? `${items.length} 条` : '暂无';
    let note = '';
    if (sp.kind === 'agency') {
      if (CONFIGURED_FEEDS.has(sp.agencyId) && items.length) {
        note = `官方 RSS/API 最新条目${stampText ? ' · ' + stampText : ''}`;
      }
    } else if (items.length) {
      note = `仅展示已接入官方 RSS/API 的机构${feedTotal ? ` · 已接入 ${feedTotal} 个源` : ''}${stampText ? ' · ' + stampText : ''}`;
    } else {
      note = stampText;
    }
    const noteEl = $('#release-note');
    noteEl.textContent = note;
    noteEl.hidden = !note;
    const heatNoteEl = $('#heat-note');
    if (heatNoteEl) {
      const hasHeat = items.some(rel => heatOf(rel) > 0);
      const socialStamp = fmtUpdate(SOCIAL.updated_at);
      if (hasHeat) {
        const days = Number(SOCIAL.window_days || 30);
        heatNoteEl.textContent = `官方发布按近 ${days} 天公开社区讨论度排序${socialStamp ? ` · 更新 ${socialStamp}` : ''}`;
        heatNoteEl.hidden = false;
      } else {
        heatNoteEl.textContent = '';
        heatNoteEl.hidden = true;
      }
    }

    const key = `${sp.kind}|${sp.country}|${sp.agencyId || ''}|${q.kind}|${q.sourceType}|${q.metric}|${q.favoritesOnly}|${favoritesRev}`;
    if (key !== subViewKey) {
      const first = subViewKey === '';
      subViewKey = key;
      let html;
      if (items.length) {
        html = items.map(rel => releaseCard(rel, sp.kind !== 'agency')).join('');
      } else if (sp.kind === 'agency') {
        const configured = CONFIGURED_FEEDS.has(sp.agencyId);
        html = `<div class="release-empty glass-sub">
          <p>${configured ? '已接入官方 RSS/API，但当前没有可显示的近期条目。' : '该机构暂未提供可用的官方 RSS/API。'}</p>
          ${fallbackLink(s)}
        </div>`;
      } else if (!scopedSources.length) {
        html = `<div class="release-empty glass-sub">
          <p><strong>暂无官方机构</strong></p>
          <p class="release-empty-note">当前筛选下没有可展示的机构，或该地区尚未收录。</p>
          <p class="release-empty-note">官方来源目录共 ${SOURCES.length} 家；可切换左侧其他地区，或清空筛选后再查看。</p>
        </div>`;
      } else {
        const anyConfigured = scopedSources.some(src => CONFIGURED_FEEDS.has(src.id));
        html = `<div class="release-empty glass-sub">
          <p>${anyConfigured ? '该地区暂时没有可显示的近期条目，以下为官网入口。' : '该地区机构暂未接入可用的官方 RSS/API，以下为官网入口。'}</p>
          <div class="fallback-list">${scopedSources.map(fallbackLink).join('')}</div>
        </div>`;
      }
      $('#release-list').innerHTML = html;
      const box = $('#rp-sub-inner');
      if (!first && !state.rightCollapsed) {
        box.classList.remove('content-enter');
        void box.offsetWidth;
        box.classList.add('content-enter');
      }
      const sc = $('#rp-sub-scroll');
      if (sc) sc.scrollTop = 0;
    }
  }

  function renderModal() {
    const modal = $('#agency-modal');
    const id = state.modalAgency;
    if (!id) {
      if (modal.classList.contains('open')) {
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
        modal.inert = true;
        if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') modalReturnFocus.focus();
        modalReturnFocus = null;
      }
      return;
    }
    const s = SOURCE_BY_ID.get(id);
    if (!s) { state.modalAgency = null; return; }
    if (!modal.classList.contains('open')) {
      modalReturnFocus = document.activeElement;
      modal.classList.add('open');
      modal.setAttribute('aria-hidden', 'false');
      modal.inert = false;
      setTimeout(() => { const c = $('#agency-close'); if (c) c.focus(); }, 0);
    }
    $('#agency-modal-eyebrow').textContent = '政府机构简介 · AGENCY PROFILE';
    $('#agency-modal-title').textContent = agencyLabel(s);
    $('#agency-modal-en').textContent = s.name_en || '';
    $('#agency-tags').innerHTML = [
      `<span class="chip-tag">${esc(SOURCE_TYPE_LABEL[s.type] || '官方来源')}</span>`,
      `<span class="chip-tag">${esc(s.country === '国际组织' ? '国际组织' : s.country)}</span>`,
      `<span class="chip-tag">${esc(s.language || '')}</span>`,
      `<span class="chip-tag">${esc(hostOf(s.url))}</span>`,
    ].join('');
    $('#agency-role').textContent = s.role || '';
    const n = (QUERY ? QUERY.releases() : RELEASES).filter(r => r.source_id === id).length;
    $('#agency-feed-note').textContent = CONFIGURED_FEEDS.has(id)
      ? (n ? `已接入官方 RSS/API · 当前显示 ${n} 条近期发布` : '已接入官方 RSS/API · 暂时没有近期条目')
      : '暂未接入可用的官方 RSS/API，点击下方按钮前往官网查看最新发布。';
    $('#agency-jump').href = safeHref(s.url);
    const favBtn = $('#agency-fav');
    if (favBtn) favBtn.dataset.favSource = id;
  }

  function renderDock() {
    document.querySelectorAll('.dock-entry').forEach(b => {
      const on = state.marketDrawerOpen && b.dataset.type === state.marketType;
      b.classList.toggle('active', on);
      b.setAttribute('aria-expanded', String(on));
      b.setAttribute('aria-controls', 'drawer');
    });
    const t = D.MARKETS[state.marketType];
    const r = t.regions[state.marketRegion];
    $('#dock-current').textContent = `${t.name} · ${r.name}`;
  }

  function syncDrawerCollapse() {
    const btn = $('#drawer-collapse');
    if (!btn) return;
    const show = state.marketDrawerOpen && !state.bottomCollapsed;
    btn.hidden = !show;
    if (!show) return;
    const dock = $('#dock');
    // 独立按钮贴在底部栏右侧（用布局尺寸定位，不受 Dock 弹簧 transform 影响）
    const w = dock ? dock.offsetWidth : 0;
    const h = 34;
    const dockH = dock ? dock.offsetHeight : h;
    btn.style.left = Math.round((window.innerWidth + w) / 2 + 8) + 'px';
    btn.style.bottom = Math.round(12 + (dockH - h) / 2) + 'px';
  }

  function renderDrawer() {
    const wasOpen = $('#drawer').classList.contains('open');
    $('#drawer').classList.toggle('open', state.marketDrawerOpen);
    const meta = D.MARKET_TYPES.find(x => x.id === state.marketType);
    const noteEl = $('#drawer-note');
    if (noteEl) {
      noteEl.textContent = meta && meta.note ? meta.note : '';
      noteEl.dataset.kind = state.marketType;
    }
    syncDrawerCollapse();
    if (!state.marketDrawerOpen) return;
    document.querySelectorAll('.region-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.region === state.marketRegion));
    renderPaneContents();
    if (!paneSwitchInProgress) {
      const cur = document.querySelector('.market-pane.active');
      if (!cur || cur.dataset.type !== state.marketType) setActivePane(state.marketType);
    }
    requestAnimationFrame(function () {
      syncRegionTabOverflow();
      if (!wasOpen) revealActiveRegionTab();
    });
  }

  /* 各市场类型的内容面板按 (type, region) 渲染；key 未变不重写 DOM（保留滚动位置等状态） */
  function fmtQuoteChange(q) {
    const kind = q.changeKind || 'pct';
    const sign = q.change >= 0 ? '+' : '';
    if (kind === 'bp') return `${sign}${q.change.toFixed(1)}bp`;
    if (kind === 'pp') return `${sign}${q.change.toFixed(2)}pp`;
    return `${sign}${q.change.toFixed(2)}%`;
  }
  function renderPaneContents() {
    document.querySelectorAll('.market-pane').forEach(pane => {
      const type = pane.dataset.type;
      const key = type + '|' + state.marketRegion;
      if (pane._key === key) return;
      pane._key = key;
      const meta = D.MARKET_TYPES.find(x => x.id === type) || {};
      const table = pane.querySelector('table');
      const typeMarkets = D.MARKETS[type];
      const m = typeMarkets && typeMarkets.regions ? typeMarkets.regions[state.marketRegion] : null;
      const head = `<tr><th>名称</th><th>最新值</th><th>${esc(meta.changeLabel || '涨跌幅')}</th><th>单位</th></tr>`;
      if (!m || !m.rows || !m.rows.length) {
        table.innerHTML = head + '<tr><td colspan="4" class="muted">该地区暂无数据</td></tr>';
        return;
      }
      table.innerHTML = head + m.rows.map(q => `<tr>
          <td>${esc(q.name)}</td>
          <td>${q.value.toLocaleString('en-US', { minimumFractionDigits: q.dp, maximumFractionDigits: q.dp })}</td>
          <td class="${cls(q.change)}">${arrow(q.change)}${fmtQuoteChange(q)}</td>
          <td class="muted">${esc(q.unit || '—')}</td>
        </tr>`).join('');
    });
    renderRealQuotes();
  }

  /* 实时指数（真实行情 data/market.js）：常驻在股指内容面板内，点击卡片定位地区 */
  function renderRealQuotes() {
    const box = $('#real-quotes');
    const region = state.marketRegion;
    const list = QUOTES.filter(q => quoteInMarketRegion(q, region));
    const key = 'real|' + region + '|' + (MKT.updated_at || '') + '|' + list.length;
    if (box._key === key) return;
    box._key = key;
    if (!list.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    const regionName = (D.MARKET_REGIONS.find(r => r.id === region) || {}).name || '';
    const heading = region === 'global' ? '官方指数 · 全球最新行情' : `${regionName}官方指数 · 最新行情`;
    box.innerHTML = `
      <div class="rq-head"><span>${esc(heading)}</span><span class="rq-time">更新 ${esc(fmtNewsTime(MKT.updated_at))}</span></div>
      <div class="rq-grid">` + list.map(q => {
        const p = fmtSigned(q.change_pct);
        const reg = QUOTE_REGION[q.code] || '';
        const price = Number(q.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `<button type="button" class="rq-card glass-sub gh" data-region="${reg}"${reg ? '' : ' disabled'} title="${reg ? '定位到对应地区' : ''}">
          <span class="n">${esc(q.name)}</span><b class="p">${price}</b><span class="c ${p.cls}">${p.txt}</span></button>`;
      }).join('') + `</div>`;
  }

  /* ---------- 附属栏换栏：同一宿主内容交叉淡入淡出 + 宽高 iOS 弹簧 ----------
   * 宿主 = #drawer（位置/宽度/底边固定）；内容面板 .market-pane 常驻 DOM。
   * 切换：旧内容 accelerate 200ms 淡出、新内容 decelerate 300ms 淡入；宿主宽高从当前视觉尺寸/速度
   * 弹簧过渡到实测目标尺寸（k=322/c=28/m=1，过冲由容器 overflow:hidden 裁切，尺寸不为负）；
   * 动画期间 .is-moving 临时关闭折射，静止后清 inline 尺寸并恢复。 */

  let paneSwitchInProgress = false;
  let sizeW = null;
  let sizeH = null;
  let pendingPane = null;
  let paneFadeElapsed = false;
  let paneReadyTimer = 0;

  function paneEl(type) {
    return document.querySelector(`.market-pane[data-type="${type}"]`);
  }

  /* 无动画地设定当前内容面板（首次打开、关闭态切换类型时使用） */
  function setActivePane(type) {
    document.querySelectorAll('.market-pane').forEach(p => {
      const on = p.dataset.type === type;
      p.classList.toggle('active', on);
      p.classList.toggle('ready', on);
      p.classList.remove('pending', 'measuring');
      p.style.width = '';
      p.setAttribute('aria-hidden', String(!on));
    });
    if (pendingPane) { pendingPane = null; }
    if (window.GlassFX) window.GlassFX.markDirty();
  }

  function ensureSizeSprings() {
    if (sizeH) return;
    const M = window.Motion;
    // 高度/宽度衔接用更柔和的近临界弹簧：不乱跳、不回弹过头，换栏和换地区共用。
    const sizeSpring = { stiffness: 180, damping: 28, mass: 1 };
    sizeW = new M.SpringValue({ ...sizeSpring, onUpdate: applyDrawerSize, onRest: checkSizeRest });
    sizeH = new M.SpringValue({ ...sizeSpring, onUpdate: applyDrawerSize, onRest: checkSizeRest });
  }

  function applyDrawerSize() {
    const drawer = $('#drawer');
    const w = Math.max(0, sizeW.value); // 尺寸不得为负
    const h = Math.max(0, sizeH.value);
    drawer.style.width = w.toFixed(2) + 'px';
    drawer.style.height = h.toFixed(2) + 'px';
    if (window.GlassFX) window.GlassFX.markDirty(); // 抽屉尺寸弹簧期间玻璃折射采样区同步跟随
  }

  function checkSizeRest() {
    if (sizeW.active || sizeH.active) return;
    finishDrawerResize();
  }

  function finishDrawerResize() {
    const drawer = $('#drawer');
    drawer.style.width = '';
    drawer.style.height = '';
    drawer.classList.remove('is-moving'); // 静止后恢复玻璃折射
    document.querySelectorAll('.market-pane').forEach(p => { p.style.width = ''; });
    if (window.GlassFX) window.GlassFX.markDirty();
    tryEnablePane();
  }

  /* 新内容成为“当前内容”（可交互）需同时满足：淡入计时结束 + 尺寸弹簧静止 */
  function tryEnablePane() {
    if (!pendingPane || !paneFadeElapsed) return;
    if (sizeH && (sizeW.active || sizeH.active)) return;
    pendingPane.classList.remove('pending');
    pendingPane.classList.add('ready'); // 成为当前内容：恢复可交互
    pendingPane = null;
  }

  /* 从 from 内容面板过渡到 to */
  function switchPane(from, to) {
    const M = window.Motion;
    const drawer = $('#drawer');
    const oldPane = paneEl(from);
    const newPane = paneEl(to);
    if (!oldPane || !newPane || oldPane === newPane || !drawer.classList.contains('open')) {
      setActivePane(to); // 兜底：同步切换
      return;
    }
    ensureSizeSprings();

    // 当前视觉尺寸/速度（动画中途再次切换时从这里继续，不跳回起点、不排队）
    const rect = drawer.getBoundingClientRect();
    const fromW = sizeW.active ? sizeW.value : rect.width;
    const fromH = sizeH.active ? sizeH.value : rect.height;
    const vW = sizeW.active ? sizeW.velocity : 0;
    const vH = sizeH.active ? sizeH.velocity : 0;

    // 旧内容：立即不可交互并淡出（base .market-pane 状态 = accelerate 200ms）
    oldPane.classList.remove('active', 'ready', 'pending');
    oldPane.setAttribute('aria-hidden', 'true');

    // 目标尺寸测量（同一任务内完成、不会绘制中间态；新内容按目标宽度布局，避免过渡中文字重排）
    newPane.classList.add('measuring');
    drawer.style.width = '';
    drawer.style.height = '';
    const innerCS = getComputedStyle(document.querySelector('.drawer-inner'));
    const padX = parseFloat(innerCS.paddingLeft) + parseFloat(innerCS.paddingRight);
    const targetW = drawer.offsetWidth;
    newPane.style.width = Math.max(0, targetW - 2 - padX) + 'px'; // 2px = 左右玻璃边框
    const targetH = Math.max(0, drawer.offsetHeight);
    newPane.classList.remove('measuring');

    // 新内容：进入淡入态（.active = decelerate 300ms，自 opacity 0 + translateY(6px) 进入）；先不可交互
    newPane.classList.add('active', 'pending');
    newPane.setAttribute('aria-hidden', 'false');
    pendingPane = newPane;
    paneFadeElapsed = false;
    clearTimeout(paneReadyTimer);
    paneReadyTimer = setTimeout(() => { paneFadeElapsed = true; tryEnablePane(); }, M.reduced() ? 140 : 300);

    // 尺寸：reduced-motion 或尺寸无变化 → 直接到位；否则弹簧从当前尺寸/速度过渡
    const sizeChanged = Math.abs(targetW - fromW) > 0.5 || Math.abs(targetH - fromH) > 0.5;
    if (M.reduced() || !sizeChanged) {
      drawer.classList.remove('is-moving');
      sizeW.jumpTo(targetW);
      sizeH.jumpTo(targetH);
      return;
    }
    drawer.classList.add('is-moving'); // 换栏尺寸动画期间：玻璃折射临时降级色调层，静止恢复
    sizeW.value = fromW;
    sizeH.value = fromH;
    applyDrawerSize();
    sizeW.setTarget(targetW, vW);
    sizeH.setTarget(targetH, vH);
  }

  /* ---------- 工具 ---------- */

  function cls(v) { return v >= 0 ? 'up' : 'down'; }
  function fmtPct(v) { return (v >= 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function arrow(v) { return v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''; }
  function fmtSigned(v) {
    const n = Number(v) || 0;
    return { cls: n > 0 ? 'up' : n < 0 ? 'down' : 'flat', txt: (n > 0 ? '▲ +' : n < 0 ? '▼ ' : '') + n.toFixed(2) + '%' };
  }

  /* ---------- 标签选中指示胶囊（只动 transform/opacity） ---------- */

  function ensureInk(container) {
    let ink = container.querySelector('.tab-ink');
    if (!ink) {
      ink = document.createElement('i');
      ink.className = 'tab-ink';
      container.prepend(ink);
    }
    return ink;
  }
  function moveInk(container) {
    if (!container) return;
    const ink = ensureInk(container);
    const active = container.querySelector('button.active');
    if (!active) { ink.style.opacity = '0'; return; }
    ink.style.opacity = '1';
    ink.style.transform = `translateX(${active.offsetLeft}px) scaleX(${active.offsetWidth / 100})`;
  }
  let inkResizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(inkResizeTimer);
    inkResizeTimer = setTimeout(() => {
      moveInk($('#region-tabs'));
      syncDrawerCollapse();
      if (panels) {
        panels.capital.render(); panels.left.render(); panels.right.render(); panels.dock.render(); panels.drawer.render();
        panels.flyout.render(); panels.subpanel.render();
      }
    }, 150);
  });

  /* ---------- 统一动效：面板弹簧（iOS）+ 抽屉拖拽手柄 + 折射临时降级 ----------
   * 参数集中在 Motion（js/motion.js）与 CSS motion tokens，不在各面板重复定义。
   * 展开/收起入口：右栏收起按钮/把手、左栏收起按钮/把手、底部收起按钮/把手、抽屉入口/关闭/拖拽手柄。 */

  let panels = null;
  let rpViewKey = '';
  let flyViewKey = '';
  let subViewKey = '';
  let modalReturnFocus = null;
  let dragDetaches = [];

  function setupMotion() {
    const M = window.Motion;
    if (!M) return;
    // 把手与所属面板弹簧同步：透明度/位移直接由面板进度 p 派生（p=1 展开→把手隐藏；p=0 收起→把手显示）
    const bindHandle = (handle, kind, icon, suppressed) => p => {
      const h = (suppressed && suppressed()) ? 0 : Math.max(0, Math.min(1, 1 - p));
      handle.style.opacity = h.toFixed(3);
      handle.style.visibility = h > 0.01 ? 'visible' : 'hidden';
      handle.style.pointerEvents = h > 0.5 ? 'auto' : 'none';
      if (kind === 'left') handle.style.transform = `translate3d(${(-p * 34).toFixed(2)}px,0,0)`;
      else if (kind === 'right') handle.style.transform = `translate3d(${(p * 34).toFixed(2)}px,0,0)`;
      else handle.style.transform = `translate3d(0,${(p * 46).toFixed(2)}px,0)`;
      // 收起/展开箭头与所属面板的弹簧同步转动（展开 0° → 收起 180°）
      if (icon) icon.style.transform = `rotate(${((1 - p) * 180).toFixed(1)}deg)`;
      // 面板位移/尺寸变化时，实时重绘玻璃折射叠加层（玻璃内折射与面板同帧移动）
      if (window.GlassFX) window.GlassFX.markDirty();
    };
    const capitalOpen = !state.leftCollapsed && !state.flyoutCountry && !state.dataCardCollapsed;
    panels = {
      capital: new M.Panel({
        el: $('#capital-card'), axis: 'x', dir: -1,
        distance: () => $('#capital-card').offsetWidth + 18,
        initial: capitalOpen ? 1 : 0,
        onProgress: p => {
          const el = $('#capital-card');
          el.style.opacity = p.toFixed(3);
          el.style.visibility = p > 0.01 ? 'visible' : 'hidden';
          el.style.pointerEvents = p > 0.5 ? 'auto' : 'none';
          if (window.GlassFX) window.GlassFX.markDirty();
        },
      }),
      left: new M.Panel({
        el: $('#left-panel'), axis: 'x', dir: -1,
        distance: () => $('#left-panel').offsetWidth + 16,
        initial: state.leftCollapsed ? 0 : 1,
        onProgress: bindHandle($('#left-handle'), 'left', $('#left-collapse')),
      }),
      right: new M.Panel({
        el: $('#right-panel'), axis: 'x', dir: 1,
        distance: () => $('#right-panel').offsetWidth + 16,
        initial: state.rightCollapsed ? 0 : 1,
        onProgress: bindHandle($('#right-handle'), 'right', $('#right-collapse'), () => state.compareMode),
      }),
      dock: new M.Panel({
        el: $('#dock'), axis: 'y', dir: 1,
        distance: () => $('#dock').offsetHeight + 16,
        initial: state.bottomCollapsed ? 0 : 1,
        onProgress: bindHandle($('#bottom-handle'), 'bottom', $('#bottom-collapse')),
      }),
      drawer: new M.Panel({
        el: $('#drawer'), axis: 'y', dir: 1, distance: 64,
        initial: (state.marketDrawerOpen && !state.bottomCollapsed) ? 1 : 0,
        onProgress: () => { if (window.GlassFX) window.GlassFX.markDirty(); },
      }),
      flyout: new M.Panel({
        el: $('#agency-flyout'), axis: 'x', dir: -1, distance: 18,
        initial: 0,
        onProgress: p => {
          const el = $('#agency-flyout');
          el.style.opacity = p.toFixed(3);
          el.style.visibility = p > 0.01 ? 'visible' : 'hidden';
          el.style.pointerEvents = p > 0.5 ? 'auto' : 'none';
          if (window.GlassFX) window.GlassFX.markDirty();
        },
      }),
      subpanel: new M.Panel({
        el: $('#rp-subpanel'), axis: 'x', dir: 1, distance: 28,
        initial: 0,
        onProgress: p => {
          const el = $('#rp-subpanel');
          el.style.opacity = p.toFixed(3);
          el.style.visibility = p > 0.01 ? 'visible' : 'hidden';
          el.style.pointerEvents = p > 0.5 ? 'auto' : 'none';
          // 右栏是否显示子内容只跟右侧副栏动画走，不能跟左侧机构浮层走：
          // 关闭左侧浮层时若误删 subpanel-open，右栏的旧列表和副栏会同时露出重叠。
          $('#right-panel').classList.toggle('subpanel-open', p > 0.01);
          if (window.GlassFX) window.GlassFX.markDirty();
        },
      }),
    };
    // 底部抽屉不再支持拖拽/滑动收回（会与抽屉内按钮冲突），只保留点击手柄或关闭按钮收起
    dragDetaches = [];
    // 左右侧栏：展开时从内侧边缘拖拽把手拖出收起；收起后可从边缘把手（地区/数据）拖出展开。
    // 方向由 panel.axis='x' 与 panel.dir 自动映射：左栏向左收/向右展，右栏向右收/向左展。
    const bindSideDrag = (handle, panel, key) => {
      if (!handle) return;
      dragDetaches.push(M.attachDrag({
        handle, panel,
        onState: open => {
          const collapsed = !open;
          if (state[key] !== collapsed) { state[key] = collapsed; update(); }
        },
      }));
    };
    bindSideDrag($('#left-drag'), panels.left, 'leftCollapsed');
    bindSideDrag($('#left-handle'), panels.left, 'leftCollapsed');
    bindSideDrag($('#right-drag'), panels.right, 'rightCollapsed');
    bindSideDrag($('#right-handle'), panels.right, 'rightCollapsed');
    window.addEventListener('pagehide', e => {
      if (!e.persisted) { dragDetaches.forEach(fn => fn && fn()); dragDetaches = []; } // 卸载清理监听
    });
    syncMotion();
  }

  /* state → 各面板弹簧目标（只读 state，不改 state）；收起内容用 inert 处理不可聚焦 */
  function syncMotion() {
    if (!panels) return;
    const drawerVisible = state.marketDrawerOpen && !state.bottomCollapsed;
    const capitalVisible = !state.leftCollapsed && !state.flyoutCountry && !state.dataCardCollapsed;
    panels.capital.setTarget(capitalVisible);
    panels.left.setTarget(!state.leftCollapsed);
    panels.right.setTarget(!state.rightCollapsed && !state.compareMode);
    panels.dock.setTarget(!state.bottomCollapsed);
    panels.drawer.setTarget(drawerVisible);
    panels.flyout.setTarget(!!state.flyoutCountry && !state.leftCollapsed);
    panels.subpanel.setTarget(!!state.subpanel && !state.rightCollapsed);
    $('#left-panel').inert = state.leftCollapsed;
    $('#right-panel').inert = state.rightCollapsed || state.compareMode;
    $('#dock').inert = state.bottomCollapsed;
    $('#drawer').inert = !drawerVisible;
    $('#agency-flyout').inert = !state.flyoutCountry || state.leftCollapsed;
    $('#rp-subpanel').inert = !state.subpanel || state.rightCollapsed;
    $('#rp-scroll').inert = !!state.subpanel || state.rightCollapsed;
    const capitalEl = $('#capital-card');
    if (capitalEl) {
      capitalEl.inert = !capitalVisible;
      capitalEl.setAttribute('aria-hidden', String(!capitalVisible));
    }
  }

  /* ---------- 启动 ---------- */

  if (setupMobileGate()) {
    document.documentElement.classList.add('boot-done'); // 手机端直接显示提示页，收起加载遮罩
    return;
  }
  const initialHashView = applyHashView();
  applyFavoritesToQuery();
  buildTop(); buildSearch(); buildLeft(); buildLegend(); buildCapitalCard(); buildDock(); buildDrawer(); bindChrome(); bindReleaseTranslation();
  refreshFavoritesUI(); renderCompare();
  setupMotion();
  /* 第二段加载动画：等所有热点节点完成入场动画、玻璃折射/热点反射层至少绘制一帧后再淡出遮罩 */
  function revealAfterHotspots() {
    const finish = () => document.documentElement.classList.add('boot-done');
    const dots = [...document.querySelectorAll('g.node .node-dot, g.node .node-halo')];
    if (!dots.length) { requestAnimationFrame(() => requestAnimationFrame(finish)); return; }
    const playAnim = new Promise(resolve => {
      if (typeof dots[0].getAnimations !== 'function') { setTimeout(resolve, 1700); return; }
      const anims = [];
      dots.forEach(el => { el.getAnimations().forEach(a => anims.push(a)); });
      if (!anims.length) { resolve(); return; }
      Promise.all(anims.map(a => a.finished.catch(() => {}))).then(resolve);
    });
    // 兜底超时，避免异常动画让加载遮罩长期停留
    const failSafe = new Promise(resolve => setTimeout(resolve, 2600));
    Promise.race([playAnim, failSafe]).then(() => {
      if (window.GlassFX) { try { window.GlassFX.markDirty(); } catch (_) {} }
      // 等玻璃折射 + 热点光晕反射层完成下一帧绘制后再显露页面
      requestAnimationFrame(() => requestAnimationFrame(finish));
    });
  }

  window.MapView.init({ onSelect: selectEntity })
    .then(() => {
      update();
      revealAfterHotspots();
      if (initialHashView.hasCountry) window.MapView.flyTo(state.selected);
    })
    .catch(err => {
      console.error(err);
      document.documentElement.classList.add('boot-done');
      const el = $('#fatal');
      el.hidden = false;
      el.innerHTML = '地图数据加载失败。<br>请通过本地服务器打开页面（运行 serve.ps1 后访问 http://localhost:8099/），不要直接双击 index.html。';
    });
  window.addEventListener('hashchange', () => {
    applyHashView();
    update();
    if (window.MapView) window.MapView.flyTo(state.selected);
  });
})();
