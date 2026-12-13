/**
 * 预览用 Markdown 渲染器（纯函数：markdown → HTML 字符串，零依赖零 DOM）。
 *
 * 预览是**近似**：最终渲染以站点管线（site/lib/markdown.ts）为准。这里按仓库文章实际用到的
 * 语法子集实现——标题 / 段落 / 粗斜删除线 / 行内代码 / 围栏代码块 / 有序无序
 * 列表（两级缩进嵌套）/ 引用 / 管道表格 / 分隔线 / 链接 / 图片。
 *
 * 安全：所有文本先做 HTML 转义；链接只放行 http(s) / mailto / 站内相对路径 /
 * 锚点（javascript: 之类直接降级为纯文本），img 加载策略对齐站点图片钩子
 * （site/lib/markdown.ts：loading=lazy + decoding=async）。
 */

/** HTML 转义（文本与属性值都用它；属性额外把双引号一起转掉） */
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeUrl(url: string): string | null {
  const u = url.trim();
  if (/^(https?:|mailto:)/i.test(u)) return u;
  if (/^[/#]/.test(u)) return u; // 站内绝对路径 / 相对路径 / 锚点
  return null;
}

interface InlineOptions {
  /** 表格单元格内不做换行合并等块级处理（这里只影响 img 的容器语义，占位） */
  inCell?: boolean;
}

/** 行内格式。code 占位符先行（避免代码内容被后续规则二次加工） */
function inline(src: string, opts: InlineOptions = {}): string {
  // 1. 先转义——之后所有 token 都在安全文本上工作
  let text = esc(src);
  const stash: string[] = [];

  // 2. 行内代码 → 占位符（内容不再参与任何替换）
  text = text.replace(/`([^`\n]+)`/g, (_, code: string) => {
    stash.push(`<code>${code}</code>`);
    return `\x00${stash.length - 1}\x00`;
  });

  // 3. 图片 ![alt](src)
  text = text.replace(/!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\)/g, (m, alt: string, url: string) => {
    const u = safeUrl(url);
    if (!u) return alt;
    return `<img src="${u}" alt="${alt}" loading="lazy" decoding="async" />`;
  });

  // 4. 链接 [text](url)（title 形式一并吃掉，预览不渲染 title 属性）
  text = text.replace(
    /\[([^\]\n]+)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\)/g,
    (m, label: string, url: string) => {
      const u = safeUrl(url);
      if (!u) return `${label}（${url}）`;
      const external = /^https?:/i.test(u);
      return `<a href="${u}"${external ? ' target="_blank" rel="noreferrer"' : ''}>${label}</a>`;
    },
  );

  // 5. 粗体 / 斜体 / 删除线（强 → 弱；[^*] 边界足够预览用）
  text = text.replace(/\*\*([^*\n](?:[^*\n]*[^*\n])?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_\n](?:[^_\n]*[^_\n])?)__/g, '<strong>$1</strong>');
  text = text.replace(/(?<![*\w])\*([^*\n]+)\*(?![*\w])/g, '<em>$1</em>');
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  // 6. 还原代码占位符
  text = text.replace(/\x00(\d+)\x00/g, (_, i: string) => stash[Number(i)] ?? '');
  return text;
}

/** 自动链接裸 URL（goldmark 的 linkify；在 esc 之后、其他规则之前跑）。
 * 尾部标点不进 URL：ASCII 集合之外再补中文标点（中文句读紧贴 URL 是常态） */
function linkify(src: string): string {
  return src.replace(
    /(^|[\s(])((?:https?:\/\/)[^\s<>()]+[^\s<>().,;:!?。、，！？；：（）""''「」]+)/g,
    (m, pre: string, url: string) => {
      return `${pre}<a href="${url}" target="_blank" rel="noreferrer">${url}</a>`;
    },
  );
}

const HR_RE = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const HEAD_RE = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const UL_RE = /^(\s*)[-*+]\s+(.*)$/;
const OL_RE = /^(\s*)\d{1,9}[.)]\s+(.*)$/;
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/;

interface Line {
  text: string;
  indent: number;
}

function indentOf(s: string): number {
  const m = s.match(/^ */);
  return m ? m[0]!.length : 0;
}

/** 列表（含两级缩进嵌套）：调用方已确认这段行属于列表 */
function renderList(lines: Line[], start: number, ordered: boolean): { html: string; next: number } {
  const tag = ordered ? 'ol' : 'ul';
  const items: string[] = [];
  let i = start;
  const baseIndent = lines[start]!.indent;
  while (i < lines.length) {
    const line = lines[i]!;
    const listRe = ordered ? OL_RE : UL_RE;
    const otherRe = ordered ? UL_RE : OL_RE;
    if (line.indent < baseIndent) break;
    if (line.indent === baseIndent && !listRe.test(line.text)) {
      if (otherRe.test(line.text) || HR_RE.test(line.text) || HEAD_RE.test(line.text)) break;
      // 松散续行（列表项的.lazy continuation）→ 追加到上一个 item
      if (items.length > 0 && line.text.trim() !== '') {
        items[items.length - 1] += ` ${inline(line.text.trim())}`;
        i++;
        continue;
      }
      break;
    }
    if (line.indent > baseIndent) {
      // 嵌套列表：收集到缩进回到 <= baseIndent 为止
      const sub: Line[] = [];
      while (i < lines.length && lines[i]!.indent > baseIndent) {
        sub.push({ text: lines[i]!.text.slice(2), indent: lines[i]!.indent - baseIndent - 2 });
        i++;
      }
      const first = sub[0];
      if (first && OL_RE.test(first.text)) {
        items.push(`<li>${renderList(sub, 0, true).html}</li>`);
      } else if (first) {
        items.push(`<li>${renderList(sub, 0, false).html}</li>`);
      }
      continue;
    }
    const m = listRe.exec(line.text);
    items.push(`<li>${m ? inline(m[2]!.trim()) : ''}</li>`);
    i++;
  }
  return { html: `<${tag}>\n${items.map((s) => `  ${s}`).join('\n')}\n</${tag}>`, next: i };
}

/** 块级解析主循环 */
function blocks(src: string): string {
  const rawLines = src.split('\n');
  const lines = rawLines.map((text) => ({ text, indent: indentOf(text) }));
  const out: string[] = [];
  let i = 0;
  let para: string[] = [];

  const flushPara = () => {
    if (para.length > 0) {
      // goldmark：软换行渲染为一个换行（浏览器里显示为空格）
      out.push(`<p>${linkify(inline(para.join('\n')))}</p>`);
      para = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const text = line.text;

    // 围栏代码块
    const fence = text.match(/^ {0,3}(```+|~~~+)\s*(\S*)\s*$/);
    if (fence) {
      flushPara();
      const marker = fence[1]![0]!;
      const lang = fence[2]!;
      const body: string[] = [];
      i++;
      while (i < lines.length && !(new RegExp(`^ {0,3}\\${marker === '`' ? '`' : '~'}{3,}\\s*$`)).test(lines[i]!.text)) {
        body.push(lines[i]!.text);
        i++;
      }
      i++; // 跳过结束围栏（没有结束围栏就吃到末尾）
      const cls = lang ? ` class="language-${esc(lang)}"` : '';
      out.push(`<pre><code${cls}>${esc(body.join('\n'))}\n</code></pre>`);
      continue;
    }

    if (HR_RE.test(text)) {
      flushPara();
      out.push('<hr />');
      i++;
      continue;
    }

    const head = HEAD_RE.exec(text);
    if (head) {
      flushPara();
      const level = head[1]!.length;
      out.push(`<h${level}>${inline(head[2]!)}</h${level}>`);
      i++;
      continue;
    }

    if (BLOCKQUOTE_RE.test(text)) {
      flushPara();
      const body: string[] = [BLOCKQUOTE_RE.exec(text)![1]!];
      i++;
      while (i < lines.length && BLOCKQUOTE_RE.test(lines[i]!.text)) {
        body.push(BLOCKQUOTE_RE.exec(lines[i]!.text)![1]!);
        i++;
      }
      out.push(`<blockquote>\n${blocks(body.join('\n'))}\n</blockquote>`);
      continue;
    }

    if (UL_RE.test(text)) {
      flushPara();
      const r = renderList(lines, i, false);
      out.push(r.html);
      i = r.next;
      continue;
    }
    if (OL_RE.test(text)) {
      flushPara();
      const r = renderList(lines, i, true);
      out.push(r.html);
      i = r.next;
      continue;
    }

    // 管道表格：当前行含 | 且下一行是分隔行
    if (text.includes('|') && i + 1 < lines.length) {
      const sep = lines[i + 1]!.text.trim();
      if (/^\|?\s*:?-{3,}[-:| ]*\|/.test(sep) || /^\|?( ?:-{3,} ?\|)+/.test(sep)) {
        flushPara();
        const cells = (row: string) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => c.trim());
        const aligns = cells(sep).map((c) =>
          c.startsWith(':') && c.endsWith(':') ? ' style="text-align:center"' :
          c.endsWith(':') ? ' style="text-align:right"' :
          c.startsWith(':') ? ' style="text-align:left"' : '',
        );
        const headCells = cells(text);
        const thead = `<tr>${headCells.map((c, j) => `<th${aligns[j] ?? ''}>${inline(c, { inCell: true })}</th>`).join('')}</tr>`;
        i += 2;
        const rows: string[] = [];
        while (i < lines.length && lines[i]!.text.includes('|') && lines[i]!.text.trim() !== '') {
          const rowCells = cells(lines[i]!.text);
          rows.push(
            `<tr>${rowCells.map((c, j) => `<td${aligns[j] ?? ''}>${inline(c, { inCell: true })}</td>`).join('')}</tr>`,
          );
          i++;
        }
        out.push(`<table>\n<thead>\n${thead}\n</thead>\n<tbody>\n${rows.join('\n')}\n</tbody>\n</table>`);
        continue;
      }
    }

    if (text.trim() === '') {
      flushPara();
      i++;
      continue;
    }

    para.push(text.trim());
    i++;
  }
  flushPara();
  return out.join('\n');
}

export function renderMarkdown(src: string): string {
  return blocks(src);
}
