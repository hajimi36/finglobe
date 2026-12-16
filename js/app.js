/* ============================================================
 * Finglobe 主逻辑：单一 state 驱动所有 UI
 * state = { selected, marketDrawerOpen, marketType, marketRegion, timeRange,
 *           leftCollapsed, rightCollapsed, bottomCollapsed, eventId }
 * 右栏只能收起/展开（rightCollapsed），没有“关闭”操作
 * 地图视角 / 左栏高亮 / 右栏内容 / 底栏 / 市场抽屉全部由它派生
 *
 * 数据来源：
 * - 真实新闻（data/news.js → window.NEWS_DATA）：热点事件榜 / 事件分析 / 图例 / 时段
 * - 真实行情（data/market.js → window.MARKET_DATA）：实时指数、市场涨跌家数
 * - 经济指标与部分市场表格为示例数据（js/data.js → window.FG，标注“示例数据”）
 * ============================================================ */
(() => {
  const D = window.FG;
  const $ = s => document.querySelector(s);

  const NEWS = window.NEWS_DATA || { items: [] };
  const MKT = window.MARKET_DATA || { quotes: [] };
  const NEWS_ITEMS = (NEWS.items || []).filter(it => it && it.region && typeof it.region.lat === 'number' && typeof it.region.lng === 'number');
  const QUOTES = MKT.quotes || [];

  const state = {
    selected: 'global',
    marketDrawerOpen: false,
    marketType: 'stock',
    marketRegion: 'global',
    timeRange: '1D',
    // 收起状态独立存放：只改可见性，不改数据状态
    leftCollapsed: false,
    rightCollapsed: false,
    bottomCollapsed: false,
    // 事件分析详情（真实新闻）：null = 显示实体概览
    eventId: null,
  };

  const ENTITY_ORDER = ['global', 'CN', 'US', 'asia', 'europe', 'africa', 'north-america', 'south-america', 'oceania'];
  const TYPE_LABEL = { global: '全球概览', country: '国家详情', continent: '大洲概览' };

  /* ---------- 真实新闻事件：国家 / 大洲归类 ---------- */

  const COUNTRY_CONT = {
    '中国': 'asia', '日本': 'asia', '韩国': 'asia', '印度': 'asia', '新加坡': 'asia', '泰国': 'asia', '越南': 'asia',
    '印度尼西亚': 'asia', '马来西亚': 'asia', '菲律宾': 'asia', '土耳其': 'asia', '沙特阿拉伯': 'asia', '伊朗': 'asia',
    '伊拉克': 'asia', '以色列': 'asia', '阿联酋': 'asia', '卡塔尔': 'asia', '巴基斯坦': 'asia', '哈萨克斯坦': 'asia',
    '中国香港': 'asia', '中国台湾': 'asia', '缅甸': 'asia', '柬埔寨': 'asia', '老挝': 'asia', '蒙古': 'asia', '朝鲜': 'asia',
    '美国': 'north-america', '加拿大': 'north-america', '墨西哥': 'north-america', '巴拿马': 'north-america', '古巴': 'north-america',
    '巴西': 'south-america', '阿根廷': 'south-america', '智利': 'south-america', '秘鲁': 'south-america', '哥伦比亚': 'south-america',
    '委内瑞拉': 'south-america', '玻利维亚': 'south-america', '乌拉圭': 'south-america',
    '英国': 'europe', '德国': 'europe', '法国': 'europe', '意大利': 'europe', '西班牙': 'europe', '荷兰': 'europe',
    '瑞士': 'europe', '瑞典': 'europe', '挪威': 'europe', '俄罗斯': 'europe', '乌克兰': 'europe', '波兰': 'europe',
    '比利时': 'europe', '奥地利': 'europe', '丹麦': 'europe', '芬兰': 'europe', '爱尔兰': 'europe', '葡萄牙': 'europe',
    '希腊': 'europe', '捷克': 'europe', '匈牙利': 'europe', '罗马尼亚': 'europe', '冰岛': 'europe', '卢森堡': 'europe',
    '埃及': 'africa', '南非': 'africa', '尼日利亚': 'africa', '肯尼亚': 'africa', '摩洛哥': 'africa', '阿尔及利亚': 'africa',
    '利比亚': 'africa', '苏丹': 'africa', '埃塞俄比亚': 'africa', '加纳': 'africa', '坦桑尼亚': 'africa',
    '澳大利亚': 'oceania', '新西兰': 'oceania', '巴布亚新几内亚': 'oceania', '斐济': 'oceania',
  };
  function contOfLatLng(lat, lng) {
    if (lat < 5 && lng > 95) return 'oceania';
    if (lng > -170 && lng < -30) return lat > 5 ? 'north-america' : 'south-america';
    if (lng >= -30 && lng < 60) return lat > 35 ? 'europe' : 'africa';
    return 'asia';
  }
  function contOfItem(it) {
    const c = it.region && it.region.country;
    if (c && COUNTRY_CONT[c]) return COUNTRY_CONT[c];
    return contOfLatLng(it.region ? it.region.lat : 0, it.region ? it.region.lng : 0);
  }
  function eventsFor(id) {
    let list = NEWS_ITEMS;
    if (id === 'CN') list = NEWS_ITEMS.filter(d => d.region.country === '中国');
    else if (id === 'US') list = NEWS_ITEMS.filter(d => d.region.country === '美国');
    else if (id !== 'global') list = NEWS_ITEMS.filter(d => contOfItem(d) === id);
    return list.slice().sort((a, b) => (b.heat || 0) - (a.heat || 0));
  }
  const HEAT_LABEL = ['平静', '关注', '低热', '升温', '高热'];
  function heatBadge(d) {
    const lv = Math.min(4, Math.max(1, d.heat_level || 1));
    return `<span class="heat-badge h${lv}">${HEAT_LABEL[lv]} ${Math.round(d.heat || 0)}</span>`;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  // 真实指数 → 当前 5 个地区（用于点击卡片定位）
  const QUOTE_REGION = {
    '000001': 'CN', '399001': 'CN', '399006': 'CN', '000300': 'CN', '000688': 'CN', 'HSI': 'CN',
    'NDX': 'US', 'DJIA': 'US', 'SPX': 'US', 'GDAXI': 'europe', 'N225': 'asia',
  };

  /* ---------- 手机端拦截：不初始化地图/图表/数据请求 ---------- */

  function setupMobileGate() {
    const coarse = window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 768;
    const mobileUA = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    if (!coarse && !mobileUA) return false;
    const gate = document.createElement('div');
    gate.id = 'mobile-gate';
    gate.innerHTML = `
      <div class="gate-card glass glass-strong glass-plain">
        <div class="gate-logo"><span class="brand-dot"></span><strong>Finglobe</strong></div>
        <p>Finglobe 为桌面端设计，手机端暂不支持完整交互。请在电脑浏览器打开以获得完整的金融数据视图。</p>
        <button id="gate-ok" class="gate-btn">我知道了</button>
      </div>`;
    document.body.appendChild(gate);
    $('#gate-ok').addEventListener('click', () => gate.classList.add('static')); // 留下静态说明页
    return true;
  }

  /* ---------- 状态变更入口 ---------- */

  function selectEntity(id) {
    state.selected = id;
    state.eventId = null;
    state.rightCollapsed = false; // 右栏收起时，点击国家/热点/左栏自动展开
    window.MapView.flyTo(id);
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
    state.marketRegion = region;
    state.selected = D.REGION_TO_ENTITY[region]; // 地图镜头 / 左栏 / 右栏同步
    state.eventId = null;
    state.rightCollapsed = false;
    window.MapView.flyTo(state.selected); // 抽屉保持展开
    update();
  }

  function setTimeRange(r) {
    state.timeRange = r;
    update();
  }

  /* ---------- 一次性构建 ---------- */

  function buildTop() {
    const g = D.ENTITIES.global;
    $('#top-stats').innerHTML = `
      <span class="chip glass-sub">全球 GDP <b class="${cls(g.gdpGrowth)}">${arrow(g.gdpGrowth)}${fmtPct(g.gdpGrowth)}</b></span>
      <span class="chip glass-sub">通胀 <b>${g.inflation.toFixed(1)}%</b></span>
      <span class="chip glass-sub">风险 <b class="risk risk-${g.risk}">${g.risk}</b></span>`;
    $('#range-tabs').innerHTML = D.RANGES.map(r =>
      `<button class="range-tab" data-range="${r}">${r}</button>`).join('');
    ensureInk($('#range-tabs'));
    $('#range-tabs').addEventListener('click', e => {
      const b = e.target.closest('.range-tab');
      if (b) setTimeRange(b.dataset.range);
    });
    // 顶栏元信息：真实新闻更新时间 / 时段 / 北京时间时钟（恢复 v3 顶栏能力）
    $('#update-time').textContent = `更新 ${fmtNewsTime(NEWS.updated_at) || D.UPDATE_TIME} · 指标为示例`;
    $('#upd-win').textContent = fmtWindow(NEWS.last_window);
    tickClock();
    setInterval(tickClock, 1000);
  }

  function tickClock() {
    const d = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000); // 北京时间
    const p = n => String(n).padStart(2, '0');
    $('#clock').textContent = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  function fmtNewsTime(s) { return s ? String(s).replace('T', ' ').slice(5, 16) : ''; }
  function fmtWindow(win) {
    if (!win) return '--';
    const parts = String(win).split('~');
    if (parts.length === 2) return `${parts[0].trim().slice(5, 16)}–${parts[1].trim().slice(11, 16)}`;
    return String(win);
  }

  function buildLeft() {
    $('#entity-list').innerHTML = ENTITY_ORDER.map(id => {
      const e = D.ENTITIES[id];
      const cnt = eventsFor(id).length;
      return `<li class="entity-row glass-sub gh" data-id="${id}" tabindex="0" role="button" aria-label="查看${e.name}">
        <span class="er-name">${e.name}<i class="er-cnt" title="相关热点事件数">${cnt}</i></span>
        <span class="er-right"><b class="${cls(e.gdpGrowth)}">${arrow(e.gdpGrowth)}${fmtPct(e.gdpGrowth)}</b>
        <i class="risk risk-${e.risk}">${e.risk}</i></span>
      </li>`;
    }).join('');
    $('#entity-list').addEventListener('click', e => {
      const li = e.target.closest('.entity-row');
      if (li) selectEntity(li.dataset.id);
    });
    $('#entity-list').addEventListener('keydown', e => {
      const li = e.target.closest('.entity-row');
      if (li && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        selectEntity(li.dataset.id);
      }
    });
  }

  /* 图例：真实新闻热度计数（恢复 v3 图例） */
  function buildLegend() {
    let h = 0, w = 0, c = 0;
    NEWS_ITEMS.forEach(d => {
      const l = d.heat_level || 1;
      if (l >= 4) h++; else if (l === 3) w++; else c++;
    });
    $('#lg-hot').textContent = h;
    $('#lg-warm').textContent = w;
    $('#lg-cool').textContent = c;
  }

  function buildDock() {
    $('#market-entries').innerHTML = D.MARKET_TYPES.map(t =>
      `<button class="dock-entry gh" data-type="${t.id}">${t.name}</button>`).join('');
    $('#market-entries').addEventListener('click', e => {
      const b = e.target.closest('.dock-entry');
      if (b) toggleMarket(b.dataset.type);
    });
    $('#dock-time').textContent = `更新 ${fmtNewsTime(MKT.updated_at) || D.UPDATE_TIME}`;
    // 全市场涨跌家数（真实指数）
    if (QUOTES.length) {
      const up = QUOTES.filter(q => (q.change_pct || 0) > 0).length;
      const down = QUOTES.filter(q => (q.change_pct || 0) < 0).length;
      $('#dock-breadth').innerHTML = `指数 <b class="up">${up}</b>涨 <b class="down">${down}</b>跌`;
    }
  }

  function buildDrawer() {
    $('#region-tabs').innerHTML = D.MARKET_REGIONS.map(r =>
      `<button class="region-tab" data-region="${r.id}">${r.name}</button>`).join('');
    ensureInk($('#region-tabs'));
    $('#region-tabs').addEventListener('click', e => {
      const b = e.target.closest('.region-tab');
      if (b) selectMarketRegion(b.dataset.region);
    });
    $('#drawer-close').addEventListener('click', () => { state.marketDrawerOpen = false; update(); });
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
    $('#zoom-reset').addEventListener('click', () => window.MapView.reset());
    // 收起/展开：只切换可见性，不动数据状态
    $('#left-collapse').addEventListener('click', () => { state.leftCollapsed = true; update(); });
    $('#right-collapse').addEventListener('click', () => { state.rightCollapsed = true; update(); });
    $('#bottom-collapse').addEventListener('click', () => { state.bottomCollapsed = true; update(); });
    $('#left-handle').addEventListener('click', () => { state.leftCollapsed = false; update(); });
    $('#right-handle').addEventListener('click', () => { state.rightCollapsed = false; update(); });
    $('#bottom-handle').addEventListener('click', () => { state.bottomCollapsed = false; update(); });
    // 热点事件：点击 → 事件分析详情；返回 → 实体概览
    $('#ev-list').addEventListener('click', e => {
      const b = e.target.closest('.ev-item');
      if (!b) return;
      state.eventId = b.dataset.evid;
      update();
      const sc = $('#rp-scroll');
      if (sc) sc.scrollTop = 0;
    });
    $('#ev-back').addEventListener('click', () => { state.eventId = null; update(); });
  }

  /* ---------- 渲染（全部由 state 派生） ---------- */

  function update() {
    renderLeft();
    renderTop();
    renderRight();
    renderDock();
    renderDrawer();
    renderCollapsed();
    syncMotion();
    window.MapView.setSelected(state.selected);
    moveInk($('#range-tabs'));
    moveInk($('#region-tabs'));
    if (window.GlassFX) window.GlassFX.markDirty(); // 状态/可见性变化后同步重绘玻璃折射
  }

  /* 收起状态 → 可见性/透明度；selected / marketType / marketRegion 等保持不变
     （面板外层位移由 Motion.Panel 弹簧驱动，把手与所属面板弹簧同步，见 setupMotion） */
  function renderCollapsed() {
    $('#left-panel').classList.toggle('collapsed', state.leftCollapsed);
    $('#right-panel').classList.toggle('collapsed', state.rightCollapsed);
    document.body.classList.toggle('bottom-collapsed', state.bottomCollapsed);
    // 右栏展开时，市场抽屉收进中带，避免两块折射玻璃互相覆盖
    document.body.classList.toggle('right-visible', !state.rightCollapsed);
    const pairs = [
      ['#left-collapse', state.leftCollapsed], ['#left-handle', state.leftCollapsed],
      ['#right-collapse', state.rightCollapsed], ['#right-handle', state.rightCollapsed],
      ['#bottom-collapse', state.bottomCollapsed], ['#bottom-handle', state.bottomCollapsed],
    ];
    for (const [sel, collapsed] of pairs) $(sel).setAttribute('aria-expanded', String(!collapsed));
  }

  function renderLeft() {
    document.querySelectorAll('.entity-row').forEach(li =>
      li.classList.toggle('active', li.dataset.id === state.selected));
  }

  function renderTop() {
    document.querySelectorAll('.range-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.range === state.timeRange));
  }

  function renderRight() {
    const ev = state.eventId ? NEWS_ITEMS.find(d => d.id === state.eventId) : null;
    // 右栏只可收起/展开：收起时仍持续渲染，展开后内容与状态立即就是最新的
    if (ev) renderEventDetail(ev);
    else renderEntity(D.ENTITIES[state.selected]);

    // 内容切换：Android decelerate 300ms 淡入 + 轻微上移（只作用于内容层，不动面板外层）
    const key = `${state.selected}|${state.eventId || ''}`;
    if (key !== rpViewKey) {
      const first = rpViewKey === '';
      rpViewKey = key;
      if (!first && !state.rightCollapsed) {
        const box = ev ? $('#rp-event') : $('#rp-entity');
        box.classList.remove('content-enter');
        void box.offsetWidth; // 重启动画
        box.classList.add('content-enter');
      }
    }
  }

  function renderEntity(e) {
    $('#rp-entity').hidden = false;
    $('#rp-event').hidden = true;
    $('#rp-eyebrow').textContent = TYPE_LABEL[e.type] + (e.continent ? ` · ${D.CONTINENT_NAME[e.continent]}` : '');
    $('#rp-title').textContent = e.name;

    const kpis = [
      ['GDP 增速', fmtPct(e.gdpGrowth), cls(e.gdpGrowth)],
      ['通胀率', e.inflation.toFixed(1) + '%', ''],
      ['政策利率', e.policyRate.toFixed(2) + '%', ''],
      ['失业率', e.unemployment.toFixed(1) + '%', ''],
    ];
    $('#kpi-grid').innerHTML = kpis.map(([k, v, c]) =>
      `<div class="kpi glass-sub"><span>${k}</span><b class="${c}">${v}</b></div>`).join('');

    renderChart(e);

    const rows = [
      ['贸易差额', `${e.tradeBalance >= 0 ? '+' : ''}${e.tradeBalance.toLocaleString('en-US')} 亿美元`],
      ['风险等级', `<i class="risk risk-${e.risk}">${e.risk}</i>`],
      ['所属大洲', e.continent ? D.CONTINENT_NAME[e.continent] : '—'],
      ['数据区间', D.RANGE_META[state.timeRange].label],
      ['数据性质', '示例数据 · 仅供演示'],
    ];
    $('#info-table').innerHTML = rows.map(([k, v]) =>
      `<tr><td>${k}</td><td>${v}</td></tr>`).join('');

    renderEvents();
  }

  /* 热点事件列表：真实新闻按当前选中实体过滤、热度降序 */
  function renderEvents() {
    const list = eventsFor(state.selected);
    $('#ev-count').textContent = `${list.length} 条 · 热度降序`;
    $('#ev-list').innerHTML = list.length
      ? list.map(d => `<button type="button" class="ev-item glass-sub gh" data-evid="${esc(d.id)}">
          <span class="ev-title">${esc(d.title)}</span>
          <span class="ev-meta">${heatBadge(d)}<span>${esc(d.region.country || '')}</span><span>${esc(d.source || '')}</span></span>
        </button>`).join('')
      : '<div class="ev-empty">当前时段暂无相关事件</div>';
  }

  /* 事件分析详情（恢复 v3 事件详情：概述 / 市场影响 / 相关概念 / 风险提示） */
  function renderEventDetail(ev) {
    const a = ev.analysis || {};
    $('#rp-entity').hidden = true;
    $('#rp-event').hidden = false;
    $('#rp-eyebrow').textContent = '事件分析 · ' + (ev.category || '综合');
    $('#rp-title').textContent = ev.region.country || '全球';
    $('#ev-title').textContent = ev.title || '';
    $('#ev-tags').innerHTML = heatBadge(ev) +
      `<span class="chip-tag">${esc(ev.category || '综合')}</span>` +
      `<span class="chip-tag">${esc(fmtNewsTime(ev.published_at))}</span>` +
      `<span class="chip-tag">${esc(ev.source || '公开资讯')}</span>`;
    $('#ev-summary').textContent = a.summary || ev.brief || '暂无';
    $('#ev-impact').textContent = a.impact || '暂无';
    const concepts = a.concepts || [];
    $('#ev-concepts').innerHTML = concepts.length
      ? concepts.map(c => `<span class="chip-tag">${esc(c)}</span>`).join('')
      : '<span class="chip-tag">—</span>';
    $('#ev-risk').textContent = a.risk || '暂无';
  }

  function renderChart(e) {
    const series = e.indexSeries[state.timeRange];
    const meta = D.RANGE_META[state.timeRange];
    const w = 320, h = 140, pad = 10;
    const min = Math.min(...series), max = Math.max(...series);
    const span = (max - min) || 1;
    const px = i => pad + i * (w - 2 * pad) / (series.length - 1);
    const py = v => h - pad - (v - min) / span * (h - 2 * pad);
    const line = series.map((v, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ',' + py(v).toFixed(1)).join('');
    const area = line + `L${px(series.length - 1)},${h - pad}L${px(0)},${h - pad}Z`;
    const change = (series[series.length - 1] / series[0] - 1) * 100;
    const color = change >= 0 ? 'var(--up)' : 'var(--down)'; // 红涨绿跌
    $('#chart').innerHTML =
      `<path d="${area}" fill="${color}" opacity="0.12"/>` +
      `<path d="${line}" fill="none" stroke="${color}" stroke-width="1.6"/>` +
      `<circle cx="${px(series.length - 1)}" cy="${py(series[series.length - 1])}" r="2.6" fill="${color}"/>`;
    $('#chart-range-label').textContent = `${e.name}景气指数 · ${meta.label}`;
    const chg = $('#chart-change');
    chg.textContent = `${arrow(change)}${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
    chg.className = cls(change);
    $('#chart-start').textContent = meta.start;
    $('#chart-end').textContent = '现在';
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

  function renderDrawer() {
    $('#drawer').classList.toggle('open', state.marketDrawerOpen);
    if (!state.marketDrawerOpen) return;
    document.querySelectorAll('.region-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.region === state.marketRegion));
    renderPaneContents();
    if (!paneSwitchInProgress) {
      const cur = document.querySelector('.market-pane.active');
      if (!cur || cur.dataset.type !== state.marketType) setActivePane(state.marketType);
    }
  }

  /* 各市场类型的内容面板按 (type, region) 渲染；key 未变不重写 DOM（保留滚动位置等状态） */
  function renderPaneContents() {
    document.querySelectorAll('.market-pane').forEach(pane => {
      const type = pane.dataset.type;
      const key = type + '|' + state.marketRegion;
      if (pane._key === key) return;
      pane._key = key;
      const m = D.MARKETS[type].regions[state.marketRegion];
      pane.querySelector('table').innerHTML =
        `<tr><th>名称</th><th>最新值</th><th>涨跌幅</th><th>单位</th></tr>` +
        m.rows.map(q => `<tr>
          <td>${q.name}</td>
          <td>${q.value.toLocaleString('en-US', { minimumFractionDigits: q.dp, maximumFractionDigits: q.dp })}</td>
          <td class="${cls(q.change)}">${arrow(q.change)}${q.change >= 0 ? '+' : ''}${q.change.toFixed(2)}%</td>
          <td class="muted">${q.unit || '—'}</td>
        </tr>`).join('');
    });
    renderRealQuotes();
  }

  /* 实时指数（真实行情 data/market.js）：常驻在股票内容面板内，点击卡片定位地区 */
  function renderRealQuotes() {
    const box = $('#real-quotes');
    const key = 'real|' + (MKT.updated_at || '') + '|' + QUOTES.length;
    if (box._key === key) return;
    box._key = key;
    if (!QUOTES.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = `
      <div class="rq-head"><span>实时指数 · 真实行情</span><span class="rq-time">更新 ${esc(fmtNewsTime(MKT.updated_at))}</span></div>
      <div class="rq-grid">` + QUOTES.map(q => {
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
    sizeW = new M.SpringValue({ onUpdate: applyDrawerSize, onRest: checkSizeRest });
    sizeH = new M.SpringValue({ onUpdate: applyDrawerSize, onRest: checkSizeRest });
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
      moveInk($('#range-tabs')); moveInk($('#region-tabs'));
      if (panels) { panels.left.render(); panels.right.render(); panels.dock.render(); panels.drawer.render(); }
    }, 150);
  });

  /* ---------- 统一动效：面板弹簧（iOS）+ 抽屉拖拽手柄 + 折射临时降级 ----------
   * 参数集中在 Motion（js/motion.js）与 CSS motion tokens，不在各面板重复定义。
   * 展开/收起入口：右栏收起按钮/把手、左栏收起按钮/把手、底部收起按钮/把手、抽屉入口/关闭/拖拽手柄。 */

  let panels = null;
  let rpViewKey = '';
  let dragDetaches = [];

  function setupMotion() {
    const M = window.Motion;
    if (!M) return;
    // 把手与所属面板弹簧同步：透明度/位移直接由面板进度 p 派生（p=1 展开→把手隐藏；p=0 收起→把手显示）
    const bindHandle = (handle, kind, icon) => p => {
      const h = Math.max(0, Math.min(1, 1 - p));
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
    panels = {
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
        onProgress: bindHandle($('#right-handle'), 'right', $('#right-collapse')),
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
    };
    // 拖拽手柄（底部抽屉 + 左右侧栏共用同一 Motion.attachDrag：同一套阈值/橡皮筋/速度吸附/弹簧/取消逻辑）
    // 抽屉拖拽手柄：仅手柄响应指针；1:1 跟手 + 越界橡皮筋 0.55 + 松手按位置/速度吸附 + 纯点击收起
    dragDetaches = [
      M.attachDrag({
        handle: $('#drawer-grip'),
        panel: panels.drawer,
        onState: open => {
          if (state.marketDrawerOpen !== open) { state.marketDrawerOpen = open; update(); }
        },
        onTap: () => {
          if (state.marketDrawerOpen) { state.marketDrawerOpen = false; update(); }
        },
      }),
    ];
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
    panels.left.setTarget(!state.leftCollapsed);
    panels.right.setTarget(!state.rightCollapsed);
    panels.dock.setTarget(!state.bottomCollapsed);
    panels.drawer.setTarget(drawerVisible);
    $('#left-panel').inert = state.leftCollapsed;
    $('#right-panel').inert = state.rightCollapsed;
    $('#dock').inert = state.bottomCollapsed;
    $('#drawer').inert = !drawerVisible;
  }

  /* ---------- 启动 ---------- */

  if (setupMobileGate()) return; // 手机端：只显示玻璃弹窗，不初始化主应用
  buildTop(); buildLeft(); buildLegend(); buildDock(); buildDrawer(); bindChrome();
  setupMotion();
  window.MapView.init({ onSelect: selectEntity })
    .then(update)
    .catch(err => {
      console.error(err);
      const el = $('#fatal');
      el.hidden = false;
      el.innerHTML = '地图数据加载失败。<br>请通过本地服务器打开页面（运行 serve.ps1 后访问 http://localhost:8099/），不要直接双击 index.html。';
    });
})();
