#!/usr/bin/env bun
/**
 * 把 assets/src/fonts/ 下的像素字体源切成 site/public/fonts/ 下的按需分包 woff2。
 *
 * 用法：
 *   bun run build-fonts-dry    # 预览（检查源文件、打印计划，不写盘）
 *   bun run build-fonts        # 分包 + 更新 assets/fonts.css
 *
 * 依赖 cn-font-split（与 sharp 同款约定：只在真正分包时才需要，刻意不在
 * package.json 里，CI 不装）。重新分包前先：
 *   bun add -D cn-font-split@8.0.0
 * 跑完可以 `bun remove cn-font-split` 还原 —— 这两处改动都别提交。
 *
 * 为什么源文件进仓库（assets/src/fonts/）：与 bg 原图同理 —— CI 不装字体
 * 工具链，产物完全靠手动同步，`artifacts.sh check` 的主题指纹也会盯住
 * 「改了主题目录却没重 stamp」这一类遗漏。
 *
 * 产物（全部提交进仓库）：
 *   site/public/fonts/fusion-pixel/*.woff2  分包（每个 ~10-60KB，浏览器按
 *                                      unicode-range 只拉页面用到的包）
 *   site/styles/fonts.css              @font-face 表；url 被重写成
 *                                      "fonts/fusion-pixel/…"（相对路径，
 *                                      fonts.css 会被 head.html concat 进
 *                                      站点根的 main.css，相对基准即根）
 *
 * 字体：Fusion Pixel 12px proportional zh_hans（TakWolf 的 fusion-pixel-font，
 * OFL-1.1；缝合方舟像素 / 霞鹜文楷 / Galmuri / Cubic 11）。新版本换源：
 *   https://github.com/TakWolf/fusion-pixel-font/releases
 *   fusion-pixel-font-12px-proportional-ttf.woff2-v<版本>.zip
 * 解压后的 zh_hans 包与 OFL.txt 分别替换 assets/src/fonts/ 下的同名文件。
 *
 * @font-face 里带 local(...)：本机装了该字体的访客零请求。
 */

import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getBoolean, parseArgs } from './lib/args.ts';

export const SRC_FONT = 'assets/src/fonts/fusion-pixel-12px-proportional-zh_hans.ttf.woff2';
export const FONT_OUT_DIR = 'site/public/fonts/fusion-pixel';
export const FONTS_CSS = 'site/styles/fonts.css';

/**
 * 动态 import cn-font-split:dry-run 不需要它,也就不会触发安装。
 *
 * 用变量而不是字面量说明符,是为了不被 Bun/tsc 的静态解析拉进依赖 ——
 * cn-font-split 刻意不写进 package.json(CI 不装;真正要分包时先
 * `bun add -D cn-font-split@8.0.0`,用完 `bun remove cn-font-split`)。
 */
const FONT_SPLIT_SPECIFIER = 'cn-font-split';

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * 把 cn-font-split 的 result.css 改写成「站点根绝对」的 @font-face 表:
 * url("./xxx.woff2") → url("/fonts/fusion-pixel/xxx.woff2")。
 * fonts.css 由 site/app/layout.tsx 全局引入,而 Next 的全局 CSS 从
 * /_next/static/ 加载,相对路径会解析错,必须根绝对。
 */
export function rewriteFontCss(css: string): string {
  return css.replaceAll('url("./', 'url("/fonts/fusion-pixel/');
}

export async function run(options: { dryRun: boolean }): Promise<void> {
  const source = await stat(SRC_FONT).catch(() => null);
  if (!source) {
    console.error(`✗ 缺少字体源：${SRC_FONT}`);
    console.error('  按文件头注释里的 release 地址下载后放进来。');
    process.exitCode = 1;
    return;
  }

  console.log(`源字体：${SRC_FONT}（${kb(source.size)}）`);
  if (options.dryRun) {
    console.log(`计划：分包 → ${FONT_OUT_DIR}/*.woff2（清空重写）`);
    console.log(`计划：@font-face 表 → ${FONTS_CSS}（url 前缀重写为 /fonts/fusion-pixel/）`);
    console.log('dry-run 结束，未写盘。');
    return;
  }

  // 动态 import：与 sharp 同款 —— 只有真正分包才需要这个依赖
  const { fontSplit } = await import(FONT_SPLIT_SPECIFIER).catch(() => {
    throw new Error(
      '缺少 cn-font-split：先运行 `bun add -D cn-font-split@8.0.0`（装完记得 `bun remove cn-font-split`，别把这项依赖提交进去）',
    );
  });

  await rm(FONT_OUT_DIR, { recursive: true, force: true });
  await mkdir(FONT_OUT_DIR, { recursive: true });
  await fontSplit({ input: SRC_FONT, outDir: FONT_OUT_DIR, silent: true });

  // 产物里只保留 woff2 分包：result.css 的内容搬进 assets/fonts.css
  //（url 前缀重写），index.html / index.proto / reporter.bin 是预览与
  // 报告文件，站点用不到，删掉。
  let css = '';
  let bytes = 0;
  let packs = 0;
  for (const name of await readdir(FONT_OUT_DIR)) {
    const path = join(FONT_OUT_DIR, name);
    if (name.endsWith('.woff2')) {
      bytes += (await stat(path)).size;
      packs++;
      continue;
    }
    if (name === 'result.css') css = await readFile(path, 'utf8');
    await rm(path);
  }
  if (!css) {
    console.error('✗ cn-font-split 没有输出 result.css，产物结构可能变了，人工检查一下。');
    process.exitCode = 1;
    return;
  }
  await writeFile(FONTS_CSS, rewriteFontCss(css));

  console.log(`ok 分包 ${packs} 个，共 ${kb(bytes)} → ${FONT_OUT_DIR}/`);
  console.log(`ok @font-face 表 → ${FONTS_CSS}（记得随主题指纹一起提交）`);
}

if (import.meta.main) {
  const args = parseArgs(process.argv);
  await run({ dryRun: getBoolean(args, 'dry-run') });
}
