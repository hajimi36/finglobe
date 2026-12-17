/* ============================================================
 * 主站地图升级 · 官方发布热度界面
 * 复刻 map-upgrade 的焦点市场卡、24H/7D/30D、交易时段、地图悬浮提示
 * 全部读取现有 v1 数据（heat-data.js → window.FG_DATA），不使用示意资金流
 * ============================================================ */
window.FGHeat = (() => {
  const D = window.FG_DATA;
  const hubById = D.hubById;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));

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
      hh: String(hour).padStart(2, '0'), mm: p.minute, ss: p.second, mins, weekend,
      open: !weekend && mins >= hub.open && mins < hub.close,
      state: (!weekend && mins >= hub.open && mins < hub.close) ? '交易中' : (weekend ? '休市' : '已收盘'),
    };
  }
  function initialHubId(now) {
    const prefer = ['london', 'ny', 'hongkong', 'tokyo', 'shanghai', 'singapore', 'frankfurt'];
    const open = prefer.find(id => localInfo(hubById[id], now).open);
    const fromHash = (location.hash || '').replace('#', '');
    if (fromHash && hubById[fromHash]) return fromHash;
    return open || 'london';
  }

  let selectedId = 'london';
  let period = '24H';
  let map = null;
  let opts = {};
  let timer = 0;

  function refs() {
    return {
      stage: $('#map-stage'), tip: $('#map-tip'),
      sessions: $('#sessions'), periodTabs: $$('.period-tab'), periodTotal: $('#period-total'),
      hubCount: $('#hub-count'), focusCard: $('#focus-card'), fcStatus: $('#fc-status'),
      fcName: $('#fc-name'), fcEn: $('#fc-en'), fcTime: $('#fc-time'),
      fcReleaseLabel: $('#fc-release-label'), fcReleases: $('#fc-releases'),
      fcSources: $('#fc-sources'), fcCounter: $('#fc-counter'),
      sparkLine: $('#spark-line'), sparkArea: $('#spark-area'), sparkCap: $('#spark-cap'),
    };
  }

  function buildSessions() {
    const sessions = $('#sessions');
    if (!sessions || sessions.dataset.ready === '1') return;
    sessions.dataset.ready = '1';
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
      el.addEventListener('click', () => {
        if (setHub(s.hub) && opts.onSelectCountry) {
          const hub = hubById[s.hub];
          opts.onSelectCountry('c:' + String(hub.iso).padStart(3, '0'));
        }
      });
      frag.appendChild(el);
    }
    sessions.appendChild(frag);
  }

  function drawSpark(hub) {
    const raw = (hub.series && hub.series[period]) || [];
    let acc = 0;
    const arr = raw.map(v => (acc += v));
    if (!arr.length) return;
    const W = 104, H = 34, padX = 2, padY = 4;
    const n = arr.length;
    let min = Math.min(...arr), max = Math.max(...arr);
    if (max - min < 1e-6) max = min + 1;
    const xs = arr.map((_, i) => padX + (i / Math.max(1, n - 1)) * (W - padX * 2));
    const ys = arr.map(v => padY + (1 - (v - min) / (max - min)) * (H - padY * 2));
    const points = arr.map((_, i) => [xs[i], ys[i]]);
    const lineGen = d3.line().x(d => d[0]).y(d => d[1]).curve(d3.curveMonotoneX);
    const r = refs();
    r.sparkLine.setAttribute('d', lineGen(points));
    r.sparkArea.setAttribute('d', lineGen(points) + ' L ' + xs[n - 1] + ',' + H + ' L ' + xs[0] + ',' + H + ' Z');
  }

  function updateStatusPill(info) {
    const r = refs();
    if (!r.fcStatus) return;
    if (r.fcStatus.dataset.state !== info.state) {
      r.fcStatus.dataset.state = info.state;
      r.fcStatus.innerHTML = '<i></i><span>' + info.state + '</span>';
    }
    r.fcStatus.classList.toggle('is-open', info.open);
  }

  function updateSessionSelection() {
    $$('.session').forEach(el => {
      const s = D.sessions.find(x => x.id === el.dataset.session);
      const active = s && s.hub === selectedId;
      el.classList.toggle('is-current', !!active);
      el.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function fillFocus(now) {
    const r = refs();
    const hub = hubById[selectedId];
    if (!hub || !r.fcName) return;
    const info = localInfo(hub, now);
    const cfg = D.periods[period];
    r.fcName.textContent = hub.name;
    r.fcEn.textContent = hub.en;
    r.fcTime.textContent = info.hh + ':' + info.mm;
    r.fcReleaseLabel.textContent = cfg.releaseLabel;
    r.fcReleases.textContent = String(hub.releases[period]);
    r.fcSources.textContent = String(hub.sources);
    r.sparkCap.textContent = cfg.sparkLabel;
    r.fcCounter.textContent = hub.latest ? (hub.latest.source_name || '—') : '—';
    r.fcCounter.title = hub.latest ? String(hub.latest.title_zh || hub.latest.title || '') : '';
    drawSpark(hub);
    updateStatusPill(info);
    updateSessionSelection();
  }

  function swapCard() {
    const card = $('#focus-card');
    if (!card) return;
    card.classList.remove('swap');
    void card.offsetWidth;
    card.classList.add('swap');
  }

  function tick(date) {
    const now = date || new Date();
    const r = refs();
    const hub = hubById[selectedId];
    if (!hub) return;
    const info = localInfo(hub, now);
    if (r.fcTime) r.fcTime.textContent = info.hh + ':' + info.mm;
    updateStatusPill(info);
    const openSessions = new Set();
    for (const s of D.sessions) {
      const hi = localInfo(hubById[s.hub], now);
      if (hi.open) openSessions.add(s.id);
      const el = r.sessions && r.sessions.querySelector('[data-session="' + s.id + '"]');
      if (el) {
        el.classList.toggle('is-open', hi.open);
        const t = el.querySelector('.s-time b');
        const st = el.querySelector('.s-state');
        const txt = hi.hh + ':' + hi.mm;
        if (t && t.textContent !== txt) t.textContent = txt;
        if (st && st.textContent !== hi.state) st.textContent = hi.state;
      }
    }
    if (map && map.setOpenSessions) map.setOpenSessions(openSessions);
  }

  function setPeriod(p, silent) {
    if (!D.periods[p]) return;
    period = p;
    const r = refs();
    const cfg = D.periods[p];
    for (const btn of r.periodTabs) {
      const on = btn.dataset.period === p;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (r.periodTotal) r.periodTotal.textContent = String(D.hubTotals[p]);
    if (map) map.setPeriod(p);
    const hub = hubById[selectedId];
    if (hub && r.fcReleaseLabel) {
      r.fcReleaseLabel.textContent = cfg.releaseLabel;
      r.fcReleases.textContent = String(hub.releases[p]);
      r.sparkCap.textContent = cfg.sparkLabel;
      drawSpark(hub);
    }
    if (!silent) swapCard();
  }

  function setHub(id, options) {
    if (!hubById[id]) return false;
    selectedId = id;
    if (map) map.select(id);
    const now = new Date();
    fillFocus(now);
    tick(now);
    swapCard();
    if (!options || !options.silent) {
      // 地图节点点击已由 map-main 负责调用 app.onSelect；这里不发额外回调
    }
    return true;
  }

  function onHover(hub, e) {
    const r = refs();
    if (!r.tip) return;
    if (!hub || !e || e.clientX == null) {
      r.tip.classList.remove('show');
      r.tip.setAttribute('aria-hidden', 'true');
      return;
    }
    const label = D.periods[period].releaseLabel;
    r.tip.innerHTML =
      '<div class="tip-head"><i></i><b></b><span></span></div>' +
      '<div class="tip-flow"><span></span><strong></strong></div>';
    r.tip.querySelector('b').textContent = hub.name;
    r.tip.querySelector('.tip-head span').textContent = hub.en;
    r.tip.querySelector('.tip-flow span').textContent = label;
    r.tip.querySelector('strong').textContent = hub.releases[period] + ' 条 · 来源 ' + hub.sources + ' 家';
    r.tip.classList.add('show');
    r.tip.setAttribute('aria-hidden', 'false');
    const stage = r.stage || document.getElementById('map-stage');
    const rect = stage.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const tw = r.tip.offsetWidth, th = r.tip.offsetHeight;
    let left = x + 16, top = y + 16;
    if (left + tw > rect.width - 8) left = x - tw - 16;
    if (top + th > rect.height - 8) top = y - th - 16;
    left = Math.max(8, left); top = Math.max(8, top);
    r.tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }

  function init(mapApi, options) {
    map = mapApi;
    opts = options || {};
    selectedId = opts.initial || initialHubId(new Date());
    buildSessions();
    const r = refs();
    if (r.hubCount) r.hubCount.textContent = String(D.hubs.length);
    for (const btn of r.periodTabs) {
      if (btn.dataset.bound === '1') continue;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => setPeriod(btn.dataset.period));
    }
    setPeriod('24H', true);
    const now = new Date();
    fillFocus(now);
    tick(now);
    if (!timer) timer = setInterval(() => tick(), 1000);
    return { get selected() { return selectedId; }, get period() { return period; } };
  }

  return {
    init, initialHubId, setHub, setPeriod, onHover,
    get selected() { return selectedId; },
    get period() { return period; },
  };
})();
