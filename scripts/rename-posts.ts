#!/usr/bin/env bun
/**
 * 将 content/posts/ 下的文章批量重命名为 YYYY-MM-DD.md
 *
 * - 日期取自 frontmatter `date` 字段（真实日历校验，与 validate-posts 共用判据）
 * - 文件名只有日期，**不含标题与 hash**：标题在 front matter 里，URL 里本来也不可见
 * - 同一天多篇时按（时刻 → title → 内容 hash）排序：首篇占 YYYY-MM-DD.md，
 *   其余依次 YYYY-MM-DD-2.md、-3…（最多一天 16 篇也够用）；排序键全部取自内容、
 *   与当前文件名无关，保证一次改名后规则稳定、不会互换名字
 * - 改名会把旧 URL 追加进该篇 front matter 的 `aliases`，由站点（`site/proxy.ts`
 *   查 alias-map）以 308 跳到新地址，保住旧链接（幂等，不会重复追加）
 *
 * 计划 / 执行逻辑在 `lib/rename-plan.ts`——editor 与单测直接依赖那份库，
 * 本文件只负责参数解析与报告输出。
 *
 * 用法：
 *   bun run rename-posts-dry                # 预览计划
 *   bun run rename-posts-check              # 只读门禁（有待改文件即退出 1）
 *   bun run rename-posts                    # 实际执行
 *
 * 注意：脚本会尝试使用 `git mv` 以保留 git 重命名历史，若不在 git 仓库则降级为 rename。
 */

import { basename } from 'node:path';
import { parseArgs, getBoolean } from './lib/args.ts';
import {
  buildReport,
  detectCollisions,
  executePlan,
  findBlockingCollisions,
  type RenamePlan,
} from './lib/rename-plan.ts';

const args = parseArgs(process.argv);
const dryRun =
  getBoolean(args, 'dry-run') || getBoolean(args, 'dryRun') || getBoolean(args, 'check');
// --check：只读门禁。不改一个文件（因此隐含 dry-run），但「有待改文件」本身就是失败
// （退出码 1），用来在 CI / pre-push 里断言「本地内容 == CI 会产出的内容」。
const check = getBoolean(args, 'check');
const verbose = getBoolean(args, 'verbose');

function printPlan(p: RenamePlan): void {
  console.log(`  ${basename(p.oldPath)}`);
  console.log(`    → ${basename(p.newPath)}`);
  if (verbose) {
    console.log(`    title: ${p.title}`);
    console.log(`    alias: ${p.oldUrl}`);
  }
}

async function main(): Promise<void> {
  const { plans, skipped, files } = await buildReport();

  if (skipped.length > 0) {
    // 明细只给 --verbose：正常情况（本地 / CI）里 225 篇「已是新格式」会把日志淹掉
    if (verbose) {
      console.log(`跳过 ${skipped.length} 篇：`);
      for (const s of skipped) {
        console.log(`  ${s.file}: ${s.reason}`);
      }
      console.log('');
    } else {
      console.log(`跳过 ${skipped.length} 篇（已是新格式 / 缺 date 等，加 --verbose 看明细）`);
    }
  }

  if (plans.length === 0) {
    console.log('✓ 0 篇文章需要重命名');
    return;
  }

  // 覆盖检查：目标名已被现存文件占用（执行顺序一旦不利就会静默覆盖那篇）
  const blocking = findBlockingCollisions(plans, files);
  if (blocking.size > 0) {
    console.error(`✗ 有 ${blocking.size} 个目标文件名已被现存文件占用，直接改会覆盖它们：`);
    for (const [name, olds] of blocking) {
      console.error(`  ${name}  ← ${olds.join(', ')}`);
    }
    console.error('请先手工处理这些文件（改名或删除）再重跑。');
    process.exit(1);
  }

  // 碰撞检测（plans 之间同名）
  const collisions = detectCollisions(plans);
  if (collisions.size > 0) {
    console.error(`✗ 检测到 ${collisions.size} 个目标名冲突，无法继续：`);
    for (const [name, list] of collisions) {
      console.error(`  ${name}:`);
      for (const p of list) {
        console.error(`    - ${basename(p.oldPath)} (date ${p.date})`);
      }
    }
    process.exit(1);
  }

  const tag = check ? '--check：需要' : dryRun ? '[dry-run] 计划' : '完成';
  console.log(`${tag}重命名 ${plans.length} 篇文章${dryRun ? '：' : ''}`);
  if (!dryRun) {
    for (const p of plans) {
      if (verbose) {
        console.log(`  ${basename(p.oldPath)} → ${basename(p.newPath)}`);
      }
      await executePlan(p);
    }
    console.log(`✓ 重命名 ${plans.length} 篇文章成功`);
    return;
  }

  for (const p of plans) {
    printPlan(p);
  }

  if (check) {
    console.error(`✗ --check：有 ${plans.length} 篇文章的文件名不符合规范（跑 bun run rename-posts 修复）`);
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
