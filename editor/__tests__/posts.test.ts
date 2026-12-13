/**
 * editor/server/posts.ts 行为测试：保存管线在临时目录里跑（inTempDir +
 * 伪造 content/posts），rename 归一会因临时目录无 git 而自动降级 fs.rename。
 */

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFrontMatter } from '../../scripts/lib/frontmatter.ts';
import { inTempDir } from '../../scripts/__tests__/temp-dir.ts';
import {
  createPost,
  deletePost,
  formatMarkdown,
  listPosts,
  POST_FILE_RE,
  readPost,
  savePost,
  serializeFrontMatter,
  validateMeta,
} from '../server/posts.ts';

async function seed(name: string, content: string): Promise<void> {
  await mkdir('content/posts', { recursive: true });
  await writeFile(join('content/posts', name), content, 'utf8');
}

const validMeta = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: '测试文章',
  date: '2026-01-02T10:00:00',
  description: '一句话描述',
  tags: ['随笔'],
  draft: true,
  ...over,
});

describe('serializeFrontMatter', () => {
  it('往返一致：标量 / 数组 / 嵌套对象 / 空数组 / 日期裸值', () => {
    const meta = {
      title: '关于"写作"',
      date: '2026-11-19',
      description: '',
      tags: ['维护记录', 'a,b'],
      draft: true,
      aliases: ['/posts/x/', '/posts/y/'],
      build: { list: 'never' },
      image: { path: '/p.png', alt: 'p' },
      weight: 10,
    };
    const yaml = serializeFrontMatter(meta);
    expect(yaml).toContain('date: 2026-11-19');
    expect(yaml).toContain('weight: 10');
    expect(parseFrontMatter(yaml)).toEqual(meta);
  });

  it('深层结构显式报错（不静默降级）', () => {
    expect(() => serializeFrontMatter({ tags: [{ nested: 1 }] })).toThrow(/不受支持/);
    expect(() =>
      serializeFrontMatter({ page: { deep: { deeper: 1 } } }),
    ).toThrow(/不受支持/);
  });
});

describe('validateMeta', () => {
  it('缺 title / date 无效 / 缺 description / tags 非数组 都拒绝', () => {
    expect(() => validateMeta(validMeta({ title: '' }))).toThrow(/title/);
    expect(() => validateMeta(validMeta({ date: '2026-02-31' }))).toThrow(/date/);
    const noDesc = { ...validMeta() } as Record<string, unknown>;
    delete noDesc['description'];
    expect(() => validateMeta(noDesc)).toThrow(/description/);
    expect(() => validateMeta(validMeta({ tags: 'x' }))).toThrow(/tags/);
    expect(() => validateMeta(validMeta({ draft: 'yes' }))).toThrow(/draft/);
  });

  it('合法 meta 通过', () => {
    expect(() => validateMeta(validMeta())).not.toThrow();
  });
});

describe('savePost 保存管线', () => {
  it('写入并保持 prettier 幂等（落盘内容即 CI 格式化后的内容）', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', '---\ntitle: 旧\n---\n\n旧内容\n');
      const result = await savePost('2026-01-02.md', validMeta(), '第一段。\n\n**粗体**。');
      expect(result).toEqual({ file: '2026-01-02.md', renamed: false });
      const onDisk = await readFile('content/posts/2026-01-02.md', 'utf8');
      // 幂等：再跑一遍 prettier 不会变（preflight ② 不会因此改动它）
      expect(await formatMarkdown(onDisk)).toBe(onDisk);
      const meta = parseFrontMatter(onDisk);
      expect(meta['title']).toBe('测试文章');
      expect(meta['draft']).toBe(true);
      expect(onDisk).toContain('第一段。');
    });
  });

  it('未知字段原值保留（aliases / 私密标记 / 嵌套对象）', async () => {
    await inTempDir(async () => {
      await seed(
        '2026-03-04.md',
        '---\ntitle: 私密\ndate: 2026-03-04\ndescription: ""\naliases: ["/posts/old/"]\nbuild:\n  list: never\n---\n\n正文\n',
      );
      await savePost(
        '2026-03-04.md',
        validMeta({ date: '2026-03-04', aliases: ['/posts/old/'], build: { list: 'never' } }),
        '新正文',
      );
      const raw = await readFile('content/posts/2026-03-04.md', 'utf8');
      const meta = parseFrontMatter(raw);
      expect(meta['aliases']).toEqual(['/posts/old/']);
      expect(meta['build']).toEqual({ list: 'never' });
      expect(raw).toContain('新正文');
    });
  });

  it('改日期自动改名，旧 URL 进 aliases，旧文件消失', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', '---\ntitle: 移动\ndate: 2026-01-02\ndescription: ""\n---\n\n正文\n');
      const result = await savePost('2026-01-02.md', validMeta({ date: '2026-05-06T09:30:00' }), '正文');
      expect(result.renamed).toBe(true);
      expect(result.file).toBe('2026-05-06.md');
      await expect(readFile('content/posts/2026-01-02.md', 'utf8')).rejects.toThrow();
      const meta = parseFrontMatter(await readFile('content/posts/2026-05-06.md', 'utf8'));
      expect(meta['aliases']).toEqual(['/posts/2026-01-02/']);
    });
  });

  it('校验失败时不落盘', async () => {
    await inTempDir(async () => {
      const before = await readdir('content/posts').catch(() => []);
      await expect(savePost('2026-01-02.md', validMeta({ title: '' }), 'x')).rejects.toThrow(/title/);
      const after = await readdir('content/posts').catch(() => []);
      expect(after).toEqual(before);
    });
  });
});

