/* ============================================================
 * FinGlobe v4.1 · 官方发布热度版界面逻辑
 * 时钟 / 焦点市场卡片 / 交易时段 / 统计窗口切换 / 悬浮提示
 * 不包含任何资金流向逻辑。
 * ============================================================ */
(function () {
  'use strict';
  const D = window.FG_DATA;
  const hubById = D.hubById;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));

  // ---------------- 时间工具 ----------------
  const fmtCache = new Map();
  function partsIn(tz, date) {
    let f = fmtCache.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, hour12: false, weekday: 'short',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
      fmtCache.set(tz, f);
    }
    const out = {};
    for (const p of f.formatToParts(date)) out[p.type] = p.value;
    if (out.hour === '24') out.hour = '00';
    return out;
  }
  function localInfo(hub, date) {
    const p = partsIn(hub.tz, date);
    const hour = parseInt(p.hour, 10) % 24;
    const minute = parseInt(p.minute, 10);
    const mins = hour * 60 + minute;
    const weekend = p.weekday === 'Sat' || p.weekday === 'Sun';
    return {
      hh: String(hour).padStart(2, '0'),
      mm: p.minute,
      ss: p.second,
      mins, weekend,
      open: !weekend && mins >= hub.open && mins < hub.close,
      state: (!weekend && mins >= hub.open && mins < hub.close) ? '交易中' : (weekend ? '休市' : '已收盘'),
    };
  }

  // ---------------- 格式化 ----------------
  function fmtNum(v, digits) {
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function fmtChange(v) {
    return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '%';
  }

  // ---------------- DOM 引用 ----------------
  const refs = {
    stage: $('#stage'),
    map: $('#map'),
    tip: $('#map-tip'),
    bjClock: $('#bj-clock'),
    tickerList: $('#ticker-list'),
    sessions: $('#sessions'),
    periodTabs: $$('.period-tab'),
    periodTotal: $('#period-total'),
    hubCount: $('#hub-count'),
    focusCard: $('#focus-card'),
    fcStatus: $('#fc-status'),
    fcName: $('#fc-name'),
    fcEn: $('#fc-en'),
    fcTime: $('#fc-time'),
    fcReleaseLabel: $('#fc-release-label'),
    fcReleases: $('#fc-releases'),
    fcSources: $('#fc-sources'),
    fcCounter: $('#fc-counter'),
    sparkLine: $('#spark-line'),
    sparkArea: $('#spark-area'),
    sparkCap: $('#spark-cap'),
  };

  // ---------------- 初始选中：优先当前开市的大型枢纽 ----------------
  function initialHubId(now) {
    const prefer = ['london', 'ny', 'hongkong', 'tokyo', 'shanghai', 'singapore', 'frankfurt'];
    const open = prefer.find(id => localInfo(hubById[id], now).open);
    const fromHash = (location.hash || '').replace('#', '');
    if (fromHash && hubById[fromHash]) return fromHash;
    return open || 'london';
  }

  let selectedId = initialHubId(new Date());
  let period = '24H';
  let map = null;

  // ---------------- 动态列表：底部市场快照（来自公开行情数据文件） ----------------
  function buildTicker() {
    const frag = document.createDocumentFragment();
    for (const item of D.ticker) {
      const el = document.createElement('div');
      el.className = 'tk-item';
      el.innerHTML =
        '<span class="tk-name"></span>' +
        '<span class="tk-val"></span>' +
        '<span class="tk-chg"></span>';
      el.querySelector('.tk-name').textContent = item.name;
      el.querySelector('.tk-val').textContent = fmtNum(item.value, item.digits);
      const chg = el.querySelector('.tk-chg');
      chg.textContent = fmtChange(item.chg);
      chg.classList.add(item.chg >= 0 ? 'up' : 'down');
      frag.appendChild(el);
    }
    refs.tickerList.appendChild(frag);
  }

  // ---------------- 动态列表：交易时段 ----------------
  function buildSessions() {
    const frag = document.createDocumentFragment();
    for (const s of D.sessions) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'session';
      el.dataset.session = s.id;
      el.innerHTML =
        '<span class="s-top"><i></i><span class="s-name"></span></span>' +
        '<span class="s-time"><span class="s-city"></span><b></b></span>' +
        '<span class="s-state"></span>';
      el.querySelector('.s-name').textContent = s.name;
      el.querySelector('.s-city').textContent = s.city;
      el.addEventListener('click', () => selectHub(s.hub));
      frag.appendChild(el);
    }
    refs.sessions.appendChild(frag);
  }

  // ---------------- 迷你走势：窗口内累计官方发布数量 ----------------
  function drawSpark(hub) {
    const raw = (hub.series && hub.series[period]) || [];
    let acc = 0;
    const arr = raw.map(v => (acc += v));
    if (!arr.length) return;
    const W = 104, H = 34, padX = 2, padY = 4;
    const n = arr.length;
    let min = Math.min(...arr), max = Math.max(...arr);
    if (max - min < 1e-6) { max = min + 1; }
    const xs = arr.map((_, i) => padX + (i / Math.max(1, n - 1)) * (W - padX * 2));
    const ys = arr.map(v => padY + (1 - (v - min) / (max - min)) * (H - padY * 2));
    const points = arr.map((_, i) => [xs[i], ys[i]]);
    const lineGen = d3.line().x(d => d[0]).y(d => d[1]).curve(d3.curveMonotoneX);
    refs.sparkLine.setAttribute('d', lineGen(points));
    const areaD = lineGen(points) + ' L ' + xs[n - 1] + ',' + H + ' L ' + xs[0] + ',' + H + ' Z';
    refs.sparkArea.setAttribute('d', areaD);
  }

  // ---------------- 焦点市场卡片 ----------------
  function fillFocus(now) {
    const hub = hubById[selectedId];
    const info = localInfo(hub, now);
    const cfg = D.periods[period];
    refs.fcName.textContent = hub.name;
    refs.fcEn.textContent = hub.en;
    refs.fcTime.textContent = info.hh + ':' + info.mm;
    refs.fcReleaseLabel.textContent = cfg.releaseLabel;
    refs.fcReleases.textContent = String(hub.releases[period]);
    refs.fcSources.textContent = String(hub.sources);
    refs.sparkCap.textContent = cfg.sparkLabel;
    refs.fcCounter.textContent = hub.latest ? (hub.latest.source_name || '—') : '—';
    refs.fcCounter.title = hub.latest ? String(hub.latest.title_zh || hub.latest.title || '') : '';
    drawSpark(hub);
    updateStatusPill(info);
    updateSessionSelection();
  }

  function updateStatusPill(info) {
    if (refs.fcStatus.dataset.state !== info.state) {
      refs.fcStatus.dataset.state = info.state;
      refs.fcStatus.innerHTML = '<i></i><span>' + info.state + '</span>';
    }
    refs.fcStatus.classList.toggle('is-open', info.open);
  }

  function updateSessionSelection() {
    $$('.session').forEach(el => {
      const s = D.sessions.find(x => x.id === el.dataset.session);
      const active = s && s.hub === selectedId;
      el.classList.toggle('is-current', !!active);
      el.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function swapCard() {
    refs.focusCard.classList.remove('swap');
    void refs.focusCard.offsetWidth;
    refs.focusCard.classList.add('swap');
  }

  function selectHub(id) {
    if (!hubById[id]) return;
    selectedId = id;
    if (map) map.select(id);
    const now = new Date();
    fillFocus(now);
    tick(now);
    swapCard();
    try { history.replaceState(null, '', '#' + id); } catch (e) { /* file:// 下忽略 */ }
  }

  // ---------------- 顶部时钟 / 交易状态 ----------------
  function tick(date) {
    const now = date || new Date();
    const bj = partsIn('Asia/Shanghai', now);
    refs.bjClock.textContent = bj.hour + ':' + bj.minute + ':' + bj.second;

    const hub = hubById[selectedId];
    const info = localInfo(hub, now);
    refs.fcTime.textContent = info.hh + ':' + info.mm;
    updateStatusPill(info);

    const openSessions = new Set();
    for (const s of D.sessions) {
      const hi = localInfo(hubById[s.hub], now);
      if (hi.open) openSessions.add(s.id);
      const el = refs.sessions.querySelector('[data-session="' + s.id + '"]');
      if (el) {
        el.classList.toggle('is-open', hi.open);
        const t = el.querySelector('.s-time b');
        const st = el.querySelector('.s-state');
        const txt = hi.hh + ':' + hi.mm;
        if (t.textContent !== txt) t.textContent = txt;
        if (st.textContent !== hi.state) st.textContent = hi.state;
      }
    }
    if (map) map.setOpenSessions(openSessions);
  }

  // ---------------- 统计窗口切换 ----------------
  function setPeriod(p, silent) {
    if (!D.periods[p]) return;
    period = p;
    const cfg = D.periods[p];
    for (const btn of refs.periodTabs) {
      const on = btn.dataset.period === p;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (refs.periodTotal) refs.periodTotal.textContent = String(D.hubTotals[p]);
    if (map) map.setPeriod(p);
    const hub = hubById[selectedId];
    refs.fcReleaseLabel.textContent = cfg.releaseLabel;
    refs.fcReleases.textContent = String(hub.releases[p]);
    refs.sparkCap.textContent = cfg.sparkLabel;
    drawSpark(hub);
    if (!silent) swapCard();
  }

  // ---------------- 地图悬浮提示 ----------------
  function onHover(hub, e) {
    if (!hub || !e || e.clientX == null) {
      refs.tip.classList.remove('show');
      refs.tip.setAttribute('aria-hidden', 'true');
      return;
    }
    const label = D.periods[period].releaseLabel;
    refs.tip.innerHTML =
      '<div class="tip-head"><i></i><b></b><span></span></div>' +
      '<div class="tip-flow"><span></span><strong></strong></div>';
    refs.tip.querySelector('b').textContent = hub.name;
    refs.tip.querySelector('.tip-head span').textContent = hub.en;
    refs.tip.querySelector('.tip-flow span').textContent = label;
    refs.tip.querySelector('strong').textContent = hub.releases[period] + ' 条 · 来源 ' + hub.sources + ' 家';
    refs.tip.classList.add('show');
    refs.tip.setAttribute('aria-hidden', 'false');

    const r = refs.stage.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const tw = refs.tip.offsetWidth, th = refs.tip.offsetHeight;
    let left = x + 16, top = y + 16;
    if (left + tw > r.width - 8) left = x - tw - 16;
    if (top + th > r.height - 8) top = y - th - 16;
    left = Math.max(8, left); top = Math.max(8, top);
    refs.tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }

  // ---------------- 初始化 ----------------
  function init() {
    // 只用地图：index.html?map-only=1
    try {
      if (new URLSearchParams(location.search).has('map-only')) document.body.classList.add('map-only');
    } catch (e) { /* 忽略 */ }
    buildTicker();
    buildSessions();
    if (refs.hubCount) refs.hubCount.textContent = String(D.hubs.length);

    map = window.FGMap(refs.map, refs.stage, {
      initial: selectedId,
      onSelect: selectHub,
      onHover,
    });

    for (const btn of refs.periodTabs) {
      btn.addEventListener('click', () => setPeriod(btn.dataset.period));
    }
    $('#zoom-in').addEventListener('click', () => map.zoomIn());
    $('#zoom-out').addEventListener('click', () => map.zoomOut());
    $('#zoom-reset').addEventListener('click', () => map.reset());

    // 顶部导航：概念稿只切换选中态
    $$('.nav-item').forEach(a => {
      a.addEventListener('click', e => {
        e.preventDefault();
        $$('.nav-item').forEach(x => x.classList.remove('is-active'));
        a.classList.add('is-active');
      });
    });

    // 数据说明弹层
    const dialog = $('#about-dialog');
    $$('[data-open-about]').forEach(el => {
      el.addEventListener('click', e => {
        e.preventDefault();
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      });
    });
    const closeBtn = $('#about-close');
    if (closeBtn) closeBtn.addEventListener('click', () => dialog.close());
    if (dialog) {
      dialog.addEventListener('click', e => {
        if (e.target === dialog) dialog.close();
      });
    }

    setPeriod(period, true);
    const now = new Date();
    fillFocus(now);
    tick(now);
    setInterval(() => tick(), 1000);

    // 调试 / 外部集成入口
    window.__fg = {
      selectHub, setPeriod, map,
      get selected() { return selectedId; },
      get period() { return period; },
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
