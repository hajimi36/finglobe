/* ============================================================
 * FinGlobe v4.1 · 官方发布热度版数据
 * 不再包含任何资金流向 / 示意资金数据。
 * 数据来自站点现有的官方公开数据文件（window.SOURCES_DATA / RELEASES_DATA /
 * SOCIAL_DATA / MARKET_DATA），以 12 个金融中心所在国家/地区聚合：
 *   - 官方发布：按 24H / 7D / 30D 窗口统计 RELEASES_DATA.items
 *   - 覆盖官方来源：SOURCES_DATA.items 中属于该国家/地区的机构数
 *   - 发布节奏：窗口内按小时/天分箱的发布数量
 * 统计基准时间取 RELEASES_DATA.updated_at（按北京时间解析），
 * 因此结果稳定、不随打开页面的时刻漂移。
 * ============================================================ */
window.FG_DATA = (() => {
  const SRC = window.SOURCES_DATA || { items: [] };
  const REL = window.RELEASES_DATA || { items: [] };
  const SOCIAL = window.SOCIAL_DATA || { countries: [] };
  const MKT = window.MARKET_DATA || { quotes: [] };

  const SOURCES = Array.isArray(SRC.items) ? SRC.items : [];
  const RELEASES = Array.isArray(REL.items) ? REL.items : [];
  const QUOTES = Array.isArray(MKT.quotes) ? MKT.quotes : [];

  const periods = {
    '24H': { label: '24H', hours: 24, bins: 24, releaseLabel: '24H 官方发布', sparkLabel: '累计发布 · 24H' },
    '7D':  { label: '7D',  hours: 168, bins: 7,  releaseLabel: '7日官方发布',  sparkLabel: '累计发布 · 7D' },
    '30D': { label: '30D', hours: 720, bins: 30, releaseLabel: '30日官方发布', sparkLabel: '累计发布 · 30D' },
  };

  // open / close：当地时间的分钟数；仅周一至周五视为交易日。
  // iso：该金融中心所在国家/地区的官方数据 ISO（用于聚合官方来源与官方发布）。
  const hubs = [
    { id: 'ny',        name: '纽约',     en: 'New York',   lon: -74.01,  lat: 40.71,  tz: 'America/New_York',    open: 570, close: 960,  iso: '840', label: { dx: 11,  dy: -9,  align: 'left',  show: true } },
    { id: 'london',    name: '伦敦',     en: 'London',     lon: -0.13,   lat: 51.51,  tz: 'Europe/London',       open: 480, close: 990,  iso: '826', label: { dx: -11, dy: -10, align: 'right', show: true } },
    { id: 'frankfurt', name: '法兰克福', en: 'Frankfurt',  lon: 8.68,    lat: 50.11,  tz: 'Europe/Berlin',       open: 540, close: 1050, iso: '276', label: { dx: 11,  dy: -8,  align: 'left',  show: true } },
    { id: 'zurich',    name: '苏黎世',   en: 'Zürich',     lon: 8.54,    lat: 47.37,  tz: 'Europe/Zurich',       open: 540, close: 1050, iso: '756', label: { dx: -11, dy: 12,  align: 'right', show: false } },
    { id: 'dubai',     name: '迪拜',     en: 'Dubai',      lon: 55.27,   lat: 25.20,  tz: 'Asia/Dubai',          open: 600, close: 900,  iso: '784', label: { dx: 11,  dy: 5,   align: 'left',  show: true } },
    { id: 'mumbai',    name: '孟买',     en: 'Mumbai',     lon: 72.88,   lat: 19.08,  tz: 'Asia/Kolkata',        open: 555, close: 930,  iso: '356', label: { dx: -11, dy: 8,   align: 'right', show: true } },
    { id: 'singapore', name: '新加坡',   en: 'Singapore',  lon: 103.82,  lat: 1.35,   tz: 'Asia/Singapore',      open: 540, close: 1020, iso: '702', label: { dx: -11, dy: 12,  align: 'right', show: true } },
    { id: 'hongkong',  name: '香港',     en: 'Hong Kong',  lon: 114.17,  lat: 22.32,  tz: 'Asia/Hong_Kong',      open: 570, close: 960,  iso: '344', label: { dx: 12,  dy: 15,  align: 'left',  show: true } },
    { id: 'shanghai',  name: '上海',     en: 'Shanghai',   lon: 121.47,  lat: 31.23,  tz: 'Asia/Shanghai',       open: 570, close: 900,  iso: '156', label: { dx: 12,  dy: -10, align: 'left',  show: true } },
    { id: 'tokyo',     name: '东京',     en: 'Tokyo',      lon: 139.69,  lat: 35.68,  tz: 'Asia/Tokyo',          open: 540, close: 900,  iso: '392', label: { dx: 12,  dy: -8,  align: 'left',  show: true } },
    { id: 'sydney',    name: '悉尼',     en: 'Sydney',     lon: 151.21,  lat: -33.87, tz: 'Australia/Sydney',    open: 600, close: 960,  iso: '036', label: { dx: -12, dy: 12,  align: 'right', show: true } },
    { id: 'saopaulo',  name: '圣保罗',   en: 'São Paulo',  lon: -46.63,  lat: -23.55, tz: 'America/Sao_Paulo',   open: 600, close: 1020, iso: '076', label: { dx: -11, dy: 1,   align: 'right', show: true } },
  ];

  // 三个交易时段的经度带与代表城市（用于光带与开市状态）
  const sessions = [
    { id: 'asia',     name: '亚太', city: '东京', hub: 'tokyo',  band: [95, 150] },
    { id: 'europe',   name: '欧洲', city: '伦敦', hub: 'london', band: [-15, 42] },
    { id: 'americas', name: '美洲', city: '纽约', hub: 'ny',     band: [-130, -45] },
  ];

  // 底部行情快照：取自站点现有 MARKET_DATA（公开行情数据）
  const ticker = QUOTES.slice(0, 9).map(q => ({
    name: q.name,
    value: Number(q.price),
    digits: 2,
    chg: Number(q.change_pct),
  }));

  // ---------- 时间基准 ----------
  function parseReleaseTime(s) {
    const t = Date.parse(String(s || ''));
    return Number.isFinite(t) ? t : 0;
  }
  const rawUpdated = String(REL.updated_at || SRC.updated_at || '');
  let updatedAt = rawUpdated ? Date.parse(rawUpdated) : NaN;
  if (Number.isFinite(updatedAt) && !/[zZ]|[+-]\d\d:?\d\d$/.test(rawUpdated)) {
    // 数据管道按北京时间生成 updated_at；无时区时补 +08:00
    updatedAt = Date.parse(rawUpdated + '+08:00');
  }
  let latestPub = 0;
  for (const r of RELEASES) latestPub = Math.max(latestPub, parseReleaseTime(r.published_at));
  const anchor = Math.max(Number.isFinite(updatedAt) ? updatedAt : 0, latestPub);

  // ---------- 按 ISO 归集官方来源与官方发布 ----------
  const normIso = s => {
    const v = String(s || '').trim();
    if (!v) return '';
    return /^\d+$/.test(v) ? v.padStart(3, '0') : v.toUpperCase();
  };

  const sourceCountByIso = new Map();
  for (const s of SOURCES) {
    const iso = normIso(s.iso);
    if (!iso) continue;
    sourceCountByIso.set(iso, (sourceCountByIso.get(iso) || 0) + 1);
  }

  const releasesByIso = new Map();
  for (const r of RELEASES) {
    const iso = normIso(r.iso);
    if (!iso) continue;
    const t = parseReleaseTime(r.published_at);
    if (!t) continue;
    if (!releasesByIso.has(iso)) releasesByIso.set(iso, []);
    releasesByIso.get(iso).push({ t, item: r });
  }
  for (const list of releasesByIso.values()) list.sort((a, b) => b.t - a.t);

  const heatByKey = new Map(
    (Array.isArray(SOCIAL.countries) ? SOCIAL.countries : [])
      .map(c => [String(c.key), Number(c.heat || 0)])
  );

  const hubById = {};
  const maxReleases = {};
  for (const p of Object.keys(periods)) maxReleases[p] = 1;

  for (const h of hubs) {
    hubById[h.id] = h;
    const iso = normIso(h.iso);
    const list = releasesByIso.get(iso) || [];
    h.sources = sourceCountByIso.get(iso) || 0;
    h.heat = heatByKey.get('c:' + iso) || 0;
    h.releases = {};
    h.series = {};
    h.latest = list.length ? list[0].item : null;

    for (const [p, cfg] of Object.entries(periods)) {
      const span = cfg.hours * 3600e3;
      const start = anchor - span;
      const inWindow = list.filter(x => x.t >= start && x.t <= anchor + 300000);
      h.releases[p] = inWindow.length;
      const arr = new Array(cfg.bins).fill(0);
      const binMs = span / cfg.bins;
      for (const x of inWindow) {
        let i = Math.floor((x.t - start) / binMs);
        if (i < 0) i = 0;
        if (i >= cfg.bins) i = cfg.bins - 1;
        arr[i]++;
      }
      h.series[p] = arr;
      if (h.releases[p] > maxReleases[p]) maxReleases[p] = h.releases[p];
    }
  }

  const hubTotals = {};
  for (const p of Object.keys(periods)) {
    hubTotals[p] = hubs.reduce((sum, h) => sum + h.releases[p], 0);
  }

  const countryCount = new Set(
    SOURCES.filter(s => s.country && s.country !== '国际组织').map(s => s.country)
  ).size;

  const fmtDate = t => {
    if (!Number.isFinite(t) || !t) return '—';
    const d = new Date(t + 8 * 3600e3);
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  };

  return {
    periods,
    hubs,
    hubById,
    sessions,
    ticker,
    hubTotals,
    maxReleases,
    meta: {
      sources: SOURCES.length,
      countries: countryCount,
      intl: SOURCES.filter(s => s.type === 'international').length,
      releases: RELEASES.length,
      anchor,
      updatedText: fmtDate(updatedAt),
      updatedDate: String(REL.updated_at || SRC.updated_at || '').slice(0, 10),
    },
  };
})();
