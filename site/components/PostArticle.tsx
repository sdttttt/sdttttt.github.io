/** 文章页主体（single.html 平移）：标题 + 日期·作者 + 正文 + 标签 + 前后篇 */

import Link from 'next/link';
import { formatZhDate, SITE, type PostFull, type PostRecord } from '../lib/content.ts';
import { TypingBody } from './TypingBody.tsx';

export function PostArticle({
  post,
  newer,
  older,
}: {
  post: PostFull;
  /** Hugo $pages.Next：日期倒序列表里的相邻新一篇 */
  newer: PostRecord | null;
  /** Hugo $pages.Prev：相邻旧一篇 */
  older: PostRecord | null;
}) {
  return (
    <article>
      <header className="mb-14">
        <h1 className="my-0! pb-2.5" data-typewriter>
          {post.title}
        </h1>
        <div className="text-xs antialiased opacity-60">
          <time>{formatZhDate(post.date)}</time>
          <span className="mx-1">&middot;</span>
          <span>{post.author || SITE.author}</span>
        </div>
      </header>

      {/* goldmark 对齐的渲染 HTML（rehype 管线，构建期产出）。
          typing: true → 正文以打字机逐块输出（SSR 内容仍完整，效果在客户端） */}
      {post.typing ? (
        <TypingBody html={post.html} />
      ) : (
        <section dangerouslySetInnerHTML={{ __html: post.html }} />
      )}

      {post.tags.length > 0 && (
        <footer className="mt-12 flex flex-wrap">
          {post.tags.map((tag) => (
            <Link
              key={tag}
              className="post-tag mb-1.5 bg-black/[3%] px-5 py-1 no-underline hover:bg-black/[6%] ltr:mr-1.5 rtl:ml-1.5 dark:bg-white/[8%] dark:hover:bg-white/[12%]"
              href={`/tags/${tag}/`}
            >
              {tag}
            </Link>
          ))}
        </footer>
      )}

      {(newer || older) && (
        <nav className="post-nav mt-24 flex overflow-hidden bg-black/[3%] text-lg leading-[1.2]! *:flex *:w-1/2 *:items-center *:p-5 *:font-medium *:no-underline dark:bg-white/[8%] [&>*:hover]:bg-black/[2%] dark:[&>*:hover]:bg-white/[3%]">
          {newer && (
            <Link className="ltr:pr-3 rtl:pl-3" href={`/posts/${newer.slug}/`}>
              <span className="ltr:mr-1.5 rtl:ml-1.5">←</span>
              <span>{newer.title}</span>
            </Link>
          )}
          {older && (
            <Link className="justify-end pl-3 ltr:ml-auto rtl:mr-auto" href={`/posts/${older.slug}/`}>
              <span>{older.title}</span>
              <span className="ltr:ml-1.5 rtl:mr-1.5">→</span>
            </Link>
          )}
        </nav>
      )}
    </article>
  );
}
