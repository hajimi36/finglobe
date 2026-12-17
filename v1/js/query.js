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

  const state = { metric: 'releases', kind: 'all', sourceType: 'all', window: 'all', favoritesOnly: false };
  const listeners = new Set();
  const favoritePlaces = new Set();
  const favoriteSources = new Set();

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
  function isFavoriteSource(s) {
    if (!s) return false;
    return favoritePlaces.has(sourceCountryKey(s)) || favoriteSources.has(s.id);
  }
  function sourcePass(s) {
    if (state.sourceType !== 'all' && s.type !== state.sourceType) return false;
    if (state.favoritesOnly && !isFavoriteSource(s)) return false;
    if (state.kind !== 'all' || state.window !== 'all') {
      if (!RELEASES.some(r => r.source_id === s.id && releaseInScope(r))) return false;
    }
    return true;
  }
  function coverageSourcePass(s) {
    if (state.sourceType !== 'all' && s.type !== state.sourceType) return false;
    if (state.favoritesOnly && !isFavoriteSource(s)) return false;
    return true;
  }
  function releasePass(r) {
    if (!releaseInScope(r)) return false;
    const s = SOURCE_BY_ID.get(r.source_id);
    if (state.sourceType !== 'all' && (!s || s.type !== state.sourceType)) return false;
    if (state.favoritesOnly && !isFavoriteSource(s)) return false;
    return true;
  }
  function releaseScopePass(r) {
    if (state.kind !== 'all' && r.kind !== state.kind) return false;
    const s = SOURCE_BY_ID.get(r.source_id);
    if (state.sourceType !== 'all' && (!s || s.type !== state.sourceType)) return false;
    if (state.favoritesOnly && !isFavoriteSource(s)) return false;
    return true;
  }
  function sources() { return SOURCES.filter(sourcePass); }
  function coverageSources() { return SOURCES.filter(coverageSourcePass); }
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

  // 趋势只在当前筛选范围有足够历史时比较：上期 = 当前窗口之前等长的一段
  let trendMemo = { key: '', value: null };
  function trendData() {
    const key = `${state.kind}|${state.sourceType}|${state.window}`;
    if (trendMemo.key === key && trendMemo.value) return trendMemo.value;
    const hours = WINDOW_HOURS[state.window] || 0;
    const value = {
      window: state.window, hours,
      prevStart: hours ? ANCHOR - 2 * hours * 3600e3 : null,
      prevEnd: hours ? ANCHOR - hours * 3600e3 : null,
      globalComplete: false, globalPrevReleases: 0, globalPrevSources: 0, globalPrevLatestTs: null,
      byKey: new Map(),
    };
    if (!hours) { trendMemo = { key, value }; return value; }

    const previousSources = new Set();
    let prevLatest = null;
    for (const r of RELEASES) {
      if (!releaseScopePass(r)) continue;
      const ts = Date.parse(r.published_at || '');
      if (!Number.isFinite(ts)) continue;
      const key = releaseCountryKey(r);
      if (!key) continue;
      let b = value.byKey.get(key);
      if (!b) {
        b = { earliest: Infinity, prevReleases: 0, prevSourceSet: new Set(), prevLatestTs: null };
        value.byKey.set(key, b);
      }
      if (ts < b.earliest) b.earliest = ts;
      if (ts >= value.prevStart && ts < value.prevEnd) {
        b.prevReleases += 1;
        b.prevSourceSet.add(r.source_id);
        if (!b.prevLatestTs || ts > b.prevLatestTs) b.prevLatestTs = ts;
        value.globalPrevReleases += 1;
        previousSources.add(r.source_id);
        if (!prevLatest || ts > prevLatest) prevLatest = ts;
      }
    }
    const globalEarliest = Math.min(...[...value.byKey.values()].map(b => b.earliest).filter(Number.isFinite));
    value.globalComplete = Number.isFinite(globalEarliest) && globalEarliest <= value.prevStart;
    value.globalPrevSources = previousSources.size;
    value.globalPrevLatestTs = prevLatest;
    for (const b of value.byKey.values()) {
      b.complete = Number.isFinite(b.earliest) && b.earliest <= value.prevStart;
      b.prevSources = b.prevSourceSet.size;
      delete b.prevSourceSet;
    }
    trendMemo = { key, value };
    return value;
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
        m = { key, name: s.country, iso: s.iso || '', region: s.region || 'global', sources: 0, coverage: 0, releases: 0, latestTs: null, recent: [] };
        map.set(key, m);
      }
      return m;
    }
    // 先为全部有官方来源的国家/地区建立节点；不因筛选而丢失地理底子（“只看关注”除外）
    for (const s of SOURCES) {
      if (state.favoritesOnly && !isFavoriteSource(s)) continue;
      const m = ensure(sourceCountryKey(s), s);
      if (coverageSourcePass(s)) m.coverage += 1;
    }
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
    const favoriteCountryKeys = new Set();
    for (const id of favoriteSources) {
      const s = SOURCE_BY_ID.get(id);
      if (s) favoriteCountryKeys.add(sourceCountryKey(s));
    }
    for (const m of map.values()) {
      m.recent.sort((a, b) => Date.parse(b.published_at || '') - Date.parse(a.published_at || ''));
      m.recent = m.recent.slice(0, 3);
      m.latestRel = m.recent[0] || null;
      m.ageDays = m.latestTs ? Math.max(0, (ANCHOR - m.latestTs) / 86400000) : null;
      m.latestText = m.latestTs ? fmtBeijing(m.latestTs) : '';
      const trend = trendData();
      const b = trend.byKey.get(m.key);
      if (trend.hours) {
        const available = !!trend.globalComplete;
        m.trend = {
          available, hours: trend.hours,
          releaseDelta: available ? m.releases - (b ? b.prevReleases : 0) : null,
          sourceDelta: available ? m.sources - (b ? b.prevSources : 0) : null,
          latestDeltaDays: available && m.latestTs && b && b.prevLatestTs
            ? (m.latestTs - b.prevLatestTs) / 86400000
            : null,
        };
      } else {
        m.trend = null;
      }
      m.favorite = favoritePlaces.has(m.key) || favoriteCountryKeys.has(m.key);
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
    const t = trendData();
    let trend = null;
    if (t.hours) {
      const available = !!t.globalComplete;
      trend = {
        available, hours: t.hours,
        releaseDelta: available ? activeReleases.length - t.globalPrevReleases : null,
        sourceDelta: available ? activeSources.length - t.globalPrevSources : null,
        latestDeltaDays: available && latestTs && t.globalPrevLatestTs
          ? (latestTs - t.globalPrevLatestTs) / 86400000
          : null,
      };
    }
    return {
      sourceCount: activeSources.length,
      coverageSourceCount: coverageSources().length,
      releaseCount: activeReleases.length,
      countryCount: countrySet.size,
      intlCount: activeSources.filter(s => s.type === 'international').length,
      latestTs,
      latestText: latestTs ? fmtBeijing(latestTs) : '',
      anchor: ANCHOR,
      trend,
    };
  }

  function batchInfo() {
    const b = REL.batch;
    const count = b && b.new_count != null ? Number(b.new_count) : NaN;
    let previousText = '';
    if (b && b.previous_updated_at) {
      const raw = String(b.previous_updated_at);
      const hasZone = /(?:Z|[+-]\d\d:?\d\d)$/.test(raw);
      const ts = Date.parse(hasZone ? raw : raw + '+08:00');
      previousText = Number.isFinite(ts) ? fmtBeijing(ts) : '';
    }
    return {
      available: !!b && Number.isFinite(count),
      newCount: Number.isFinite(count) ? count : null,
      countries: b && Array.isArray(b.countries) ? b.countries.filter(Boolean) : [],
      sources: b && Array.isArray(b.sources) ? b.sources.filter(Boolean) : [],
      updatedTs: ANCHOR,
      updatedText: fmtBeijing(ANCHOR),
      previousUpdatedText: previousText,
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
    if (changed) notify();
  }
  function notify() {
    const snap = get();
    for (const fn of [...listeners]) {
      try { fn(snap); } catch (err) { console.error(err); }
    }
  }
  function replaceFavoriteSet(target, values) {
    const next = new Set((values || []).map(String));
    if (next.size === target.size && [...next].every(v => target.has(v))) return false;
    target.clear();
    for (const v of next) target.add(v);
    return true;
  }
  function setFavorites(patch) {
    if (!patch) return;
    let changed = false;
    if (patch.places !== undefined) changed = replaceFavoriteSet(favoritePlaces, patch.places) || changed;
    if (patch.sources !== undefined) changed = replaceFavoriteSet(favoriteSources, patch.sources) || changed;
    if (typeof patch.only === 'boolean' && patch.only !== state.favoritesOnly) {
      state.favoritesOnly = patch.only;
      changed = true;
    }
    if (changed) notify();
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
    get, set, setFavorites, subscribe, sources, coverageSources, releases, countryMetrics, summary, batch: batchInfo,
    sourcePass,
    sourceCountryKey, releaseCountryKey,
    METRICS, KINDS, SOURCE_TYPES, WINDOWS, labelOf,
  };
})();
