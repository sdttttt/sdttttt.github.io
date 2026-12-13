# 部署手册（Vercel）

站点 `site/` 由 Vercel 从 GitHub 构建部署，域名 <https://sdttttt.online/>。
GitHub Actions **不部署**，只跑检查（`preflight.yml` / `pr-check.yml` /
`check-dead-links.yml`）。

## Vercel 项目设置（新建项目时照抄）

| 设置                                               | 值                                     | 说明                                                                             |
| -------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------- |
| Root Directory                                     | `site`                                 | 站点有自己的 package.json + bun.lock                                             |
| Include source files outside of the Root Directory | **开启**                               | `site/` 构建期要读仓库根的 `content/` 与 `scripts/lib/`，关掉会报模块/文件找不到 |
| Framework Preset                                   | Next.js                                | 自动识别                                                                         |
| Build Command                                      | 默认（`site/package.json` 的 `build`） | 即 `bun tools/gen-alias-map.ts && next build`；**不要覆盖**，别名表靠它生成      |
| Install Command                                    | 默认                                   | Vercel 检测到 `site/bun.lock` 后走 Bun                                           |
| Node.js Version                                    | 22.x                                   | 项目 Settings → General                                                          |

## 发布流程

1. 推送到 `master`。
2. Vercel 自动构建部署（约 1-2 分钟，300+ 个静态页）。
3. `preflight.yml` 同时跑规范化检查，并把修复结果提交回仓库（`chore: auto-fix content`，这次提交不会再触发 workflow）。

构建产物不需要提交：CSS 由 `@unocss/postcss` 在构建时生成，浏览器逻辑
（`site/browser/`）打进 Next bundle；**图片是唯一的源码级产物**
（`site/public/bg`、`site/public/fonts` 由本地脚本生成并提交），Vercel
不会替你重建——改过源文件就要在本地跑对应命令并提交产物。

## 可选：纯静态导出（Hugo 式，不影响现有部署）

```bash
bun run site:build:static    # → site/out/（HTML + 资产 + 别名跳转页）
```

`SITE_EXPORT=1` 下 Next 走 `output: 'export'`，产出一个**可以扔给任何静态主机**
的目录（GitHub Pages / nginx / 对象存储都行）。与默认部署模式的差别只有一处：
旧文章链接从 proxy 的 308 变成 Hugo 式别名页（`meta refresh` + canonical +
noscript 链接，SEO 上 canonical 兜底）。`sitemap` / `robots` / `searchindex`
两个模式都是构建期静态产物。这是逃生通道性质的能力——想迁走时 `out/` 直接
上传即可，日常部署不需要它。

## 域名与规范地址

- 域名由 Vercel 托管：在项目 Settings → Domains 添加 `sdttttt.online`，DNS 按控制台
  给出的 A / CNAME 记录配置（注册商处操作）。
- **规范地址只有一个来源**：`site/lib/content.ts` 的 `SITE.url`（canonical / OG /
  sitemap / robots 全靠它）。域名再变只改这一处。
- `blog.sdttttt.online` 的 DNS 记录已是残留，可在注册商处删除。
- GitHub 仓库 Settings → Pages 可以保持关闭（已无流量；历史 tag `hugo-final`
  是旧 Hugo 站点的回滚点）。

## 回滚

- **首选**：Vercel 控制台 → Deployments → 找到上一个正常版本 → Promote to Production。
- 代码回滚：`git revert` 对应提交后重新推送即可（构建是无状态的）。
- 最后手段：恢复 GitHub Pages 并用 tag `hugo-final` 重推旧 Hugo 站点（需要重新
  启用 Pages；不建议，仅作历史保险）。

## 常见构建失败

| 现象                                                             | 原因                                                      | 处理                                                                                                       |
| ---------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `Cannot find module '../../scripts/lib/...'` 或读不到 `content/` | 没开 _Include source files outside of the Root Directory_ | 在项目设置里开启                                                                                           |
| 类型检查报 `Cannot find module 'vitest'`                         | Vercel 只装 `site/` 的依赖，没有根 vitest                 | 保持 `site/tsconfig.json` 的 `exclude` 里有 `__tests__`（测试走 `site/tsconfig.test.json` 在本地/CI 检查） |
| 旧文章链接 404                                                   | Build Command 被覆盖，`gen-alias-map` 没跑                | 恢复默认 build，确认 `site/lib/alias-map.json` 被重新生成                                                  |
| `bun: command not found`                                         | Bun 没被识别                                              | 确认 `site/bun.lock` 已提交，Install Command 用默认值                                                      |

## 本地预演

```bash
bun run build          # 别名表/别名页生成 + SSG 全量构建（部署模式）
bun run build:static   # 纯静态导出 → out/（可选）
bun run site:dev       # localhost:3000 开发服务器
./bin/preflight.sh     # 与 CI 相同的七道检查（在仓库根跑）
```
