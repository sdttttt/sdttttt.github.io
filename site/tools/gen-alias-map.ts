/**
 * 生成 site/lib/alias-map.json：{ 旧路径(无尾斜杠): 新路径 }。
 *
 * next.config 的 redirects() 在 Next 16.5.1 本地 next start 实测不生效
 * （routes-manifest 里有条目但路由不应用），改由 proxy.ts 在请求期查这张
 * 表做 308 —— 语义与 Hugo 的别名页一致（任何宿主都成立）。构建前跑一次
 * （site 的 build script 已串），产物提交进仓库兜底。
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontMatter } from '../../scripts/lib/frontmatter.ts';

const base = process.cwd().endsWith('site') ? join(process.cwd(), '..') : process.cwd();
const dir = join(base, 'content', 'posts');
const out: Record<string, string> = {};

const files = await readdir(dir);
for (const file of files) {
  if (!file.endsWith('.md') || file === '_index.md') continue;
  const raw = await readFile(join(dir, file), 'utf8');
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

const target = join(process.cwd(), 'lib', 'alias-map.json');
await writeFile(target, `${JSON.stringify(out, null, 0)}\n`, 'utf8');
console.log(`alias-map.json：${Object.keys(out).length} 条`);
if (!existsSync(target)) process.exit(1);
