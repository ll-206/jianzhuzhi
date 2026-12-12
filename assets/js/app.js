/**
 * app.js —— 路由 + 圆形扩散转场 + 主循环启动
 *
 * 流程（FLOW.md §3）：
 *   intro ──①圆圈──▶ timeline ──②──▶ index ──③圆圈──▶ detail
 *                                        │
 *                                        └────④────▶ 下一站
 */
(function () {
  'use strict';

  const GZU = window.GZU;
  const { Stage, Scroll, ClickLock, Input, Loop } = GZU.engine;
  const V = GZU.views;

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let active = null;
  let busy = false;
  let currentKey = '';

  const keyOf = (r) => r.name + ':' + (r.id || '');

  /* =========================================================
   * 圆形扩散遮罩
   * =======================================================*/
  let wipeEl = null;

  function ensureWipe() {
    if (!wipeEl) {
      wipeEl = document.createElement('div');
      wipeEl.className = 'wipe';
      document.body.appendChild(wipeEl);
    }
    return wipeEl;
  }

  /** 圆心到最远角的距离 —— 同 delassus 开场公式 2√((w/2)²+h²) 的半径版本 */
  function radiusTo(x, y) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 2;
  }

  function wipeIn(x, y, color, toColor) {
    const el = ensureWipe();
    // 起步用按钮自己的颜色，扩散过程中渐变到目标页的底色，落地无接缝
    el.style.background = color || '';
    if (REDUCED || typeof el.animate !== 'function') {
      el.style.clipPath = `circle(${radiusTo(x, y)}px at ${x}px ${y}px)`;
      el.classList.add('is-on');
      return Promise.resolve();
    }
    const r = radiusTo(x, y);
    el.style.clipPath = `circle(0px at ${x}px ${y}px)`;
    el.classList.add('is-on');

    if (color && toColor && color !== toColor) {
      el.animate([{ backgroundColor: color }, { backgroundColor: toColor }], {
        duration: 900,
        easing: 'cubic-bezier(.4,0,.7,1)',
        fill: 'forwards',
      });
    }

    const anim = el.animate(
      [
        { clipPath: `circle(0px at ${x}px ${y}px)` },
        { clipPath: `circle(${r}px at ${x}px ${y}px)` },
      ],
      { duration: 900, easing: 'cubic-bezier(.86,0,.07,1)', fill: 'forwards' }
    );
    return anim.finished.catch(() => {});
  }

  function wipeOut() {
    const el = ensureWipe();
    if (REDUCED || typeof el.animate !== 'function') {
      el.classList.remove('is-on');
      return Promise.resolve();
    }
    const anim = el.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 420,
      easing: 'cubic-bezier(.23,1,.32,1)',
      fill: 'forwards',
    });
    return anim.finished
      .catch(() => {})
      .then(() => {
        el.classList.remove('is-on');
        el.style.clipPath = 'circle(0px at 50% 50%)';
        el.getAnimations().forEach((a) => a.cancel());
      });
  }

  /* =========================================================
   * 路由
   * =======================================================*/
  function parse(hash) {
    const path = (hash || location.hash || '').replace(/^#/, '') || '/';
    // 首页 = 动态页（设计稿 Frame 13~53），播完点按钮才进开屏视频
    if (path === '/' || path === '') return { name: 'splash' };
    if (path === '/intro') return { name: 'intro' };
    if (path === '/bridge') return { name: 'bridge' };
    if (path === '/timeline') return { name: 'timeline' };
    if (path === '/index') return { name: 'index' };
    // 从详情页返回时带上地标 id，索引页就停在这一个上
    const mi = /^\/index\/([\w-]+)$/.exec(path);
    if (mi) return { name: 'index', id: mi[1] };
    const m = /^\/b\/([\w-]+)$/.exec(path);
    if (m) return { name: 'detail', id: m[1] };
    return { name: 'splash' };
  }

  /* =========================================================
   * 页面级转场（设计稿 prototype 指定的两种）
   *
   *   push  —— 旧页往左推走、新页从右推进来   索引 → 详情   1250ms  SLOW
   *   slide —— 旧页原地不动、新页从右滑上来盖住  详情 → 详情  600ms  EASE_OUT
   *
   * Figma 只给缓动名（SLOW / EASE_OUT），没有贝塞尔，这里按名字换算：
   *   SLOW     ≈ cubic-bezier(.4,0,.6,1)   慢起慢收
   *   EASE_OUT ≈ cubic-bezier(0,0,.58,1)   与 CSS 的 ease-out 同值
   * =======================================================*/
  const EASE = {
    SLOW: 'cubic-bezier(0.4, 0, 0.6, 1)',
    EASE_OUT: 'cubic-bezier(0, 0, 0.58, 1)',
  };

  function pageTransition(prevEl, nextEl, nav) {
    return new Promise((resolve) => {
      const anims = [];
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        anims.forEach((a) => {
          try {
            a.cancel();
          } catch (e) {
            /* ignore */
          }
        });
        [nextEl, prevEl].forEach((el) => {
          if (!el || !el.style) return;
          el.style.transform = '';
          el.style.zIndex = '';
          el.style.willChange = '';
        });
        resolve();
      };

      if (!nextEl || REDUCED) {
        done();
        return;
      }

      const ms = nav.ms || 600;
      const easing = EASE[nav.ease] || EASE.EASE_OUT;
      const opts = { duration: ms, easing, fill: 'both' };

      // 先把新页压到屏幕右边、旧页抬到下层，保证第一帧不闪；
      // 用 translate3d 强制走合成层：整屏移动时不会被按低分辨率栅格化（画面发虚）
      nextEl.style.zIndex = '30';
      nextEl.style.transform = 'translate3d(100%,0,0)';
      nextEl.style.willChange = 'transform';
      if (prevEl) {
        prevEl.style.zIndex = '20';
        prevEl.style.willChange = 'transform';
      }

      const start = () => {
        anims.push(
          nextEl.animate(
            [{ transform: 'translate3d(100%,0,0)' }, { transform: 'translate3d(0,0,0)' }],
            opts
          )
        );
        if (nav.type === 'push' && prevEl) {
          anims.push(
            prevEl.animate(
              [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-100%,0,0)' }],
              opts
            )
          );
        }
        Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(done);
        setTimeout(done, ms + 260); // 兜底：动画事件丢了也要收尾
      };

      // 两帧后起跑：新页刚插进 DOM，先让它完成布局与首绘
      requestAnimationFrame(() => requestAnimationFrame(start));
    });
  }

  /**
   * 跳页。
   * @param {object} [origin] 圆形遮罩的起点（{x,y,color,to}）
   * @param {object} [nav]    设计稿指定的页面转场（{type:'push'|'slide',ms,ease}）
   */
  function go(hash, origin, nav) {
    if (busy) return;
    const target = parse(hash);
    if (active && target.name === 'intro' && active.name === 'intro') return;

    if (nav) {
      busy = true;
      /* 注意：视图是单例（Detail.mount 会改写 this.el），
         详情 → 详情时 prev 和 active 其实是同一个对象，
         所以旧元素的引用必须在 render 之前抓下来，收尾也按元素处理。 */
      const prevView = active;
      const prevEl = prevView && prevView.el;

      render(target, { keepPrev: true, nav: nav });

      const nextView = active;
      const nextEl = nextView && nextView.el;
      location.hash = hash.replace(/^#/, '');

      pageTransition(prevEl, nextEl, nav).then(() => {
        if (prevEl && prevEl !== nextEl) {
          prevEl.remove();
          // 同屏切换（详情→详情）不能走 unmount：那会把新页的 Parallax 一起重置
          if (prevView && prevView !== nextView) {
            if (prevView.discard) prevView.discard();
            else if (prevView.unmount) prevView.unmount();
          }
        }
        busy = false;
      });
      return;
    }

    busy = true;
    const start = origin
      ? wipeIn(origin.x, origin.y, origin.color, origin.to)
      : Promise.resolve();

    start
      .then(() => {
        render(target);
        location.hash = hash.replace(/^#/, '');
        return origin ? wipeOut() : Promise.resolve();
      })
      .then(() => {
        busy = false;
      })
      .catch(() => {
        busy = false;
      });
  }

  /* =========================================================
   * 视图挂载
   * =======================================================*/
  function render(route, opts) {
    const prev = active;
    const keep = !!(opts && opts.keepPrev);

    if (prev) {
      if (keep) {
        // 转场期间旧页要留在屏幕上（新页从它上面推过去 / 盖上去），
        // 但输入得先掐掉，否则旧页还在响应滚轮和拖拽
        if (prev.quiet) prev.quiet();
      } else if (prev.unmount) {
        prev.unmount();
      }
    }
    active = null;

    Input.unbind();
    Scroll.bind(null);
    Scroll.jump(0);

    if (route.name === 'splash') {
      // 动态页：播完点按钮 → 进开屏视频（这一下点击同时给了浏览器"用户激活"，
      // 所以开屏视频能直接有声、从第 0 帧开始播）
      V.Splash.mount(() => go('#/intro'));
      active = V.Splash;
    } else if (route.name === 'intro') {
      // 进入衔接片：不做圆形遮罩，直接切（片头本身从近黑淡入）
      V.Intro.mount(() => go('#/bridge'));
      active = V.Intro;
    } else if (route.name === 'bridge') {
      V.Bridge.mount(() => go('#/timeline'));
      active = V.Bridge;
    } else if (route.name === 'timeline') {
      // 左上角箭头 → 以屏幕中心为圆心扩散进索引页
      V.Timeline.mount(() =>
        go('#/index', { x: window.innerWidth / 2, y: window.innerHeight / 2 })
      );
      active = V.Timeline;
    } else if (route.name === 'index') {
      // 设计稿 prototype：索引页 Discover → 该地标详情，PUSH 1250ms SLOW
      V.Index.mount(
        route.id || null,
        (id) => go(`#/b/${id}`, null, { type: 'push', ms: 1250, ease: 'SLOW' }),
        () => go('#/timeline', { x: window.innerWidth / 2, y: window.innerHeight / 2 })
      );
      active = V.Index;
    } else {
      // 设计稿 prototype：详情页四卡 → 另一座详情，SLIDE_IN 600ms EASE_OUT
      // 左上角返回索引不在设计稿的连线里，保持直接切
      V.Detail.mount(
        route.id,
        (id) => go(`#/b/${id}`, null, { type: 'slide', ms: 600, ease: 'EASE_OUT' }),
        (id) => go(`#/index/${id}`),
        {
          // 文字落位压在转场的后半程：PUSH 1250ms → 625ms，SLIDE 600ms → 300ms
          enterDelay: opts && opts.nav ? Math.round(opts.nav.ms * 0.5) : 140,
        }
      );
      active = V.Detail;
    }

    // 只有可滚动的视图接输入；带 onInput 的视图（时间轴）自己处理步进
    if (active && active.scrollable) {
      Input.bind({
        onDelta: (d) => {
          if (active.onInput) {
            active.onInput(d);
          } else {
            Scroll.push(d);
            ClickLock.trigger();
          }
        },
      });
    }

    if (active && active.onScroll) active.onScroll(Scroll.current);
    currentKey = keyOf(route);
  }

  /* =========================================================
   * 启动
   * =======================================================*/
  function boot() {
    ClickLock.init();
    Stage.measure();
    // 版本标记：控制台执行 document.documentElement.dataset.build 可确认跑的是哪一版
    document.documentElement.dataset.build = 'a49';
    // 标题带版本号，不开控制台也能确认加载的是不是新文件（交付给设计师前会去掉）
    document.title = '广州大学 · 建筑志 [a49]';

    // 任何 JS 报错都直接显示在页面顶部，避免"看起来没反应"
    const fatal = (msg) => {
      let bar = document.getElementById('fatal-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'fatal-bar';
        bar.style.cssText =
          'position:fixed;left:0;right:0;top:0;z-index:9999;background:#c62828;color:#fff;' +
          'font:12px/1.5 ui-monospace,monospace;padding:8px 12px;white-space:pre-wrap;' +
          'max-height:40vh;overflow:auto';
        document.body.appendChild(bar);
      }
      bar.textContent += (bar.textContent ? '\n' : '') + msg;
    };
    window.addEventListener('error', (e) => {
      fatal('JS 错误: ' + (e.message || '') + '  @ ' + (e.filename || '').split('/').pop() + ':' + (e.lineno || ''));
    });
    window.addEventListener('unhandledrejection', (e) => {
      fatal('Promise 错误: ' + ((e.reason && e.reason.message) || e.reason || ''));
    });

    // 视图可滚动标记：时间轴与详情页接滚轮，开屏和索引是整屏视图
    V.Timeline.scrollable = true;
    V.Detail.scrollable = true;
    V.Intro.scrollable = false;
    V.Index.scrollable = false;

    render(parse(location.hash));

    Loop.start(() => {
      ClickLock.tick();
      const moving = Scroll.step();
      if (moving && active && active.onScroll) active.onScroll(Scroll.current);
    });

    window.addEventListener('hashchange', () => {
      const r = parse(location.hash);
      // 自己改 hash 引起的事件：目标就是当前视图，忽略
      if (keyOf(r) === currentKey) return;
      // 浏览器前进 / 后退
      render(r);
    });

    // 视口变化：重新计算缩放
    let rt = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        Stage.measure();
        if (active && active.measure) active.measure();
        Scroll.measure();
      }, 120);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
