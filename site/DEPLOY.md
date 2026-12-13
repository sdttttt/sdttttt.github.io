# Vercel 切换手册（Hugo → Next P3）

`site/` 已在本地完成全部验证（209 篇结构指纹与线上 Hugo 一致、别名 452 条
308 抽样全通）。切换分两步：**你做 ①②，我做 ③④**。

## ① Vercel 导入仓库

1. [vercel.com](https://vercel.com) → Add New → Project → 导入 `sdttttt/sdttttt.github.io`
2. **Root Directory 设为 `site`**（关键：站点在自己的子目录，有自己的 package.json + bun.lock）
3. Framework Preset 会自动识别为 Next.js；Build Command / Output 保持默认
4. Deploy（第一次构建约 1-2 分钟，305 个静态页）

## ② 域名（已上线：sdttttt.online，apex 直接由 Vercel 服务）

DNS：apex A 记录指向 Vercel（`216.198.79.x` / `64.29.17.x`，以控制台为准），
GitHub Pages 已不再接收本站流量。站点规范地址常量在 `site/lib/content.ts` 的
`SITE.url`——**域名再变时只改这一处**（canonical / OG / sitemap / robots 全靠它）。
`blog.sdttttt.online` 的 DNS 记录为残留，可在注册商处删除。

## ③（确认旧站不再需要后，告诉我执行）仓库清理

- 删 `themes/`、`hugo.toml`、`static/`、根 `404.html`（`assets/fonts.css` 已随
  build-fonts 迁到 `site/styles/fonts.css`；`scripts/` 与 `editor/` 的产物路径
  已改指 `site/public/`，2026-12-13 完成）
- `deploy.yml` 瘦身：删 Hugo build + Pages 上传步骤；Pages 在仓库 Settings 里关闭
- `bin/artifacts.sh` 去掉 themes 指纹段；`bin/build-css.sh` 删除
- preflight 的类型检查项目去掉 themes

## ④ 回滚保险

P3 之前打 tag `hugo-final`（指向当前 master），Vercel 若有问题：DNS 改回
GitHub Pages 即回滚，仓库 HEAD 恢复该 tag 重推即可。
