/** 归档页（archives.html 平移）：按年 → 月分组，月内一行内联流 */

import Link from 'next/link';
import { buildArchives } from '../../lib/content.ts';

export const metadata = { title: '归档' };

export default async function ArchivesPage() {
  const data = await buildArchives();
  if (!data) {
    return (
      <div className="arch not-prose">
        <h1 className="arch__title" data-typewriter>
          归档
        </h1>
      </div>
    );
  }
  return (
    <div className="arch not-prose">
      <h1 className="arch__title" data-typewriter>
        归档
      </h1>
      <p className="arch__meta">
        共 {data.total} 篇 · {data.span}
      </p>
      {data.years.map((year) => (
        <section className="arch__year" key={year.year} id={`y${year.year}`}>
          <h2 className="arch__year-head">
            <span>{year.year}</span>
            <span className="arch__count">
              {year.months.reduce((sum, m) => sum + m.posts.length, 0)}
            </span>
          </h2>
          {year.months.map((month) => (
            <p className="arch__month" key={month.label} id={`y${year.year}-${month.label}`}>
              <span className="arch__month-label">{month.label}</span>
              {month.posts.map((post) => (
                <Link className="arch__link" href={`/posts/${post.slug}/`} key={post.slug}>
                  {post.title}
                </Link>
              ))}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
