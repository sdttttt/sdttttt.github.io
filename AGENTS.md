# 仓库贡献指南（Repository Guidelines）

个人博客仓库（`sdttttt/sdttttt.github.io`）。**2026-12-13 完成 Hugo → Next.js 迁移**：站点由 `site/` 的 Next.js 16 应用静态生成，部署在 **Vercel**（Root Directory = `site`），域名 <https://sdttttt.online/>。内容仍是仓库根的 `content/`（Markdown + front matter），内容格式与 Hugo 时代完全兼容。默认正文语言为简体中文。脚本与测试运行在 **Bun 1.4** 上（`scripts/*.ts` 靠 Bun 原生跑 TypeScript，不经编译；包管理用 **Bun**，单测用 **vitest**）。

## 项目结构

- `content/posts/` — 博客文章（Markdown + front matter）。
- `content/changelog/` — Agent 维护日志（每天一个 `YYYY-MM-DD.md`）。
- `site/` — **博客站点（Next.js 16，双构建模式）**：`bun run site:dev`（localhost:3000）/ `site:build`（部署模式，Vercel 就是跑它）/ `site:build:static`（**静态导出**：`SITE_EXPORT=1` 下 `output: 'export'`，产出 `site/out/` 纯静态目录——HTML + 资产 + 别名页，可托管到任意静态主机，Vercel/GitHub Pages/nginx 都行）。内容**零迁移**：构建期直接读仓库根 `content/`（`lib/content.ts`，复用 `scripts/lib` 的 front matter 解析器），URL 口径与 Hugo 时代一致——slug = 文件名、`trailingSlash: true`、分页 10 篇/页（`/page/N/`、`/posts/page/N/`）、draft 与私密（`build: list: never`）不进任何输出。关键事实：
  - **渲染管线**（`lib/markdown.ts`）：remark-parse + GFM + remark-emoji（不含 ASCII emoticon）+ rehype-raw（兼容原 Hugo 配置 `unsafe = true` 的原始 HTML）+ rehype-highlight（dracula + CSS 计数器行号）+ 自实现图片钩子（lazy/async、image-lost 占位 + title 小字）；`normalizeTables()` 在解析前补齐列数不齐的管道表格（goldmark 宽容、GFM 严格——2020-03-30-2 实测差异点）。**迁移时全站审计：209 篇结构指纹与旧 Hugo 站点逐篇一致**
  - **旧 URL 别名是双方案的**：部署模式走 `proxy.ts` 请求期 308——查 `tools/gen-alias-map.ts` 构建期生成的 `lib/alias-map.json`（452 条，已提交；`redirects()` 在 Next 16.5.1 实测不生效才有这套）；静态导出模式 Proxy 不可用，改由 `tools/gen-alias-pages.ts` 生成 **Hugo 式别名页**（`public/posts/<旧slug>/index.html`：meta refresh + canonical + noindex + noscript 链接，中文 slug 原样落盘）。两个工具共用 `collectAliases`；别名页在部署模式也会生成（proxy 优先命中，静态页只是无害兜底），生成目录 `/site/public/posts/` 已 gitignore。两个模式 `sitemap` / `robots` / `searchindex` 都显式 `dynamic = 'force-static'`（export 的硬要求，部署模式无差异）
  - **浏览器逻辑是 ES 模块**（`site/browser/`，2026-12-13 去 IIFE 化）：`engine.ts`（粒子引擎）、`loop.ts`（30Hz 固定步长循环）、`util.ts`（prefers / loadImage / makeFrame）、`home-title.ts` / `page-bg.ts` / `search.ts` / `typewriter.ts`（init 函数，由拥有 DOM 的 client 组件 `useEffect` 挂载并拿回 cleanup——StrictMode 双调用安全）。旧的经典脚本 + `window.ptWasm` / `window.ptEngine` 全局契约、`ScriptChain.tsx` 按序注入、`site/public/js` 提交产物、`tsconfig.scripts.json` 全部退役。**站内导航是 `next/link` SPA**（2026-12-13 起，prefetch 懒加载、无整页刷新；页面仍全量预渲染，SEO/直达不变）：layout 常驻（Header/Footer/Background/Loader 不重挂载），页面组件重挂载时各 init 重跑；`SiteTypewriter` 依赖 pathname **重扫** `[data-typewriter]`（新页面标题默认被 CSS 藏着，不重扫会永远隐形）；`RouteChange` 在路由变化时收起移动端菜单（`html.open`——SPA 不再天然重置 html class）；屏保待机计时跨导航连续（有意行为）。搜索回车经 `router.push` 桥接（`browser/search.ts` 的 `navigate` 回调）
  - **样式**：Tailwind 语法经 **`@unocss/postcss`**（`globals.css` 的 `@unocss` 指令 + next.config 的 `turbopack.rules`）；`uno.config.ts` 的主题 token（black/white/clay）与旧主题一字未动；`site/styles/` 是 fonts.css + app.css + custom.css 的手写源；`@source` 只扫 `app/` 与 `components/`（v4 自动探测会摸全仓库）。**CSS 没有提交的产物**，构建时按需生成
  - **规范地址**：`site/lib/content.ts` 的 `SITE.url` 是唯一来源（canonical / OG / sitemap / robots 全靠它）——域名再变只改这一处
  - Next 16 要点：`params` 是 **Promise**（路由处理器里 `await params`）；`next dev` 每次会自改 `tsconfig.json` 并生成 `site/AGENTS.md` / `next-env.d.ts`（AGENTS.md **要提交**，保持树干净；其余 dev 产物已 gitignore）；`tsconfig.json` 排除 `__tests__`（Vercel 只装 site 自己的依赖，没有根 vitest），测试用 `tsconfig.test.json` 走本地/CI 的类型检查
