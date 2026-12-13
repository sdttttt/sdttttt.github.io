/**
 * 打字机效果 —— 标题与关键文案（[data-typewriter]）。
 * 由 components/SiteTypewriter.tsx 在 layout 挂载（effect 在水合后跑，
 * 与旧 ScriptChain 注入时机等价）；页面没有标记时立即退出。
 *
 * 显视契约:标题默认由 CSS 视觉隐藏(custom.css 的
 * `[data-typewriter] { visibility: hidden }`,布局保留、零 CLS),打字机
 * 负责让它出现 —— 接管时**立即**包字(元素转可见、字符 span 隐藏、
 * aria-label 写全文),再等字体(最长 1.5s)后开始逐字显形。不存在
 * 「先看到完整标题、又消失重打」的怪象。
 *
 * DOM 里的文字**仍然完整**(SEO / 爬虫快照不受影响);读屏走 aria-label。
 *
 * 降级四重
 *   - 无 JS:layout 里的 <noscript> 强制标题可见;
 *   - 脚本失败:CSS 动画 tw-fallback-show 6s 后强制可见;
 *   - prefers-reduced-motion:不逐字,立即恢复可见、文字原生完整;
 *   - 字体未就绪:document.fonts.ready(或 1.5s 超时兜底)后才包字,避免
 *     fallback 字体 → 像素字体切换时打字抖动;
 *   - 视口外:IntersectionObserver 延迟到滚进视口才打;
 *   - 同屏多个目标:按进入视口的先后错开(进行中个数 × 350ms),不全乱打。
 *
 * 光标:"▌" 真实 span（.tw-cursor），steps(1) 硬切换闪烁(无过渡 = 像素感)；
 * 每显形一个字符就挪到它之后 —— 从行首随文字逐步右移（隐藏字符仍占位，
 * 布局零位移）；打完停 1.6s 由 JS 摘掉并加 .tw-done，页面最终静止。
 * 旧方案是 .tw::after 伪元素，永远渲染在整段文字之后，光标从接管起就
 * 钉在行尾 —— 2026-12-13 修正。样式在 custom.css 的打字机段。
 *
 * cleanup(StrictMode 双调用安全):断开 IO、清掉未触发的定时器、摘光标;
 * 已包字的元素(.tw)不会二次 prepare。
 */

export function initTypewriter(): () => void {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-typewriter]'));
  if (!nodes.length) return () => {};

  let reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    // 探测失败按不开启处理
  }
  if (reduced) {
    // 不打字,但必须把 CSS 藏起来的标题放出来:文字原生完整
    for (const el of nodes) el.style.visibility = 'visible';
    return () => {};
  }

  let active = 0; // 正在打字的目标个数(同屏错开用)
  let disposed = false;
  let io: IntersectionObserver | null = null;
  const timers = new Set<number>();

  function later(fn: () => void, ms: number): void {
    const t = window.setTimeout(function (): void {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  }

  /** 光标 span（▌）：已在则复用（StrictMode 第二遍），否则按打字进度插入 ——
   *  没显形过就插到行首，部分显形就插在最后一个已显形字符之后。 */
  function ensureCursor(el: HTMLElement, chars: HTMLSpanElement[]): HTMLSpanElement {
    const existing = el.querySelector<HTMLSpanElement>('.tw-cursor');
    if (existing) return existing;
    const cursor = document.createElement('span');
    cursor.className = 'tw-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.textContent = '▌';
    const lastOn = [...chars].reverse().find(function (c): boolean {
      return c.classList.contains('tw-char--on');
    });
    if (lastOn) lastOn.after(cursor);
    else if (chars[0]) el.insertBefore(cursor, chars[0]);
    else el.appendChild(cursor);
    return cursor;
  }

  /** 立即接管:包字 + 元素转可见 + aria-label。挂载时同步调用 ——
   *  CSS 里标题默认 visibility:hidden,不接管它就一直藏着。 */
  function prepare(el: HTMLElement): void {
    if (el.classList.contains('tw')) return; // 已接管(StrictMode 第二遍)
    const speed = parseInt(el.dataset.typewriterSpeed || '', 10);
    const useSpeed = speed >= 10 ? speed : 80;

    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      // 空标题:直接放行,别让它藏着
      el.style.visibility = 'visible';
      return;
    }
    el.setAttribute('aria-label', text);

    // 逐字包 span;空格保持纯文本节点(span 拆空白没有意义,还破坏换行)
    const frag = document.createDocumentFragment();
    const spans: HTMLSpanElement[] = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text.charAt(i);
      if (ch === ' ') {
        frag.appendChild(document.createTextNode(' '));
        continue;
      }
      const s = document.createElement('span');
      s.className = 'tw-char';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = ch;
      frag.appendChild(s);
      spans.push(s);
    }
    el.textContent = '';
    el.appendChild(frag);
    el.classList.add('tw');
    el.style.visibility = 'visible'; // 元素可见;字符 span 仍逐个隐藏
    el.dataset.typewriterSpeed = String(useSpeed);
    // 光标从接管那刻起就在行首闪(旧方案它在行尾)
    ensureCursor(el, spans);
  }

  /** 逐字显形(prepare 之后的第二段)。 */
  function play(el: HTMLElement): void {
    const speed = parseInt(el.dataset.typewriterSpeed || '', 10);
    const useSpeed = speed >= 10 ? speed : 80;
    const chars = Array.from(el.querySelectorAll<HTMLSpanElement>('.tw-char'));
    const cursor = ensureCursor(el, chars);

    const startDelay = active * 350;
    active++;
    let shown = 0;

    later(function tick(): void {
      if (disposed) return;
      if (shown < chars.length) {
        const ch = chars[shown]!;
        ch.classList.add('tw-char--on');
        ch.after(cursor); // 光标跟随刚显形的字符右移
        shown++;
        later(tick, useSpeed);
        return;
      }
      active--;
      // 全部显形后光标再闪 1.6s,然后摘掉(旧方案靠 .tw-done 的 CSS content)
      later(function (): void {
        if (disposed) return;
        cursor.remove();
        el.classList.add('tw-done');
      }, 1600);
    }, startDelay);
  }

  function observeAll(): void {
    if (!('IntersectionObserver' in window)) {
      // 老浏览器没有 IO:直接全部开打(标题级文字量,一次性成本可忽略)
      for (const el of nodes) play(el);
      return;
    }
    io = new IntersectionObserver(
      function (entries): void {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          io!.unobserve(entry.target);
          play(entry.target as HTMLElement);
        }
      },
      { threshold: 0.2 },
    );
    for (const el of nodes) io.observe(el);
  }

  // 接管是同步的(CSS 藏着的标题不能等);逐字显形只等字体就绪
  // (最长 1.5s,避免打到一半整体换字形)。标题默认隐藏,不存在「来不及
  // 看」的问题,不需要额外的起跑延迟。
  for (const el of nodes) prepare(el);

  const fontsReady =
    document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  const capped = new Promise<void>(function (ok): void {
    later(ok, 1500);
  });
  void Promise.race([fontsReady, capped]).then(
    function (): void {
      if (!disposed) observeAll();
    },
    function (): void {
      if (!disposed) observeAll();
    },
  );

  return function (): void {
    disposed = true;
    if (io) io.disconnect();
    for (const t of timers) window.clearTimeout(t);
    timers.clear();
    for (const el of nodes) el.querySelector('.tw-cursor')?.remove();
  };
}
