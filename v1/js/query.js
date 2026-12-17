/* ============================================================
 * FinGlobe 官方数据查询层
 * - 指标：官方发布数 / 官方来源覆盖数 / 最近更新时间
 * - 筛选：发布类型 kind（政策/数据/新闻），机构类型 source.type
 * - 所有地图节点与右栏列表共用同一份筛选结果
 * ============================================================ */
window.FGQuery = (() => {
  const SRC = window.SOURCES_DATA || { items: [] };
  const REL = window.RELEASES_DATA || { items: [] };
  const SOURCES = Array.isArray(SRC.items) ? SRC.items : [];
  const RELEASES = Array.isArray(REL.items) ? REL.items : [];
  const SOURCE_BY_ID = new Map(SOURCES.map(s => [s.id, s]));
  const SOURCE_KINDS = new Map();
  for (const r of RELEASES) {
    if (!r.source_id || !r.kind) continue;
    let set = SOURCE_KINDS.get(r.source_id);
    if (!set) { set = new Set(); SOURCE_KINDS.set(r.source_id, set); }
    set.add(r.kind);
  }

  const METRICS = [
    { value: 'releases', label: '官方发布数' },
    { value: 'sources', label: '官方来源覆盖数' },
    { value: 'updated', label: '最近更新时间' },
  ];
  const KINDS = [
    { value: 'all', label: '全部' },
    { value: 'policy', label: '政策' },
    { value: 'data', label: '数据' },
    { value: 'news', label: '新闻' },
  ];
  const SOURCE_TYPES = [
    { value: 'all', label: '全部' },
    { value: 'central-bank', label: '央行' },
    { value: 'regulator', label: '监管' },
    { value: 'statistics', label: '统计' },
    { value: 'policy', label: '政策法规' },
    { value: 'international', label: '国际组织' },
  ];
  const WINDOWS = [
    { value: 'all', label: '全部' },
    { value: '24H', label: '24H' },
    { value: '7D', label: '7D' },
    { value: '30D', label: '30D' },
  ];

  const state = { metric: 'releases', kind: 'all', sourceType: 'all', window: 'all' };
  const listeners = new Set();

  function sourceCountryKey(s) {
    if (s.country === '国际组织') return 'intl';
    if (s.country === '欧盟') return 'c:eu';
    if (s.iso) return 'c:' + String(s.iso).padStart(3, '0');
    return 'c:name:' + s.country;
  }
  function releaseCountryKey(r) {
    const s = SOURCE_BY_ID.get(r.source_id);
    if (s) return sourceCountryKey(s);
    return r.iso ? 'c:' + String(r.iso).padStart(3, '0') : '';
  }
  function sourcePass(s) {
    if (state.sourceType !== 'all' && s.type !== state.sourceType) return false;
    if (state.kind !== 'all' || state.window !== 'all') {
      if (!RELEASES.some(r => r.source_id === s.id && releaseInScope(r))) return false;
    }
    return true;
  }
  function releasePass(r) {
    if (!releaseInScope(r)) return false;
    if (state.sourceType === 'all') return true;
    const s = SOURCE_BY_ID.get(r.source_id);
    return !!s && s.type === state.sourceType;
  }
  function sources() { return SOURCES.filter(sourcePass); }
  function releases() { return RELEASES.filter(releasePass); }

  const ANCHOR = (() => {
    const raw = REL.updated_at;
    if (!raw) return Date.now();
    const hasZone = /(?:Z|[+-]\d\d:?\d\d)$/.test(raw);
    const t = Date.parse(hasZone ? raw : raw + '+08:00');
    return Number.isFinite(t) ? t : Date.now();
  })();

  const WINDOW_HOURS = { '24H': 24, '7D': 168, '30D': 720 };
  function releaseInScope(r) {
    if (state.kind !== 'all' && r.kind !== state.kind) return false;
    if (state.window !== 'all') {
      const hours = WINDOW_HOURS[state.window];
      if (!hours) return false;
      const ts = Date.parse(r.published_at || '');
      if (!Number.isFinite(ts) || ts < ANCHOR - hours * 3600e3) return false;
    }
    return true;
  }

  function fmtBeijing(ts) {
    if (!Number.isFinite(ts)) return '';
    const d = new Date(ts + 8 * 3600e3);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  }

  function countryMetrics() {
    const map = new Map();
    function ensure(key, s) {
      let m = map.get(key);
      if (!m) {
        m = { key, name: s.country, iso: s.iso || '', region: s.region || 'global', sources: 0, releases: 0, latestTs: null, recent: [] };
        map.set(key, m);
      }
      return m;
    }
    // 先为全部有官方来源的国家/地区建立节点；不因筛选而丢失地理底子
    for (const s of SOURCES) ensure(sourceCountryKey(s), s);
    const activeSources = sources();
    for (const s of activeSources) ensure(sourceCountryKey(s), s).sources += 1;
    const activeReleases = releases();
    for (const r of activeReleases) {
      const key = releaseCountryKey(r);
      if (!key) continue;
      let m = map.get(key);
      if (!m) m = ensure(key, { country: r.country || '未知地区', iso: r.iso || '', region: r.region || 'global' });
      m.releases += 1;
      m.recent.push(r);
      const ts = Date.parse(r.published_at || '');
      if (Number.isFinite(ts) && (!m.latestTs || ts > m.latestTs)) m.latestTs = ts;
    }
    for (const m of map.values()) {
      m.recent.sort((a, b) => Date.parse(b.published_at || '') - Date.parse(a.published_at || ''));
      m.recent = m.recent.slice(0, 3);
      m.latestRel = m.recent[0] || null;
      m.ageDays = m.latestTs ? Math.max(0, (ANCHOR - m.latestTs) / 86400000) : null;
      m.latestText = m.latestTs ? fmtBeijing(m.latestTs) : '';
    }
    return map;
  }

  function summary() {
    const activeSources = sources();
    const activeReleases = releases();
    let latestTs = null;
    for (const r of activeReleases) {
      const ts = Date.parse(r.published_at || '');
      if (Number.isFinite(ts) && (!latestTs || ts > latestTs)) latestTs = ts;
    }
    const countrySet = new Set();
    for (const s of activeSources) {
      if (s.country && s.country !== '国际组织') countrySet.add(s.country);
    }
    return {
      sourceCount: activeSources.length,
      releaseCount: activeReleases.length,
      countryCount: countrySet.size,
      intlCount: activeSources.filter(s => s.type === 'international').length,
      latestTs,
      latestText: latestTs ? fmtBeijing(latestTs) : '',
      anchor: ANCHOR,
    };
  }

  function get() { return { ...state }; }

  function set(patch) {
    if (!patch) return;
    let changed = false;
    if (patch.metric && METRICS.some(o => o.value === patch.metric) && patch.metric !== state.metric) {
      state.metric = patch.metric; changed = true;
    }
    if (patch.kind && KINDS.some(o => o.value === patch.kind) && patch.kind !== state.kind) {
      state.kind = patch.kind; changed = true;
    }
    if (patch.sourceType && SOURCE_TYPES.some(o => o.value === patch.sourceType) && patch.sourceType !== state.sourceType) {
      state.sourceType = patch.sourceType; changed = true;
    }
    if (patch.window && WINDOWS.some(o => o.value === patch.window) && patch.window !== state.window) {
      state.window = patch.window; changed = true;
    }
    if (changed) {
      const snap = get();
      for (const fn of [...listeners]) {
        try { fn(snap); } catch (err) { console.error(err); }
      }
    }
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function labelOf(options, value) {
    const hit = options.find(o => o.value === value);
    return hit ? hit.label : value;
  }

  return {
    get, set, subscribe, sources, releases, countryMetrics, summary,
    sourcePass,
    sourceCountryKey, releaseCountryKey,
    METRICS, KINDS, SOURCE_TYPES, WINDOWS, labelOf,
  };
})();
