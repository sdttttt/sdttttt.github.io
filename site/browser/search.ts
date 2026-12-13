/**
 * 站内搜索 —— /search/ 页面用（由 app/search/SearchClient.tsx 挂载）。
 *
 * 索引是构建期生成的 /searchindex.json（app/searchindex.json/route.ts），
 * 只在访客第一次输入关键词时才请求，之后缓存在内存里。
 *
 * 匹配：查询按空白切成若干词（中文没有空格，整串算一个词），逐词在
 * 标题(10) / 标签(5) / 日期(4) / 摘要(3) / 正文(1) 里做子串匹配，同分时
 * 新的在前。默认 AND（每个词都要出现）；一条结果都没有时退化成 OR，
 * 并在状态行里说明这是部分匹配。
 *
 * 渲染一律用 DOM 节点 + textContent（不拼 innerHTML），所以索引里的
 * 任何字符都不可能变成 HTML。
 */

/** SearchClient 传入的配置（原 #search-config JSON） */
export interface SearchConfig {
  index: string;
  limit: number;
  total: number;
}

/** /searchindex.json 里的一条 */
export interface SearchPage {
  url: string;
  title?: string;
  tags?: string[];
  date?: string;
  summary?: string;
  body?: string;
}

export function tokens(q: string): string[] {
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(function (t) {
      return t.length > 0;
    });
}

/** 命中得分；0 = 不算命中。strict = 要求每个词都出现 */
export function score(page: SearchPage, words: string[], strict: boolean): number {
  const title = (page.title || '').toLowerCase();
  const tags = (page.tags || []).join(' ').toLowerCase();
  const date = page.date || '';
  const summary = (page.summary || '').toLowerCase();
  const body = (page.body || '').toLowerCase();
  let total = 0;
  let found = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    let hit = 0;
    if (title.indexOf(w) > -1) hit += 10;
    if (tags.indexOf(w) > -1) hit += 5;
    if (date.indexOf(w) > -1) hit += 4;
    if (summary.indexOf(w) > -1) hit += 3;
    if (body.indexOf(w) > -1) hit += 1;
    if (hit > 0) {
      found++;
      total += hit;
    }
  }
  if (found === 0) return 0;
  if (strict && found !== words.length) return 0;
  return total;
}

export function rank(all: SearchPage[], words: string[], strict: boolean): SearchPage[] {
  const hits: { page: SearchPage; score: number }[] = [];
  for (let i = 0; i < all.length; i++) {
    const page = all[i]!;
    const s = score(page, words, strict);
    if (s > 0) hits.push({ page: page, score: s });
  }
  hits.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return (a.page.date || '') < (b.page.date || '') ? 1 : -1; // 同分时新的在前
  });
  return hits.map(function (h) {
    return h.page;
  });
}

function firstHit(text: string, words: string[]): number {
  const low = text.toLowerCase();
  for (let i = 0; i < words.length; i++) {
    const at = low.indexOf(words[i]!);
    if (at > -1) return at;
  }
  return -1;
}

/** 命中处附近的片段：优先摘要，其次正文 */
export function snippet(page: SearchPage, words: string[]): string {
  let src = page.summary || '';
  let at = firstHit(src, words);
  if (at < 0) {
    src = page.body || '';
    at = firstHit(src, words);
  }
  if (at < 0) at = 0;
  const from = Math.max(0, at - 40);
  const to = Math.min(src.length, at + 120);
  return (from > 0 ? '…' : '') + src.slice(from, to) + (to < src.length ? '…' : '');
}

