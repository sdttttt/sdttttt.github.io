/**
 * 生成 site/lib/alias-map.json：{ 旧路径(无尾斜杠): 新路径 }。
 *
 * 部署模式（默认）的旧链接方案：proxy.ts 在请求期查这张表做 308 —— 语义
 * 优于静态别名页。构建前跑一次（site 的 build/dev script 已串），产物提交
 * 进仓库兜底。收集逻辑与 gen-alias-pages.ts 共用一份（collectAliases）。
 *
 * 历史：next.config 的 redirects() 在 Next 16.5.1 本地实测不生效
 * （routes-manifest 里有条目但路由不应用），才有这张表 + proxy 的组合。
 */

import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { collectAliases } from './gen-alias-pages.ts';

if (import.meta.main) {
  const base = process.cwd().endsWith('site') ? join(process.cwd(), '..') : process.cwd();
  const map = await collectAliases(join(base, 'content', 'posts'));

  const target = join(process.cwd(), 'lib', 'alias-map.json');
  await writeFile(target, `${JSON.stringify(map, null, 0)}\n`, 'utf8');
  console.log(`alias-map.json：${Object.keys(map).length} 条`);
  if (!existsSync(target)) process.exit(1);
}
