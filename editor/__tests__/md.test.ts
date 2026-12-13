/**
 * editor/client/src/md.ts 预览渲染器测试（纯函数，无 DOM）。
 * 口径：预览是近似，最终以 Hugo goldmark 为准；这里守的是「常用语法形状 +
 * 转义安全 + javascript: 链接降级」这三条底线。
 */

import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../client/src/md.ts';

describe('块级', () => {
  it('标题（含行内格式）', () => {
    expect(renderMarkdown('# 你好')).toContain('<h1>你好</h1>');
    expect(renderMarkdown('## **粗**标题')).toContain('<h2><strong>粗</strong>标题</h2>');
    expect(renderMarkdown('### 小标题 ###')).toContain('<h3>小标题</h3>');
  });

  it('段落与软换行（两行一个 p，转义 HTML）', () => {
    const html = renderMarkdown('第一行\n第二行');
    expect(html).toMatch(/^<p>第一行\n第二行<\/p>$/);
    expect(renderMarkdown('<script>alert(1)</script>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });

  it('围栏代码块：语言类名 + 内容转义', () => {
    const html = renderMarkdown('```ts\nconst a = "<b>";\n```');
    expect(html).toContain('<pre><code class="language-ts">');
    expect(html).toContain('const a = &quot;&lt;b&gt;&quot;;');
    expect(html).not.toContain('<b>');
  });

  it('无序 / 有序列表', () => {
    const ul = renderMarkdown('- 甲\n- 乙');
    expect(ul).toContain('<ul>');
    expect(ul).toContain('<li>甲</li>');
    const ol = renderMarkdown('1. 甲\n2. 乙');
    expect(ol).toContain('<ol>');
    expect(ol).toContain('<li>乙</li>');
  });

  it('两级嵌套列表', () => {
    const html = renderMarkdown('- 外层\n  - 内层\n- 外层2');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>内层</li>');
    expect(html).toContain('<li>外层</li>');
  });

  it('引用块（内部继续走块级 + 行内）', () => {
    const html = renderMarkdown('> 引用一句\n> **加粗**');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<strong>加粗</strong>');
  });

  it('管道表格与对齐', () => {
    const html = renderMarkdown('| 左 | 中 | 右 |\n|---|:-:|--:|\n| a | b | c |');
    expect(html).toContain('<table>');
    expect(html).toContain('<th>左</th>');
    expect(html).toContain('text-align:center');
    expect(html).toContain('text-align:right');
    expect(html).toContain('>c</td>');
  });

  it('分隔线', () => {
    expect(renderMarkdown('---')).toContain('<hr />');
  });
});

describe('行内', () => {
  it('粗体 / 斜体 / 删除线', () => {
    expect(renderMarkdown('**粗**')).toBe('<p><strong>粗</strong></p>');
    expect(renderMarkdown('*斜*')).toBe('<p><em>斜</em></p>');
    expect(renderMarkdown('~~删~~')).toBe('<p><del>删</del></p>');
  });

  it('行内代码保护内容不被二次加工', () => {
    const html = renderMarkdown('`**不是粗体**`');
    expect(html).toContain('<code>**不是粗体**</code>');
    expect(html).not.toContain('<strong>');
  });

  it('链接：站内不带 target，外链新窗口', () => {
    expect(renderMarkdown('[首页](/archives/)')).toContain('<a href="/archives/">首页</a>');
    expect(renderMarkdown('[外站](https://example.com/a)')).toContain('target="_blank" rel="noreferrer"');
  });

  it('javascript: 链接降级为纯文本', () => {
    const html = renderMarkdown('[点我](javascript:alert(1))');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('<script');
  });

  it('图片：lazy + async，与站点渲染钩子一致', () => {
    const html = renderMarkdown('![说明](/images/posts/x/a.png)');
    expect(html).toContain('<img src="/images/posts/x/a.png" alt="说明" loading="lazy" decoding="async" />');
  });

  it('裸 URL 自动成链（goldmark linkify）', () => {
    expect(renderMarkdown('见 https://example.com/x。')).toContain('<a href="https://example.com/x"');
    expect(renderMarkdown('见 https://example.com/x。')).toContain('。');
  });
});
