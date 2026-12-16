/* ============================================================
 * Finglobe 主逻辑：单一 state 驱动所有 UI
 * state = { selected, rightPanelOpen, marketDrawerOpen, marketType, marketRegion, timeRange }
 * 地图视角 / 左栏高亮 / 右栏内容 / 底栏 / 市场抽屉全部由它派生
 * ============================================================ */
(() => {
  const D = window.FG;
  const $ = s => document.querySelector(s);

  const state = {
    selected: 'global',
    rightPanelOpen: true,
    marketDrawerOpen: false,
    marketType: 'stock',
    marketRegion: 'global',
    timeRange: '1D',
    // 收起状态独立存放：只改可见性，不改数据状态
    leftCollapsed: false,
    rightCollapsed: false,
    bottomCollapsed: false,
  };

  const ENTITY_ORDER = ['global', 'CN', 'US', 'asia', 'europe', 'africa', 'north-america', 'south-america', 'oceania'];
  const TYPE_LABEL = { global: '全球概览', country: '国家详情', continent: '大洲概览' };

  /* ---------- 手机端拦截：不初始化地图/图表/数据请求 ---------- */

  function setupMobileGate() {
    const coarse = window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 768;
    const mobileUA = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    if (!coarse && !mobileUA) return false;
    const gate = document.createElement('div');
    gate.id = 'mobile-gate';
    gate.innerHTML = `
      <div class="gate-card glass glass-strong">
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
    state.rightPanelOpen = true;  // 右栏关闭时，点击国家/热点/左栏自动重新打开
    state.rightCollapsed = false; // 右栏收起时同样自动展开
    window.MapView.flyTo(id);
    update();
  }

  function closeRightPanel() {
    state.rightPanelOpen = false;
    state.selected = 'global'; // 关闭后回到全球并复位地图
    window.MapView.reset();
    update();
  }

  function toggleMarket(type) {
    if (state.marketDrawerOpen && state.marketType === type) {
      state.marketDrawerOpen = false; // 再次点击入口收起
    } else {
      state.marketType = type;
      state.marketDrawerOpen = true;
    }
    update();
  }

  function selectMarketRegion(region) {
    state.marketRegion = region;
    state.selected = D.REGION_TO_ENTITY[region]; // 地图镜头 / 左栏 / 右栏同步
    state.rightPanelOpen = true;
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
    $('#update-time').textContent = `更新于 ${D.UPDATE_TIME} · 示例数据`;
  }

  function buildLeft() {
    $('#entity-list').innerHTML = ENTITY_ORDER.map(id => {
      const e = D.ENTITIES[id];
      return `<li class="entity-row glass-sub gh" data-id="${id}" tabindex="0" role="button" aria-label="查看${e.name}">
        <span class="er-name">${e.name}</span>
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

  function buildDock() {
    $('#market-entries').innerHTML = D.MARKET_TYPES.map(t =>
      `<button class="dock-entry gh" data-type="${t.id}">${t.name}</button>`).join('');
    $('#market-entries').addEventListener('click', e => {
      const b = e.target.closest('.dock-entry');
      if (b) toggleMarket(b.dataset.type);
    });
    $('#dock-time').textContent = `更新于 ${D.UPDATE_TIME}`;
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
  }

  function bindChrome() {
    $('#rp-close').addEventListener('click', closeRightPanel);
    $('#zoom-in').addEventListener('click', () => window.MapView.zoomIn());
    $('#zoom-out').addEventListener('click', () => window.MapView.zoomOut());
    $('#zoom-reset').addEventListener('click', () => window.MapView.reset());
    // 收起/展开：只切换可见性，不动数据状态
    $('#left-collapse').addEventListener('click', () => { state.leftCollapsed = true; update(); });
    $('#right-collapse').addEventListener('click', () => { state.rightCollapsed = true; update(); });
    $('#bottom-collapse').addEventListener('click', () => { state.bottomCollapsed = true; update(); });
    $('#left-handle').addEventListener('click', () => { state.leftCollapsed = false; update(); });
    $('#right-handle').addEventListener('click', () => { state.rightCollapsed = false; state.rightPanelOpen = true; update(); });
    $('#bottom-handle').addEventListener('click', () => { state.bottomCollapsed = false; update(); });
  }

  /* ---------- 渲染（全部由 state 派生） ---------- */

  function update() {
    renderLeft();
    renderTop();
    renderRight();
    renderDock();
    renderDrawer();
    renderCollapsed();
    window.MapView.setSelected(state.selected);
    moveInk($('#range-tabs'));
    moveInk($('#region-tabs'));
  }

  /* 收起状态 → 可见性；selected / marketType / marketRegion 等保持不变 */
  function renderCollapsed() {
    $('#left-panel').classList.toggle('collapsed', state.leftCollapsed);
    $('#right-panel').classList.toggle('collapsed', state.rightCollapsed);
    document.body.classList.toggle('bottom-collapsed', state.bottomCollapsed);
    $('#left-handle').classList.toggle('show', state.leftCollapsed);
    $('#right-handle').classList.toggle('show', state.rightCollapsed);
    $('#bottom-handle').classList.toggle('show', state.bottomCollapsed);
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
    const e = D.ENTITIES[state.selected];
    $('#right-panel').classList.toggle('open', state.rightPanelOpen);
    if (!state.rightPanelOpen) return;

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
    document.querySelectorAll('.dock-entry').forEach(b =>
      b.classList.toggle('active', state.marketDrawerOpen && b.dataset.type === state.marketType));
    const t = D.MARKETS[state.marketType];
    const r = t.regions[state.marketRegion];
    $('#dock-current').textContent = `${t.name} · ${r.name}`;
  }

  function renderDrawer() {
    $('#drawer').classList.toggle('open', state.marketDrawerOpen);
    if (!state.marketDrawerOpen) return;
    document.querySelectorAll('.region-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.region === state.marketRegion));
    const m = D.MARKETS[state.marketType].regions[state.marketRegion];
    $('#quote-table').innerHTML =
      `<tr><th>名称</th><th>最新值</th><th>涨跌幅</th><th>单位</th></tr>` +
      m.rows.map(q => `<tr>
        <td>${q.name}</td>
        <td>${q.value.toLocaleString('en-US', { minimumFractionDigits: q.dp, maximumFractionDigits: q.dp })}</td>
        <td class="${cls(q.change)}">${arrow(q.change)}${q.change >= 0 ? '+' : ''}${q.change.toFixed(2)}%</td>
        <td class="muted">${q.unit || '—'}</td>
      </tr>`).join('');
  }

  /* ---------- 工具 ---------- */

  function cls(v) { return v >= 0 ? 'up' : 'down'; }
  function fmtPct(v) { return (v >= 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function arrow(v) { return v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''; }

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
    inkResizeTimer = setTimeout(() => { moveInk($('#range-tabs')); moveInk($('#region-tabs')); }, 150);
  });

  /* ---------- 启动 ---------- */

  if (setupMobileGate()) return; // 手机端：只显示玻璃弹窗，不初始化主应用
  buildTop(); buildLeft(); buildDock(); buildDrawer(); bindChrome();
  window.MapView.init({ onSelect: selectEntity })
    .then(update)
    .catch(err => {
      console.error(err);
      const el = $('#fatal');
      el.hidden = false;
      el.innerHTML = '地图数据加载失败。<br>请通过本地服务器打开页面（运行 serve.ps1 后访问 http://localhost:8099/），不要直接双击 index.html。';
    });
})();
