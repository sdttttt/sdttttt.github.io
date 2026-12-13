/**
 * 站点内容层测试：临时目录伪造 content/，验证与 Hugo 口径的对齐点
 * （draft/私密排除、排序、分页数学、表格归一、搜索索引截断）。
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inTempDir } from '../../scripts/__tests__/temp-dir.ts';
import {
  buildArchives,
  buildSearchIndex,
  getPost,
  listPosts,
  listTags,
  SITE,
} from '../lib/content.ts';
import { normalizeTables } from '../lib/markdown.ts';

async function seed(name: string, content: string): Promise<void> {
  await mkdir('content/posts', { recursive: true });
  await writeFile(join('content/posts', name), content, 'utf8');
}

const post = (over: { title?: string; date?: string; extra?: string[]; body?: string } = {}): string =>
  [
    '---',
    `title: "${over.title ?? '测试'}"`,
    `date: ${over.date ?? '2026-01-02'}`,
    `description: ""`,
    ...(over.extra ?? []),
    '---',
    '',
    over.body ?? '正文',
    '',
  ].join('\n');

describe('listPosts 口径', () => {
  it('排除 draft 与 build:list:never，按日期倒序', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', post({ date: '2026-01-02' }));
      await seed('2026-03-04.md', post({ date: '2026-03-04', extra: ['draft: true'] }));
      await seed('2026-05-06.md', post({ date: '2026-05-06', extra: ['build:', '  list: never'] }));
      await seed('2026-07-08.md', post({ date: '2026-07-08' }));
      const posts = await listPosts();
      expect(posts.map((p) => p.slug)).toEqual(['2026-07-08', '2026-01-02']);
    });
  });

  it('同日多篇按带时刻的 date 排序', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', post({ date: '2026-01-02T10:00:00' }));
      await seed('2026-01-02-2.md', post({ date: '2026-01-02T09:00:00' }));
      const posts = await listPosts();
      expect(posts[0]!.slug).toBe('2026-01-02');
      expect(posts[1]!.slug).toBe('2026-01-02-2');
    });
  });
});

describe('getPost 渲染', () => {
  it('正文渲染出段落；私密与 draft 不可见', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', post({ body: '第一段\n\n**加粗**' }));
      await seed('2026-02-02.md', post({ date: '2026-02-02', extra: ['draft: true'] }));
      const full = await getPost('2026-01-02');
      expect(full?.html).toContain('<strong>加粗</strong>');
      expect(full?.plain).toContain('加粗');
      expect(await getPost('2026-02-02')).toBeNull();
    });
  });
});

describe('分页与标签', () => {
  it('pagerSize=10 与 Hugo 默认一致；标签计数降序', async () => {
    expect(SITE.pagerSize).toBe(10);
    await inTempDir(async () => {
      await seed('2026-01-02.md', post({ extra: ['tags: ["a", "b"]'] }));
      await seed('2026-03-04.md', post({ date: '2026-03-04', extra: ['tags: ["a"]'] }));
      const tags = await listTags();
      expect(tags[0]).toEqual({ tag: 'a', count: 2 });
      expect(tags[1]).toEqual({ tag: 'b', count: 1 });
    });
  });
});

describe('搜索索引', () => {
  it('字段与截断口径对齐 index.json（summary 300 / body 500 rune）', async () => {
    await inTempDir(async () => {
      const long = Array.from({ length: 900 }, (_, i) => `字${i}`).join('');
      await seed('2026-01-02.md', post({ body: long }));
      const index = await buildSearchIndex();
      expect(index).toHaveLength(1);
      expect([...index[0]!.body].length).toBe(500);
      expect(index[0]!.url).toBe('/posts/2026-01-02/');
      expect(index[0]!.date).toBe('2026-01-02');
    });
  });
});

describe('归档', () => {
  it('按年 → 月分组，跨度正确', async () => {
    await inTempDir(async () => {
      await seed('2025-01-02.md', post({ date: '2025-01-02' }));
      await seed('2026-03-04.md', post({ date: '2026-03-04' }));
      await seed('2026-03-05.md', post({ date: '2026-03-05' }));
      const arch = await buildArchives();
      expect(arch?.total).toBe(3);
      expect(arch?.span).toBe('2025–2026');
      expect(arch?.years[0]!.year).toBe('2026');
      expect(arch?.years[0]!.months[0]!.label).toBe('3月');
      expect(arch?.years[0]!.months[0]!.posts).toHaveLength(2);
    });
  });
});

describe('normalizeTables（goldmark 宽容补列）', () => {
  it('表头/分隔行列数不齐时补齐，围栏内不动', () => {
    const src = '```ts\n| a | b |\n| --- | --- |\n```\n\n| h1 | h2 |\n| --- | --- | --- |\n| 1 | 2 |';
    const out = normalizeTables(src);
    expect(out).toContain('```ts\n| a | b |\n| --- | --- |\n```');
    expect(out).toContain('| h1 | h2 |   |');
    expect(out).toContain('| 1 | 2 |   |');
  });

  it('列数一致时不改动', () => {
    const src = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    expect(normalizeTables(src)).toBe(src);
  });
});
