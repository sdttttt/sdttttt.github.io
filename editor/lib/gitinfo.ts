/**
 * 编辑器的 git 状态：给文章列表提供"未提交"标记。
 *
 * 跑 `git status --porcelain` 过滤出 content/posts/ 与 static/images/ 下的
 * 条目（编辑器管辖范围），untracked 与改动同样算"脏"。git 不可用（非仓库）
 * 时返回空数组——标记只是提示，不参与任何逻辑。
 */

import { spawn } from 'node:child_process';

const WATCHED = ['content/posts/', 'static/images/'];

function isWatched(path: string): boolean {
  return WATCHED.some((prefix) => path.startsWith(prefix));
}

export async function dirtyEditorPaths(root = '.'): Promise<string[]> {
  const out = await new Promise<string>((resolve) => {
    const child = spawn('git', ['status', '--porcelain'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => (stdout += String(chunk)));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(stdout));
  });
  if (!out) return [];

  const paths = new Set<string>();
  for (const line of out.split('\n')) {
    if (line.length < 4) continue;
    const rest = line.slice(3);
    // rename 行形如 "R  content/posts/a.md -> content/posts/b.md"：两侧都算脏
    if (rest.includes(' -> ')) {
      for (const part of rest.split(' -> ')) {
        if (isWatched(part.trim())) paths.add(part.trim());
      }
      continue;
    }
    const path = rest.trim().replace(/^"|"$/g, '');
    if (isWatched(path)) paths.add(path);
  }
  return [...paths];
}
