/** 搜索页（search.html 平移）：结构 + 构建期配置 + 浏览器端 search.js 过滤 */

import { getStaticPage, listPosts } from '../../lib/content.ts';
import { renderMarkdown } from '../../lib/markdown.ts';

export const metadata = { title: '搜索' };

export default async function SearchPage() {
  const page = await getStaticPage('search');
  const total = (await listPosts()).length;
  const intro = page ? await renderMarkdown(page.markdown) : '';
  return (
    <div className="search not-prose">
      <h1 className="search__title" data-typewriter>
        {page?.title ?? '搜索'}
      </h1>
      {intro && <div className="search__intro" dangerouslySetInnerHTML={{ __html: intro }} />}
      <p className="search__field">
        <input
          className="search__input"
          id="search-input"
          type="search"
          placeholder="输入关键词，回车打开第一篇…"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          aria-label="站内搜索"
        />
      </p>
      <p className="search__status" id="search-status" role="status" aria-live="polite" />
      <ol className="search__results" id="search-results" />
      <script
        id="search-config"
        type="application/json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify({ index: '/searchindex.json', total, limit: 80 }) }}
      />
      <script defer src="/js/search.js" />
    </div>
  );
}
