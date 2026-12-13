/**
 * 编辑器开发模式编排：同时拉起 vite dev（HMR，:5173，/api 代理到后端）与
 * Bun.serve 后端（:7331）。浏览器打开 http://localhost:5173。
 * Ctrl+C 会把两个子进程一起带走（SIGINT 转发 + 兜底 kill）。
 */

import { spawn } from 'node:child_process';

const children: ReturnType<typeof spawn>[] = [];
let quitting = false;

function run(name: string, cmd: string, args: string[], color: string): void {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  const tag = (s: string) => `${color}[${name}]${s ? '' : '\x1b[0m'} ${s}`;
  child.stdout?.on('data', (c: Buffer) => process.stdout.write(tag(String(c).trimEnd()) + '\n'));
  child.stderr?.on('data', (c: Buffer) => process.stderr.write(tag(String(c).trimEnd()) + '\n'));
  child.on('exit', (code) => {
    if (!quitting) {
      console.error(`[${name}] 退出（code ${code ?? '?'}），终止开发环境`);
      shutdown();
    }
  });
}

function shutdown(): void {
  if (quitting) return;
  quitting = true;
  for (const c of children) c.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

run('server', process.execPath, ['editor/server/index.ts'], '\x1b[36m');
run('vite', process.execPath, ['node_modules/vite/bin/vite.js', 'editor/client'], '\x1b[33m');

console.log('编辑器开发环境：http://localhost:5173（HMR）·  API 在 http://127.0.0.1:7331');
