# Vercel 切换手册（Hugo → Next P3）

`site/` 已在本地完成全部验证（209 篇结构指纹与线上 Hugo 一致、别名 452 条
308 抽样全通）。切换分两步：**你做 ①②，我做 ③④**。

## ① Vercel 导入仓库

1. [vercel.com](https://vercel.com) → Add New → Project → 导入 `sdttttt/sdttttt.github.io`
2. **Root Directory 设为 `site`**（关键：站点在自己的子目录，有自己的 package.json + bun.lock）
3. Framework Preset 会自动识别为 Next.js；Build Command / Output 保持默认
4. Deploy（第一次构建约 1-2 分钟，305 个静态页）

## ② 域名切换

1. Vercel 项目 → Settings → Domains → Add `sdttttt.online`（及 `www.sdttttt.online` 如在用）
2. 到域名注册商把 DNS 记录改为：
   - `A` 记录 `sdttttt.online` → `76.76.21.21`
   - `CNAME` `www` → `cname.vercel-dns.com`
     （以 Vercel 控制台给出的值为准）
3. DNS 生效前 Vercel 会给出临时域名（`*.vercel.app`），可先用来目验

## ③（你确认 Vercel 服务正常后，告诉我执行）仓库清理

- 删 `themes/`、`hugo.toml`、`static/`、`assets/fonts.css`、`404.html`
- `deploy.yml` 瘦身：删 Hugo build + Pages 上传 + publish-autofix 之外的步骤；
  Pages 在仓库 Settings 里关闭
- `scripts/build-fonts.ts` 输出路径改指 `site/styles/fonts.css`
- 编辑器图片目录 `editor/lib/images.ts` 改指 `site/public/images/posts/`（当前写 `static/images/`）
- preflight/artifacts 里 Hugo 相关指纹段删除

## ④ 回滚保险

P3 之前打 tag `hugo-final`（指向当前 master），Vercel 若有问题：DNS 改回
GitHub Pages 即回滚，仓库 HEAD 恢复该 tag 重推即可。