- `editor/` — **本地文章编辑器**（telegra.ph 风格，只在本地跑、不参与站点部署）：**Next.js 16 + React 19 全栈应用**（`bun run editor` = `next dev editor -p 7331`，一个进程管页面 + API + HMR）。结构：`app/`（页面 + `app/api/*/route.ts` 路由处理器 + `globals.css`）、`components/`（PostList / Editor / Toggle / ConfirmDialog / ui.ts）、`lib/`（posts / images / gitinfo / md 渲染器 / api-client / types——**框架无关的纯模块**）。关键决定：
  - **界面是 Tailwind v4 + Headless UI**（Tailwind Plus 组件质感：rounded + ring-1 ring-black/5 + shadow-sm、slate 中性色 + indigo 主色、`dark:` 走 prefers-color-scheme）：`@tailwindcss/turbopack` 接在 next.config 的 `turbopack.rules`；`globals.css` 的 `@source` 必须限定 `../app` 与 `../components`；Headless UI 只用两处——删除确认是 `ConfirmDialog`（Dialog + 过渡）、开关是 `Toggle`（Switch 不发 `data-checked` 属性，选中态用条件 className）；共享类常量在 `components/ui.ts`；预览栏排版收在 globals.css 的 `.preview-body`
  - **保存管线复用仓库脚本**（`editor/lib/posts.ts`，路由处理器只是薄壳）：校验（`checkTitleAndDate` + description 必填）→ 全字段序列化（未知字段原值保留，aliases / 私密标记不会丢；更深结构显式报错）→ prettier → `rename-posts` 的 `buildReport`/`executePlan` 归一文件名（改日期自动改名 + 旧 URL 进 aliases）——**编辑器写出的文件永远能过 preflight**；`lib/*.ts` 不用任何 Next 专属 API（node: + prettier），vitest 直接可测（`editor/__tests__/`，临时目录全流程跑）
  - lib 模块从 Next 的服务端 bundle 里相对导入 `../../scripts/**`（Turbopack 能打包仓库内 TS）；`POST_FILE_RE` 硬校验只管 `content/posts/` 的 `YYYY-MM-DD(-N).md`，防路径穿越。图片拖拽落到 **`site/public/images/posts/<日期>/`**
