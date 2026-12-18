/* ============================================================
 * FinGlobe · 顶栏与右栏最小补丁（JS，累计版）
 *   1) 搜索栏放大（CSS）
 *   2) 时间窗口从发布卡移到顶栏
 *   3) 右栏「官方发布 / 官方来源」胶囊切换
 *   4) 原顶栏三枚统计移入发布卡（保持同一个 DOM 节点，数字自动随筛选更新）
 * 不改数据、不改筛选逻辑、不隐藏其他模块。
 * ============================================================ */
(function () {
  'use strict';
  if (window.__fgTopbarTabsPatch) return;
  window.__fgTopbarTabsPatch = true;
  const Q = window.FGQuery;
  const doc = document;
  if (!Q || !doc) return;
  doc.body.classList.add('fg-top-window');

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const safeHref = url => {
    try {
      const u = new URL(String(url || ''), window.location.href);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '#';
    } catch (_) {
      return '#';
    }
  };
  const pad = n => String(n).padStart(2, '0');
  function shortTime(v) {
    const t = typeof v === 'number' ? v : Date.parse(String(v || ''));
    if (!Number.isFinite(t)) return '—';
    const d = new Date(t + 8 * 3600e3);
    return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }

  // ---------------- 2) 顶栏时间窗口 ----------------
  function syncTopWindowTabs() {
    const q = Q.get();
    doc.querySelectorAll('.fg-window-tabs [data-fg-window]').forEach(el => {
      const on = el.dataset.fgWindow === q.window;
      el.classList.toggle('active', on);
      el.setAttribute('aria-pressed', String(on));
    });
  }
  function buildTopWindowTabs() {
    const search = doc.querySelector('#map-search');
    if (!search || doc.querySelector('.fg-window-tabs')) return;
    const tabs = doc.createElement('div');
    tabs.className = 'tab-shell glass-sub fg-window-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', '时间窗口');
    tabs.innerHTML = Q.WINDOWS.map(o =>
      `<button type="button" data-fg-window="${esc(o.value)}" aria-pressed="false">${esc(o.label)}</button>`
    ).join('');
    search.insertAdjacentElement('afterend', tabs);
    tabs.addEventListener('click', e => {
      const b = e.target.closest('button[data-fg-window]');
      if (b) Q.set({ window: b.dataset.fgWindow });
    });
    syncTopWindowTabs();
    if (window.FGLiquidTabs) { try { window.FGLiquidTabs.init(tabs); } catch (_) {} }
  }

  // 发布卡里原来的「时间窗口」筛选组收起（功能由顶栏接管）
  function hideLegacyWindowFilter() {
    const card = doc.querySelector('#capital-card');
    if (!card) return;
    const btn = card.querySelector('button[data-query="window"]');
    if (!btn) return;
    const filter = btn.closest('.cc-filter');
    if (filter) filter.classList.add('fg-window-moved');
  }

  // ---------------- 4) 顶栏统计小字：移入发布卡，放在发布数右边 ----------------
  function moveTopStatsIntoCard() {
    const stats = doc.getElementById('top-stats');
    const main = doc.querySelector('#capital-card .cc-main');
    if (!stats || !main) return;
    stats.classList.add('fg-card-stats');
    main.appendChild(stats);
  }

  // The agency flyout opens in the same spot as the release card. The app already
  // targets flyout=1 / card=0, but the two springs cross-fade over each other.
  // While the flyout is actually visible, hide the card immediately; release it
  // only after the flyout has finished leaving.
  function setupFlyoutHandoff() {
    const flyout = doc.getElementById('agency-flyout');
    if (!flyout) return;
    const sync = () => {
      const visible = flyout.style.visibility === 'visible' &&
        Number(flyout.style.opacity || 0) > 0.01;
      if (doc.body.classList.contains('fg-flyout-handoff') !== visible) {
        doc.body.classList.toggle('fg-flyout-handoff', visible);
      }
    };
    new MutationObserver(sync).observe(flyout, { attributes: true, attributeFilter: ['style'] });
    sync();
  }

  // ---------------- 3) 右栏官方发布 / 官方来源 ----------------
  function releaseItems() {
    try {
      if (window.FGShare && typeof window.FGShare.getContext === 'function') {
        const ctx = window.FGShare.getContext();
        if (ctx && Array.isArray(ctx.items)) return ctx.items;
      }
    } catch (_) {}
    // Fallback: latest official releases, newest first (only if share-card.js is unavailable).
    try {
      return Q.releases().slice().sort((a, b) =>
        (Date.parse(b.published_at || '') || 0) - (Date.parse(a.published_at || '') || 0)
      ).slice(0, 8).map(r => ({
        ...r, _title: r.title_zh || r.title || '', _source: r.source_name || r.source || '',
        _kind: '', _ts: Date.parse(r.published_at || '') || null, _heat: 0, _fav: false,
      }));
    } catch (_) { return []; }
  }
  function renderReleasePane() {
    const list = doc.getElementById('fg-rp-list');
    if (!list) return;
    const sum = Q.summary();
    const summary = doc.getElementById('fg-rp-summary');
    if (summary) {
      summary.innerHTML = `<span><b>${sum.releaseCount}</b> 条官方发布 · ${sum.sourceCount} 家来源</span>` +
        '<span class="fg-rp-sort">已关注优先 · 社区热度降序 · 时间降序</span>';
    }
    const items = releaseItems();
    if (!items.length) {
      list.innerHTML = '<div class="fg-rp-empty">当前筛选下暂无官方发布。</div>';
      return;
    }
    list.innerHTML = items.map((r, i) => {
      const heat = Number(r._heat || 0), fav = !!r._fav;
      const badges = (heat > 0 ? `<span class="fg-rp-badge heat">热度 ${heat}</span>` : '') +
        (fav ? '<span class="fg-rp-badge fav">★ 已关注</span>' : '');
      return `<a class="fg-rp-card" data-selectable draggable="false" href="${esc(safeHref(r.url || '#'))}" target="_blank" rel="noopener noreferrer">` +
        `<span class="fg-rp-rank">${pad(i + 1)}</span>` +
        `<span><span class="fg-rp-title">${esc(r._title || r.title_zh || r.title || '（无标题）')}</span>` +
        `<span class="fg-rp-meta"><span>${esc(r._source || r.source_name || '官方来源')}</span>` +
        `<span>${esc(shortTime(r._ts || r.published_at))}</span>` +
        `<span class="fg-rp-kind">${esc(r._kind || '发布')}</span>${badges}</span></span></a>`;
    }).join('');
  }
  function syncRightMode() {
    const panel = doc.getElementById('right-panel');
    if (!panel) return;
    const title = (doc.getElementById('rp-title')?.textContent || '').trim();
    panel.classList.toggle('fg-rp-global', title === '全球');
  }
  function ensureRightTabs() {
    const panel = doc.getElementById('right-panel');
    const scroll = doc.getElementById('rp-scroll');
    const entity = doc.getElementById('rp-entity');
    if (!panel || !scroll || !entity) return;
    if (!panel.querySelector('.fg-rp-tabs')) {
      const head = scroll.querySelector(':scope > .rp-head');
      const tabs = doc.createElement('div');
      tabs.className = 'tab-shell glass-sub fg-rp-tabs';
      tabs.setAttribute('role', 'tablist');
      tabs.setAttribute('aria-label', '官方发布与官方来源');
      tabs.innerHTML =
        '<button type="button" class="active" role="tab" aria-selected="true" data-fg-rp-tab="release">官方发布</button>' +
        '<button type="button" role="tab" aria-selected="false" data-fg-rp-tab="sources">官方来源</button>';
      if (head) head.insertAdjacentElement('afterend', tabs); else scroll.insertBefore(tabs, scroll.firstChild);
      tabs.addEventListener('click', e => {
        const b = e.target.closest('button[data-fg-rp-tab]');
        if (!b) return;
        panel.dataset.fgRpTab = b.dataset.fgRpTab;
        tabs.querySelectorAll('[role="tab"]').forEach(x => {
          const on = x === b;
          x.classList.toggle('active', on);
          x.setAttribute('aria-selected', String(on));
        });
      });
      if (window.FGLiquidTabs) { try { window.FGLiquidTabs.init(tabs); } catch (_) {} }
    }
    if (!doc.getElementById('fg-rp-release')) {
      const pane = doc.createElement('section');
      pane.id = 'fg-rp-release';
      pane.setAttribute('aria-label', '官方发布');
      pane.innerHTML = '<div class="fg-rp-summary" id="fg-rp-summary"></div><div class="fg-rp-list" id="fg-rp-list"></div>';
      entity.insertBefore(pane, entity.firstChild);
    }
    if (!panel.dataset.fgRpTab) panel.dataset.fgRpTab = 'release';
    panel.classList.add('fg-rp-ready');
    syncRightMode();
    renderReleasePane();
  }

  // -------- boot & follow current app state; no data/logic changes --------
  buildTopWindowTabs();
  hideLegacyWindowFilter();
  moveTopStatsIntoCard();
  ensureRightTabs();
  setupFlyoutHandoff();

  // In case the data card is rebuilt in a future version, re-hide the old window group.
  const card = doc.querySelector('#capital-card');
  if (card) {
    new MutationObserver(hideLegacyWindowFilter).observe(card, { childList: true, subtree: true });
  }
  // The right-panel header changes between 全球 / a country or institution.
  const rpTitle = doc.getElementById('rp-title');
  if (rpTitle) new MutationObserver(syncRightMode).observe(rpTitle, { childList: true, subtree: true, characterData: true });

  let syncing = false;
  try {
    Q.subscribe(() => {
      if (syncing) return;
      syncing = true;
      try { syncTopWindowTabs(); renderReleasePane(); syncRightMode(); }
      finally { syncing = false; }
    });
  } catch (_) {}
})();
