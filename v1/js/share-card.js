/* ============================================================
 * FinGlobe · 可转发数据快照 / 转发摘要（v2）
 * 覆盖层：不修改 app.js、query.js 或数据；只接管现有两个导出按钮。
 *  - 原「导出地图 PNG」→ 生成「官方发布」分享卡：只列当前筛选下的官方发布，
 *    按用户收藏优先 → 社区热度降序 → 发布时间降序排序。
 *  - 原「复制数据引用」→ 复制同一排序的官方发布摘要 + 当前视图链接 + 标准引用。
 * ============================================================ */
(function () {
  'use strict';
  if (!window.FGQuery) return;
  const Q = window.FGQuery;
  const SOCIAL = window.SOCIAL_DATA || { items: {} };
  const FAVORITES_KEY = 'finglobe.favorites.v1';

  const LABEL_EXPORT = '生成分享卡片';
  const LABEL_COPY = '复制转发摘要';
  const MAX_ITEMS = 8;
  const FONT = '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",Arial,sans-serif';
  const NUMFONT = '"Inter","Segoe UI","Microsoft YaHei UI",Arial,sans-serif';
  const KIND_LABEL = { data: '数据', policy: '政策', news: '新闻' };
  const COLORS = {
    ink: '#0E1A2B', ink2: '#3E526A', muted: '#6E8197', faint: '#8295AA',
    blue: '#2F6BFF', blueDeep: '#1D4ED8', amber: '#E59A1A',
    line: 'rgba(14,26,43,.09)', card: 'rgba(255,255,255,.82)', cardStroke: 'rgba(255,255,255,.96)',
  };

  // ------------------------------------------------------------
  // 时间 / 文本 / 收藏
  // ------------------------------------------------------------
  const pad = n => String(n).padStart(2, '0');
  function toTs(v) {
    if (typeof v === 'number') return v;
    const t = Date.parse(String(v || ''));
    return Number.isFinite(t) ? t : NaN;
  }
  function bjParts(ts) {
    const d = new Date(ts + 8 * 3600e3);
    return {
      y: d.getUTCFullYear(), mo: pad(d.getUTCMonth() + 1), d: pad(d.getUTCDate()),
      h: pad(d.getUTCHours()), mi: pad(d.getUTCMinutes()),
    };
  }
  function fmtFull(ts) {
    if (!Number.isFinite(ts)) return '—';
    const p = bjParts(ts);
    return `${p.y}-${p.mo}-${p.d} ${p.h}:${p.mi}`;
  }
  function fmtShort(ts) {
    if (!Number.isFinite(ts)) return '—';
    const p = bjParts(ts);
    return `${p.mo}-${p.d} ${p.h}:${p.mi}`;
  }
  function todayBJ() {
    const p = bjParts(Date.now());
    return `${p.y}-${p.mo}-${p.d}`;
  }
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function titleOf(r) { return clean(r.title_zh || r.title || '（无标题）'); }
  function viewTitle() {
    let t = clean((document.querySelector('#rp-title') || {}).textContent || '');
    t = t.replace(/\s*·\s*.*$/, '').trim();
    return t || '全球';
  }
  function readFavorites() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY) || 'null');
      return {
        places: new Set((raw && Array.isArray(raw.places) ? raw.places : []).map(String)),
        sources: new Set((raw && Array.isArray(raw.sources) ? raw.sources : []).map(String)),
      };
    } catch (_) {
      return { places: new Set(), sources: new Set() };
    }
  }
  let sourceByIdCache = null;
  function sourceById() {
    if (sourceByIdCache) return sourceByIdCache;
    sourceByIdCache = new Map();
    const items = (window.SOURCES_DATA && Array.isArray(window.SOURCES_DATA.items)) ? window.SOURCES_DATA.items : [];
    for (const s of items) sourceByIdCache.set(String(s.id), s);
    return sourceByIdCache;
  }
  function isFavoriteRelease(r, fav) {
    if (!fav) return false;
    if (fav.sources.has(String(r.source_id))) return true;
    const s = sourceById().get(String(r.source_id));
    if (!s) return false;
    try { return fav.places.has(String(Q.sourceCountryKey(s))); } catch (_) { return false; }
  }
  function heatOf(r) {
    return Number((SOCIAL.items && SOCIAL.items[r.id] && SOCIAL.items[r.id].heat) || 0);
  }
  function sortReleasesForShare(rels) {
    const fav = readFavorites();
    return rels.map(r => {
      const ts = toTs(r.published_at);
      return {
        ...r,
        _ts: ts,
        _heat: heatOf(r),
        _fav: isFavoriteRelease(r, fav),
        _source: clean(r.source_name || '官方来源'),
        _title: titleOf(r),
        _kind: KIND_LABEL[r.kind] || clean(r.kind || '发布'),
      };
    }).sort((a, b) => (
      (Number(b._fav) - Number(a._fav)) ||
      (b._heat - a._heat) ||
      (b._ts - a._ts) ||
      String(b.id || '').localeCompare(String(a.id || ''))
    ));
  }

  // ------------------------------------------------------------
  // 当前筛选 → 分享模型
  // ------------------------------------------------------------
  function getContext() {
    const q = Q.get();
    const sum = Q.summary();
    const batch = Q.batch();
    const filtered = Q.releases().slice();
    const sorted = sortReleasesForShare(filtered);
    const items = sorted.slice(0, MAX_ITEMS);
    const focus = viewTitle();
    const windowText = q.window === 'all' ? '全部时间' : Q.labelOf(Q.WINDOWS, q.window);
    const kindText = q.kind === 'all' ? '全部类型' : (Q.labelOf(Q.KINDS, q.kind) + '类');
    const sourceTypeText = q.sourceType === 'all' ? '全部机构' : Q.labelOf(Q.SOURCE_TYPES, q.sourceType);
    const url = location.href;
    let catalog = url;
    try { catalog = new URL('sources.html', location.href).href; } catch (_) {}
    return {
      q, sum, batch, items, total: sorted.length, focus,
      windowText, kindText, sourceTypeText,
      favOnly: !!q.favoritesOnly, url, catalog, accessDate: todayBJ(),
      socialUpdated: SOCIAL.updated_at ? fmtFull(toTs(SOCIAL.updated_at)) : '',
      socialDays: Number(SOCIAL.window_days || 30),
    };
  }

  // ------------------------------------------------------------
  // 转发摘要：同一排序的官方发布 + 当前视图链接 + 引用
  // ------------------------------------------------------------
  function buildForwardText(ctx) {
    ctx = ctx || getContext();
    const { sum, items, focus, windowText, kindText, sourceTypeText, favOnly } = ctx;
    const lines = [];
    lines.push('【FinGlobe 官方发布快照】');
    lines.push('官方发布' + (focus && focus !== '全球' ? ' · 地图焦点：' + focus : ''));
    lines.push(`${windowText} · ${kindText} · ${sourceTypeText}${favOnly ? ' · 只看关注' : ''}`);
    lines.push(`截至 ${fmtFull(sum.anchor)}（北京时间）｜官方发布 ${sum.releaseCount} 条 · 官方来源 ${sum.sourceCount} 家 · 覆盖 ${sum.countryCount} 个国家/地区`);
    lines.push('筛选后官方发布（已关注优先 · 社区热度降序 · 时间降序）：');
    if (!items.length) {
      lines.push('当前筛选下暂无官方发布');
    } else {
      items.slice(0, 6).forEach((r, i) => {
        const bits = [r._source, fmtShort(r._ts), r._kind];
        if (r._heat > 0) bits.push('热度 ' + r._heat);
        if (r._fav) bits.push('已关注');
        lines.push(`${i + 1}. ${r._title} — ${bits.join(' · ')}`);
      });
      if (ctx.total > Math.min(6, items.length)) {
        lines.push(`…… 当前筛选共 ${ctx.total} 条，查看完整列表：${ctx.url}`);
      }
    }
    lines.push(`查看当前视图：${ctx.url}`);
    lines.push(`来源目录：${ctx.catalog}`);
    if (ctx.socialUpdated) {
      lines.push(`注：社区热度为公开社区近 ${ctx.socialDays} 天讨论聚合（更新 ${ctx.socialUpdated}），仅用于排序。`);
    }
    lines.push('');
    lines.push(`引用：FinGlobe. 官方发布：${focus || '全球'}，${windowText}，${kindText}，${sourceTypeText}（数据快照 ${fmtFull(sum.anchor)} 北京时间）[EB/OL]. ${ctx.url} [${ctx.accessDate}].`);
    return lines.join('\n');
  }

  // ------------------------------------------------------------
  // Canvas 小工具
  // ------------------------------------------------------------
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function ellipsize(c, text, maxWidth) {
    let t = String(text == null ? '' : text);
    if (c.measureText(t).width <= maxWidth) return t;
    let lo = 0, hi = t.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (c.measureText(t.slice(0, mid) + '…').width <= maxWidth) lo = mid; else hi = mid - 1;
    }
    return t.slice(0, lo) + '…';
  }
  function textFit(c, text, x, y, maxWidth, align) {
    const oldAlign = c.textAlign;
    if (align) c.textAlign = align;
    c.fillText(ellipsize(c, text, maxWidth), x, y);
    c.textAlign = oldAlign;
  }
  function wrapTitle(c, text, maxWidth, maxLines) {
    const chars = Array.from(String(text || ''));
    const lines = [];
    let cur = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (cur && c.measureText(cur + ch).width > maxWidth) {
        lines.push(cur);
        cur = '';
        if (lines.length >= maxLines) {
          let last = lines[maxLines - 1];
          while (last && c.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
          lines[maxLines - 1] = last + '…';
          return lines;
        }
      }
      cur += ch;
    }
    if (cur) lines.push(cur);
    return lines.slice(0, maxLines);
  }
  function drawPill(c, text, x, yTop, opts) {
    c.font = opts.font || `600 12.5px ${FONT}`;
    const padX = opts.padX == null ? 10 : opts.padX;
    const h = opts.h == null ? 24 : opts.h;
    const w = c.measureText(text).width + padX * 2;
    roundRect(c, x, yTop, w, h, h / 2);
    c.fillStyle = opts.bg; c.fill();
    if (opts.border) { c.strokeStyle = opts.border; c.lineWidth = 1; c.stroke(); }
    c.fillStyle = opts.color;
    const oldAlign = c.textAlign, oldBaseline = c.textBaseline;
    c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(text, x + padX, yTop + h / 2 + 0.5);
    c.textAlign = oldAlign; c.textBaseline = oldBaseline;
    return w;
  }
  function pillWidth(c, text, opts) {
    c.font = opts.font || `600 12.5px ${FONT}`;
    return c.measureText(text).width + (opts.padX == null ? 10 : opts.padX) * 2;
  }

  function drawShareCard(c, ctx, W, H) {
    const M = 64;
    // 冰蓝背景 + 柔和光斑
    const bg = c.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#F6FBFF'); bg.addColorStop(.55, '#EEF7FF'); bg.addColorStop(1, '#E4F0FB');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    let rg = c.createRadialGradient(W * .9, -40, 10, W * .9, -40, 640);
    rg.addColorStop(0, 'rgba(255,255,255,.95)'); rg.addColorStop(.42, 'rgba(186,221,255,.40)'); rg.addColorStop(1, 'rgba(186,221,255,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);
    rg = c.createRadialGradient(W * .1, H * .92, 20, W * .1, H * .92, 520);
    rg.addColorStop(0, 'rgba(147,197,255,.18)'); rg.addColorStop(1, 'rgba(147,197,255,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);

    // 品牌行 / 时点
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.beginPath(); c.arc(M + 9, 63, 7, 0, Math.PI * 2); c.fillStyle = COLORS.blue; c.fill();
    c.fillStyle = COLORS.ink; c.font = `700 27px ${NUMFONT}`;
    c.fillText('FinGlobe', M + 28, 72);
    c.fillStyle = COLORS.faint; c.font = `600 11px ${NUMFONT}`;
    c.fillText('GLOBAL OFFICIAL INTELLIGENCE', M + 155, 71);
    c.textAlign = 'right'; c.fillStyle = COLORS.muted; c.font = `500 15px ${FONT}`;
    c.fillText(`数据截至 ${fmtFull(ctx.sum.anchor)}（北京时间）`, W - M, 71);
    c.textAlign = 'left';

    // 标题 / 排序说明 / 当前筛选
    c.fillStyle = COLORS.ink; c.font = `800 52px ${FONT}`;
    const titleText = '官方发布';
    c.fillText(titleText, M, 150);
    const titleW = c.measureText(titleText).width;
    c.fillStyle = COLORS.blueDeep; c.font = `600 19px ${FONT}`;
    c.fillText('按热度与关注排序', M + titleW + 20, 149);
    c.fillStyle = COLORS.ink2; c.font = `500 17px ${FONT}`;
    let sub = `${ctx.windowText} · ${ctx.kindText} · ${ctx.sourceTypeText}${ctx.favOnly ? ' · 只看关注' : ''}`;
    if (ctx.focus && ctx.focus !== '全球') sub += `　｜　地图焦点：${ctx.focus}`;
    textFit(c, sub, M, 187, W - M * 2, 'left');
    c.fillStyle = COLORS.muted; c.font = `400 13.5px ${FONT}`;
    textFit(c, '排序：★ 已关注优先 → 社区热度降序 → 发布时间降序', M, 216, 640, 'left');
    c.textAlign = 'right';
    c.fillText(`筛选后 ${ctx.total} 条 · 显示前 ${ctx.items.length} 条`, W - M, 216);
    c.textAlign = 'left';

    // 列表
    const listTop = 252, rowH = 132;
    c.strokeStyle = COLORS.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(M, listTop - 8); c.lineTo(W - M, listTop - 8); c.stroke();
    if (!ctx.items.length) {
      c.fillStyle = COLORS.muted; c.font = `400 18px ${FONT}`;
      c.fillText('当前筛选下暂无官方发布', M, listTop + 55);
    }
    ctx.items.forEach((r, i) => {
      const top = listTop + i * rowH;
      // 排名
      c.fillStyle = i < 3 ? COLORS.blueDeep : COLORS.faint;
      c.font = `700 15px ${NUMFONT}`;
      c.textBaseline = 'alphabetic';
      c.fillText(String(i + 1).padStart(2, '0'), M, top + 42);
      // 标题：最多两行
      c.fillStyle = i === 0 && r._fav ? COLORS.blueDeep : COLORS.ink;
      c.font = `600 22px ${FONT}`;
      const lines = wrapTitle(c, r._title, W - M * 2 - 42, 2);
      lines.forEach((line, li) => c.fillText(line, M + 42, top + 39 + li * 31));
      // 元信息：机构 / 时间 / 类型
      const metaY = top + 100;
      c.fillStyle = COLORS.ink2; c.font = `600 14px ${FONT}`;
      textFit(c, r._source, M + 42, metaY, 300, 'left');
      c.fillStyle = COLORS.muted; c.font = `400 13px ${NUMFONT}`;
      c.fillText(fmtShort(r._ts), M + 364, metaY);
      c.fillStyle = COLORS.faint; c.font = `400 13px ${FONT}`;
      c.fillText(r._kind, M + 464, metaY);
      // 右侧标签：已关注 / 热度
      let rx = W - M;
      const pillY = metaY - 18, pillH = 25, pillFont = `600 12.5px ${FONT}`;
      if (r._fav) {
        const txt = '★ 已关注';
        const w = pillWidth(c, txt, { font: pillFont, padX: 10 });
        rx -= w;
        drawPill(c, txt, rx, pillY, { font: pillFont, padX: 10, h: pillH, bg: 'rgba(255,193,92,.20)', color: '#8A5A00', border: 'rgba(240,160,32,.36)' });
        rx -= 8;
      }
      if (r._heat > 0) {
        const txt = '热度 ' + r._heat;
        const w = pillWidth(c, txt, { font: pillFont, padX: 10 });
        rx -= w;
        drawPill(c, txt, rx, pillY, { font: pillFont, padX: 10, h: pillH, bg: 'rgba(245,165,36,.14)', color: '#9A5B00', border: 'rgba(245,165,36,.30)' });
      }
      c.strokeStyle = COLORS.line; c.lineWidth = 1;
      c.beginPath(); c.moveTo(M, top + rowH - 9); c.lineTo(W - M, top + rowH - 9); c.stroke();
    });

    // 页脚
    const lineY = H - 66;
    c.strokeStyle = COLORS.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(M, lineY); c.lineTo(W - M, lineY); c.stroke();
    c.fillStyle = COLORS.muted; c.font = `400 12.5px ${FONT}`;
    let sourceNote = '数据来源：各机构官网 RSS/API · 社区热度为公开社区聚合';
    if (ctx.socialUpdated) sourceNote += `（更新 ${ctx.socialUpdated}）`;
    sourceNote += ' · 仅供学习科研';
    textFit(c, sourceNote, M, lineY + 25, W - M * 2, 'left');
    c.fillStyle = '#55708D'; c.font = `500 13px ${FONT}`;
    c.fillText('FinGlobe · 全球官方来源与机构动态', M, lineY + 49);
    c.fillStyle = COLORS.faint; c.font = `400 12px ${NUMFONT}`;
    textFit(c, ctx.url, W - M, lineY + 49, 600, 'right');
  }

  function cardHeight(ctx) {
    return 252 + Math.max(1, ctx.items.length) * 132 + 92;
  }

  let geoCache = null;
  async function renderShareCard() {
    const ctx = getContext();
    const W = 1200, S = 1.5;
    const H = cardHeight(ctx);
    const canvas = document.createElement('canvas');
    canvas.width = W * S; canvas.height = H * S;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('canvas unavailable');
    c.scale(S, S);
    drawShareCard(c, ctx, W, H);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('png encode failed')), 'image/png');
    });
    const stamp = (() => {
      const p = bjParts(Date.now());
      return `${p.y}${p.mo}${p.d}-${p.h}${p.mi}`;
    })();
    const q = ctx.q;
    const bits = ['finglobe-releases'];
    if (q.window && q.window !== 'all') bits.push(q.window);
    if (q.kind && q.kind !== 'all') bits.push(q.kind);
    if (q.sourceType && q.sourceType !== 'all') bits.push(q.sourceType.replace(/[^a-z-]/gi, ''));
    bits.push(stamp);
    return { blob, canvas, ctx, filename: bits.join('-') + '.png' };
  }

  // ------------------------------------------------------------
  // 按钮接管
  // ------------------------------------------------------------
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function flashButton(btn, text, label, ms) {
    btn.dataset.shareFlash = '1';
    btn.textContent = text;
    clearTimeout(Number(btn.dataset.shareTimer || 0));
    btn.dataset.shareTimer = String(setTimeout(() => {
      delete btn.dataset.shareFlash; delete btn.dataset.shareTimer;
      btn.textContent = label;
    }, ms || 1800));
  }
  async function doCopy(btn) {
    if (btn.dataset.shareBusy) return;
    btn.dataset.shareBusy = '1';
    const text = buildForwardText();
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (_) {}
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (_) {}
      ta.remove();
    }
    delete btn.dataset.shareBusy;
    flashButton(btn, ok ? '已复制摘要 ✓' : '复制失败', LABEL_COPY, ok ? 1900 : 1500);
  }
  async function doExport(btn) {
    if (btn.dataset.shareBusy) return;
    btn.dataset.shareBusy = '1';
    btn.disabled = true;
    btn.textContent = '生成中…';
    try {
      const result = await renderShareCard();
      downloadBlob(result.blob, result.filename);
      delete btn.dataset.shareBusy;
      btn.disabled = false;
      flashButton(btn, '已生成 ✓', LABEL_EXPORT, 1800);
    } catch (err) {
      console.error('FinGlobe share card failed', err);
      delete btn.dataset.shareBusy;
      btn.disabled = false;
      flashButton(btn, '生成失败', LABEL_EXPORT, 1600);
    }
  }

  // 捕获阶段先于 app.js 绑在按钮上的旧导出逻辑，阻止旧行为执行。
  document.addEventListener('click', e => {
    if (!e.target || !e.target.closest) return;
    if (!window.FGQuery) return;
    const exportBtn = e.target.closest('#export-map-png');
    const copyBtn = e.target.closest('#copy-citation');
    if (!exportBtn && !copyBtn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (exportBtn) doExport(exportBtn);
    else doCopy(copyBtn);
  }, true);

  // 页面每次按筛选重绘数据卡时，都会重建按钮；通过 observer 恢复新标签。
  function relabel() {
    const e = document.getElementById('export-map-png');
    const cp = document.getElementById('copy-citation');
    if (e && !e.dataset.shareBusy && !e.dataset.shareFlash) {
      if (e.textContent !== LABEL_EXPORT) e.textContent = LABEL_EXPORT;
      e.title = '生成包含当前筛选官方发布的分享卡 PNG（已关注优先 · 热度降序 · 时间降序）';
      e.setAttribute('aria-label', '生成可转发的官方发布分享卡');
    }
    if (cp && !cp.dataset.shareBusy && !cp.dataset.shareFlash) {
      if (cp.textContent !== LABEL_COPY) cp.textContent = LABEL_COPY;
      cp.title = '复制：当前筛选官方发布摘要（已关注优先 · 热度降序）+ 当前视图链接 + 引用';
      cp.setAttribute('aria-label', '复制可转发的官方发布摘要和引用');
    }
  }
  try {
    new MutationObserver(relabel).observe(document.body, { childList: true, subtree: true, characterData: true });
  } catch (_) {}
  relabel();
  // 暴露给测试/集成；不改变任何数据或原始按钮
  window.FGShare = {
    getContext,
    buildForwardText,
    renderShareCard,
    labels: { export: LABEL_EXPORT, copy: LABEL_COPY },
  };
})();