- `scripts/` — Bun + TypeScript 维护脚本：根目录 `*.ts` 为入口，`lib/` 放共用工具（args / frontmatter / image-plan / paths / rename-plan），`__tests__/` 放测试。`lib/rename-plan.ts` 是改名逻辑的库层——`editor/` 与单测**只依赖库，不 import CLI 入口**（入口会在顶层解析 `process.argv`）。相对导入一律写带 `.ts` 后缀的真文件名，也不能用 enum / namespace / 参数属性这类 `tsconfig.json` 里 `erasableSyntaxOnly` 剥不掉的语法（Bun 能跑，但 tsc 会拒绝）。
- `assets/src/` — **图片与字体原图**（`bg/*.png` 背景 cutouts、`avatar/avatar.jpg`、`fonts/fusion-pixel-*.woff2` 像素字体源）。改完图片跑 `bun run optimize-images`，产物写进 **`site/public/`**。
- `site/public/` — 站点静态资源（Next 的 public 目录）：`fonts/fusion-pixel/` 字体分包（`build-fonts` 产物，64 个 unicode-range 小包 ~1.7MB）、`bg/*.avif` 与 `avatar.webp`（`optimize-images` 产物）、`images/`（文章配图与 image-lost 占位）。浏览器脚本已模块化进 Next bundle，`js/` 目录已退役
- `bin/` — **CI 与本地共用的 shell 脚本层**（bash 3.2 兼容）。`.github/workflows/*.yml` 只声明「触发条件 + 权限 + 第三方 action + 工具链安装」，实际跑什么全在 `bin/*.sh` 里：
  - `lib.sh`（定位仓库根、日志、`run_step`/`report`）、`preflight.sh`（`--check` / `--fix` / `--re-stage`）、`test.sh`、`artifacts.sh`、`publish-autofix.sh`（CI 专用，本地拒绝执行）
  - `hooks/pre-commit`（`preflight --fix --re-stage`）与 `hooks/pre-push`（`preflight --check`），用 `./bin/install-hooks.sh` 装成 `core.hooksPath`
