/**
 * 正文打字机（front matter `typing: true`）—— 整篇文章逐字输出。
 *
 * 与标题打字机（typewriter.ts，逐字包 span）不同：正文是渲染后的富 HTML
 * （段落 / 高亮代码 / 表格 / 图片），逐字包 span 会把 DOM 打爆。这里的方案：
 * 不动 DOM 结构，只**切片文本节点**——
 *   1. 以 root 的直接子元素为「块」，按文档序收集块内的文本节点与空元素
 *      （img / hr / video……各占 1 个字位），折算出全局字符偏移；
 *   2. 初始化时清空所有文本节点、藏起空元素（正文区先空，随打字生长）；
 *   3. 块进入视口才开打（IntersectionObserver），块内按 rAF 匀速推进，
 *      每个文本节点渲染为 original.slice(0, take)——高亮 token 的 span
 *      样式保留，代码块照样逐字长出来；
 *   4. 读者滚得快时，后面块一进视口就把前面没打完的块瞬间放完
 *      （「看到的以上都是成品」），长文不会让读者等链条追上来；
 *   5. 每块时长按字数线性、上下限夹住（短块不闪、长块不等超过 ~2.2s）；
 *   6. 点击 / 按键任意位置立即放完全文；reduced-motion 直接不打。
 *
 * SEO / 无 JS：SSR 输出的正文永远完整，清空只发生在水合后的 JS 里。
 * aria：打字期间 root 带 aria-busy，结束时移除。
 *
 * cleanup（StrictMode 双调用安全）：恢复全部原文、断 IO、停 rAF、摘监听。
 * computeOffsets / blockDuration 是纯函数，vitest 直测。
 */

const MS_PER_CHAR = 6;
const MIN_MS = 350;
const MAX_MS = 2200;
/** 空元素（无文本）也占 1 个字位：光标「路过」时显现 */
const VOID_SELECTOR = 'img,video,audio,iframe,hr';

/** 全局偏移表：把各段文本长度折成 { 起点, 长度 }（纯函数，可单测） */
export interface Segment {
  start: number;
  len: number;
}

export function computeOffsets(lengths: number[]): Segment[] {
  let start = 0;
  return lengths.map((len) => {
    const seg: Segment = { start, len };
    start += len;
    return seg;
  });
}

/** 单块时长：按字数线性，[MIN_MS, MAX_MS] 夹住（纯函数，可单测） */
export function blockDuration(totalChars: number): number {
  return Math.min(MAX_MS, Math.max(MIN_MS, totalChars * MS_PER_CHAR));
}

interface TextSeg extends Segment {
  node: Text;
  original: string;
}

interface VoidSeg extends Segment {
  el: HTMLElement;
}

type Seg = TextSeg | VoidSeg;

interface Block {
  el: HTMLElement;
  segs: Seg[];
  /** 全局字符总数（含空元素占位） */
  total: number;
  dur: number;
  done: boolean;
  raf: number;
  lastRendered: number;
}

export function initTypingBody(root: HTMLElement): () => void {
  let reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    // 探测失败按不开启处理
  }
  if (reduced) return () => {};

  // ── 收集块：root 的直接子元素（跳过 script/style/noscript）──
  const blocks: Block[] = [];
  for (const child of Array.from(root.children)) {
    const tag = child.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;

    const texts: Text[] = [];
    const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT, {
      acceptNode(node: Node): number {
        const p = node.parentElement;
        if (p && (p.tagName === 'SCRIPT' || p.tagName === 'STYLE')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let n: Node | null;
    while ((n = walker.nextNode())) texts.push(n as Text);

    const segs: Seg[] = [];
    for (const t of texts) segs.push({ node: t, original: t.data, start: 0, len: t.data.length });
    for (const el of Array.from(child.querySelectorAll<HTMLElement>(VOID_SELECTOR))) {
      segs.push({ el, start: 0, len: 1 });
    }
    // 文本节点与空元素统一排回文档序，再折算全局偏移
    segs.sort((a, b) => {
      const na = 'node' in a ? a.node : a.el;
      const nb = 'node' in b ? b.node : b.el;
      return na.compareDocumentPosition(nb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    let start = 0;
    for (const s of segs) {
      s.start = start;
      start += s.len;
    }
    blocks.push({
      el: child as HTMLElement,
      segs,
      total: start,
      dur: blockDuration(start),
      done: false,
      raf: 0,
      lastRendered: -1,
    });
  }

  if (!blocks.length) return () => {};

  let disposed = false;
  let io: IntersectionObserver | null = null;
  let idx = 0; // 下一个待打块的指针（链条按文档序推进）
  let maxVisible = -1; // 已进入过视口的最大块序
  const root0 = root;

  function render(block: Block, chars: number): void {
    if (chars === block.lastRendered) return;
    block.lastRendered = chars;
    for (const s of block.segs) {
      const take = Math.max(0, Math.min(s.len, chars - s.start));
      if ('node' in s) s.node.data = s.original.slice(0, take);
      else s.el.style.visibility = take > 0 ? '' : 'hidden';
    }
  }

  function finishBlock(block: Block): void {
    if (block.raf) cancelAnimationFrame(block.raf);
    block.raf = 0;
    for (const s of block.segs) {
      if ('node' in s) s.node.data = s.original;
      else s.el.style.visibility = '';
    }
    block.done = true;
  }

  function finishAll(): void {
    for (const b of blocks) if (!b.done) finishBlock(b);
    root0.removeAttribute('aria-busy');
  }

  function pump(): void {
    if (disposed) return;
    const block = blocks[idx];
    if (!block) {
      root0.removeAttribute('aria-busy');
      return;
    }
    if (block.done) {
      idx++;
      pump();
      return;
    }
    if (idx > maxVisible) return; // 还没进视口：等 IO 唤醒
    if (block.total === 0) {
      block.done = true;
      idx++;
      pump();
      return;
    }
    root0.setAttribute('aria-busy', 'true');
    for (const s of block.segs) {
      if ('node' in s) s.node.data = '';
      else s.el.style.visibility = 'hidden';
    }
    const t0 = performance.now();
    const tick = (now: number): void => {
      if (disposed) return;
      const p = Math.min(1, (now - t0) / block.dur);
      render(block, Math.floor(p * block.total));
      if (p < 1) {
        block.raf = requestAnimationFrame(tick);
        return;
      }
      finishBlock(block);
      idx++;
      pump();
    };
    block.raf = requestAnimationFrame(tick);
  }

  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const i = blocks.findIndex((b) => b.el === entry.target);
          if (i > maxVisible) {
            // 读者已跳到第 i 块：中间没打完的块瞬间放完（「看到的以上都是成品」）
            for (let j = idx; j < i; j++) finishBlock(blocks[j]!);
            maxVisible = i;
            pump();
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    for (const b of blocks) io.observe(b.el);
  } else {
    finishAll(); // 无 IO 的老环境：直接放全文
  }

  // 点击 / 按键 = 「别打了，直接给我看」
  const skip = (): void => {
    if (!disposed) finishAll();
  };
  document.addEventListener('click', skip, true);
  document.addEventListener('keydown', skip, true);

  pump(); // 首块在视口内时 IO 初始回调也会触发，这里双保险

  return function cleanup(): void {
    disposed = true;
    if (io) io.disconnect();
    finishAll();
    document.removeEventListener('click', skip, true);
    document.removeEventListener('keydown', skip, true);
  };
}
