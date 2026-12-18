/* FinGlobe · 官方来源目录渲染 */
(() => {
  const DATA = window.SOURCES_DATA || { items: [] };
  const ITEMS = Array.isArray(DATA.items) ? DATA.items : [];
  const $ = s => document.querySelector(s);

  const TYPE_LABEL = {
    international: '国际组织',
    statistics: '统计机构',
    'central-bank': '中央银行',
    policy: '政策/法规',
    regulator: '监管机构',
  };
  const TYPE_FOCUS = {
    international: '国际统计、政策研究与公开数据',
    statistics: '官方统计、指标与数据发布',
    'central-bank': '货币政策、利率、汇率与金融统计',
    policy: '政策文件、法律法规与政府公告',
    regulator: '监管规则、执法与市场公告',
  };
  const REGION_LABEL = {
    global: '全球',
    asia: '亚洲',
    europe: '欧洲',
    africa: '非洲',
    'north-america': '北美洲',
    'south-america': '南美洲',
    oceania: '大洋洲',
  };
  const TYPE_ORDER = ['international', 'statistics', 'central-bank', 'policy', 'regulator'];
  const REGION_ORDER = ['global', 'asia', 'europe', 'africa', 'north-america', 'south-america', 'oceania'];
  const SEARCH_ALIASES = {
    '上交所': ['上海证券交易所', 'shanghai stock exchange'],
    '深交所': ['深圳证券交易所', 'shenzhen stock exchange'],
    '北交所': ['北京证券交易所', 'beijing stock exchange'],
    '纽交所': ['纽约证券交易所', 'new york stock exchange'],
    '伦交所': ['伦敦证券交易所', 'london stock exchange'],
    '东交所': ['东京证券交易所', 'tokyo stock exchange'],
    '澳交所': ['澳大利亚证券交易所', 'australian securities exchange'],
    '德交所': ['法兰克福证券交易所', 'frankfurt stock exchange', 'börse frankfurt'],
  };

  const state = { q: '', type: 'all', region: 'all' };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function safeHref(url) {
    try {
      const u = new URL(String(url || ''), window.location.href);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '#';
    } catch (_) {
      return '#';
    }
  }

  function matches(item) {
    if (state.type !== 'all' && item.type !== state.type) return false;
    if (state.region !== 'all' && item.region !== state.region) return false;
    if (!state.q) return true;
    const haystack = [
      item.name, item.name_en, item.country, item.language,
      item.abbr || '', item.city || '',
      TYPE_LABEL[item.type] || '', REGION_LABEL[item.region] || '',
    ].join(' ').toLowerCase();
    if (haystack.includes(state.q)) return true;
    for (const [alias, terms] of Object.entries(SEARCH_ALIASES)) {
      if (!state.q.includes(alias) && !alias.includes(state.q)) continue;
      if (terms.some(term => haystack.includes(term.toLowerCase()))) return true;
    }
    return false;
  }

  function chip(label, value, current, kind) {
    return `<button type="button" class="src-chip" data-${kind}="${esc(value)}" aria-pressed="${value === current}">${esc(label)}</button>`;
  }

  function setupFilters() {
    const types = TYPE_ORDER.filter(t => ITEMS.some(i => i.type === t));
    const regions = REGION_ORDER.filter(r => ITEMS.some(i => i.region === r));
    $('#src-type-filters').innerHTML =
      chip('全部', 'all', state.type, 'type') +
      types.map(t => chip(TYPE_LABEL[t] || t, t, state.type, 'type')).join('');
    $('#src-region-filters').innerHTML =
      chip('全部', 'all', state.region, 'region') +
      regions.map(r => chip(REGION_LABEL[r] || r, r, state.region, 'region')).join('');
    $('#src-type-filters').addEventListener('click', e => {
      const btn = e.target.closest('[data-type]');
      if (!btn) return;
      state.type = btn.dataset.type;
      refreshFilterButtons();
      render();
    });
    $('#src-region-filters').addEventListener('click', e => {
      const btn = e.target.closest('[data-region]');
      if (!btn) return;
      state.region = btn.dataset.region;
      refreshFilterButtons();
      render();
    });
  }

  function refreshFilterButtons() {
    document.querySelectorAll('#src-type-filters [data-type]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.type === state.type));
    });
    document.querySelectorAll('#src-region-filters [data-region]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.region === state.region));
    });
  }

  function render() {
    const list = ITEMS.filter(matches);
    $('#src-grid').innerHTML = list.map(item => {
      const typeLabel = TYPE_LABEL[item.type] || '官方来源';
      const regionLabel = REGION_LABEL[item.region] || '';
      const placeLabel = [item.city, item.country].filter(Boolean).join(' · ');
      return `<a class="src-card" href="${esc(safeHref(item.url))}" target="_blank" rel="noopener noreferrer">
        <div class="src-card-top">
          <span class="src-type src-type-${esc(item.type)}">${esc(typeLabel)}</span>
          <span class="src-region">${esc(placeLabel)}${regionLabel ? ' · ' + esc(regionLabel) : ''}</span>
        </div>
        <h2 class="src-name">${esc(item.name)}${item.abbr ? `（${esc(item.abbr)}）` : ''}</h2>
        <p class="src-en">${esc(item.name_en || '')}</p>
        <p class="src-focus">${esc(TYPE_FOCUS[item.type] || '官方公开信息入口')}</p>
        <div class="src-foot">
          <span>${esc(item.language || '')}</span>
          <span class="go">访问官网 ↗</span>
        </div>
      </a>`;
    }).join('');
    $('#src-empty').hidden = list.length !== 0;
    $('#src-meta').textContent = `共 ${ITEMS.length} 个官方来源 · 当前显示 ${list.length} 个${DATA.updated_at ? ' · 目录整理于 ' + DATA.updated_at : ''}`;
  }

  if (!ITEMS.length) {
    $('#src-note').textContent = '来源目录数据尚未生成，请先运行 pipeline/build_sources.py。';
    $('#src-empty').hidden = false;
    return;
  }

  $('#src-updated').textContent = DATA.updated_at || '—';
  $('#src-note').textContent = DATA.note || '';
  setupFilters();
  $('#src-search').addEventListener('input', e => {
    state.q = e.target.value.trim().toLowerCase();
    render();
  });
  render();
})();
