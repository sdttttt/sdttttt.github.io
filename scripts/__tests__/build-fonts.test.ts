import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { FONTS_CSS, rewriteFontCss, run, SRC_FONT } from '../build-fonts.ts';

describe('rewriteFontCss', () => {
  it('把相对 url 改写成站点根相对路径', () => {
    const css =
      '@font-face{font-family:"F";src:local("F"),url("./abc.woff2")format("woff2");unicode-range:U+41;}';
    expect(rewriteFontCss(css)).toBe(
      '@font-face{font-family:"F";src:local("F"),url("/fonts/fusion-pixel/abc.woff2")format("woff2");unicode-range:U+41;}',
    );
  });

  it('改写全部分包,不动其他内容', () => {
    const css = 'url("./a.woff2")url("./b.woff2")font-display:swap;';
    const out = rewriteFontCss(css);
    expect(out).toContain('url("/fonts/fusion-pixel/a.woff2")');
    expect(out).toContain('url("/fonts/fusion-pixel/b.woff2")');
    expect(out).toContain('font-display:swap;');
  });

  it('没有可改写的 url 时原样返回', () => {
    expect(rewriteFontCss('body{color:red}')).toBe('body{color:red}');
  });
});

describe('run (dry-run)', () => {
  afterAll(() => {
    process.exitCode = undefined;
  });

  it('dry-run 不写盘、正常退出', async () => {
    // 前置:字体源已提交进仓库,dry-run 依赖它存在
    expect(existsSync(SRC_FONT)).toBe(true);
    // fonts.css 可能因上次真实分包而存在 —— dry-run 的契约是「运行前后
    // 文件状态不变」,而不是「文件不存在」
    const before = existsSync(FONTS_CSS) ? statSync(FONTS_CSS).mtimeMs : null;
    await run({ dryRun: true });
    expect(process.exitCode).toBeUndefined();
    const after = existsSync(FONTS_CSS) ? statSync(FONTS_CSS).mtimeMs : null;
    expect(after).toBe(before);
  });
});
