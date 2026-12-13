/** 文章列表项（list.html 的 <section> 结构：标题 + 日期 + 整块覆盖链接） */

import Link from 'next/link';
import { formatZhDate, type PostRecord } from '../lib/content.ts';

export function PostListItem({ post }: { post: PostRecord }) {
  return (
    <section className="relative my-10 first-of-type:mt-0 last-of-type:mb-0">
      <h2 className="my-0!">{post.title}</h2>
      <time className="text-xs antialiased opacity-60">{formatZhDate(post.date)}</time>
      <Link className="absolute inset-0 text-[0px]" href={`/posts/${post.slug}/`}>
        {post.title}
      </Link>
    </section>
  );
}

/**
 * 分页导航（list.html 的 Main Nav）：← 上一页 / 下一页 →。
 * Hugo 口径：首页第 1 页是 /，第 N 页是 /page/N/；区列表第 1 页是 /posts/，
 * 第 N 页是 /posts/page/N/。
 */
export function Pager({ page, totalPages, basePath }: { page: number; totalPages: number; basePath: string }) {
  if (totalPages <= 1) return null;
  const href = (n: number) =>
    n <= 1 ? basePath : basePath === '/' ? `/page/${n}/` : `${basePath}/page/${n}/`;
  return (
    <nav className="mt-14 flex">
      {page > 1 && (
        <Link className="btn not-prose" href={href(page - 1)}>
          ← 上一页
        </Link>
      )}
      {page < totalPages && (
        <Link className="btn not-prose ml-auto" href={href(page + 1)}>
          下一页 →
        </Link>
      )}
    </nav>
  );
}

/** 单个分页列表页的主体（hero 归首页专用） */
export function PostListPage({ posts, page, totalPages, basePath }: { posts: PostRecord[]; page: number; totalPages: number; basePath: string }) {
  return (
    <>
      {posts.map((post) => (
        <PostListItem key={post.slug} post={post} />
      ))}
      <Pager page={page} totalPages={totalPages} basePath={basePath} />
    </>
  );
}
