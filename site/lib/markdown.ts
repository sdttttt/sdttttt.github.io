/**
 * Markdown 渲染管线（unified 生态）—— 对齐 Hugo goldmark 配置的可见行为：
 *   - GFM（表格 / 删除线 / 任务列表 / 自动链接 / 脚注，remark-gfm）
 *   - raw HTML 放行（hugo.toml [markup.goldmark.renderer] unsafe = true → rehype-raw）
 *   - :emoji: 短代码（enableEmoji → remark-emoji，不含 ASCII emoticon，与 goldmark 一致）
 *   - 代码高亮：dracula + 行号（[markup.highlight] style=dracula / lineNos=true /
 *     noClasses → highlight.js 主题类 + 行计数器 CSS）
 *   - markdown 图片钩子（render-image.html）：lazy/async、image-lost 占位图 + title 小字
 *
 * 预览是次要的：这里是站点的正式渲染器。
 */

import { basename } from 'node:path';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import rehypeStringify from 'rehype-stringify';
import remarkEmoji from 'remark-emoji';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';

/** render-image.html：lazy/async + image-lost 占位图包一层 + title 渲染成图下小字 */
function rehypeImageHook() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName !== 'img' || index === undefined || parent === undefined || parent.type !== 'element') return;
      const src = String(node.properties?.['src'] ?? '');
      const title = node.properties?.['title'];
      node.properties!['loading'] = 'lazy';
      node.properties!['decoding'] = 'async';
      if (basename(src) !== 'image-lost.svg') return;

      // <span class="img-lost"><img …><span class="img-lost__note">title</span></span>
      const wrapped: Element = {
        type: 'element',
        tagName: 'span',
        properties: { className: ['img-lost'] },
        children: [node],
      };
      if (typeof title === 'string' && title.length > 0) {
        wrapped.children.push({
          type: 'element',
          tagName: 'span',
          properties: { className: ['img-lost__note'] },
          children: [{ type: 'text', value: title }],
        });
      }
      parent.children[index] = wrapped;
    });
  };
}

/** [markup.highlight] lineNos = true：把 hljs 输出的顶层面文本按行拆开供计数器标行 */
function rehypeLineNumbers() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element, _index, parent) => {
      // 只处理 <pre><code>，行内 code 不动
      if (
        node.tagName !== 'code' ||
        parent === undefined ||
        parent.type !== 'element' ||
        parent.tagName !== 'pre'
      ) {
        return;
      }
      const lines: Element[] = [];
      let current: Element = {
        type: 'element',
        tagName: 'span',
        properties: { className: ['line'] },
        children: [],
      };
      const pushLine = () => {
        lines.push(current);
        current = {
          type: 'element',
          tagName: 'span',
          properties: { className: ['line'] },
          children: [],
        };
      };
      const walk = (nodes: (Element | { type: 'text'; value: string })[]) => {
        for (const child of nodes) {
          if (child.type === 'text') {
            const parts = child.value.split('\n');
            parts.forEach((part, i) => {
              if (i > 0) pushLine();
              if (part.length > 0) current.children.push({ type: 'text', value: part });
            });
          } else if (child.type === 'element') {
            // 行内不跨行是 hljs 的常态；嵌套元素整段下放
            current.children.push(child);
          }
        }
      };
      walk(node.children as (Element | { type: 'text'; value: string })[]);
      pushLine();
      // 源码以换行结尾时最后一行是空占位，去掉
      while (lines.length > 1 && lines[lines.length - 1]!.children.length === 0) {
        lines.pop();
      }
      node.children = lines;
    });
  };
}

const processor = unified()
  .use(remarkParse)
  .use(remarkEmoji, { emoticon: false })
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeImageHook)
  .use(rehypeHighlight, { detect: true, ignoreMissing: true })
  .use(rehypeLineNumbers)
  .use(rehypeStringify);

/**
 * goldmark 对管道表格是宽容的：表头 / 分隔行 / 数据行列数不一致时按最多列数
 * 补空格；GFM 规范（remark-gfm 遵循）要求表头与分隔行列数一致，否则整张表
 * 退化为段落。旧文章里存在列数不齐的表格（实测 2020-03-30-2 等），这里在
 * 解析前把每个表格块的行补齐到同一列数。围栏内的 | 不算表格。
 */
export function normalizeTables(src: string): string {
  const lines = src.split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  const isRow = (line: string): boolean => (line.match(/\|/g)?.length ?? 0) >= 2;
  const cells = (line: string): number => {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split(/(?<!\\)\|/).length;
  };
  const isDelimiter = (line: string): boolean => {
    const parts = line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/);
    return parts.length > 0 && parts.every((c) => /^\s*:?-{3,}:?\s*$/.test(c));
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence && fenceMatch) {
      fence = null; // 同类围栏闭合
      out.push(line);
      i++;
      continue;
    }
    if (!fence && fenceMatch) {
      fence = fenceMatch[1]![0]!;
      out.push(line);
      i++;
      continue;
    }
    if (!fence && isRow(line)) {
      const block: string[] = [];
      while (i < lines.length && isRow(lines[i]!)) {
        block.push(lines[i]!);
        i++;
      }
      const counts = block.map(cells);
      const max = Math.max(...counts);
      if (new Set(counts).size > 1) {
        block.forEach((row) => {
          const n = cells(row);
          if (n >= max) {
            out.push(row);
            return;
          }
          const delim = isDelimiter(row);
          const body = row.trim().replace(/\|$/, '').trimEnd();
          const pad = Array.from({ length: max - n }, () => (delim ? ' --- ' : '   ')).join('|');
          out.push(`${body} |${pad}|`);
        });
      } else {
        out.push(...block);
      }
      continue;
    }
    out.push(line);
    i++;
  }
  return out.join('\n');
}

/** markdown → HTML（对齐 goldmark 可见行为） */
export async function renderMarkdown(src: string): Promise<string> {
  return String(await processor.process(normalizeTables(src)));
}

/** HTML → 纯文本（搜索索引的 plainify + htmlUnescape 等价物） */
export function markdownToPlainText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