describe('createPost 新建', () => {
  it('同日两篇：首篇占 YYYY-MM-DD.md，次篇 -2；模板 draft: true', async () => {
    await inTempDir(async () => {
      const first = await createPost('content/posts', new Date('2026-06-01T10:00:00'));
      expect(first.file).toBe('2026-06-01.md');
      const second = await createPost('content/posts', new Date('2026-06-01T11:00:00'));
      expect(second.file).toBe('2026-06-01-2.md');
      const raw = await readFile('content/posts/2026-06-01-2.md', 'utf8');
      const meta = parseFrontMatter(raw);
      expect(meta['draft']).toBe(true);
      expect(meta['title']).toBe('无标题');
      expect(meta['date']).toBe('2026-06-01T11:00:00');
    });
  });
});

describe('listPosts / readPost / deletePost', () => {
  it('列表按日期倒序，draft 与 tags 正确解析', async () => {
    await inTempDir(async () => {
      await seed(
        '2026-01-02.md',
        '---\ntitle: 甲\ndate: 2026-01-02T08:00:00\ndescription: ""\ntags: ["a", "b"]\ndraft: true\n---\n\n',
      );
      await seed('2026-03-04.md', '---\ntitle: 乙\ndate: 2026-03-04\ndescription: ""\ntags: []\n---\n\n');
      await seed('_index.md', '---\ntitle: 列表页\ndate: 2026-01-01\ndescription: ""\n---\n');
      const posts = await listPosts('content/posts');
      expect(posts.map((p) => p.file)).toEqual(['2026-03-04.md', '2026-01-02.md']);
      expect(posts[1]!.draft).toBe(true);
      expect(posts[1]!.tags).toEqual(['a', 'b']);
      expect(posts[0]!.draft).toBe(false);
    });
  });

  it('readPost 拆出 meta 与 body，不存在返回 null', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', '---\ntitle: 甲\ndate: 2026-01-02\ndescription: ""\n---\n\n第一行\n\n第二行\n');
      const post = await readPost('2026-01-02.md', 'content/posts');
      expect(post?.meta['title']).toBe('甲');
      expect(post?.body).toBe('第一行\n\n第二行');      expect(await readPost('2099-01-01.md', 'content/posts')).toBeNull();
    });
  });

  it('deletePost 删除文件；非法文件名一律拒绝', async () => {
    await inTempDir(async () => {
      await seed('2026-01-02.md', '---\ntitle: 甲\ndate: 2026-01-02\ndescription: ""\n---\n\n');
      await deletePost('2026-01-02.md', 'content/posts');
      expect(await readPost('2026-01-02.md', 'content/posts')).toBeNull();
      await expect(deletePost('../secret.md', 'content/posts')).rejects.toThrow(/非法文件名/);
      await expect(deletePost('2099-01-01.md', 'content/posts')).rejects.toThrow(/不存在/);
    });
  });
});

describe('POST_FILE_RE', () => {
  it('只放行 YYYY-MM-DD(-N).md', () => {
    expect(POST_FILE_RE.test('2026-01-02.md')).toBe(true);
    expect(POST_FILE_RE.test('2026-01-02-2.md')).toBe(true);
    expect(POST_FILE_RE.test('2026-01-02-16.md')).toBe(true);
    expect(POST_FILE_RE.test('_index.md')).toBe(false);
    expect(POST_FILE_RE.test('../evil.md')).toBe(false);
    expect(POST_FILE_RE.test('2026-1-2.md')).toBe(false);
    expect(POST_FILE_RE.test('foo/bar.md')).toBe(false);
  });
});
