/**
 * 构建期生成 Hugo 式别名页（静态导出模式的旧链接方案，见 next.config.ts
 * 与 AGENTS.md）。扫 content/posts/ 的 front matter `aliases`，在
 * public/posts/<旧slug>/index.html 写出静态跳转页：0 秒 meta refresh +
 * location.replace（不留历史记录）+ canonical + noindex（Hugo 别名页同款
 * 语义）+ noscript 退化链接。output: 'export' 的产物随 out/ 发布，任何
 * 静态主机都能服务旧链接。
 *
 * 部署模式（默认）不用这张静态页——proxy.ts 查 gen-alias-map.ts 生成的
 * 表做 308，语义更好；本工具在部署模式也会跑（dev/build script 串着），
 * 生成的静态页作为兜底，无害。
 *
 * collectAliases / aliasPageHtml 是纯函数，vitest 直测（alias-page.test.ts）；
 * 主流程包在 import.meta.main 里，被 import 时零副作用。
 */

import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseFrontMatter } from '../../scripts/lib/frontmatter.ts';
import { SITE } from '../lib/content.ts';

/** 扫目录收集 { 旧路径(无尾斜杠): 新路径 }；draft 不参与 */
export async function collectAliases(postsDir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const files = await readdir(postsDir);
  for (const file of files) {
    if (!file.endsWith('.md') || file === '_index.md') continue;
    const raw = await readFile(join(postsDir, file), 'utf8');
    const meta = parseFrontMatter(raw);
    if (meta.draft === true) continue;
    const aliases = Array.isArray(meta.aliases) ? meta.aliases : [];
    const slug = file.replace(/\.md$/, '');
    for (const alias of aliases) {
      if (typeof alias !== 'string' || !alias.startsWith('/')) continue;
      const source = alias.length > 1 && alias.endsWith('/') ? alias.slice(0, -1) : alias;
      out[source] = `/posts/${slug}/`;
    }
  }
  return out;
}

/** 别名页 HTML。dest 是站内绝对路径（带尾斜杠） */
export function aliasPageHtml(dest: string, siteUrl: string): string {
  const canonical = `${siteUrl}${dest}`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<link rel="canonical" href="${canonical}">
<meta http-equiv="refresh" content="0; url=${dest}">
<title>页面已移动</title>
<script>location.replace(${JSON.stringify(dest)});</script>
</head>
<body>
<p>页面已移动到 <a href="${dest}">${dest}</a>。</p>
</body>
</html>
`;
}

if (import.meta.main) {
  const base = process.cwd().endsWith('site') ? join(process.cwd(), '..') : process.cwd();
  const dir = join(base, 'content', 'posts');
  const map = await collectAliases(dir);

  let pages = 0;
  for (const [source, dest] of Object.entries(map)) {
    // 旧 slug 与新 slug（YYYY-MM-DD）按构造互不相同，不会覆盖真文章页；
    // 中文 slug 原样落盘（静态主机按解码后的 URI 找文件，与 Hugo 一致）
    const file = join(process.cwd(), 'public', source.slice(1), 'index.html');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, aliasPageHtml(dest, SITE.url), 'utf8');
    pages++;
  }

  console.log(`别名页：${pages} 个 → public/posts/`);
  if (!existsSync(join(process.cwd(), 'public', 'posts'))) process.exit(1);
}