- `package.json` + `bun.lock` — **根任务入口**：`scripts` 里是全部 `bun run x` 任务；`devDependencies` 钉死 `prettier`（3.9.6）、`vitest`（5.0.5）、`typescript`（7.0.2）、`@types/node` 以及编辑器专用依赖（next / react / tailwind / @headlessui/react 等）；`site/` 有自己的 package.json + bun.lock（Vercel 按 Root Directory 只装 site 的依赖）；`editor/` 是本地工具，复用根依赖、不单独安装。preflight 的 `require_node_modules` 会为本机补装 site/ 的依赖。`bun.lock` 必须 vendor 并 `--frozen-lockfile` 安装。
- **粒子引擎（纯 TS）**：`site/browser/engine.ts`（`createEngine()` 工厂，每次调用返回全新实例；类型 `EngineInstance` 与测试后门 `engineInternals` 都是具名导出）。`rippleOn` 的 `mode`：0 = 横向剪切、1 = 径向涟漪、2 = 沿 x 的**向右行波**（首页标题：横 sin / 纵 cos 的椭圆轨道，相位取 `kx − phase`，别写成 `+phase`）；标题专用接口：`seedOn(seed)` 播种「按采样格坐标取哈希」序列（**须在 build() 前调用**；首页标题每次加载随机一把，同页重建复用同一把）、`jitterOn(amp)` 目标位抖动、`sizeJitterOn(amp)` 随机边长、`wobbleOn(ax, ay)` 逐粒子微动。整数哈希与初版 Rust 实现逐位一致；行为测试在 `site/__tests__/pt-engine.test.ts`（vitest，直接 import 模块，CI 跑，含 70k 粒子性能基准 ≈1.2ms/帧 @node）。注意：引擎内部大量裸 TypedArray 索引靠 `!` 断言过 `noUncheckedIndexedAccess`——热循环里的索引由 `n` 上界与预分配保证在界内
- **字体管线**：全站字体 **Fusion Pixel 12px proportional zh_hans**（OFL-1.1）。源 woff2 在 `assets/src/fonts/`，`bun run build-fonts`（`scripts/build-fonts.ts`，调 cn-font-split）切成分包到 `site/public/fonts/fusion-pixel/`，并把 @font-face 表（url 为根绝对 `/fonts/…`）写到 **`site/styles/fonts.css`**。`cn-font-split` 与 sharp 同款约定：**刻意不进 package.json**（CI 不装），重新分包前 `bun add -D cn-font-split@8.0.0`、跑完 `bun remove`，这两处改动别提交。字体栈 fallback 全链保留（custom.css 的 `html` 与 `.home-title`）；hero 粒子标题从 computed style 读字体——像素栈在就自动变像素字形，无需改 JS。
- **首页 hero / 屏保 / 打字机 / 加载遮罩**（DOM 契约与旋钮）：
  - hero：`HomeTitle.tsx`（client）渲染 `.home-title`（真实文字 + aria-hidden canvas），effect 调 `browser/home-title.ts` 的 `initHomeTitle`（config 走 props，无 JSON 标签）；用 computed style 画字形蒙版交给引擎，`settle()` 落位后 30Hz 向右行波 + wobble，随机种子每次加载不同；字号 6rem / 4.5rem
  - 屏保：`Background.tsx`（server，构建期枚举 `site/public/bg`）把图片清单经 props 交给 `PageBg.tsx`（client），effect 调 `browser/page-bg.ts` 的 `initPageBg`；24s 无输入进入、22s 预热、2px 网格组装（`assembleMs` 1200）、持续漂浮、指针径向散开、点击/按键淡出；**没有 `<img>` 兜底**，无 JS 时页面完全不受影响。调试：`?pt-bg=now`
  - 打字机：`SiteTypewriter.tsx`（layout 挂一次）调 `browser/typewriter.ts` 的 `initTypewriter`，扫 `[data-typewriter]` 标题（默认 CSS 隐藏、零 CLS），接管后（包 span + 转可见 + aria-label）字体就绪（≤1.5s）逐字显形；兜底四重（noscript / 6s CSS 动画 / reduced-motion / DOM 文字完整）
  - 遮罩：`Loader.tsx`（client）内联样式与 sessionStorage 同步脚本自足（pre-paint 需求，留在文档里）；effect 三条件移除（load + 字体≤3s + 最短 400ms），3.5s JS / 7s CSS / noscript 三重兜底；遮罩淡出类是 `pt-loader-out`（单横线——旧 IIFE 时代的 `pt-loader--out` 与 CSS 失配、淡出从未生效，2026-12-13 修正）
- **部署**：推送到 `master` → **Vercel** 自动构建部署 `site/`（Root Directory = site，构建命令即 site/package.json 的 `build`）；GitHub Actions 的 `preflight.yml` 只跑规范化 + 检查，并把修复结果提交回仓库（`chore: auto-fix content`）。GitHub Pages 已停用（历史 tag `hugo-final` 是旧 Hugo 站点的回滚点）。

## 构建、测试与开发命令

本地需要 Bun 1.4+（<https://bun.sh> 一键安装）；克隆后先 `bun install` 一次。

```bash
bun install                       # 装根依赖（prettier / vitest / typescript / 编辑器依赖）
bun run test                      # 跑 scripts/__tests__ / editor/__tests__ / site/__tests__ 全部测试
bun run typecheck                 # 四个 tsc 项目：根 / editor / site / site 测试
bun run build                     # 站点 SSG 构建到本地验证

bun run site:dev                  # 站点开发服务器（localhost:3000）
bun run site:build                # 站点 SSG 构建（含别名表/别名页生成；正式部署由 Vercel 执行）
bun run site:build:static         # Hugo 式纯静态导出 → site/out/（可托管任意静态主机）

bun run editor                    # 本地文章编辑器（localhost:7331，页面+API+HMR 一个进程）
bun run validate-posts            # 校验 front matter
bun run check-dead-links          # 检查外链死链（拆成「真死链 / 没能验证 / 已归档」三栏）
bun run rename-posts-dry          # 预览文章改名
bun run optimize-images-dry       # 预览图片转换（不写盘、不装 sharp）
bun run optimize-images           # 把 assets/src/ 的原图转成 site/public/ 的发布图
bun run build-fonts-dry           # 预览字体分包（不写盘、不装 cn-font-split）
bun run build-fonts               # 像素字体源 → site/public/fonts 分包 + site/styles/fonts.css
bun run format-markdown-check     # 检查 Markdown 格式（不写入）
bun run format-markdown           # 写入式格式化（CI 推送后自动跑）
```

