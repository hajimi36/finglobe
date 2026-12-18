/* ============================================================
 * Finglobe 统一动效引擎（无第三方依赖）
 * - 面板开合：iOS 弹簧（rAF 半隐式欧拉积分，禁止用 cubic-bezier/linear() 冒充）
 *   令牌：stiffness 322 / damping 28 / mass 1
 *         ⇔ response 0.35s、dampingFraction 0.78（过冲约 2%）
 * - 动画中改目标：保留当前位移 + 当前速度重新指向目标，不排队、不叠加
 * - 拖拽：pointer events 1:1 跟手；越界橡皮筋 0.55 衰减；松手按 位置+速度 吸附 0/1 档；
 *         pointercancel 回吸最近档位
 * - prefers-reduced-motion：不跑弹簧，直接到位
 * 其余（内容淡入 / 弹出层 / 小按钮反馈）用 CSS Android 缓动令牌：
 *   --motion-short/medium/long + --ease-standard/decelerate/accelerate
 * ============================================================ */
window.Motion = (() => {
  const SPRING = { stiffness: 322, damping: 28, mass: 1 };
  const SUBSTEP = 1 / 240;   // 积分子步长，保证大帧间隔下数值稳定
  const MAX_DT = 0.05;       // 单帧最大步长，防切后台跳变
  const REST_X = 0.0008;     // 位移收敛阈值（进度 0..1）
  const REST_V = 0.02;       // 速度收敛阈值（1/s）
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => rm.matches;

  /* 面板弹簧控制器：进度 p ∈ [0,1]，1 = 展开可见（位移 0），0 = 收起（位移 distance*dir） */
  class Panel {
    constructor(opts) {
      this.el = opts.el;
      this.axis = opts.axis || 'y';
      this.dir = opts.dir || 1;
      this.distance = opts.distance || 0; // number | () => number
      this.onProgress = opts.onProgress || null;
      this.value = opts.initial ? 1 : 0;
      this.target = this.value;
      this.velocity = 0;
      this.moving = false;
      this.dragging = false;
      this._raf = 0;
      this._last = 0;
      this._tick = this._tick.bind(this);
      this.render();
    }
    _dist() {
      const d = typeof this.distance === 'function' ? this.distance() : this.distance;
      return Math.max(0, d || 0);
    }
    render() {
      const p = this.value;
      const off = (1 - p) * this._dist() * this.dir;
      /* 静止展开态不保留 transform：面板静止时保持无 transform 的普通层，
         仅运动中（配 .is-moving）或停在被收起的屏外位置时写 transform。 */
      if (!this.moving && !this.dragging && Math.abs(off) < 0.01) {
        this.el.style.transform = '';
      } else {
        this.el.style.transform = this.axis === 'x'
          ? `translate3d(${off.toFixed(2)}px,0,0)`
          : `translate3d(0,${off.toFixed(2)}px,0)`;
      }
      if (this.onProgress) this.onProgress(p, this.moving);
    }
    /* 动画/拖拽期间加 .is-moving：玻璃折射临时降级为色调层（避开动画掉帧/暗块），静止后恢复 */
    _setMoving(on) {
      if (this.moving === on) return;
      this.moving = on;
      this.el.classList.toggle('is-moving', on);
    }
    /* 点击 / 键盘 / 状态同步：指向新目标；保留当前位移与当前速度（中断反向不跳回起点、不排队） */
    setTarget(open) {
      if (this.dragging) return;
      const t = open ? 1 : 0;
      if (this.target === t) return;
      this.target = t;
      if (reduced()) { this.jumpTo(t); return; }
      this._start();
    }
    _start() {
      if (this._raf) return;
      this._setMoving(true);
      this._last = 0;
      this._raf = requestAnimationFrame(this._tick);
    }
    _tick(now) {
      if (!this._last) this._last = now;
      const dt = Math.min((now - this._last) / 1000, MAX_DT);
      this._last = now;
      const k = SPRING.stiffness, c = SPRING.damping, m = SPRING.mass;
      let remain = dt;
      while (remain > 1e-6) {
        const h = Math.min(SUBSTEP, remain);
        const a = (-k * (this.value - this.target) - c * this.velocity) / m;
        this.velocity += a * h;
        this.value += this.velocity * h;
        remain -= h;
      }
      if (Math.abs(this.value - this.target) < REST_X && Math.abs(this.velocity) < REST_V) {
        this.value = this.target;
        this.velocity = 0;
        this._raf = 0;
        this._last = 0;
        this._setMoving(false); // 先退出运动态，再 render（展开到位时会清除 inline transform）
        this.render();
        return;
      }
      this.render();
      this._raf = requestAnimationFrame(this._tick);
    }
    _stop() {
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._last = 0;
    }
    jumpTo(open) {
      this._stop();
      this.value = this.target = open ? 1 : 0;
      this.velocity = 0;
      this._setMoving(false);
      this.render();
    }
    /* 拖拽中：1:1 写入位置（中断当前弹簧，不排队） */
    dragTo(p) {
      this.dragging = true;
      this._stop();
      this.value = p;
      this.render();
      this._setMoving(true);
    }
    /* 松手：带释放速度继续弹簧 */
    endDrag(open, velocity) {
      this.dragging = false;
      this.target = open ? 1 : 0;
      if (reduced()) { this.jumpTo(open); return; }
      this.velocity = velocity || 0;
      this._start();
    }
    /* pointercancel：不带速度回吸最近档位；返回最终展开方向 */
    cancelDrag() {
      this.dragging = false;
      const open = this.value >= 0.5;
      this.target = open ? 1 : 0;
      if (reduced()) { this.jumpTo(open); return open; }
      this.velocity = 0;
      this._start();
      return open;
    }
  }

  /* 数值弹簧（单位 px）：用于附属栏换栏时的宽/高尺寸过渡，与 Panel 共用同一组弹簧参数
     k=322 / c=28 / m=1（response 0.35s、dampingFraction 0.78）；中断时保留当前值+速度继续 */
  const REST_PX = 0.2;   // 尺寸收敛阈值 px
  const REST_VP = 5;     // 尺寸速度收敛阈值 px/s
  class SpringValue {
    constructor(opts = {}) {
      this.value = opts.value || 0;
      this.target = this.value;
      this.velocity = 0;
      this.stiffness = opts.stiffness || SPRING.stiffness;
      this.damping = opts.damping || SPRING.damping;
      this.mass = opts.mass || SPRING.mass;
      this.onUpdate = opts.onUpdate || null;
      this.onRest = opts.onRest || null;
      this._raf = 0;
      this._last = 0;
      this._tick = this._tick.bind(this);
    }
    get active() { return !!this._raf; }
    _start() {
      if (this._raf) return;
      this._last = 0;
      this._raf = requestAnimationFrame(this._tick);
    }
    _tick(now) {
      if (!this._last) this._last = now;
      const dt = Math.min((now - this._last) / 1000, MAX_DT);
      this._last = now;
      const k = this.stiffness, c = this.damping, m = this.mass;
      let remain = dt;
      while (remain > 1e-6) {
        const h = Math.min(SUBSTEP, remain);
        const a = (-k * (this.value - this.target) - c * this.velocity) / m;
        this.velocity += a * h;
        this.value += this.velocity * h;
        remain -= h;
      }
      if (Math.abs(this.value - this.target) < REST_PX && Math.abs(this.velocity) < REST_VP) {
        this.value = this.target;
        this.velocity = 0;
        this._raf = 0;
        this._last = 0;
        if (this.onUpdate) this.onUpdate(this.value);
        if (this.onRest) this.onRest();
        return;
      }
      if (this.onUpdate) this.onUpdate(this.value);
      this._raf = requestAnimationFrame(this._tick);
    }
    stop() {
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._last = 0;
    }
    /* 直接到位（reduced-motion / 尺寸未变化） */
    jumpTo(v) {
      this.stop();
      this.value = this.target = v;
      this.velocity = 0;
      if (this.onUpdate) this.onUpdate(this.value);
      if (this.onRest) this.onRest();
    }
    /* 指向新目标：动画中再次调用保留当前 value 与 velocity，从当前尺寸/速度继续，不排队不重置 */
    setTarget(t, velocity) {
      this.target = t;
      if (reduced()) { this.jumpTo(t); return; }
      if (velocity != null) this.velocity = velocity;
      this._start();
    }
  }

  /* 拖拽手柄（通用组件，底部抽屉与左右侧栏共用）：
     仅手柄响应指针（内容区不接管）；1:1 跟手 0 延迟；越界橡皮筋 0.55 衰减；
     松手按 位置+速度 吸附 0/1 档（达到 openRatio 或高速甩动），否则回弹原状态；
     pointercancel 回吸最近档位；纯点击（未移动）不产生位移，交给 click / onTap。
     方向：axis 取坐标轴（x=侧栏 / y=底部抽屉），sign=panel.dir 为收起方向：
     坐标位移 * sign > 0 趋向收起(p→0)，< 0 趋向展开(p→1) 并越过 1 时走橡皮筋。 */
  function attachDrag(opts) {
    const handle = opts.handle;
    const panel = opts.panel;
    const axis = opts.axis || panel.axis || 'y';   // 拖拽轴：'x' 横向（侧栏） / 'y' 纵向（底部抽屉）
    const sign = opts.dir || panel.dir || 1;        // 收起方向：位移 * sign > 0 趋向收起(0)
    const rubber = opts.rubber ?? 0.55;
    const openRatio = opts.openRatio ?? 0.65;       // 松手时 p ≥ openRatio 视为展开
    const flingPx = opts.flingVelocity ?? 600;      // 甩动速度阈值（px/s）
    const onState = opts.onState || (() => {});
    const onTap = opts.onTap || null;
    const distOf = () => (typeof panel.distance === 'function' ? panel.distance() : panel.distance) || 1;
    const posOf = e => (axis === 'x' ? e.clientX : e.clientY);
    const axisCls = axis === 'x' ? 'is-dragging-x' : 'is-dragging-y';
    let g = null;
    let moved = false;
    let suppressClick = false;

    function onDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (g) return;
      const startPos = posOf(e);
      g = { id: e.pointerId, startPos, startP: panel.value, lastPos: startPos, lastT: performance.now(), vp: 0, d: distOf(), targetBefore: panel.target };
      moved = false;
      suppressClick = false;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      handle.classList.add('is-dragging');
      document.body.classList.add('is-panel-dragging', axisCls); // 拖动期间禁文本选择 + 统一光标
      panel.dragTo(panel.value); // 按住即接管：中断弹簧，从当前位移继续
      e.preventDefault();
    }
    function onMove(e) {
      if (!g || e.pointerId !== g.id) return;
      const now = performance.now();
      const pos = posOf(e);
      const delta = pos - g.startPos;
      if (Math.abs(delta) > 4) moved = true;
      let p = g.startP - (delta * sign) / g.d;       // delta*sign>0 → 趋向收起(0)
      if (p > 1) p = 1 + (p - 1) * rubber;           // 越界橡皮筋 0.55
      else if (p < 0) p = p * rubber;
      const dt = Math.max(1, now - g.lastT);
      const inst = -(((pos - g.lastPos) / dt) * 1000 * sign) / g.d; // p/s
      g.vp = g.vp * 0.72 + inst * 0.28;
      g.lastPos = pos;
      g.lastT = now;
      panel.dragTo(p);
    }
    function finish(e, cancelled) {
      if (!g || (e.pointerId !== undefined && e.pointerId !== g.id)) return;
      const s = g;
      g = null;
      handle.classList.remove('is-dragging');
      document.body.classList.remove('is-panel-dragging', axisCls);
      try { handle.releasePointerCapture(s.id); } catch (_) {}
      if (cancelled) {
        moved = false;
        const open = panel.cancelDrag();
        onState(open);
        return;
      }
      if (!moved) {
        // 纯点击（未拖动）：不产生位移，交给后续 click 事件（onTap / 原生按钮 click）；不吞掉 click。
        panel.dragging = false;
        if (Math.abs(s.targetBefore - panel.value) > 1e-4) {
          // 弹簧动画中途按住又原地松开：继续回到原目标，不卡在半途
          panel.target = s.targetBefore;
          if (reduced()) panel.jumpTo(panel.target);
          else panel._start();
        } else {
          panel.target = panel.value;
          panel._setMoving(false);
        }
        return;
      }
      // 拖拽结束后浏览器可能补发 click：用 window 捕获阶段一次性拦截，避免触发手柄上的原生 click 逻辑
      suppressClick = true;
      const block = ev => { if (!suppressClick) return; ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', block, true);
      setTimeout(() => { suppressClick = false; window.removeEventListener('click', block, true); }, 0);
      if (performance.now() - s.lastT > 90) s.vp = 0; // 松手前停顿 → 速度视为 0
      const flingP = flingPx / (s.d || distOf());     // px/s → p/s
      const p = panel.value;
      let open;
      if (s.vp < -flingP) open = false;              // 高速甩向收起
      else if (s.vp > flingP) open = true;           // 高速甩向展开
      else open = p >= openRatio;
      panel.endDrag(open, s.vp);
      onState(open);
    }
    function onClick(e) {
      if (suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
      if (onTap) { e.preventDefault(); onTap(); }
    }
    function onUp(e) { finish(e, false); }
    function onCancel(e) { finish(e, true); }
    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    handle.addEventListener('click', onClick);
    return function detach() {
      handle.removeEventListener('pointerdown', onDown);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      handle.removeEventListener('click', onClick);
      document.body.classList.remove('is-panel-dragging', axisCls);
    };
  }

  return { SPRING, reduced, Panel, SpringValue, attachDrag };
})();
