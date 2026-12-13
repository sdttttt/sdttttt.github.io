/** 搜索页（search.html 平移）：服务端取数 + 标题/简介 + 客户端岛 SearchClient */

import { getStaticPage, listPosts } from '../../lib/content.ts';
import { renderMarkdown } from '../../lib/markdown.ts';
import { SearchClient } from './SearchClient.tsx';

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
      <SearchClient index="/searchindex.json" total={total} limit={80} />
    </div>
  );
}