## CI 与本地检查（`bin/`）

**设计原则：YAML 只做 YAML 该做的事** —— 触发条件、`permissions`、第三方 action、工具链安装、`concurrency`；所有逻辑都写进 `bin/*.sh` 或 `scripts/*.ts`。

```bash
./bin/preflight.sh                   # 只读：CI 会跑的七道检查，本地跑一遍就知道 CI 会不会绿
./bin/preflight.sh --fix             # 就地修（文件名 + Markdown 格式），CI 里用这个
./bin/install-hooks.sh               # 装一次 pre-commit / pre-push hook（core.hooksPath=bin/hooks）
./bin/artifacts.sh check             # 图片 / JS 产物是否齐全且新鲜
./bin/test.sh                        # shell 语法检查 + tsc 类型检查 + vitest 单测
```

- **`preflight.sh` 的七步**：① 文章文件名（`rename-posts --check`）② Markdown 格式（prettier）③ front matter 校验 ④ 类型检查（四个 tsc 项目，见 `bun run typecheck`）⑤ 单测（vitest）⑥ 构建产物新鲜度（`artifacts.sh`：图片产物齐全）⑦ shell 语法（`bin/*.sh` 与 hooks 的 `bash -n`）。任一步失败汇总到最后一行，退出码非零即「CI 会红」。
- **改过图片源（`assets/src/**`）**：跑 `bun run optimize-images` 并提交产物——Vercel 构建不跑图片转换，忘了就是线上旧图/缺图。
- **改过 `site/browser/**`、样式或组件**：没有需要提交的产物（浏览器逻辑进 Next bundle，CSS 构建时生成）；本地 `site:build` 通过即可。
- workflow 一览：`preflight.yml`（push master → `preflight --fix` → `publish-autofix.sh` 提交修复）、`pr-check.yml`（`pull_request` → `preflight --check`，只读门禁）、`check-dead-links.yml`（每周 + 内容变化，联网检查外链）。**没有部署 workflow**——部署是 Vercel 的 GitHub 集成。

## 编码与命名规范

- TypeScript 脚本使用 2 空格缩进；由 `bun run` 调起、`bun` 直接执行，脚本零第三方依赖（只用 `node:` 内置 API）。类型检查 `bun run typecheck`（已接进 `bin/test.sh` 与 preflight 的 ④）。TypeScript 7 是 Go 原生编译器，全项目不到 1s。
- Markdown 由 Prettier 3 格式化（钉在根 `package.json`，`3.9.6`），无本地配置，沿用默认；`preflight.yml` 推送后会自动修复并提交。
- 文章文件名：`YYYY-MM-DD.md`（同一天多篇加 `-2`、`-3`，按「时刻 → title → 内容 hash」排序定名）。文件名只由 front matter 的 `date` 决定；改日期触发改名时脚本自动把旧 URL 追加进 `aliases`（幂等），**别名不要手删**，否则旧链接 404。
- Front matter 必填：`title`、`date`、`description`。`description` 喂 OG / Twitter 卡片；站点不再输出 `<meta name="description">`。可选 `typing: true`（布尔，别加引号）：正文整篇打字机逐块输出——`components/TypingBody` + `browser/typing-body.ts`（块进视口才开打、块时长按字数线性且 [350, 2200]ms 夹住、点击/按键立即放完、reduced-motion 跳过；SSR 正文始终完整，效果纯客户端）。编辑器 UI 不暴露该字段，但保存时原值保留。
- 文章内联图片：外链图床会烂掉，**原图丢了就换成 `site/public/images/image-lost.svg` 占位**，markdown 写成 `![alt](/images/image-lost.svg "原托管方 + 暂缺原因")`（title 由渲染钩子变成图下小字）；新图建议放 `site/public/images/posts/<slug>/` 并提交。
- 背景图 / 头像：原图放 `assets/src/`（`bg/*.png` 已预切背景），`bun run optimize-images` 生成 `site/public/bg/*.avif`（640px q45）与 `site/public/avatar.webp`（192px）；屏保在构建期枚举 `site/public/bg` 自动生效。
- **`app.css` 里不要引用 UnoCSS 的主题变量**：token 按需发射，没用过的（如 `--radius-md`）不在产物里，`var()` 会静默失效。写与 UnoCSS 尺度对应的字面量。

