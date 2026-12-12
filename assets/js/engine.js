/**
 * engine.js —— 平滑滚动 / 视差 / 点击屏蔽
 *
 * 全部参数来自 delassus 实测：
 *   平滑滚动 lerp 0.1
 *   视差写回 matrix(1,0,0,1,0,y)
 *   滚动屏蔽点击 0.5/帧 累加器
 */
(function () {
  'use strict';

  const GZU = (window.GZU = window.GZU || {});
  const html = document.documentElement;

  /* =========================================================
   * 0. 工具
   * =======================================================*/
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  /** 把视差单位归一化：20v=视口百分比 / 20%=父元素百分比 / 20=自身百分比 */
  function toPx(value, elSize, parentSize, vh) {
    if (typeof value === 'number') return value;
    const last = String(value).slice(-1);
    const n = parseFloat(value);
    if (last === 'v') return (n / 100) * vh;
    if (last === '%') return (parentSize * n) / 100;
    return (elSize * n) / 100;
  }

  /* =========================================================
   * 1. 设计坐标系（1440×900 稿 → 视口等比缩放）
   *    所有元素用设计 px 定位，整块画布 scale，位置/大小 1:1
   * =======================================================*/
  const Stage = {
    W: 1440,
    H: 900,
    /* 单屏视图里内容真正的底边：索引页最下面那个元素是 Discover 胶囊，
       底边在设计稿的 y=661（579+82）。900 里剩下的 239px 全是空白。 */
    CONTENT_BOTTOM: 661,
    /* 窗口很矮时，内容下面至少还要留这么多（设计 px），否则胶囊会贴到窗口底边 */
    BOTTOM_PAD: 60,
    s: 1,
    sFit: 1,
    vw: 0,
    vh: 0,

    measure() {
      this.vw = window.innerWidth;
      this.vh = window.innerHeight;
      // 滚动视图按宽度铺满：任何宽高比下都不会露出两侧底色
      this.s = this.vw / this.W;
      // 单屏视图：按"内容 + 下边距保底放得下"来定缩放（见 placeCentered）
      this.sFit = Math.min(this.s, this.vh / (this.CONTENT_BOTTOM + this.BOTTOM_PAD));
      return this.s;
    },

    /**
     * 单屏视图（开屏 / 索引）：保证内容完整、同时宽度不缩水。
     *
     * 之前按 min(宽比, 高比) 缩放，窗口比 16:10 扁的时候整块会缩小并左右留边 ——
     * 表面上比例没变，但视频从 1054 缩到 938、顶边从 59 掉到 52，
     * 看起来就是"整体小一圈、还偏高"。
     *
     * 现在按"内容能放进窗口"来算：设计稿里内容只到 y=661，下面 239px 是空白，
     * 所以 900 之外的高度本就不用保。宽度永远 1:1 铺满（窗口够宽时），
     * 窗口矮就贴顶、裁掉的正好是底部那块空白 —— 内容一个像素都不切。
     */
    placeCentered(canvas) {
      this.measure();
      const s = this.sFit;
      const x = (this.vw - this.W * s) / 2;
      const y = Math.max(0, (this.vh - this.H * s) / 2); // 矮窗口贴顶，高窗口居中
      canvas.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    },

    /** 滚动视图：水平居中，纵向由滚动值决定 */
    placeScroll(canvas, offsetY) {
      const x = (this.vw - this.W * this.s) / 2;
      canvas.style.transform = `translate(${x}px, ${offsetY}px) scale(${this.s})`;
    },
  };

  /* =========================================================
   * 2. 平滑滚动（原站 _fnSmooth）
   *    cur += 0.1 * (target - cur)
   * =======================================================*/
  const Scroll = {
    current: 0,
    target: 0,
    max: 0,
    _host: null,
    _canvas: null,

    /** 绑定一个可滚动视图。scaled=true 表示 canvas 在设计坐标系内（1440 稿） */
    bind(canvas, scaled = true) {
      this._canvas = canvas;
      this._scaled = scaled;
      this.current = 0;
      this.target = 0;
      this.max = 0;
      this.measure();
    },

    measure() {
      if (!this._canvas) return;
      const h = this._scaled ? this._canvas.offsetHeight * Stage.s : this._canvas.offsetHeight;
      this.max = Math.max(0, h - Stage.vh);
    },

    /** 由 wheel / touch 调用，delta 是"想滚多远" */
    push(delta) {
      this.target = clamp(this.target + delta, 0, this.max);
    },

    jump(y) {
      this.target = this.current = clamp(y, 0, this.max);
      this.apply();
    },

    apply() {
      if (!this._canvas) return;
      if (this._scaled) {
        Stage.placeScroll(this._canvas, -this.current);
      } else {
        this._canvas.style.transform = `matrix(1,0,0,1,0,${(-this.current).toFixed(3)})`;
      }
    },

    /** 每帧推进，返回是否仍在动 */
    step() {
      const diff = this.target - this.current;
      if (Math.abs(diff) < 0.05) {
        this.current = this.target;
        this.apply();
        return false;
      }
      this.current += diff * 0.1;
      this.apply();
      return true;
    },
  };

  /* =========================================================
   * 2. 视差（原站 data-prllx-item）
   * =======================================================*/
  const Parallax = {
    items: [],
    _scroll: null,

    scan(root, scrollRef) {
      this._scroll = scrollRef;
      this.items = Array.from(
        root.querySelectorAll('[data-prllx-item]')
      ).map((el) => ({
        el,
        speed: el.dataset.speed !== undefined ? parseFloat(el.dataset.speed) : 1,
        ds: el.dataset.deltaStart ?? 0,
        de: el.dataset.deltaEnd ?? 0,
        invert: el.hasAttribute('data-invert'),
        top: 0,
        height: 0,
        start: 0,
        translation: 0,
      }));
      this.cache();
    },

    cache() {
      const vh = window.innerHeight;
      for (const it of this.items) {
        // 量之前先清掉位移，否则会把上一帧的 transform 算进坐标
        const prev = it.el.style.transform;
        it.el.style.transform = 'none';
        const rect = it.el.getBoundingClientRect();
        const parent = it.el.parentElement
          ? it.el.parentElement.getBoundingClientRect()
          : { height: vh };
        it.el.style.transform = prev;

        it.top = rect.top + (this._scroll ? this._scroll.current : 0);
        it.height = rect.height;

        const a = toPx(it.ds, rect.height, parent.height, vh);
        const b = toPx(it.de, rect.height, parent.height, vh);
        it.start = it.invert ? b : a;
        it.translation = (it.invert ? a : b) - it.start;
      }
    },

    render(scrollTop) {
      const vh = window.innerHeight;
      for (const it of this.items) {
        if (!it.height) continue;
        // 0 = 顶部刚进视口底部；1 = 底部刚离开视口顶部
        const ratio =
          clamp((scrollTop + vh - it.top) / (vh + it.height), 0, 1) * it.speed;
        const y = it.start + it.translation * ratio;
        it.el.style.transform = `matrix(1,0,0,1,0,${y.toFixed(3)})`;
      }
    },

    reset() {
      this.items = [];
    },
  };

  /* =========================================================
   * 3. 滚动时屏蔽点击（原站 _setupPointer，10 行版）
   * =======================================================*/
  const ClickLock = {
    el: null,
    acc: 0,
    step: 0.5,
    locked: false,

    init() {
      this.el = document.createElement('div');
      this.el.className = 'click-lock';
      document.body.appendChild(this.el);
    },

    /** 每次滚动调用 */
    trigger() {
      this.acc = 0;
      if (!this.locked) {
        this.el.style.pointerEvents = 'all';
        this.locked = true;
      }
    },

    /** 每帧调用 */
    tick() {
      if (!this.locked) return;
      this.acc += this.step;
      if (this.acc >= 1) {
        this.el.style.pointerEvents = 'none';
        this.locked = false;
      }
    },
  };

  /* =========================================================
   * 4. 输入归一化（滚轮 + 触摸）
   *    原站 Wheel: velocity .2 / limit 1 / minToChange .3
   * =======================================================*/
  const Input = {
    _onWheel: null,
    _onTouchStart: null,
    _onTouchMove: null,

    bind({ onDelta }) {
      this.unbind();

      this._onWheel = (e) => {
        e.preventDefault();
        // 归一化：不同设备 deltaY 差一个数量级
        const raw = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        if (Math.abs(raw) < 0.3) return; // 死区，过滤触控板抖动
        onDelta(clamp(raw, -120, 120));
      };
      window.addEventListener('wheel', this._onWheel, { passive: false });

      let lastY = 0;
      this._onTouchStart = (e) => {
        if (e.touches.length !== 1) return;
        lastY = e.touches[0].clientY;
      };
      this._onTouchMove = (e) => {
        if (e.touches.length !== 1) return;
        const y = e.touches[0].clientY;
        onDelta(clamp((lastY - y) * 1.2, -120, 120));
        lastY = y;
      };
      window.addEventListener('touchstart', this._onTouchStart, { passive: true });
      window.addEventListener('touchmove', this._onTouchMove, { passive: true });
    },

    unbind() {
      if (this._onWheel) window.removeEventListener('wheel', this._onWheel);
      if (this._onTouchStart) window.removeEventListener('touchstart', this._onTouchStart);
      if (this._onTouchMove) window.removeEventListener('touchmove', this._onTouchMove);
      this._onWheel = this._onTouchStart = this._onTouchMove = null;
    },
  };

  /* =========================================================
   * 5. 统一 rAF 主循环
   *    全站只有一个 requestAnimationFrame
   * =======================================================*/
  const Loop = {
    _fn: null,
    _raf: 0,

    start(fn) {
      this._fn = fn;
      if (this._raf) return;
      const tick = () => {
        this._raf = requestAnimationFrame(tick);
        this._fn();
      };
      this._raf = requestAnimationFrame(tick);
    },

    stop() {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    },
  };

  /* =========================================================
   * 导出
   * =======================================================*/
  GZU.engine = { Stage, Scroll, Parallax, ClickLock, Input, Loop, clamp, lerp };
})();
