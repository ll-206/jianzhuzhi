/**
 * views.js —— 四个视图
 *
 * 坐标体系：设计稿是 1440×900 的固定坐标稿。
 * 每个视图把内容放进 `.canvas`（1440 宽），由 Stage 统一缩放，
 * 元素用设计 px 绝对定位 —— 位置与大小和设计稿 1:1。
 */
(function () {
  'use strict';

  const GZU = window.GZU;
  const { Scroll, Parallax, Stage, clamp } = GZU.engine;

  const build = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };

  /* 开场片（21.9 MB）只有一个 <video>，动态页一出现就让它在后台开始加载。
     不预热的话，"点按钮 → 开屏片" 会有 100~300ms 只有底色、没有画面的空档，
     看起来就是点下去卡了一下。 */
  let introVideo = null;
  function warmIntroVideo() {
    if (introVideo) return introVideo;
    const v = document.createElement('video');
    v.className = 'intro__video';
    v.muted = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.poster = './assets/img/intro-poster.webp';
    v.src = './assets/video/intro.mp4';
    v.load();
    introVideo = v;
    return v;
  }

  /* 视频素材是否已就位。false = 只用照片顶替，不向 404 的 mp4 发请求。
     5 条索引页主视频已放到 assets/video/<id>.mp4（1280×720 / 24fps / 7s / 有音轨，播放时静音） */
  const HAS_VIDEO = true;

  /** 按背景亮度选箭头颜色，保证在任意地标底色上都看得清 */
  const contrastOn = (hex) => {
    const c = String(hex || '').replace('#', '');
    if (c.length < 6) return '#ffffff';
    const ch = (i) => parseInt(c.slice(i, i + 2), 16) / 255;
    const lum = 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
    return lum > 0.55 ? '#18181b' : '#ffffff';
  };

  /* =========================================================
   * 0. 动态页 splash —— 设计稿 Frame 13 ~ Frame 53
   *
   *    结构：5 个地标逐张居中显示（每帧 1440×900，图中心都在 720,450），
   *          放完切到收尾页：标题「广州大学」+ 副标题 + 一个胶囊按钮。
   *
   *    关键作用：按钮那一下点击 = 浏览器的「用户激活」。
   *          有了它，后面的开屏视频才能**有声、从第 0 帧**直接播放
   *          （file:// 下没有任何交互时，有声自动播放一定被拦）。
   * =======================================================*/
  const SPLASH = {
    slideMs: 260, // 每帧停留（40 帧 × 260ms ≈ 10.4 秒）
    fadeMs: 170, // 交叉淡入
    /* 设计稿 Frame 13 ~ Frame 52 = 40 帧，同一组 5 张图重复 8 轮。
       这 40 帧在设计稿里左右等距排列（间距 1440），左右顺序 = 播放顺序。 */
    order: ['tower', 'gate', 'library', 'pavilion', 'stone'],
    cycles: 8,
    /* 5 个轮播位（顺序 = 设计稿 Frame 13→17 从左到右 = 播放顺序）：
       钟楼 → 正门 → 图书馆 → 德馨亭 → 校名石
       每个位置的底色、框位置尺寸、imageTransform 裁剪矩阵、原图，
       全部由 Figma REST API 读出（见 .work/figma-pull2.mjs），不是估的。 */
    slots: [
      {
        id: 'tower', name: '钟楼',
        bg: '#58B1FF', x: 539, y: 307, w: 363, h: 286,
        a: 0.954145610332489, b: 0.5643901228904724,
        tx: 0.03736259788274765, ty: 0.10927708446979523,
        src: './assets/img/splash/tower.webp',
      },
      {
        id: 'gate', name: '正门',
        bg: '#FF9924', x: 620, y: 300, w: 201, h: 301,
        a: 0.8646319508552551, b: 0.9701974391937256,
        tx: 0.15808823704719543, ty: 0.028567234054207802,
        src: './assets/img/splash/gate.webp',
      },
      {
        id: 'library', name: '图书馆',
        bg: '#FFD324', x: 580, y: 298, w: 281, h: 305,
        a: 1, b: 0.48783183097839355,
        tx: 0, ty: 0.2654867172241211,
        src: './assets/img/splash/library.webp',
      },
      {
        id: 'pavilion', name: '德馨亭',
        bg: '#FF6366', x: 582, y: 270, w: 275, h: 360,
        a: 0.3483632206916809, b: 0.815125048160553,
        tx: 0.5161065459251404, ty: 0.05698706582188606,
        src: './assets/img/splash/pavilion.webp',
      },
      {
        id: 'stone', name: '校名石',
        bg: '#3CF0A5', x: 489, y: 374, w: 461, h: 152,
        a: 0.3495248556137085, b: 0.15429987013339996,
        tx: 0.29897239804267883, ty: 0.301687091588974,
        src: './assets/img/splash/stone.webp',
      },
    ],
    /* 收尾页 Frame 53：深绿底 + 标题 + 副标题 + 玻璃胶囊按钮（白 10%） */
    end: {
      bg: '#007343',
      title: '广州大学', // 42dot Sans 800 / 128px / 行高 153
      sub: '薪火百年，在广大，向未来', // 42dot Sans 500 / 32px / 行高 38
      cta: 'Discover', // 按钮文案（700 / 20px）
    },
  };

  /** 40 帧的播放序列（8 轮 × 5 张） */
  const splashFrames = () => {
    const out = [];
    for (let c = 0; c < SPLASH.cycles; c++) out.push(...SPLASH.order);
    return out;
  };

  /** 按 imageTransform 算出原图在框内的渲染尺寸与偏移（等价于 Figma 的裁剪填充） */
  const splashCrop = (m) => ({
    w: m.w / m.a,
    h: m.h / m.b,
    left: (-m.tx * m.w) / m.a,
    top: (-m.ty * m.h) / m.b,
  });

  /** id → 轮播位（40 帧只存 id，取数据时查这张表） */
  const SLOT = SPLASH.slots.reduce((m, s) => ((m[s.id] = s), m), {});

  const Splash = {
    name: 'splash',
    el: null,
    scrollable: false,

    mount(onPlay) {
      const frames = splashFrames();
      const el = build(`
        <section class="view is-active" data-view="splash">
          <div class="canvas canvas--centered">
            <div class="sp">
              <div class="sp__slides">
                ${frames
                  .map((id, i) => {
                    const m = SLOT[id];
                    const c = splashCrop(m);
                    return `<span class="sp__slide" data-i="${i}" data-id="${id}" data-bg="${m.bg}">
                              <span class="sp__img" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px">
                                <img src="${m.src}" alt=""
                                     style="width:${c.w.toFixed(2)}px;height:${c.h.toFixed(2)}px;left:${c.left.toFixed(2)}px;top:${c.top.toFixed(2)}px">
                              </span>
                            </span>`;
                  })
                  .join('')}
              </div>
              <div class="sp__end">
                <h1 class="sp__title">${SPLASH.end.title}</h1>
                <p class="sp__sub">${SPLASH.end.sub}</p>
                <button class="sp__btn" type="button" data-act="play">
                  <span class="pill__label">${SPLASH.end.cta}</span>
                  <span class="pill__arrow" aria-hidden="true">
                    <svg viewBox="0 0 53 14.7279" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false">
                      <path d="M52.7071 8.07107C53.0976 7.68054 53.0976 7.04738 52.7071 6.65685L46.3431 0.292893C45.9526 -0.097631 45.3195 -0.097631 44.9289 0.292893C44.5384 0.683418 44.5384 1.31658 44.9289 1.70711L50.5858 7.36396L44.9289 13.0208C44.5384 13.4113 44.5384 14.0445 44.9289 14.435C45.3195 14.8256 45.9526 14.8256 46.3431 14.435L52.7071 8.07107ZM0 7.36396V8.36396H52V7.36396V6.36396H0V7.36396Z" fill="currentColor"/>
                    </svg>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>`);

      this.el = el;
      el.style.setProperty('--sp-fade', SPLASH.fadeMs + 'ms');
      el.style.setProperty('--sp-bg', SLOT[frames[0]].bg);
      document.getElementById('app').appendChild(el);

      this._canvas = el.querySelector('.canvas');
      this._slides = Array.from(el.querySelectorAll('.sp__slide'));
      this._end = el.querySelector('.sp__end');
      this.measure();

      // 动态页有 10 秒左右，正好让开场片在后台把数据拉完（见 warmIntroVideo）
      warmIntroVideo();

      // —— 40 帧逐帧交叉淡入，底色跟着变 ——
      let i = -1;
      const show = (k) => {
        this._slides.forEach((s, n) => s.classList.toggle('is-on', n === k));
        const bg = this._slides[k]?.dataset.bg;
        if (bg) el.style.setProperty('--sp-bg', bg);
      };

      this._timers = [];
      const step = () => {
        i += 1;
        if (i >= this._slides.length) {
          // 收尾页（Frame 53）只有底色 + 文字 + 按钮，最后一张要先淡出
          this._slides.forEach((s) => s.classList.remove('is-on'));
          el.style.setProperty('--sp-bg', SPLASH.end.bg);
          this._end.classList.add('is-on');
          return;
        }
        show(i);
        this._timers.push(setTimeout(step, SPLASH.slideMs));
      };
      step(); // 第 0 帧立即显示

      // —— 收尾页按钮：点击 → 播放开屏视频（这一下点击同时给了浏览器"用户激活"）
      const btn = el.querySelector('[data-act="play"]');
      btn.addEventListener('click', () => {
        btn.disabled = true;
        el.classList.add('is-leaving');
        setTimeout(() => onPlay && onPlay(), 260);
      });
      // 键盘也能进（无障碍兜底）
      this._onKey = (e) => {
        if (!this._end.classList.contains('is-on')) return;
        if (['Enter', ' ', 'ArrowDown', 'PageDown'].indexOf(e.key) >= 0) {
          e.preventDefault();
          btn.click();
        }
      };
      window.addEventListener('keydown', this._onKey);
    },

    /** 整屏按 min(宽比, 高比) 缩放居中：1440×900 设计稿完整可见 */
    measure() {
      if (!this._canvas) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const s = Math.min(vw / 1440, vh / 900);
      const x = (vw - 1440 * s) / 2;
      const y = (vh - 900 * s) / 2;
      this._canvas.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    },

    unmount() {
      (this._timers || []).forEach(clearTimeout);
      this._timers = null;
      if (this._onKey) window.removeEventListener('keydown', this._onKey);
      this._onKey = null;
      this.el?.remove();
      this.el = null;
      this._canvas = null;
      this._slides = null;
      this._end = null;
    },

    onScroll() {},
  };

  /* =========================================================
   * 1. 开屏 intro
   * =======================================================*/
  const Intro = {
    name: 'intro',
    el: null,
    scrollable: false,

    mount(onEnter) {
      const el = build(`
        <section class="view is-active" data-view="intro">
          <div class="intro">
            <div class="intro__scrim"></div>
            <div class="intro__enter" data-act="enter">
              <span class="intro__hint">下滑</span>
              <span class="intro__chevron"></span>
            </div>
          </div>
        </section>`);

      this.el = el;
      document.getElementById('app').appendChild(el);

      /* 视频元素是动态页期间就预热好的那一个，直接挪进来 —— 不重新创建、不重新 load，
         所以点下去的第一帧就已经在缓冲区里了。 */
      const video = warmIntroVideo();
      const wrap = el.querySelector('.intro');
      wrap.insertBefore(video, wrap.firstChild);
      const enter = el.querySelector('.intro__enter');

      let shown = false;
      const showHint = () => {
        if (shown) return;
        shown = true;
        enter.classList.add('is-in');
      };

      video.addEventListener('ended', showHint);
      video.addEventListener('error', showHint);
      setTimeout(showHint, 2600);

      /* =========================================================
       * 开场片：整条 59.44 秒完整播放（不裁剪、不循环）。
       * 素材是 2560×1440 / 50fps / 39 Mbps 的母版，转成 1920×1080 / 25fps /
       * CRF 22 供网页使用（压到原体积的 7.9%），音轨原样复制。
       * 播完停在最后的「广州大学」标题卡上；用户随时可下滑进入。
       * ========================================================= */
      const INTRO_VIDEO = true;
      // src / poster / preload 都在 warmIntroVideo() 里设好了，这里不能再动，
      // 否则会触发重新加载（就是"点一下卡住"的元凶）

      /* 声音：首屏没有用户手势时，浏览器一定拦「有声自动播放」
         （真 Chrome 158 实测报 NotAllowedError）。所以先试一次有声播，
         被拒就退回静音播，等用户第一次**真正的激活手势**再把声音打开。

         ⚠️ 这里只能监听「用户激活」事件：pointerdown / pointerup / click /
            keydown / touchstart / touchend。
            千万不能用 wheel —— 滚轮在规范里不算用户激活，此时把 muted 关掉
            反而会让 Chrome 把正在播的视频**暂停**（"看几秒就停"就是这么来的）。 */
      const GESTURES = ['pointerdown', 'pointerup', 'click', 'keydown', 'touchstart', 'touchend'];
      const activated = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;
      const disarm = () => GESTURES.forEach((t) => window.removeEventListener(t, unmute));
      const arm = () => GESTURES.forEach((t) => window.addEventListener(t, unmute, { passive: true }));
      const unmute = () => {
        if (!activated()) return; // 还没真正激活：别碰 muted，碰了会害它被暂停
        video.muted = false;
        video.volume = 1;
        if (video.paused) video.play().catch(() => {});
        disarm();
      };

      if (INTRO_VIDEO) {
        video.muted = false;
        video.volume = 1;
        video.play().catch(() => {
          video.muted = true;
          video.play().catch(() => {});
          arm();
        });
      }

      // —— 下滑进入：跟手位移 + 回弹，过阈值才提交 ——
      const MAX = () => Math.min(320, window.innerHeight * 0.4);
      const TH = () => Math.min(180, window.innerHeight * 0.16);

      let pull = 0;
      let left = false;
      let releaseTimer = 0;

      const paint = () => {
        el.querySelector('.intro').style.setProperty('--pull', pull.toFixed(1) + 'px');
        // 提示随下拉淡出
        if (enter) enter.style.opacity = String(Math.max(0, 1 - pull / TH()));
        /* 以前这里会让衔接片随下拉淡入（透出感）。但衔接片换成了白底的 time.mp4，
           0.8 的白纱盖在偏暗的开屏片上就是一次白闪 —— 而下滑本身会把开屏片拖走、
           露出下面那层白，透出感本来就有，所以这层 peek 去掉了。 */
      };

      const commit = () => {
        if (left) return;
        left = true;
        this._off();
        clearTimeout(releaseTimer);
        // 下滑离开时把开屏片停掉，否则它会在后面继续解码好几秒；
        // 先静音再暂停：用户可能是"滚一下就走"，别让音乐响半声就被掐断
        video.muted = true;
        video.pause();
        const intro = el.querySelector('.intro');
        intro.classList.remove('is-dragging');
        intro.classList.add('is-leaving');
        intro.style.setProperty('--pull', window.innerHeight * 1.05 + 'px');
        setTimeout(() => onEnter(), 300);
      };

      const release = () => {
        if (left) return;
        if (pull >= TH()) {
          commit();
          return;
        }
        // 没过阈值：回弹
        const intro = el.querySelector('.intro');
        intro.classList.remove('is-dragging');
        pull = 0;
        paint();
        if (enter) enter.style.opacity = '';
      };

      const begin = () => {
        if (left) return;
        if (pull === 0) el.querySelector('.intro').classList.add('is-dragging');
      };

      const onWheel = (e) => {
        if (left) return;
        begin();
        const d = Math.max(-120, Math.min(120, e.deltaY));
        if (d <= 0) return; // 只认向下滚
        pull = Math.min(MAX(), pull + d * 0.9);
        paint();
        clearTimeout(releaseTimer);
        releaseTimer = setTimeout(release, 140);
      };

      let startY = 0;
      let basePull = 0;
      const onTouchStart = (e) => {
        if (left || e.touches.length !== 1) return;
        startY = e.touches[0].clientY;
        basePull = pull;
        begin();
      };
      const onTouchMove = (e) => {
        if (left || e.touches.length !== 1) return;
        const dy = startY - e.touches[0].clientY;
        if (dy > 0) {
          pull = Math.min(MAX(), basePull + dy);
          paint();
        }
      };
      const onTouchEnd = () => release();

      const onKey = (e) => {
        if (['ArrowDown', ' ', 'Enter', 'PageDown'].indexOf(e.key) >= 0) commit();
      };

      window.addEventListener('wheel', onWheel, { passive: true });
      window.addEventListener('touchstart', onTouchStart, { passive: true });
      window.addEventListener('touchmove', onTouchMove, { passive: true });
      window.addEventListener('touchend', onTouchEnd, { passive: true });
      window.addEventListener('keydown', onKey);
      enter.addEventListener('click', commit); // 点提示也进（无障碍兜底）

      this._off = () => {
        disarm();
        window.removeEventListener('wheel', onWheel);
        window.removeEventListener('touchstart', onTouchStart);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('keydown', onKey);
      };
    },

    unmount() {
      this._off?.();
      this._off = null;
      this.el?.remove();
      this.el = null;
    },

    measure() {},
    onScroll() {},
  };

  /* =========================================================
   * 1.4 衔接片 → 时间轴
   *
   *   原片（time.mp4）4.80s 之后是一整屏绿场。绿不是配色，是设计师留给
   *   「这里换成时间轴」的抠像口 —— 所以绿一帧都不留（视频已剪到 4.50s，
   *   停在「广州大学 / 时间轴」那张标题版上），直接让时间轴从右边揭开，
   *   显示边界的走向完全照搬原来那场绿
   *   （曲线逐帧量自原片，写在 app.css 的 @keyframes tl-reveal 里）。
   * =======================================================*/

  /** 置位后，下一屏时间轴以「从右揭开」的方式进场（由 Timeline 消费后清零） */
  let PULL_IN = false;

  const reducedMotion = () =>
    !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const bridgeVideo = () => document.getElementById('bridge-video');
  const bridgeStill = () => document.getElementById('bridge-still');

  /**
   * 片子放完的这一下：把定格帧顶上来、video 立刻收掉（两者同一帧画面，看不出来）。
   * 必须换掉 video —— 它的合成层会压在页面上面，
   * 表现为「整屏停在片尾不动，动画跑完才啪地跳出来」。
   */
  function freezeBridge() {
    const still = bridgeStill();
    if (still) still.classList.add('is-on');
    const v = bridgeVideo();
    if (!v) return;
    v.classList.remove('is-on');
    v.style.transition = 'none'; // 用内联盖掉 CSS 的 0.5s 淡出：它必须瞬间消失
    v.style.opacity = '0';
    try {
      v.pause();
    } catch (e) {
      /* ignore */
    }
  }

  /** 时间轴已经盖满整屏，把定格帧和片子一起收掉 */
  function hideBridgeFrames() {
    const still = bridgeStill();
    if (still) still.classList.remove('is-on');
    const v = bridgeVideo();
    if (!v) return;
    v.classList.remove('is-on');
    v.style.transition = 'none';
    v.style.opacity = '0';
    try {
      v.pause();
      // 这里故意不改 currentTime：在收尾这一帧上做 seek 会让画面再卡一下，
      // 复位留到下次挂载衔接片之前做。
    } catch (e) {
      /* ignore */
    }
  }

  /* =========================================================
   * 1.5 衔接片 bridge —— 开屏 → 时间轴
   *   time.mp4（1920×1080 / 50fps / 4.76s / 无音轨）放完 →
   *   时间轴从右侧被揭出来；点击可跳过；自动播放被拦时直接进
   * =======================================================*/
  const Bridge = {
    name: 'bridge',
    el: null,
    scrollable: false,

    mount(onDone) {
      const el = build(
        '<section class="view is-active" data-view="bridge"><div class="bridge"></div></section>'
      );
      this.el = el;
      document.getElementById('app').appendChild(el);

      const v = document.getElementById('bridge-video');
      if (!v) {
        onDone();
        return;
      }
      this._video = v;
      let done = false;

      // 上一次收尾给片子打过「瞬断」的内联样式，这里必须清掉，否则再进这一屏是黑的
      v.style.transition = '';
      v.style.opacity = '';
      // 复位放在这里而不是收尾那一帧：收尾时 seek 会让画面再顿一下
      try {
        if (v.currentTime > 0.05) v.currentTime = 0;
      } catch (e) {
        /* ignore */
      }

      /* 收尾：片子定格、video 退场，叫时间轴从右边揭开。 */
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(this._timer);
        freezeBridge();
        PULL_IN = true; // 交给下一屏的 Timeline.mount 消费
        onDone();
      };

      v.addEventListener('ended', finish, { once: true });
      el.addEventListener('click', finish);

      v.classList.add('is-on');
      // 片子还在放的这 4 秒多，把时间轴第一屏的照片先取回来（见 warmTimelineFirst）
      warmTimelineFirst();
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        // 自动播放被拦：别让观众对着白屏干等，直接进时间轴
        p.catch(finish);
      }
      this._timer = setTimeout(finish, 5200);
    },

    unmount() {
      clearTimeout(this._timer);
      /* 注意：这里不能顺手把片子收掉 —— 它要一直垫在底下当揭开的底，
         片子由 Timeline 的入场收尾去隐藏（hideBridgeFrames）。 */
      this.el?.remove();
      this.el = null;
      this._video = null;
    },

    measure() {},
    onScroll() {},
  };

  /* =========================================================
   * 2. 时间轴 timeline
   * =======================================================*/
  /* 时间轴历史照片：按事件下标索引（来自 PAT 2× 导出，
     位置与设计稿画布上图片节点的 x 坐标对齐） */
  const TL_IMGS = {
    0: ['01', '02'],
    1: ['04'],
    2: ['03'],
    11: ['05'],
    13: ['06'],
    14: ['07'],
    15: ['08'],
    24: ['09'],
    26: ['10'],
    27: ['11'],
    28: ['12'],
    29: ['13'],
  };
  const tlImg = (i) => (TL_IMGS[i] || []).map((n) => `./assets/img/hi/hi-tl-${n}.webp`);

  /* 时间轴第一屏（1927 那条）的两张照片：趁衔接片还在放（约 4.5 秒）就先取回来解码好。
     这几张图在页面里是 lazy 的，等时间轴挂载完再取，拉开的那一下就是空白 —— 观感上像"加载了一会儿"。 */
  let tlWarmed = false;
  function warmTimelineFirst() {
    if (tlWarmed) return;
    tlWarmed = true;
    (TL_IMGS[0] || []).forEach((n) => {
      const im = new Image();
      im.decoding = 'async';
      im.src = `./assets/img/hi/hi-tl-${n}.webp`;
      if (im.decode) im.decode().catch(() => {});
    });
  }

  const Timeline = {
    name: 'timeline',
    el: null,
    scrollable: true,
    _idx: 0,

    mount(onDone) {
      const events = GZU.timeline;
      const n = events.length;
      this._n = n;

      const el = build(`
        <section class="view is-active" data-view="timeline">
          <div class="tl">
            <div class="tl__next-field">
              <button class="tl__next" type="button" aria-label="进入建筑索引">
                <svg class="tl__next-arrow" viewBox="0 0 40 40" fill="none" aria-hidden="true">
                  <path d="M10 28C12 19.5 18.5 15.5 26 16"
                        stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/>
                  <path d="M24.6 7.6L36.4 16L24.6 24.4Z" fill="currentColor"
                        stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>
            <div class="tl__stage">
              <div class="tl__track">
                ${events
                  .map(
                    (e, idx) => `
                  <article class="tl__event${idx === 0 ? ' is-current' : ''}">
                    <div class="tl__media">${tlImg(idx)
                      .map(
                        (s) =>
                          // 第一屏的图不偷懒：它一挂载就要被看见（而且已经预热过）
                          `<img src="${s}" alt="" loading="${
                            idx === 0 ? 'eager' : 'lazy'
                          }" fetchpriority="${idx === 0 ? 'high' : 'auto'}" decoding="async">`
                      )
                      .join('')}</div>
                    ${e.txt ? `<p class="tl__text">${e.txt}</p>` : ''}
                    <h3 class="tl__title">${e.title}</h3>
                    <p class="tl__year">${e.year}</p>
                  </article>`
                  )
                  .join('')}
              </div>
              <div class="tl__ruler"></div>
            </div>
          </div>
        </section>`);

      /* 由衔接片转场进来：整屏先整块裁掉（.is-pullin-wait），
         等这一屏挂载完、画出一帧之后，再从右边揭开（见下面的 start）。 */
      const pullIn = PULL_IN;
      PULL_IN = false;
      if (pullIn) el.classList.add('is-pullin-wait');

      this.el = el;
      document.getElementById('app').appendChild(el);

      this._track = el.querySelector('.tl__track');
      this._stage = el.querySelector('.tl__stage');
      this._events = Array.from(el.querySelectorAll('.tl__event'));

      /* 环状刻度：30 根 × 3 圈，中间那圈永远居中，
         视觉上是一条无限循环的卷轴带 */
      const ruler = el.querySelector('.tl__ruler');
      let html = '<div class="tl__tape">';
      for (let c = 0; c < 3; c++) {
        for (let i = 0; i < n; i++) {
          html += `<i class="tl__tick${i % 5 === 0 ? ' is-major' : ''}" data-i="${i}"></i>`;
        }
      }
      html += '</div>';
      ruler.innerHTML = html;

      this._tape = el.querySelector('.tl__tape');
      this._ticks = Array.from(el.querySelectorAll('.tl__tick'));

      this._done = onDone;

      // 右下角箭头：不做躲闪，纯静态；点击以屏幕中心扩散进入索引页
      const nextBtn = el.querySelector('.tl__next');
      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          nextBtn.classList.add('is-caught');
          setTimeout(() => onDone(), 120);
        });
      }

      // 时间轴不吃全局平滑滚动：它是离散步进，直接读滚轮增量
      this._acc = 0;
      this._last = 0;
      this.goto(0, true);

      /* 入场收尾：动画（800ms）放完把类摘掉，并把底下那帧衔接片收掉。
         降级动效的机器上不会触发 animationend，所以直接收，并且都留了兜底定时。 */
      if (pullIn) {
        let settled = false;
        const settle = () => {
          if (settled) return;
          settled = true;
          clearTimeout(this._pullTimer);
          /* 这里不要摘 is-pullin：动画收在 inset(0)，本来就看不出裁剪，
             摘掉反而让整页重画一次。留着没有副作用。 */
          hideBridgeFrames();
        };
        const start = () => {
          el.classList.remove('is-pullin-wait');
          el.classList.add('is-pullin');
          if (reducedMotion()) {
            settle();
            return;
          }
          el.addEventListener(
            'animationend',
            (e) => {
              if (e.target === el) settle();
            },
            { once: true }
          );
          this._pullTimer = setTimeout(settle, 1100);
        };
        /* 两帧 rAF：第一帧让刚插入的 DOM 完成布局与首次绘制，
           第二帧再开始揭开 —— 否则挂载开销会直接吞掉动画的头几帧。 */
        requestAnimationFrame(() => requestAnimationFrame(start));
      }
    },

    /** 滚轮/触摸增量 → 立刻跨一格（无 lerp，动效交给 CSS 过渡） */
    onInput(delta) {
      const now = performance.now();
      this._acc += delta;

      if (Math.abs(this._acc) < 30) return;
      if (now - this._last < 110) return; // 一甩不会连跳好几格

      const dir = this._acc > 0 ? 1 : -1;
      this._acc = 0;

      const nextIdx = this._idx + dir;
      if (nextIdx < 0) {
        this._acc = 0;
        this.bounce(-1);
        return;
      }

      // 到尽头不再跳转：给一个弹性回弹
      if (nextIdx > (this._n || 1) - 1) {
        this._acc = 0;
        this.bounce(1);
        return;
      }

      this._last = now;
      this.goto(nextIdx);
    },

    /** 尽头弹性回弹：整体先被"拉"出去一点，再弹回 */
    bounce(dir) {
      const tl = this.el && this.el.querySelector('.tl');
      if (!tl) return;
      tl.classList.remove('is-bounce-next', 'is-bounce-prev');
      void tl.offsetWidth; // 强制回流，保证动画能重播
      tl.classList.add(dir > 0 ? 'is-bounce-next' : 'is-bounce-prev');
      clearTimeout(this._bt);
      this._bt = setTimeout(
        () => tl.classList.remove('is-bounce-next', 'is-bounce-prev'),
        560
      );
    },

    /** 舞台按 min(宽比, 高比) 缩放：保证 900 高的整套排版在任何窗口里都完整可见 */
    _applyStage() {
      if (!this._stage) return;
      const s = Math.min(window.innerWidth / 1440, window.innerHeight / 900);
      this._stage.style.setProperty('--tl-s', String(s));
    },

    measure() {
      this._applyStage();
    },

    /** 跳到第 idx 格（一格一事件），位移交给 CSS transition 完成 */
    goto(idx, immediate) {
      const n = this._n || 1;
      idx = Math.max(0, Math.min(n - 1, idx));
      this._idx = idx;

      this._applyStage();

      // 位移在舞台的 1440 设计坐标系里算：舞台左边界对齐窗口，所以
      // (1440 - 700) / 2 = 370 就是「当前这一格居中」的偏移
      const evW = this._eventW || 700;
      const x = Math.round((1440 - evW) / 2 - idx * evW);

      if (immediate) this._track.classList.add('no-anim');
      this._track.style.transform = `translateX(${x}px)`;
      if (immediate) {
        // 强制回流后再恢复过渡，避免首帧从 0 滑过来
        void this._track.offsetWidth;
        this._track.classList.remove('no-anim');
      }

      this._events.forEach((e, i) => e.classList.toggle('is-current', i === idx));

      // 刻度带：把中间那圈的第 idx 根挪到窗口正中
      // 260 = 视窗中心 261 减去刻度自身宽度 2 的一半，让刻度的「中线」对齐中线
      if (this._tape) {
        const tx = 260 - (n + idx) * 18;
        if (immediate) this._tape.classList.add('no-anim');
        this._tape.style.transform = `translateX(${tx}px)`;
        if (immediate) {
          void this._tape.offsetWidth;
          this._tape.classList.remove('no-anim');
        }
      }
      if (this._ticks.length) {
        this._ticks.forEach((t) =>
          t.classList.toggle('is-active', Number(t.dataset.i) === idx)
        );
      }
    },

    onScroll() {},

    unmount() {
      clearTimeout(this._bt);
      clearTimeout(this._pullTimer);
      hideBridgeFrames(); // 兜底：入场还没收尾就离开时间轴，也不能把定格帧留在页面上
      this.el?.remove();
      this.el = null;
      this._track = null;
      this._events = null;
      this._tape = null;
      this._ticks = null;
      this._host = null;
    },
  };

  /* 索引页导航（设计稿 Frame 6~10 里的 5 个文字节点 `18:83` / `63:69` /
     `69:95` / `69:106` / `69:117`）
     坐标取 Frame 6 原值；y 是文字框顶部，单行项 24 高、黄埔那项折两行 48 高。
     设计稿里导航就是纯文字：当前项 #FFFFFF，其余 #C2C2C2，
     没有玻璃底框、没有白色滑块、没有下划线。 */
  const NAV_POS = {
    tower: { left: 212, top: 608 },
    gate: { left: 395, top: 596, width: 102 },
    library: { left: 563, top: 608 },
    pavilion: { left: 699, top: 608 },
    stone: { left: 823, top: 608 },
  };

  /* 设计稿里钟楼这一项排的是「钟 楼（校训塔）」——两字之间是有意留的空隙，
     且「（校训塔）」字号 15（Frame 6 `18:83` 的字符样式覆盖 #3）。
     这里只作用于导航，不动 data.js 的 name（详情页大标题另有宽度约束）。 */
  const NAV_LABEL = { tower: '钟 楼' };
  const NAV_SUB = { tower: '（校训塔）' };

  const Index = {
    name: 'index',
    el: null,
    scrollable: false,
    currentId: null,
    _idx: 0,

    mount(initialId, onDiscover, onBack) {
      const list = GZU.buildings;
      this.currentId = initialId || list[0].id;
      this._n = list.length;

      const stageHTML = `
        <span class="ix__glow"></span>
        <div class="ix__stage">
          <video class="ix__video" loop muted playsinline preload="none"></video>
        </div>`;

      const el = build(`
        <section class="view is-active" data-view="index">
          <button class="ix__back" type="button" aria-label="返回时间轴">
            <svg class="ix__back-arrow" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <path d="M10 28C12 19.5 18.5 15.5 26 16"
                    stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/>
              <path d="M24.6 7.6L36.4 16L24.6 24.4Z" fill="currentColor"
                    stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>
            </svg>
          </button>
          <div class="canvas canvas--centered">
            <div class="ix__slide" data-role="cur">${stageHTML}</div>
            <div class="ix__slide" data-role="next">${stageHTML}</div>

            <div class="ix__seg">
              <nav class="ix__nav">
                ${list
                  .map((b) => {
                    const p = NAV_POS[b.id] || { left: 0, top: 608 };
                    const w = p.width ? `width:${p.width}px;` : '';
                    const sub = NAV_SUB[b.id]
                      ? `<span class="ix__sub">${NAV_SUB[b.id]}</span>`
                      : '';
                    const label = NAV_LABEL[b.id] || b.name;
                    return `<button class="ix__item" type="button" data-id="${b.id}"
                      style="left:${p.left}px;top:${p.top}px;${w}">${label}${sub}</button>`;
                  })
                  .join('')}
              </nav>
            </div>

            <button class="pill ix__cta" type="button" data-act="discover">
              <span class="pill__label">Discover</span>
              <span class="pill__arrow" aria-hidden="true">
                <svg viewBox="0 0 53 14.7279" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false">
                  <path d="M52.7071 8.07107C53.0976 7.68054 53.0976 7.04738 52.7071 6.65685L46.3431 0.292893C45.9526 -0.097631 45.3195 -0.097631 44.9289 0.292893C44.5384 0.683418 44.5384 1.31658 44.9289 1.70711L50.5858 7.36396L44.9289 13.0208C44.5384 13.4113 44.5384 14.0445 44.9289 14.435C45.3195 14.8256 45.9526 14.8256 46.3431 14.435L52.7071 8.07107ZM0 7.36396V8.36396H52V7.36396V6.36396H0V7.36396Z" fill="currentColor"/>
                </svg>
              </span>
            </button>
          </div>
        </section>`);

      this.el = el;
      document.getElementById('app').appendChild(el);

      this._canvas = el.querySelector('.canvas');
      this._cta = el.querySelector('.ix__cta');
      this._items = Array.from(el.querySelectorAll('.ix__item'));
      this._cur = el.querySelector('.ix__slide[data-role="cur"]');
      this._next = el.querySelector('.ix__slide[data-role="next"]');

      const back = el.querySelector('.ix__back');
      this._back = back;
      if (back) {
        back.addEventListener('click', () => {
          back.style.background = '#ffffff';
          back.style.color = '#18181b';
          setTimeout(() => onBack && onBack(), 120);
        });
      }

      this._items.forEach((btn) => {
        btn.addEventListener('click', () => this.select(btn.dataset.id));
      });

      el.querySelector('[data-act="discover"]').addEventListener('click', (e) => {
        if (this._suppressClick) return;
        const r = e.currentTarget.getBoundingClientRect();
        const cur = GZU.buildings.find((b) => b.id === this.currentId) || {};
        onDiscover(this.currentId, {
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          // 起步 = 按钮色；落地 = 该地标详情页的底色，避免撞色
          color: cur.cta || '#1db4fb',
          to: (cur.theme && cur.theme[0]) || cur.cta || '#1db4fb',
        });
      });

      this.measure();
      this.select(this.currentId, true);
      this._bindDrag();
      this._bindWheel();
      this._bindParallax();
    },

    measure() {
      if (this._canvas) Stage.placeCentered(this._canvas);
    },

    /** 把某一层填成指定地标（底色 + 视频） */
    paintSlide(layer, b) {
      if (!layer) return;
      // 不再给滑动层单独铺底色：底色统一由整屏的 .view 负责。
      // 之前两层各有各的底色，画布按比例缩小后左右会留出窄边，
      // 那窄边显示的是 .view 的颜色（带 0.5s 过渡），画布里的色块却是瞬变 ——
      // 两者不同步，中间就"凸显"成一个矩形。
      const v = layer.querySelector('.ix__video');
      if (!v || !HAS_VIDEO) return;

      // 已经是这条素材就不要重载：切换动画结束时会再 paint 一次，
      // 重复赋 src 会让视频从第 0 帧重来，看起来像卡一下
      if (v.dataset.id === b.id) {
        if (v.paused) v.play().catch(() => {});
        return;
      }
      v.dataset.id = b.id;

      /* 换 src 的瞬间旧帧会被清掉，而首帧要等解码 —— 这段时间视频框是透明的，
         会把背后的鼠标光晕透出来，看着就是"中间一块矩形亮一下又没了"。
         所以每条视频都配了一张它自己第 0 帧的静帧当 poster：
         poster 立刻顶上去，首帧一到位就无缝换成视频。 */
      v.poster = `./assets/img/video-poster/${b.id}.jpg`;
      v.classList.add('is-in');
      v.src = `./assets/video/${b.id}.mp4`;

      /* 索引页视频统一**静音**：素材本身已去掉音轨，这里也不再尝试出声。 */
      v.muted = true;
      v.play().catch(() => {});
    },

    /** 备用层退回右下角、卸掉视频（省一条解码器） */
    _resetSpare() {
      const next = this._next;
      if (!next) return;
      next.style.transition = 'none';
      next.style.opacity = '0';
      next.style.transform = 'translate3d(100%,0,0)';
      const nv = next.querySelector('.ix__video');
      if (nv) {
        nv.classList.remove('is-in');
        nv.removeAttribute('src');
        nv.dataset.id = '';
        nv.load();
      }
    },

    /**
     * 交叉淡入：点击导航时用这个。
     * 设计稿里导航项的原型动作是 NAVIGATE 到对应那一帧（多数 transition: null，
     * 少数 0.2s smart animate）—— 也就是「直接换一帧」，不是左右推。
     * 拖拽/滚轮才用左右滑，那是手势本身带来的位移感。
     */
    fadeTo(b) {
      const cur = this._cur;
      const next = this._next;
      if (!cur || !next) return;

      // 交叉淡入这 0.42s 里两条视频同时在播，退出那条顺手静音（虽然本来就是静音）
      const cvOld = cur.querySelector('.ix__video');
      if (cvOld) cvOld.muted = true;

      next.style.transition = 'none';
      next.style.transform = 'translate3d(0,0,0)';
      next.style.opacity = '0';
      this.paintSlide(next, b);
      void next.offsetWidth;

      next.style.transition = 'opacity .42s cubic-bezier(.23,1,.32,1)';
      requestAnimationFrame(() => {
        next.style.opacity = '1';
      });

      clearTimeout(this._fadeT);
      this._fadeT = setTimeout(() => {
        this._fadeT = 0;

        /* 交接：把已经在播的那条 video 节点直接搬进 cur。
           原来这里是重新 paint 一次，等于重设 src —— 画面和声音都会跳回第 0 帧。 */
        const nv = next.querySelector('.ix__video');
        const cv = cur.querySelector('.ix__video');
        const nStage = next.querySelector('.ix__stage');
        const cStage = cur.querySelector('.ix__stage');
        if (nv && cv && nStage && cStage) {
          cStage.appendChild(nv); // 新视频进当前层
          nStage.appendChild(cv); // 旧的挪去备用层
          nv.muted = true;
          nv.play().catch(() => {});
        }

        cur.style.transition = 'none';
        cur.style.opacity = '1';
        cur.style.transform = 'translate3d(0,0,0)';
        this._resetSpare();
      }, 440);
    },

    /** 瞬间换帧：当前层直接换成目标内容，没有过渡（设计稿 NAVIGATE / transition: null） */
    paintNow(b) {
      const cur = this._cur;
      const next = this._next;
      if (!cur || !next) return;

      clearTimeout(this._fadeT);
      this._fadeT = 0;

      cur.style.transition = 'none';
      cur.style.transform = 'translate3d(0,0,0)';
      cur.style.opacity = '1';
      this.paintSlide(cur, b);
      this._resetSpare();
    },

    select(id, immediate, dirOverride) {
      const order = GZU.buildings;
      const toIdx = order.findIndex((x) => x.id === id);
      if (toIdx < 0) return;
      if (!immediate && id === this.currentId) return;

      // 上一次淡入还没交接完：先用旧目标把它落定，否则新旧两条过渡会叠在一起
      if (this._fadeT) this.paintNow(order[this._idx]);

      this.currentId = id;
      this._idx = toIdx;

      const b = order[toIdx];
      const snap = immediate || !dirOverride;

      /* 瞬切时，按钮和导航文字也要跟着一起瞬变：
         它们各自带 0.3~0.45s 的颜色过渡，留着就会出现
         「底色已经换完，字和 Discover 还在慢慢转色」的半拍错位。 */
      const snapEls = snap ? [this._cta, this._back, ...(this._items || [])].filter(Boolean) : [];
      snapEls.forEach((n) => (n.style.transition = 'none'));
      if (snap) this.el.style.transition = 'none';

      // —— ① 改色（导航当前项、整屏底色、CTA、左上返回） ——
      this._items.forEach((btn) => {
        btn.classList.toggle('is-current', btn.dataset.id === id);
      });
      this.el.style.background = b.indexBg;

      if (this._cta) {
        // 用 CSS 变量喂色：hover 要把本体换成 50% 白、右端还浮出一个同色圆，
        // 所以底色不能写成 inline style（inline 会压过 :hover 规则）
        this._cta.style.setProperty('--cta', b.cta || '#1db4fb');
      }

      if (this._back) {
        const nb = order[(toIdx + 1) % order.length] || order[0];
        const bg = nb.indexBg || '#ffffff';
        this._back.style.background = bg;
        this._back.style.color = contrastOn(bg);
      }

      // —— ② 让新颜色在"无过渡"状态下先落定，再把过渡还回去（hover 仍要平滑）——
      //    注意必须在这里强制一次样式计算：否则浏览器会把「新色 + 已恢复的过渡」
      //    放在同一帧结算，颜色照样是渐变过去的
      if (snap) {
        void this.el.offsetWidth;
        snapEls.forEach((n) => getComputedStyle(n).backgroundColor);
        this.el.style.transition = '';
        snapEls.forEach((n) => (n.style.transition = ''));
      }

      // —— ③ 画面 ——
      if (snap) this.paintNow(b);
      else this.fadeTo(b);
    },

    /** 拖拽切换：拖动时下一层的颜色跟着从侧面进来，松手过阈值才换页 */
    _bindDrag() {
      const canvas = this._canvas;
      const cur = this._cur;
      const next = this._next;
      if (!canvas || !cur || !next) return;

      let pid = null;
      let startX = 0;
      let dx = 0;
      let live = false;
      let startedAt = 0;
      let peekDir = 0;
      let peekTo = null;

      const wrap = (i) => ((i % this._n) + this._n) % this._n;

      const resetPeek = () => {
        peekDir = 0;
        peekTo = null;
        next.style.transition = 'none';
        next.style.transform = 'translate3d(100%,0,0)';
      };

      const onDown = (e) => {
        if (e.button !== 0) return;
        if (e.target.closest('.ix__seg, .ix__cta, .ix__back')) return;
        // 淡入没结束时开始拖：先落定，免得拖动过程中下一层已经露出半透明
        if (this._fadeT) this.paintNow(GZU.buildings[this._idx]);
        pid = e.pointerId;
        startX = e.clientX;
        dx = 0;
        live = true;
        startedAt = e.timeStamp;
        cur.style.transition = 'none';
        resetPeek();
        try {
          canvas.setPointerCapture(pid);
        } catch (err) {
          /* ignore */
        }
      };

      const onMove = (e) => {
        if (!live || e.pointerId !== pid) return;
        dx = e.clientX - startX;
        if (Math.abs(dx) < 3) return;

        // 第一次移动时决定方向；顺手把目标地标画到下一层（只做预载，屏幕上不动）
        if (!peekDir) {
          const forward = dx < 0; // 往左拖 = 看下一个
          peekDir = forward ? 1 : -1;
          peekTo = wrap(this._idx + (forward ? 1 : -1));
          this.paintSlide(next, GZU.buildings[peekTo]);
          next.style.transition = 'none';
        }
        // 不再跟手横移：画面不动，松手过阈值才交叉淡入
      };

      const onUp = (e) => {
        if (!live || e.pointerId !== pid) return;
        live = false;
        try {
          canvas.releasePointerCapture(pid);
        } catch (err) {
          /* ignore */
        }
        pid = null;

        const W = window.innerWidth;
        const dt = Math.max(1, e.timeStamp - startedAt);
        const v = (dx / dt) * 1000;
        const far = Math.abs(dx) > W * 0.12;
        const flick = Math.abs(v) > 380;

        if (!peekDir || (!far && !flick) || peekTo === null) {
          // 没过阈值：什么都不会动，直接复位
          this._resetSpare();
          dx = 0;
          return;
        }

        this._suppressClick = true;
        setTimeout(() => {
          this._suppressClick = false;
        }, 60);

        this.select(GZU.buildings[peekTo].id, false, peekDir);
        dx = 0;
      };

      const onCancel = () => {
        if (!live) return;
        live = false;
        pid = null;
        this._resetSpare();
        dx = 0;
      };

      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerup', onUp);
      canvas.addEventListener('pointercancel', onCancel);

      this._dragOff = () => {
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onCancel);
      };
    },

    /** 触控板/滚轮横滑也能换页（和鼠标拖拽并存） */
    _bindWheel() {
      let lock = 0;
      const onWheel = (e) => {
        if (this.el && e.target.closest && e.target.closest('.ix__seg, .ix__cta, .ix__back')) {
          return;
        }
        const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(raw) < 12) return;
        const now = performance.now();
        if (now - lock < 520) return;
        lock = now;
        const forward = raw > 0;
        let to = this._idx + (forward ? 1 : -1);
        if (to >= this._n) to = 0;
        if (to < 0) to = this._n - 1;
        this.select(GZU.buildings[to].id, false, forward ? 1 : -1);
      };
      window.addEventListener('wheel', onWheel, { passive: true });
      this._wheelOff = () => window.removeEventListener('wheel', onWheel);
    },

    /** 鼠标视差：只作用于滑动层内部的光晕，玻璃框与文字不动 */
    _bindParallax() {
      const fine =
        window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      const reduce =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!fine || reduce) return;

      let tx = 0;
      let ty = 0;
      let cx = 0;
      let cy = 0;
      let raf = 0;
      let alive = true;

      const tick = () => {
        if (!alive) return;
        cx += (tx - cx) * 0.12;
        cy += (ty - cy) * 0.12;
        const layers = this.el ? this.el.querySelectorAll('.ix__glow') : [];
        layers.forEach((g) => {
          g.style.transform = `translate3d(${(cx * 26).toFixed(2)}px, ${(cy * 18).toFixed(
            2
          )}px, 0)`;
        });
        if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001) {
          raf = requestAnimationFrame(tick);
        } else {
          raf = 0;
        }
      };

      const onMove = (e) => {
        tx = (e.clientX / window.innerWidth - 0.5) * 2;
        ty = (e.clientY / window.innerHeight - 0.5) * 2;
        if (!raf && alive) raf = requestAnimationFrame(tick);
      };

      window.addEventListener('pointermove', onMove, { passive: true });

      this._parallaxOff = () => {
        alive = false;
        window.removeEventListener('pointermove', onMove);
        if (raf) cancelAnimationFrame(raf);
      };
    },

    /** 转场期间：掐掉输入但保留画面（新页要从这一页上面推过去） */
    quiet() {
      clearTimeout(this._slideT);
      this._dragOff?.();
      this._wheelOff?.();
      this._parallaxOff?.();
      this._dragOff = null;
      this._wheelOff = null;
      this._parallaxOff = null;
      if (this.el) this.el.style.pointerEvents = 'none';
      this.freezeVideos();
    },

    /**
     * 视频定格成静态图。
     * 整屏位移时 <video> 会被合成器按低分辨率栅格化（实测糊得很明显），
     * 而同一帧的 <img> 不会；所以转场开始前把它换成 poster。
     */
    freezeVideos() {
      if (!this.el) return;
      Array.from(this.el.querySelectorAll('.ix__video')).forEach((v) => {
        if (!v.poster || v.dataset.frozen) return;
        v.dataset.frozen = '1';
        const img = document.createElement('img');
        img.className = 'ix__still';
        img.alt = '';
        img.src = v.poster;
        v.parentNode.insertBefore(img, v.nextSibling);
        v.style.opacity = '0';
      });
    },

    unmount() {
      clearTimeout(this._slideT);
      clearTimeout(this._fadeT);
      this._fadeT = 0;
      this._dragOff?.();
      this._wheelOff?.();
      this._parallaxOff?.();
      this._dragOff = null;
      this._wheelOff = null;
      this._parallaxOff = null;
      this.el?.remove();
      this.el = null;
      this._canvas = null;
      this._items = null;
      this._cur = null;
      this._next = null;
    },

    onScroll() {},
  };

  /* =========================================================
   * 4. 详情 detail —— Frame 1 hero 坐标 1:1
   * =======================================================*/
  /* 详情页底部四卡（Frame 1 · Group 4 `35:32`）
     坐标已减去区块顶部 2572，全部是设计 px 原值。
     注意：hi-card-* 是「节点导出」，已经包含设计稿的裁切，
     所以这里按 100% 铺满图框，不再重复套用填充变换。 */
  const CARDS = [
    {
      x: 67.1, bg: '#f78c1a', btnX: 242,
      imgX: 73.19, imgY: 146.88, imgW: 251.22, imgH: 397.126,
    },
    {
      x: 416.52, bg: '#ffda46', btnX: 593,
      imgX: 374.56, imgY: 219.9, imgW: 299.066, imgH: 324.315,
    },
    {
      x: 765.94, bg: '#ff696b', btnX: 943,
      imgX: 726.98, imgY: 155.88, imgW: 296.273, imgH: 388.106,
    },
    {
      x: 1115.36, bg: '#93d4b2', btnX: 1292,
      imgX: 1037.36, imgY: 359.97, imgW: 334.58, imgH: 110.27,
    },
  ];

  /* Hero 组合（每页不同，坐标取自 Figma JSON，均为页内坐标）
     blobs = 300px 高斯模糊色团；dots = PATTERN 填充（白点阵）；
     text  = 文字列位置，黄埔那页标题是两行所以整体下移 */
  const HERO = {
    tower: {
      hero: { x: 540, y: 100, w: 844, h: 636 },
      panel: { x: 693, y: 0, w: 607, h: 823, color: '#004d88' },
      dots: { x: 816, y: 82, w: 596, h: 448 },
      text: { title: { x: 102, y: 100, w: 398 }, en: { x: 108, y: 203, w: 234 }, body: { x: 102, y: 278, w: 503 } },
      enSize: 40, enLs: 10, enNowrap: true,
      blobs: [
        { x: -20, y: 464, w: 1102, h: 863, color: '#005dc8' },
        { x: 287, y: 1009, w: 1049, h: 910, color: '#3e37b9' },
      ],
    },
    gate: {
      hero: { x: 613, y: 187, w: 766, h: 536 },
      panel: { x: 693, y: -1, w: 606, h: 825, color: '#f78c1a' },
      dots: { x: 816, y: 87, w: 596, h: 448 },
      text: { title: { x: 103, y: 53, w: 560 }, en: { x: 103, y: 287, w: 530 }, body: { x: 103, y: 386, w: 502 } },
      enSize: 32, enLs: 8,
      blobs: [
        { x: 393, y: -1, w: 870, h: 553, color: '#cd5c05' },
        { x: 279, y: 1091, w: 1097, h: 952, color: '#dd6700' },
      ],
    },
    library: {
      hero: { x: 570, y: 201, w: 842, h: 582 },
      panel: { x: 693, y: 0, w: 606, h: 823, color: '#ffd324' },
      dots: { x: 816, y: 86, w: 596, h: 448 },
      text: { title: { x: 103, y: 122, w: 290 }, en: { x: 109, y: 243, w: 133 }, body: { x: 103, y: 310, w: 429 } },
      enSize: 32, enLs: 8, enNowrap: true,
      blobs: [
        { x: 393, y: 0, w: 870, h: 551, color: '#dea300' },
        { x: 236, y: 1131, w: 1097, h: 952, color: '#f5b400' },
      ],
    },
    pavilion: {
      hero: { x: 707, y: 98, w: 635, h: 775 },
      /* 这张图底部到 y=873，16:9 屏（可见约 810）会切掉一截。
         等比缩 0.9 并上移 40px：top≈97、bottom≈794 */
      tune: { scale: 0.9, dy: -40 },
      panel: { x: 693, y: 0, w: 606, h: 823, color: '#ff696b' },
      dots: { x: 816, y: 86, w: 596, h: 448 },
      text: { title: { x: 93, y: 122, w: 300 }, en: { x: 103, y: 255, w: 259 }, body: { x: 103, y: 322, w: 502 } },
      enSize: 32, enLs: 8, enNowrap: true,
      blobs: [
        { x: 393, y: 0, w: 870, h: 551, color: '#d70909' },
        { x: 202, y: 943, w: 1097, h: 952, color: '#d42f2f' },
      ],
    },
    stone: {
      hero: { x: 488, y: 382, w: 935, h: 241 },
      panel: { x: 691, y: -9, w: 606, h: 823, color: '#7fe6b0' },
      dots: { x: 814, y: 77, w: 596, h: 448 },
      text: { title: { x: 95, y: 113, w: 290 }, en: { x: 95, y: 239, w: 341 }, body: { x: 95, y: 313, w: 359 } },
      enSize: 32, enLs: 8, enNowrap: true,
      blobs: [
        { x: 391, y: 0, w: 870, h: 542, color: '#08662e' },
        { x: 200, y: 934, w: 1097, h: 952, color: '#03a531' },
      ],
    },
  };

  /* 英文名的行高取自设计稿：40px 字号配 48px 行高，32px 配 28px */
  const EN_LH = { 40: 48, 32: 28 };

  const Detail = {
    name: 'detail',
    el: null,
    scrollable: true,

    mount(id, onNext, onBack, opts) {
      const list = GZU.buildings;
      const i = Math.max(0, list.findIndex((b) => b.id === id));
      const b = list[i];
      const h = HERO[b.id] || HERO.tower;
      const L = (GZU.layout && GZU.layout[b.id]) || (GZU.layout && GZU.layout.tower);
      /* 首屏文字什么时候开始落位：
         从索引 PUSH 进来时页面要滑 1250ms，文字压在它后半程起来才顺；
         直接打开或详情→详情就早一点。 */
      const enterDelay = (opts && opts.enterDelay) || 140;

      /* 四卡 = 除当前地标外的四个，颜色/顺序由设计稿给出，按颜色反查是哪一栋 */
      const BY_COLOR = {
        '#004d88': 'tower',
        '#f78c1a': 'gate',
        '#ffda46': 'library',
        '#ff696b': 'pavilion',
        '#93d4b2': 'stone',
      };
      const cardTargets = (L.cards || []).map((c) => {
        const bid = BY_COLOR[(c.color || '').toLowerCase()] || 'tower';
        return list.find((x) => x.id === bid) || list[0];
      });

      const el = build(`
        <section class="view is-active dt--anim" data-view="detail">
          <!-- 悬浮返回：放在 .view 层（不是 .canvas），所以下拉滚动时它不动 -->
          <button class="dt__back" type="button" aria-label="返回索引页" data-act="back">
            <svg class="ix__back-arrow" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <path d="M10 28C12 19.5 18.5 15.5 26 16"
                    stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/>
              <path d="M24.6 7.6L36.4 16L24.6 24.4Z" fill="currentColor"
                    stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>
            </svg>
          </button>
          <div class="canvas" style="height:${L.h}px">
            <div class="dt__bg" style="height:${L.h}px">
              ${[0, 1, 2, 3, 4]
                .map((k) => `<span class="dt__band" data-band="${k}"></span>`)
                .join('')}
              ${((L.blobs && L.blobs.length) ? L.blobs : h.blobs)
                .map(
                  (z) =>
                    `<span class="dt__blob" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px;background:${z.color};filter:blur(${Math.round(
                      (z.r || 300) * 0.5
                    )}px)"></span>`
                )
                .join('')}
            </div>

            <div class="dt__hero">
              <div class="dt__inner">
              <span class="dt__panel" style="left:${h.panel.x}px;top:${h.panel.y}px;width:${h.panel.w}px;height:${h.panel.h}px;background:${h.panel.color}"></span>
              <!-- 点阵在照片【下面】，顺序不能反 -->
              <span class="dt__dots" style="left:${h.dots.x}px;top:${h.dots.y}px;width:${h.dots.w}px;height:${h.dots.h}px"></span>
              <img class="dt__cut" src="${b.img}" alt="${b.name}"
                   style="left:${h.hero.x}px;top:${h.hero.y}px;width:${h.hero.w}px;height:${h.hero.h}px;transform:translate(0,${(h.tune && h.tune.dy) || 0}px) scale(${(h.tune && h.tune.scale) || 0.96})">

              <h1 class="dt__title"
                  style="left:${h.text.title.x}px;top:${h.text.title.y}px;width:${h.text.title.w}px">${b.name}${
        b.suffix ? `<span class="dt__suffix">（${b.suffix}）</span>` : ''
      }</h1>
              <p class="dt__en" style="left:${h.text.en.x}px;top:${h.text.en.y}px;width:${h.text.en.w}px;font-size:${h.enSize}px;letter-spacing:${h.enLs}px;line-height:${EN_LH[h.enSize] || 28}px${h.enNowrap ? ';white-space:nowrap;width:auto' : ''}">${b.en}</p>
              <p class="dt__body" style="left:${h.text.body.x}px;top:${h.text.body.y}px;width:${h.text.body.w}px">${b.intro}</p>
              </div>
            </div>

            <!-- 段落层：图与文都按设计稿坐标绝对摆放，图因此可以跨段 -->
            ${(L.imgs || [])
              .map(
                (im) =>
                  `<img class="dt__photo" src="${im.src}" alt="" loading="lazy" decoding="async"
                        style="left:${im.x}px;top:${im.y}px;width:${im.w}px;height:${im.h}px">`
              )
              .join('')}
            ${(L.texts || [])
              .map((t) => {
                // 设计稿正文里可能带换行，必须还原成段落，否则会被 HTML 折成一段
                const paras = String(t.text)
                  .split(/\n+/)
                  .filter((s) => s.trim())
                  .map((s) => `<p>${s}</p>`)
                  .join('')
                return `<div class="dt__para" style="left:${t.x}px;top:${t.y}px;width:${t.w}px">${paras}</div>`
              })
              .join('')}

            <div class="dt__cards" style="top:0;height:${L.h}px">
              ${(L.cards || [])
                .map((c, k) => {
                  const target = cardTargets[k] || list[0];
                  return `
                <div class="dt__card" data-card="${k}" style="left:${c.x}px;top:${c.y}px;background:${c.color}"></div>
                ${
                  c.photo
                    ? `<div class="dt__card-img" data-card="${k}" style="left:${c.photo.x}px;top:${c.photo.y}px;width:${c.photo.w}px;height:${c.photo.h}px">
                         <img src="${c.src || target.cardImg}" alt="${target.name}" loading="lazy" decoding="async"
                              style="left:0;top:0;width:100%;height:100%;object-fit:cover">
                       </div>`
                    : ''
                }
                ${
                  c.btn
                    ? `<button class="dt__card-btn" data-card="${k}" type="button" data-id="${target.id}"
                              style="left:${c.btn.x}px;top:${c.btn.y}px" aria-label="${target.name}">
                         <img src="./assets/img/svg/arw-${k + 1}.svg" alt="">
                       </button>`
                    : ''
                }`;
                })
                .join('')}

              ${
                L.caption
                  ? `<p class="dt__cards-text" style="left:${L.caption.x}px;top:${L.caption.y}px;width:${Math.round(
                      L.caption.w * 1.2
                    )}px">${L.caption.text.replace(
                      /\n/g,
                      '<br>'
                    )}</p>`
                  : ''
              }
            </div>
          </div>
        </section>`);

      this.el = el;
      this._theme = b.theme;
      document.getElementById('app').appendChild(el);

      el.querySelectorAll('.dt__card-btn').forEach((btn) => {
        btn.addEventListener('click', () => onNext(btn.dataset.id));
      });

      // 悬浮返回按钮 → 回索引页，并停在当前这个地标上
      const back = el.querySelector('[data-act="back"]');
      if (back) back.addEventListener('click', () => onBack && onBack(b.id));

      this._canvas = el.querySelector('.canvas');
      Scroll.bind(this._canvas);
      Parallax.scan(el, Scroll);
      this.layout();
      Scroll.measure();
      Parallax.cache();

      el.querySelectorAll('.dt__photo, .dt__card-img img').forEach((img) => {
        img.addEventListener('load', () => Parallax.cache(), { once: true });
      });

      /* —— 文字入场 —— */
      this._collectReveals();
      // 起来的时候就已经在视口里的段落，先放出来，别让它们干等着
      this._revealTick(Scroll.current);

      clearTimeout(this._enterT);
      this._enterT = setTimeout(() => {
        if (this.el) this.el.classList.add('is-in');
      }, enterDelay);
    },

    /** 收集"滚到才浮现"的元素：段落走通用规则，四卡按从左到右逐张弹出来 */
    _collectReveals() {
      const el = this.el;
      if (!el) return;
      const items = [];

      // 段落：每段单独浮现
      el.querySelectorAll('.dt__para > p').forEach((node) => {
        node.setAttribute('data-rv', '');
        const host = node.closest('.dt__para') || node;
        items.push({
          node,
          top: parseFloat(host.style.top) || 0,
          h: node.offsetHeight || 80,
          state: 'below',
          delay: null,
        });
      });

      // 四卡上方那几句说明：跟段落一样
      el.querySelectorAll('.dt__cards-text').forEach((node) => {
        node.setAttribute('data-rv', '');
        items.push({
          node,
          top: parseFloat(node.style.top) || 0,
          h: node.offsetHeight || 80,
          state: 'below',
          delay: null,
        });
      });

      /* 四卡：DOM 顺序就是设计稿从左到右（67 / 416 / 765 / 1115）。
         每张固定错开 220ms、位移也更慢，滑下来能一张张看清"蹦出来"。 */
      const groups = new Map();
      el.querySelectorAll('[data-card]').forEach((node) => {
        const k = Number(node.dataset.card);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(node);
      });
      Array.from(groups.keys())
        .sort((a, b) => a - b)
        .forEach((k) => {
          const nodes = groups.get(k);
          const top = parseFloat(nodes[0].style.top) || 0;
          nodes.forEach((node) => {
            const isBtn = node.classList.contains('dt__card-btn');
            // 按钮用独立属性：它只淡入、不参与位移，否则会盖掉 hover 的放大
            if (isBtn) {
              node.setAttribute('data-rvx', 'btn');
            } else {
              node.setAttribute('data-rv', 'card');
            }
            items.push({ node, top, h: 340, state: 'below', delay: k * 220 });
          });
        });

      this._reveals = items;
    },

    /**
     * 每帧看一眼每个元素相对视口的位置：
     *   · 进入视口 → 从"进来的那一侧"浮上来（下方进 = 往上浮，上方进 = 往下沉）
     *   · 完全离开视口（上下各留 60px 余量）→ 收回并重新武装，下次再进来会再播一遍
     * 所以同一页里反复上下滑都会重播，不是一次性特效。
     */
    _revealTick(current) {
      const list = this._reveals;
      if (!list || !list.length) return;
      const vh = window.innerHeight;
      const enterLine = vh * 0.86; // 从下方进来：顶边越过这条线就算进入
      let k = 0;

      for (const r of list) {
        const y = r.top - current; // 元素顶边在视口里的 y
        const bottom = y + r.h;

        // 完全在视口下方 → 收回，等在下面进场
        if (y > vh + 60) {
          if (r.state !== 'below') {
            r.state = 'below';
            r.node.classList.remove('is-in');
            r.node.style.setProperty('--rv-y', '48px');
            r.node.style.transitionDelay = '0ms';
          }
          continue;
        }

        // 完全在视口上方 → 收回，等从上面滑回来
        if (bottom < -60) {
          if (r.state !== 'above') {
            r.state = 'above';
            r.node.classList.remove('is-in');
            r.node.style.setProperty('--rv-y', '-48px');
            r.node.style.transitionDelay = '0ms';
          }
          continue;
        }

        // 在视口里：还没出现就按进入方向放出来
        if (r.state !== 'in') {
          const fromAbove = r.state === 'above';
          if (fromAbove ? bottom > 0 : y < enterLine) {
            r.state = 'in';
            // 四卡用自己的固定延迟（从左到右），其余按本批顺序错开
            r.node.style.transitionDelay = (r.delay != null ? r.delay : k * 110) + 'ms';
            r.node.classList.add('is-in');
            if (r.delay == null) k++;
          }
        }
      }
    },

    /** 色带按设计稿的 900 / 707 / 900 / 900 分段，段间做渐变过渡 */
    layout() {
      const el = this.el;
      if (!el) return;
      const bands = el.querySelectorAll('.dt__band');
      const cols = this._theme || [];
      if (!bands.length || !cols.length) return;

      const bounds = [
        [0, 900],
        [900, 1607],
        [1607, 2507],
        [2507, 3407],
        [3014, 3407],
      ];
      const T = 190;

      bounds.forEach(([top, bottom], k) => {
        const band = bands[k];
        if (!band) return;
        const hh = Math.max(1, bottom - top);
        band.style.top = top + 'px';
        band.style.height = hh + 'px';

        const c = cols[k] || cols[0];
        // 设计稿的色带是硬边，柔和感来自那 4 个模糊层，不靠渐变
        band.style.background = c;
      });
    },

    measure() {
      this.layout();
      Scroll.measure();
      Parallax.cache();
    },

    /** 转场结束把旧页摘掉：只拆 DOM，不碰 Parallax（新页已经重新 cache 过） */
    discard() {
      clearTimeout(this._enterT);
      this.el?.remove();
      this.el = null;
      this._canvas = null;
      this._theme = null;
      this._reveals = null;
    },

    unmount() {
      clearTimeout(this._enterT);
      Parallax.reset();
      this.el?.remove();
      this.el = null;
      this._canvas = null;
      this._theme = null;
      this._reveals = null;
    },

    onScroll(current) {
      Parallax.render(current);
      this._revealTick(current);
    },
  };

  GZU.views = { Splash, Intro, Bridge, Timeline, Index, Detail };
  GZU.build = build;
})();
