/**
 * tools/gen-alias-pages.ts 的纯函数测试：
 * - collectAliases：扫 front matter 收集别名（draft 排除、尾斜杠归一）
 * - aliasPageHtml：别名页的关键元素（meta refresh / canonical / noindex /
 *   location.replace / noscript 链接）
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aliasPageHtml, collectAliases } from '../tools/gen-alias-pages.ts';

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'alias-pages-test-'));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('collectAliases', () => {
  function post(name: string, content: string): void {
    writeFileSync(join(workDir, name), content, 'utf8');
  }

  it('收集 aliases（含块式与 inline），draft 排除', async () => {
    post(
      '2026-01-01.md',
      '---\ntitle: A\ndate: 2026-01-01\naliases:\n  - "/posts/old-a/"\n  - /posts/old-a2/\n---\n正文',
    );
    post(
      '2026-01-02.md',
      '---\ntitle: B\ndate: 2026-01-02\ndraft: true\naliases:\n  - "/posts/draft-old/"\n---\n草稿',
    );
    post('2026-01-03.md', '---\ntitle: C\ndate: 2026-01-03\naliases: ["/posts/old-c/", "/x/"]\n---\n正文');

    const map = await collectAliases(workDir);
    expect(map).toEqual({
      '/posts/old-a': '/posts/2026-01-01/',
      '/posts/old-a2': '/posts/2026-01-01/',
      '/posts/old-c': '/posts/2026-01-03/',
      '/x': '/posts/2026-01-03/',
    });
  });

  it('别名不需要以 / 开头的不收；无 front matter 的文件跳过', async () => {
    post('2026-01-04.md', '---\ntitle: D\ndate: 2026-01-04\naliases:\n  - "not-a-path"\n---\n正文');
    post('2026-01-05.md', '没有 front matter 的正文');

    const map = await collectAliases(workDir);
    expect(map).toEqual({});
  });
});

describe('aliasPageHtml', () => {
  const html = aliasPageHtml('/posts/2026-08-17/', 'https://sdttttt.online');

  it('包含 0 秒 meta refresh、canonical、noindex', () => {
    expect(html).toContain('<meta http-equiv="refresh" content="0; url=/posts/2026-08-17/">');
    expect(html).toContain('<link rel="canonical" href="https://sdttttt.online/posts/2026-08-17/">');
    expect(html).toContain('<meta name="robots" content="noindex">');
  });

  it('包含 location.replace 与 noscript 可用的普通链接', () => {
    expect(html).toContain('location.replace("/posts/2026-08-17/")');
    expect(html).toContain('<a href="/posts/2026-08-17/">');
  });

  it('目标路径中的特殊字符以 JSON 字面量进入 location.replace', () => {
    const tricky = aliasPageHtml('/posts/a"b/', 'https://example.com');
    expect(tricky).toContain('location.replace("/posts/a\\"b/")');
  });
});