/** 把命中的词包进 <mark>：先合并重叠区间，再逐段拼 DOM */
export function highlight(text: string, words: string[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  const low = text.toLowerCase();
  const spans: [number, number][] = [];
  // 大小写折叠改变了长度（某些特殊字符）就整段不高亮，避免切错位置
  if (low.length === text.length) {
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      let from = 0;
      let at: number;
      while (w && (at = low.indexOf(w, from)) > -1) {
        spans.push([at, at + w.length]);
        from = at + w.length;
      }
    }
  }
  if (!spans.length) {
    frag.appendChild(document.createTextNode(text));
    return frag;
  }
  spans.sort(function (a, b) {
    return a[0] - b[0] || a[1] - b[1];
  });
  const merged: [number, number][] = [spans[0]!];
  for (let j = 1; j < spans.length; j++) {
    const span = spans[j]!;
    const last = merged[merged.length - 1]!;
    if (span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push(span);
  }
  let pos = 0;
  merged.forEach(function (span) {
    if (span[0] > pos) frag.appendChild(document.createTextNode(text.slice(pos, span[0])));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(span[0], span[1]);
    frag.appendChild(mark);
    pos = span[1];
  });
  if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
  return frag;
}

export interface SearchEls {
  input: HTMLInputElement;
  list: HTMLElement;
  status: HTMLElement;
}

/** 接线搜索页。navigate（可选）：站内跳转回调——SPA 导航下由
 *  SearchClient 传 router.push，省一次整页加载；缺省时整页跳转。
 *  返回 cleanup：摘掉监听、清掉防抖定时器
 *  （StrictMode 双调用安全 —— 状态都在闭包里，第二遍重新开始）。 */
export function attachSearch(
  els: SearchEls,
  cfg: SearchConfig,
  navigate?: (href: string) => void,
): () => void {
  const { input: inputEl, list: listEl, status: statusEl } = els;
  const LIMIT = cfg.limit || 80;
  let indexPromise: Promise<SearchPage[]> | null = null;
  let timer = 0;
  let results: SearchPage[] = []; // 当前渲染出来的条目，供键盘上下选
  let active = -1;

  function loadIndex(): Promise<SearchPage[]> {
    if (!indexPromise) {
      const p = fetch(cfg.index || '', { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json() as Promise<SearchPage[]>;
      });
      // 失败后允许重试：不要把 rejected 的 promise 留在缓存里
      p.catch(function () {
        indexPromise = null;
      });
      indexPromise = p;
    }
    return indexPromise;
  }

  function setActive(next: number): void {
    const items = listEl.children;
    if (active > -1 && items[active]) items[active]!.classList.remove('is-active');
    active = next;
    if (active > -1 && items[active]) {
      items[active]!.classList.add('is-active');
      items[active]!.scrollIntoView({ block: 'nearest' });
    }
  }

  function render(list: SearchPage[], words: string[]): void {
    results = list;
    active = -1;
    listEl.textContent = '';
    list.forEach(function (page) {
      const li = document.createElement('li');
      li.className = 'search__item';

      const link = document.createElement('a');
      link.className = 'search__link';
      link.href = page.url;

      const title = document.createElement('span');
      title.className = 'search__item-title';
      title.appendChild(highlight(page.title || '', words));

      const meta = document.createElement('span');
      meta.className = 'search__item-meta';
      // 日期和标签也参与匹配（权重还不低），命中的部分要看得出来
      meta.appendChild(highlight(page.date || '', words));
      (page.tags || []).forEach(function (tag) {
        meta.appendChild(document.createTextNode(' · '));
        meta.appendChild(highlight(tag, words));
      });

      const text = document.createElement('span');
      text.className = 'search__item-snippet';
      text.appendChild(highlight(snippet(page, words), words));

      link.appendChild(title);
      link.appendChild(meta);
      link.appendChild(text);
      li.appendChild(link);
      listEl.appendChild(li);
    });
  }

  function idle(): void {
    render([], []);
    statusEl.textContent = cfg.total + ' 篇文章，输入关键词开始搜索';
  }

  function run(q: string): void {
    q = q.trim();
    window.history.replaceState(null, '', q ? '?q=' + encodeURIComponent(q) : window.location.pathname);
    if (!q) {
      idle();
      return;
    }
    const words = tokens(q);
    if (!indexPromise) statusEl.textContent = '正在载入索引…';
    loadIndex()
      .then(function (all) {
        let hits = rank(all, words, true);
        let note = '';
        if (!hits.length && words.length > 1) {
          hits = rank(all, words, false);
          note = '（没有同时包含这些词的文章，以下为部分匹配）';
        }
        const shown = hits.slice(0, LIMIT);
        render(shown, words);
        if (!hits.length) {
          statusEl.textContent = '没有找到匹配的文章';
        } else {
          statusEl.textContent =
            '找到 ' +
            hits.length +
            ' 篇' +
            (hits.length > shown.length ? '（只显示前 ' + LIMIT + ' 篇）' : '') +
            note;
        }
      })
      .catch(function (err: Error) {
        render([], []);
        statusEl.textContent = '索引载入失败：' + err.message;
      });
  }

  function onInput(): void {
    window.clearTimeout(timer);
    const value = inputEl.value;
    timer = window.setTimeout(function () {
      run(value);
    }, 120);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!results.length) return;
      event.preventDefault();
      let next = active + (event.key === 'ArrowDown' ? 1 : -1);
      if (next < 0) next = results.length - 1;
      if (next >= results.length) next = 0;
      setActive(next);
    } else if (event.key === 'Enter') {
      const item = listEl.children[active > -1 ? active : 0];
      const link = item && (item.querySelector('a') as HTMLAnchorElement | null);
      if (link) {
        event.preventDefault();
        const href = link.getAttribute('href');
        if (href) {
          if (navigate) navigate(href);
          else window.location.href = href;
        }
      }
    } else if (event.key === 'Escape') {
      inputEl.value = '';
      run('');
    }
  }

  inputEl.addEventListener('input', onInput);
  inputEl.addEventListener('keydown', onKeydown);

  const initial = new URLSearchParams(window.location.search).get('q');
  if (initial) {
    inputEl.value = initial;
    run(initial);
  } else {
    idle();
  }

  return function (): void {
    inputEl.removeEventListener('input', onInput);
    inputEl.removeEventListener('keydown', onKeydown);
    window.clearTimeout(timer);
  };
}
