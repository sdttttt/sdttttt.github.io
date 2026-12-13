# 海边

我的个人博客。站点是 Next.js 静态生成（`site/`），内容为 `content/` 下的 Markdown，部署在 Vercel。正文默认简体中文。

线上：<https://sdttttt.online/>

## 本地开发

需要 Bun 1.4+（<https://bun.sh>），先 `bun install` 一次。

```bash
bun run site:dev                 # 站点开发服务器（localhost:3000）
bun run editor                   # 本地文章编辑器（localhost:7331）
```

## 写文章

在 `content/posts/` 新建 `YYYY-MM-DD.md`（`title` / `date` / `description` 必填），推送 `master` 即自动校验并部署。文件名只由日期决定（同一天多篇加 `-2`、`-3` 后缀）；改过日期后跑 `bun run rename-posts` 就地改名并保活旧链接。可选 front matter：`typing: true` 开启整篇正文打字机效果。

## 常用检查

```bash
./bin/preflight.sh               # 只读：跑一遍 CI 会做的全部检查（推荐 push 前）
./bin/install-hooks.sh           # 装 pre-commit / pre-push hook（提交时自动规范化）
```

架构、部署与工具链细节见 [`AGENTS.md`](AGENTS.md)。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
