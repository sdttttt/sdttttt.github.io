/**
 * 轻量级 front matter 解析
 *
 * 仅支持仓库文章实际用到的 YAML 子集（Hugo 时代沿用下来的格式）：
 * - 标量字符串、数字、布尔、null
 * - 数组：inline（`tags: [a, b]`）、块式（`aliases:` + `  - /a/`）与 Prettier
 *   折行的 inline 数组（`aliases:` + `[` 与 `]` 各占一行）
 * - 一级嵌套对象（如 { image: ..., alt: ... }）
 */

interface FrontMatter {
  [key: string]: unknown;
}

/** front matter 块的整体匹配（`---` 开头、`---` 结尾，不含尾部换行） */
const FRONT_MATTER_REGEX = /^---\n([\s\S]*?)\n---/;

function parseScalar(s: string): unknown {
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitArrayItems(inner)
      .map((x) => unquote(x))
      // Prettier 折行的数组末项带尾逗号（`"b",`），展开后会多出一个空串
      .filter((x) => x.length > 0);
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return unquote(s);
}

/**
 * 引号感知的 inline 数组项切分：`"a, b", "c"` 不能按裸逗号切（项内逗号会被
 * 切碎——编辑器往返测试实测踩过），要跳过引号里的逗号。
 */
function splitArrayItems(s: string): string[] {
  const items: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quote !== null) {
      if (ch === '\\' && quote === '"') {
        // 双引号串里的 \" 转义：连反斜杠一起收进项里，交给 unquote 还原
        current += ch + (s[i + 1] ?? '');
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ',') {
      items.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  items.push(current.trim());
  return items.filter((x) => x.length > 0);
}

function unquote(s: string): string {
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    // YAML 双引号串的转义还原（\" 与 \\；编辑器序列化用 JSON.stringify，正好同款）
    return s.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

export function parseFrontMatter(raw: string): FrontMatter {
  const m = raw.match(FRONT_MATTER_REGEX);
  if (!m) return {};
  const out: FrontMatter = {};
  const lines = m[1]!.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim() || line.trim().startsWith('#')) {
      i++;
      continue;
    }
    const kv = line.match(/^(\w[\w.-]*):\s*(.*)$/);
    if (!kv) {
      i++;
      continue;
    }
    const key = kv[1]!;
    const rawVal = kv[2]!.trim();
    if (rawVal === '') {
      i++;
      // 缩进行可能是嵌套对象（`  image: x`）或块式数组（`  - /a/`）——两者不会混用
      const nested: Record<string, unknown> = {};
      const list: unknown[] = [];
      while (i < lines.length) {
        const nl = lines[i]!;
        if (!nl.startsWith('  ') && !nl.startsWith('\t')) break;
        const trimmed = nl.trim();
        // Prettier 折行的 inline 数组：`aliases:` + `[` 起头的一行，收集到含 `]` 的行为止
        if (trimmed.startsWith('[')) {
          const flow: string[] = [];
          while (i < lines.length) {
            const fl = lines[i]!;
            if (!fl.startsWith('  ') && !fl.startsWith('\t')) break;
            const piece = fl.trim();
            flow.push(piece);
            i++;
            if (piece.includes(']')) break;
          }
          const parsed = parseScalar(flow.join(' '));
          if (Array.isArray(parsed)) list.push(...parsed);
          continue;
        }
        const nkv = trimmed.match(/^(\w[\w.-]*):\s*(.*)$/);
        if (nkv) {
          nested[nkv[1]!] = parseScalar(nkv[2]!.trim());
        } else {
          const item = trimmed.match(/^-\s*(.*)$/);
          if (item) list.push(parseScalar(item[1]!.trim()));
        }
        i++;
      }
      // 注意：空值 + 空缩进块仍然给 {}（历史行为，测试依赖它）
      out[key] = list.length > 0 ? list : nested;
      continue;
    }
    out[key] = parseScalar(rawVal);
    i++;
  }
  return out;
}

/** 从文件内容中提取 front matter 文本块 */
export function extractFrontMatterBlock(raw: string): string | null {
  const m = raw.match(FRONT_MATTER_REGEX);
  return m ? m[0]! : null;
}

/**
 * 把 front matter 的 `date` 值归一成 `YYYYMMDD`；不是合法日期则返回 null。
 *
 * 只接受以 `YYYY-MM-DD` 开头的值（`2025-05-04`、`"2022-11-08"`、
 * `2020-05-09T13:00:00Z`），月日做**真实日历校验**，所以 `2026-02-31` 也会被拒。
 *
 * 与 checkTitleAndDate 一起被 validate-posts / rename-posts 共用 —— 曾经用
 * `Date.parse`，它既接受 `2026/01/01` / `Jan 1 2026`（于是校验通过），也接受
 * `2026-02-31`（JS 会滚到 3/3），出现过「校验说合法、rename-posts 静默跳过」。
 */
export function toYyyymmdd(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  const sameDay = date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d;
  if (!sameDay) return null;
  return `${m[1]}${String(mo).padStart(2, '0')}${String(d).padStart(2, '0')}`;
}

/**
 * 同 toYyyymmdd，但产出带连字符的 `YYYY-MM-DD`（文件名用，与 changelog 同款）。
 * 校验逻辑共用同一份（不接受 toYyyymmdd 之外的新格式）。
 */
export function toYyyyMmDd(value: unknown): string | null {
  const yyyymmdd = toYyyymmdd(value);
  return yyyymmdd ? `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}` : null;
}

/**
 * date 字段里「当天时刻」的原始字符串（`T13:00:00Z` 部分；纯日期返回 ''）。
 *
 * rename-posts 用它给同一天的多篇文章排序定名（YYYY-MM-DD-2、-3…）；
 * 直接比较原始字符串即可（ISO 时刻字典序 = 时间序）。
 */
export function timePart(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.length > 10 && value[10] === 'T' ? value.slice(11) : '';
}

/**
 * title / date 的问题清单（空数组 = 没问题）。
 *
 * validate-posts 与 rename-posts 共用同一份判据 **与同一套措辞**：两边各写一份时
 * 「date 是否合法」的定义漂移过（一边 `Date.parse`、一边正则），报错文案也不一致。
 */
export function checkTitleAndDate(meta: FrontMatter): string[] {
  const issues: string[] = [];

  if (typeof meta.title !== 'string' || meta.title.trim() === '') {
    issues.push('缺少 title 或 title 为空');
  }

  if (meta.date === undefined) {
    issues.push('缺少 date 字段');
  } else if (!toYyyymmdd(meta.date)) {
    issues.push(`date 格式无效: ${String(meta.date)}`);
  }

  return issues;
}