## 测试指南

- 框架：`vitest`（`bun run test`），测试位于 `scripts/__tests__/`、`editor/__tests__/`、`site/__tests__/`。
- 断言用 vitest 的 `expect`，mock 用 `vi`；共享工具 `temp-dir.ts`（`inTempDir` 会 `process.chdir()`，所以 pool 必须是 `forks`）。
- 新脚本须配套 `*.test.ts`；PR 由 `pr-check.yml` 跑完整 preflight，push 由 `preflight.yml` 跑。

## 提交与 PR 规范

- 提交信息遵循 Conventional Commits，作用域如：`feat(site):`、`feat(editor):`、`fix(ci):`、`chore(format):`、`docs(changelog):`。
- PR 目标分支为 `master`，描述写清改动范围与对 front matter / 站点渲染 / 工作流的潜在影响。
- 推送前跑一遍 `./bin/preflight.sh`（只读，等价于 CI）；不要提交 `.next/` 或临时文件。
- **推送前先检查远端是否有新提交**：`git fetch origin && git log HEAD..origin/master --oneline`；如有（例如 CI bot 的 `chore: auto-fix content`），先 rebase 再 push。`--force-with-lease` 是 rebase 后的合规选项，但**能避免就避免**。

## 操作需确认

以下动作必须先与用户确认：

- **破坏性**：删除文件 / 分支、`rm -rf`、`git reset --hard`。
- **难以撤销**：`git push --force`、修改已发布提交。
- **对外可见**：推送代码、创建 PR / issue。
- **绕过检查**：带 `--no-verify` 的命令。

具有副作用的脚本（`rename-posts`、`optimize-images` 等）务必先用 `*-dry` 任务预览。

## Agent 任务执行规范

- 复杂任务：先给出分步计划再动手。
- 适合脚本的任务（多步并行、需要在脚本里过滤 / 聚合 / 截断、根据上一步结果决定下一步）：优先使用 `codemode`（JavaScript 沙箱内 `Promise.allSettled` 并行调用工具），而不是串行调用一个一个工具。
- **禁止图片分析**：模型不得读取、查看或分析任何图片内容（截图、设计稿、照片、GIF 等），包括调用 `read_image`、视觉模型、OCR 或任何图像理解能力；**除非用户在当前请求里明确要求看图**。界面验收改用可复现的文本证据：`getBoundingClientRect()` / computed style / 布局数值、CDP `Runtime.evaluate`、`--dump-dom`、单元测试、构建日志与哈希。截图可以生成交给用户看，但模型不得打开截图并据此下判断。
- 完成后：输出一段工作摘要（做了什么、遇到的问题、遗留事项）。
- 临时文件：任务结束时清理。

## 工具偏好

- 会话内文件查找优先 `rg`（ripgrep），其次 `grep` / `find`。
- 不要自动 commit / push / 开 PR —— 这些对外动作前必须先与用户确认。

## Agent 维护日志

每次对仓库做出修改后，在 `content/changelog/` 中创建或追加当天的 `YYYY-MM-DD.md`。模板：

```markdown
---
title: "YYYY-MM-DD"
date: YYYY-MM-DD
tags: ["维护记录"]
---

## 维护记录

### 完成的工作

- 任务描述 ✅

### 遇到的问题

- 问题描述 ⚠️ - 解决方案

### 下次建议

- 改进建议
```

已存在则追加，不存在则新建；范围仅限 Agent 自动改动，不包括用户手动编辑。
