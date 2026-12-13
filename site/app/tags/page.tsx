/** 标签聚合页：/tags/（渲染标签云样式的芯片列表） */

import Link from 'next/link';
import { listTags } from '../../lib/content.ts';

export default async function TagsPage() {
  const tags = await listTags();
  return (
    <div className="not-prose">
      <h1 className="mb-14" data-typewriter>
        Tags
      </h1>
      <div className="flex flex-wrap">
        {tags.map(({ tag, count }) => (
          <Link
            key={tag}
            className="post-tag mb-1.5 bg-black/[3%] px-5 py-1 no-underline hover:bg-black/[6%] ltr:mr-1.5 rtl:ml-1.5 dark:bg-white/[8%] dark:hover:bg-white/[12%]"
            href={`/tags/${tag}/`}
          >
            {tag} · {count}
          </Link>
        ))}
      </div>
    </div>
  );
}
