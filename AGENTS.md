# 仓库贡献指南（Repository Guidelines）

基于 Hugo 的个人博客仓库（`sdttttt/sdttttt.github.io`），使用 **`self` 主题**（fork 自 [nanxiaobei/hugo-paper](https://github.com/nanxiaobei/hugo-paper)；2026-10-07 起上游同步已停止，原 `themes/hugo-paper/` 合并进 `themes/self/`，现在它是仓库里唯一的主题，`hugo.toml` 只写 `theme = "self"`）。默认正文语言为简体中文。脚本与测试运行在 **Bun 1.4** 上（`scripts/*.ts` 靠 Bun 原生跑 TypeScript，不经编译；包管理用 **Bun**，单测用 **vitest**）。站点：<https://blog.sdttttt.online/>（2026-12-13 的 Next/Vercel 迁移后；apex `sdttttt.online` 仍由 GitHub Pages 的 Hugo 服务，P3 收尾时处理）。

## 项目结构

- `content/posts/` — 博客文章（Markdown + front matter）。
- `content/changelog/` — Agent 维护日志（每天一个 `YYYY-MM-DD.md`；目录在 `99d262c` 由 `content/claudelog/` 改名而来）。
- `themes/self/` — 唯一的主题（`hugo.toml` 里 `theme = "self"`）。以下文件是本仓库自己维护的；其余（`404.html` / `static/*`）仍来自上游 hugo-paper，改动前先去上游仓库看一眼是不是已经修过。**2026-10-07 删掉了一批死功能**（RSS 生成、`<meta name="description">`、评论 / KaTeX / mermaid / highlight.js / `collapse` shortcode、20 个用不上的 `i18n/*.yaml`、无资源的社交图标导航）—— 细节见 `themes/self/README.md` 的删除清单，别再照上游抄回来：
  - `theme.toml` — 主题元数据
  - `layouts/_default/baseof.html` — baseof，调用 bg partial；`avatar_url` scratch 每页都解析（header 的 32px 头像要用，`head.html` 因此每页 preload 这 8.6KB）
  - `layouts/partials/bg.html` — **待机屏保**：全视口固定画布（不是整个滚动文档），24 秒无输入后把随机一张 `static/bg/*.avif` 按 contain 画到透明底上，按 2px 网格交给纯 TS 粒子引擎组装（人物画在透明底上，页面由 CSS 毛玻璃透出来）；`$cfg` 的 `idleMs` / `prewarmMs` / `blockPx` / `maxBlocks` / `maxPixels` / `maxParticles` / `assembleMs` / `sizeRatio` / `floatAmp` / `floatPeriod` / `scatterRadius` / `scatterPower` 是全部旋钮，详见下方「待机屏保」段。无 `<img>` 兜底：无 JS / 脚本缺失时页面保持原样。
  - `layouts/partials/header.html` — header 覆写，强制默认亮色；2026-10-21 起左上角是**身份块**（32px 圆角头像 + `site.Params.name`，回退 `site.Title`，整组链接回首页），站点标题挪到首页 hero
  - `layouts/_default/list.html` — 列表页；首页第一页的 hero 交给 `partials/home-title.html`，原来的「头像 + 名字 + bio」块已并入 header
  - `layouts/partials/home-title.html` — **首页 hero 标题**：`<h1 class="home-title">` 里保留真实文字（SEO / 屏幕阅读器 / 无 JS 兜底）+ 一个 `aria-hidden` 的粒子 canvas，外加 `#pt-title-config` 与三个 `defer` 脚本；只在 list.html 的首页第一页分支调用。文字就绪后 `assets/js/home-title.js` 用 CSS 栈（现在是 Fusion Pixel 像素栈，fallback 宋体）把字形画成蒙版，交给纯 TS 引擎按 1.5 CSS px 网格（dpr 2 下 step 3 / 边长 2）撒成粒子，再用 `jitter_on()` 给目标位叠加一次 1.0 CSS px 的抖动（±2 设备 px）、`size_jitter_on()` 把统一 2px 方块变成 1–3px 的混合，点阵因此不再整齐；**抖动 / 边长 / 微动相位全取自引擎的「按采样格坐标取哈希」序列（`hash01k`，格子坐标而不是粒子索引），种子由 `seedOn()` 在每次页面加载时随机生成** —— 所以每次打开标题的点阵落点都不同，而同一页面内的缩放 / 深色切换重建复用同一把种子，且同一格子在两套蒙版里拿到同一个值，点阵不会被洗掉；`settle()` 直接落位后交叉淡入（0.35s，布局零位移），再以 30Hz 跑 `rippleOn(..., mode 2)` 的向右行波（±0.8 / ±2.2 CSS px，4.2s 一个周期）并叠加 `wobbleOn()` 的逐粒子独立微动（±0.6 / ±0.9 CSS px，3s 一循环）。字号 6rem / 4.5rem（2026-10-22 应用户要求从 3 / 2.25rem 放大一倍，桌面 96px、窄屏 72px）；若将来把标题改到 40px 以下且 dpr 2 会把网格算成 3 设备 px，JS 会自动退到 2px 无缝网格（step 2 / 边长 2）——3px 采样会把宋体细画碎成噪点（当前字号都保留缝隙）
  - `layouts/partials/footer.html` — footer 只剩左侧版权行：上游的 powered by hugo / hugo-paper 链接已删，右端徽标先后是 powered by dsh（2026-10-23 删）与 Claude Code 标（2026-10-24 上线，2026-11-17 连同 `partials/claude-code-logo.html` 与 `.footer-logo` 样式一起按用户要求移除）
  - `layouts/_default/particles.html` — `/particles/` 粒子演示页（**`draft: true`，不对外发布**，本地用 `hugo server -D` 看）
  - `layouts/_default/archives.html` — `/archives/` 归档页（`content/archives.md` 的 `layout: archives` 指向它）：按年 → 月分组，每月一段 inline 流；口径是 `where site.RegularPages "Type" "in" site.Params.mainSections`（= 209 篇，自动排除 changelog 与 `build.list: never` 的私密文章）
  - `assets/custom.css` — 自定义 CSS（待机屏保 + 首页 hero 粒子 + 粒子页 + 归档页）。`.home-title` 的宋体栈与 `.home-title__text` / `.home-title__canvas` 的交叉淡入也在这里。⚠️ **给 `h1`–`h6` 设 `font-size` 仍然建议带 `!important`**：UnoCSS 的 reset 里有 `h1…h6 { font-size: inherit }`，`app.css` 也把 `h1,h2,h3` 钉成 600。2026-10-23 起产物里**没有** Tailwind 的 `:not(#\#)` 特异性炸弹了，`!important` 从「必须」降级为「保险」；文件里那些仍写着「炸弹」的注释是迁移期的历史说明，别照抄成理由
  - `layouts/_default/search.html` + `layouts/index.json` + `assets/js/search.js` — `/search/` 站内搜索：构建期产出 `/searchindex.json`（`hugo.toml` 的 `[outputFormats.JSON]`，`notAlternative = true`），前端第一次敲字才懒加载索引做加权过滤
  - `layouts/_default/_markup/render-image.html` — markdown 图片渲染钩子：全站图片补 `loading="lazy"` / `decoding="async"`；占位图 `/images/image-lost.svg` 的 `title` 渲染成图下一行小字（`<span class="img-lost__note">`，不用 `figure/figcaption` —— 钩子里的 `.IsBlock` 在 Hugo 0.161.1 里**恒为 false**，且图片嵌在 `<p>` 内）
  - `layouts/robots.txt` — 覆写 Hugo 内置 robots.txt，补上 `Sitemap:` 行
  - `assets/ts/` — **九个浏览器脚本的 TypeScript 源码**（`pt-wasm.ts` / `pt-engine.ts` / `home-title.ts` / `page-bg.ts` / `particles-wasm.ts` / `particles.ts` / `search.ts` / `typewriter.ts` / `loader.ts` + `globals.d.ts` 里的引擎接口、页面配置、工具类型）。它们是**经典脚本不是模块**：每个文件是一个 IIFE，最多往全局挂一个命名空间（`window.ptWasm` 工具 / `window.ptEngine` 引擎工厂），所以 `tsconfig.json` 里 `module: "preserve"`、`target: es2019`、`strict` 全开。`bun run build:js`（= `tsc -p themes/self/tsconfig.json`）编译到 `assets/js/`，**两边都提交**；`noEmitOnError` 保证类型报错时不会留下半份产物。`pt-wasm.ts` 是**共享运行时层**：`makeFrame` / `prefers` / `loadImage` / `readJSON` / `asStringArray` / `fixedLoop`（30Hz 固定步长循环）——消费方的重复实现都收在这，改循环 / framebuffer 逻辑只改这一处；幂等（同页两个 `<script>` 只挂一次）
  - `assets/js/` — 上面九个 ts 编译出来的产物（Hugo 的 `resources.Get "js/…"` 只认这里）：`pt-wasm.js`（共享工具集，**幂等**——首页 `home-title.html` 与 `bg.html` 各输出一次 `<script>`，第二次执行直接保留首次实例）/ `pt-engine.js`（纯 TS 粒子引擎工厂：`window.ptEngine.create()` 每实例独立，接口与语义对齐旧 Rust 版，整数哈希逐位一致；采样 + 物理 + 软件光栅化，`tick()` 零堆分配；行为测试在 `scripts/__tests__/pt-engine.test.ts`，随 CI 每次部署跑）/ `home-title.js`（首页 hero：宋体或像素字形 → 粒子、交叉淡入、30Hz 行波；每次加载生成随机种子交给 `seedOn()`，所以点阵落点每次打开都不同；缩放 / 深色切换重建时复用同一把种子，隐藏 / 离屏 / 屏保时暂停）/ `page-bg.js`（待机屏保：24s 空闲、22s 预热、30Hz 组装、持续漂浮、指针散开场、wake 层）/ `particles-wasm.js`（粒子页主引擎）/ `particles.js`（粒子页的纯 Canvas 2D 降级引擎）/ `search.js`（站内搜索）/ `typewriter.js`（打字机：`[data-typewriter]` 标题逐字显形，全站 defer 引入、无标记即退出；**标题默认 CSS 视觉隐藏**（custom.css 的 `[data-typewriter]` visibility:hidden，布局保留零 CLS），脚本执行时立即接管（包 span + 元素转可见 + aria-label 全文），字体就绪（上限 1.5s）后立即逐字显形（默认隐藏后无需起跑延迟）；兜底四重——noscript 强制可见 / CSS 动画 6s 后强制可见 / reduced-motion 直接恢复可见不打字 / DOM 文字仍完整（SEO）；IntersectionObserver 延迟视口外目标）/ `loader.js`（加载遮罩移除：`window load` + 字体就绪（上限 1s）+ 最短展示 400ms 三条件齐了才淡出；兜底三重——3.5s JS 强制、7s 纯 CSS 动画、`<noscript>` 直接隐藏，遮罩样式内联在 partials/loader.html，不依赖 main.css
  - `uno.config.ts` + `assets/uno.css` + `assets/app.css` + `package.json` + `bun.lock` — **UnoCSS 管线**（2026-10-23 从 Tailwind v4 迁来，2026-10-24 去掉 PostCSS）：`uno.config.ts` 放预设（`presetWind4` + `presetTypography`）与扫描范围，`unocss` CLI 据此把 reset / 主题变量 / typography / 工具类生成到 `assets/uno.css`（**提交进仓库**；Hugo 只做 concat + minify + fingerprint，见 `layouts/partials/head.html`）。`app.css` 是主题自己的规则（普通 CSS，**没有 `@apply`**），`custom.css` 是站点自有样式，两者由 head.html 跟在 `uno.css` 后面 concat。改样式 / 类名后跑 `bun run build-css`（= `bin/build-css.sh`：`bun install --frozen-lockfile` → `unocss 'layouts/**/*.html' -o assets/uno.css` → 更新 `assets/uno.css.sha256`），**别手改 `uno.css`**。`bun.lock` 必须一起 vendor 并用 `--frozen-lockfile`：产物对 unocss 与其传递依赖的版本敏感，不钉死 lockfile 会重新解析出更新的 patch 版本、同一份模板生成不同字节
  - ⚠️ **`app.css` 里不要引用主题变量**：UnoCSS 的主题变量按需发射，模板没用过的 token（如 `--radius-md`、`--fontWeight-semibold`）压根不在产物里，`var()` 会静默失效（实测字重退回 400、圆角退回 0）。所以 `app.css` 写的是字面量，取值与 UnoCSS 尺度一一对应：spacing 0.25rem、`text-sm` 0.875rem、`text-lg` 1.125rem、radius 0.375 / 0.75rem、黑 `#000`、白 `#fff`；唯一例外是 `--un-prose-pre-bg`（typography 预设在 `.prose` 上定义）
  - ⚠️ **UnoCSS 只扫 `uno.config.ts` 里列的 `layouts/**/*.html`**：`README.md`、`i18n/*.yaml`、`app.css` 都不进产物，Tailwind 时代「散文里的类名会被发射」和「死类化石自我延续」这两类问题随之消失。代价是 `bin/artifacts.sh` 的指纹仍然覆盖整个主题目录（宁可多报），所以改 README 还是会让指纹失配，重跑一次 `build-css` 即可（幂等）
  - 迁移中踩到的语法差异（改样式时注意）：`(--var)` 简写不认，要写 `max-w-[--w]` / `bg-[--bg]`；`@theme` / `@utility` / `@plugin` / `@custom-variant` 都没有，对应能力在 `uno.config.ts` 或普通 CSS 里；**`@apply` 也没有**（只有 bundler 插件 / `@unocss/postcss` 能解析，本仓库两者都不用），要复用声明就直接写；typography 的变量是 `--un-prose-*` 而不是 `--tw-prose-*`；`before:` 变体**不会**自动补 `content: ''`，伪元素要显式写；产物里没有 `:not(#\#)` 特异性炸弹，原本靠它压过 typography 的规则要自己补 `.prose` 前缀

  （上述路径相对于 `themes/self/`，完整路径如 `themes/self/layouts/partials/bg.html`。）

- **粒子引擎（纯 TS，2026-12-13 自 Rust/wasm 移植）**：`themes/self/assets/ts/pt-engine.ts`（挂 `window.ptEngine` 工厂）。`rippleOn` 的 `mode`：0 = 横向剪切、1 = 径向涟漪、2 = 沿 x 的**向右行波**（首页标题：横 sin / 纵 cos 的椭圆轨道，相位取 `kx − phase`，别写成 `+phase`）；标题专用接口：`seedOn(seed)` 播种「按采样格坐标取哈希」的序列（`hash01k(seed, key, salt)`，key = 源图采样坐标打包；换一把种子 = 换一套点阵落点，首页标题每次加载随机一把，同页重建复用同一把；**须在 build() 前调用**）、`jitterOn(amp)` 目标位抖动（按坐标取哈希、重复调用幂等，build 后 settle 前调用）、`sizeJitterOn(amp)` 随机边长（1–64，0 恢复统一大小）、`wobbleOn(ax, ay)` 逐粒子独立微动（可与行波同时开，3s 循环）。四者屏保 / 粒子页都不调用。整数哈希与旧 Rust 实现**逐位一致**；行为测试 40 个在 `scripts/__tests__/pt-engine.test.ts`（vitest，CI 每次部署跑），含屏保档位性能基准（70k 粒子 ≈1.2ms/帧 @node，远低于 30Hz 的 33ms 预算）
- `assets/src/` — **图片与字体原图**（`bg/*.png` 背景 cutouts、`avatar/avatar.jpg`、`fonts/fusion-pixel-*.woff2` 像素字体源）；Hugo **不**发布该目录下未被 Pipes 引用的文件，所以原图只占仓库、不占部署体积。改完图片跑 `bun run optimize-images`，产物写进 `static/`
- `static/` — 原样拷贝的静态资源（apple-touch-icon / favicon / safari）；`static/bg/*.avif` 与 `static/avatar.webp` 是 `optimize-images` 生成的发布图，`static/fonts/fusion-pixel/*.woff2` 是 `build-fonts` 生成的字体分包（64 个 unicode-range 小包，~1.7MB 总量，浏览器按页面用字按需拉取）。
- **字体管线（2026-12-13，复古 RPG 风格）**：全站字体是 **Fusion Pixel 12px proportional zh_hans**（OFL-1.1）。源 woff2 在 `assets/src/fonts/`，`bun run build-fonts`（= `scripts/build-fonts.ts`，调 cn-font-split）切成分包并把 @font-face 表（url 已重写为站点根相对）写到 `themes/self/assets/fonts.css`；`head.html` 把它 concat 在 main.css **最前**。`cn-font-split` 与 sharp 同款约定：**刻意不进 package.json**（CI 不装），重新分包前 `bun add -D cn-font-split@8.0.0`、跑完 `bun remove`，这两处改动别提交。字体栈的 fallback 全链保留（custom.css 的 `html` 与 `.home-title`），分包没加载到就逐字退回系统字体。hero 粒子标题从 computed style 读字体——像素栈换上去后粒子蒙版**自动**变像素字形，无需改 JS。
- `bin/` — **CI 与本地共用的 shell 脚本层**（bash 3.2 兼容，macOS 自带 bash 也能跑）。`.github/workflows/*.yml` 只声明「触发条件 + 权限 + 第三方 action + 工具链安装」，实际跑什么全在 `bin/*.sh` 里 —— 所以本地能跑出和 CI 一样的结果，也不用读 YAML 才知道 CI 干了什么：
  - `lib.sh`（被 source 的底座：定位仓库根、日志、以及「失败不中断、最后汇总」的 `run_step`/`report`）、`preflight.sh`（`--check` 只读 / `--fix` 就地修 / `--re-stage` 修完重新入 index）、`test.sh`、`build-css.sh`、`artifacts.sh`、`publish-autofix.sh`（CI 专用，本地会拒绝执行）
  - 2026-10-24 删掉三支没有自己逻辑的壳（`validate-posts.sh`、`build.sh`、`check-links.sh`）：前两支是纯 `exec`，第三支的 GitHub 注解 / 退出码逻辑并进了 `scripts/check-dead-links.ts`。CI 因此直接调 `bun run validate-posts` / `bun run build` / `bun run check-dead-links` —— **以后这类零逻辑入口不要再写 shell 壳**
  - `hooks/pre-commit`（`preflight --fix --re-stage`）与 `hooks/pre-push`（`preflight --check`），用 `./bin/install-hooks.sh` 装成 `core.hooksPath`（因此 hooks 是版本化文件，跟着仓库走）
- `scripts/` — Bun + TypeScript 维护脚本：根目录 `*.ts` 为入口，`lib/` 放共用工具（args / frontmatter / image-plan / paths），`__tests__/` 放测试。相对导入一律写带 `.ts` 后缀的真文件名，也不能用 enum / namespace / 参数属性这类 `tsconfig.json` 里 `erasableSyntaxOnly` 剥不掉的语法（Bun 能跑，但 tsc 类型检查会拒绝）。
- `editor/` — **本地文章编辑器**（2026-12-13，telegra.ph 风格，只在本地跑、不参与站点部署）：**Next.js 16 + React 19 全栈应用**（`bun run editor` = `next dev editor -p 7331`，一个进程管页面 + API + HMR，本地工具永远 dev 模式、无构建产物）。结构：`app/`（页面 + `app/api/*/route.ts` 路由处理器 + `globals.css`）、`components/`（PostList / Editor / Toggle / ConfirmDialog / ui.ts）、`lib/`（posts / images / gitinfo / md 渲染器 / api-client / types——**框架无关的纯模块**）。历史：先做过 Solid 2.0 + Bun.serve + vite 的组合，同日推倒重来——用户拍板「要单独的全栈程序」，Solid 2.0 与元框架今天没有稳定组合（SolidStart 稳定版只支持 solid 1.x），选了 Next。关键决定：
  - **界面是 Tailwind v4 + Headless UI**（Tailwind Plus 组件质感：rounded + ring-1 ring-black/5 + shadow-sm、slate 中性色 + indigo 主色、`dark:` 走 prefers-color-scheme）：`@tailwindcss/turbopack` 接在 next.config 的 `turbopack.rules`；`globals.css` 里 **`@source` 必须限定 `../app` 与 `../components`**（v4 自动探测会扫全仓库）；Headless UI 只用两处——删除确认是 `ConfirmDialog`（Dialog + 过渡，替换原生 confirm）、开关是 `Toggle`（Switch，注意它**不发** `data-checked` 属性，选中态用条件 className）；共享类常量在 `components/ui.ts`；预览栏排版收在 globals.css 的 `.preview-body`（@apply）
  - **保存管线复用仓库脚本**（`editor/lib/posts.ts`，路由处理器只是薄壳）：校验（`checkTitleAndDate` + description 必填）→ 全字段序列化（未知字段原值保留，aliases / `build: list: never` 不会丢；更深结构显式报错）→ prettier → `rename-posts` 的 `buildReport`/`executePlan` 归一文件名（改日期自动改名 + 旧 URL 进 aliases）——**编辑器写出的文件永远能过 preflight**；`lib/*.ts` 不用任何 Next 专属 API（node: + prettier），vitest 直接可测（`editor/__tests__/`，临时目录全流程跑）
  - lib 模块从 Next 的服务端 bundle 里相对导入 `../../scripts/**`（Turbopack 能打包仓库内 TS，冒烟验证过）；`POST_FILE_RE` 硬校验只管 `content/posts/` 的 `YYYY-MM-DD(-N).md`，防路径穿越；changelog、`_index.md`、旧格式文件都不在管辖内。图片拖拽落到 `static/images/posts/<日期>/`
  - Next 16 要点：`params` 是 **Promise**（路由处理器里 `await params`）；`next dev` 每次会自改 `editor/tsconfig.json`（jsx→react-jsx 等）并生成 `editor/AGENTS.md` / `next-env.d.ts`（AGENTS.md **要提交**，它的注释说提交后树才干净；next-env.d.ts 与 `.next/`、`tsconfig.tsbuildinfo` 已 gitignore）
  - 类型检查三个 tsconfig 各管一摊：根（scripts，@types/node）、themes、`editor/tsconfig.json`（Next 全套，含 `components/lib/__tests__`）
- `site/` — **博客站点的 Next.js 渲染层（2026-12-13 起，Hugo → Next 迁移的落点，当前与 Hugo 并行存在）**：`bun run site:dev`（localhost:3000）/ `site:build`（SSG 构建给自己看；正式部署走 Vercel，Root Directory 设为 `site`）。内容**零迁移**：构建期直接读仓库根 `content/`（`lib/content.ts`，复用 scripts/lib 的 front matter 解析器），URL 口径与 Hugo 一致——slug = 文件名、`trailingSlash: true`、分页 10 篇/页（`/page/N/`、`/posts/page/N/`）、12 篇 draft 与 5 篇私密（`build: list: never`）不进任何输出。关键事实：
  - **渲染管线**（`lib/markdown.ts`）：remark-parse + GFM + remark-emoji（不含 ASCII emoticon）+ rehype-raw（hugo.toml 的 `unsafe = true`）+ rehype-highlight（dracula 类 + CSS 计数器行号，`lineNos=true` 的等价物）+ 自实现图片钩子（lazy/async、image-lost 占位 + title 小字，对应 render-image.html）；`normalizeTables()` 在解析前补齐列数不齐的管道表格（goldmark 宽容、GFM 严格——2020-03-30-2 实测差异点）。**全站审计：209 篇结构指纹与线上 Hugo 逐篇一致**
  - **旧 URL 别名走 `proxy.ts`**：next.config 的 `redirects()` 在 Next 16.5.1 本地实测不生效（routes-manifest 有条目但路由不应用），改为 `tools/gen-alias-map.ts` 构建期扫 front matter aliases 生成 `lib/alias-map.json`（452 条，已提交），proxy 请求期查表 308——语义与 Hugo 别名页一致
  - **浏览器脚本原样平移**：`site/scripts/` = themes/self/assets/ts 的 7 个文件（去掉 particles 两个演示页脚本），`site:build:js`（tsconfig.scripts.json 与主题同配置）编译到 `site/public/js/`，源码与产物都提交；DOM 契约不变（pt-title-config / pt-bg-config / search-config JSON + data-typewriter）
  - 静态资源复制进 `site/public/`（fonts/images/bg/头像/图标，临时与 static/ 双份，Vercel 切换后删 static/）；CSS 四件套复制进 `site/styles/`（fonts.css 的字体 URL 已改根绝对路径），UnoCSS 走 `@unocss/postcss`（globals.css 的 `@unocss` 指令，next.config 配 `turbopack.rules`），uno.config 的主题 token 一字未动
  - P3（待用户完成 Vercel 接入 + DNS 切换后执行）：删 themes/、hugo.toml、static/、assets/fonts.css（迁 site/styles）、deploy.yml 的 Pages 步骤；scripts/build-fonts.ts 的输出路径改指 site/styles
- `hugo.toml` — Hugo 配置（`theme = "self"`）。**RSS 全站关闭**：`[outputs]` 把 `home` 写成 `["HTML", "JSON"]`、并把 `section` / `taxonomy` / `term` 单独钉成 `["HTML"]`（只改 `home` 关不干净 —— Hugo 对这三类页面有自带的 RSS 默认值，`/tags/*/index.xml` 就是这么来的）。
- `package.json` + `bun.lock` — **根任务入口**（2026-10-24 从 `deno.json` 迁来，2026-10-26 短暂用过 Node + pnpm，2026-11-19 迁到 Bun）：`scripts` 里是全部 `bun run x` 任务（与 `bin/*.sh`、CI 共用同一份定义），`devDependencies` 是钉死版本的 `prettier`（3.9.6）、`vitest`（5.0.5）、`typescript`（7.0.2）、`@types/node`，以及**编辑器专用**的 `next`（16.x）+ `react` / `react-dom`（19.x）与 `@types/react` / `@types/react-dom`、`tailwindcss`（v4）+ `@tailwindcss/turbopack`、`@headlessui/react`；`packageManager` 钉着 **bun 1.4.4**。CI 用 `oven-sh/setup-bun` 装同版本，与本地一致；`bun.lock` 必须 vendor 并 `--frozen-lockfile` 安装。`vitest.config.ts` 只做两件事：限定测试目录、把 pool 钉成 `forks`（测试里会 `process.chdir()`，worker 线程下会抛错）。

首次克隆不需要 submodule：`git clone`。

**主题不再跟随上游同步**（2026-10-07 把 `themes/hugo-paper/` 合并进了 `themes/self/`，两个目录的同名文件冲突已在当时解决）。想看上游有没有值得抄的改动，临时 clone 一份对比即可（`git clone --depth 1 https://github.com/nanxiaobei/hugo-paper.git /tmp/hp-clone`），需要的话直接把改动落在这个主题的对应文件里。

推送到 `master` 即触发 `.github/workflows/deploy.yml` 自动部署（部署前会先跑一遍 `bin/*.sh`）。

## 构建、测试与开发命令

本地需要 Bun 1.4+（<https://bun.sh> 一键安装）；克隆后先 `bun install` 一次，`bin/*.sh` 的单测与格式化步骤依赖它。

```bash
hugo server -D                    # 本地预览（含草稿）
hugo --minify                     # 生产构建到 public/

bun install                       # 装根依赖（prettier / vitest / @types/node）
bun run test                      # 跑 scripts/__tests__/ 下全部测试
bun run typecheck                 # tsc --noEmit（已接进 preflight 与 test.sh）
bun run build                     # tsc（主题 TS → JS）+ hugo --minify（部署用；本地预览用 hugo server -D）
bun run build:js                  # 只编主题脚本：assets/ts/*.ts → assets/js/*.js
bun run build-css                 # 重建 CSS 产物 uno.css + 指纹（CI 不跑）
bun run validate-posts            # 校验 front matter
bun run check-dead-links          # 检查外链死链（拆成「真死链 / 没能验证 / 已归档」三栏）
bun run rename-posts-dry          # 预览文章改名
bun run optimize-images-dry       # 预览图片转换（不写盘、不装 sharp）
bun run optimize-images           # 把 assets/src/ 的原图转成 static/ 的发布图
bun run build-fonts-dry           # 预览字体分包（不写盘、不装 cn-font-split）
bun run build-fonts               # 像素字体源 → static/fonts/ 分包 + assets/fonts.css
bun run format-markdown-check     # 检查 Markdown 格式（不写入）
bun run format-markdown           # 写入式格式化（CI 推送后自动跑）
bun run editor                    # 本地文章编辑器（Next.js dev，localhost:7331，页面+API+HMR 一个进程）
bun run site:dev                  # 博客站点 Next 渲染层（localhost:3000；Hugo → Next 迁移目标）
bun run site:build                # 站点 SSG 构建（本地验证；正式部署由 Vercel 执行）
bun run site:build:js             # 站点浏览器脚本编译（site/scripts → site/public/js）
```

## CI 与本地检查（`bin/`）

**设计原则：YAML 只做 YAML 该做的事** —— 触发条件、`permissions`、`environment`、第三方 action、工具链安装、`concurrency`；所有逻辑都写进 `bin/*.sh` 或 `scripts/*.ts`。改 CI 行为 = 改脚本，而本地跑同一条命令（`./bin/x.sh` 或 `bun run x`）就能复现 CI 的结果。

```bash
./bin/preflight.sh                   # 只读：CI 会跑的那五道检查，本地跑一遍就知道 CI 会不会绿
./bin/preflight.sh --fix             # 就地修（文件名 + Markdown 格式），CI 里用这个
./bin/install-hooks.sh               # 装一次 pre-commit / pre-push hook（core.hooksPath=bin/hooks）
./bin/artifacts.sh check             # 图片 / CSS / JS 产物是否齐全且新鲜
./bin/artifacts.sh check --rebuild   # 额外重编译 CSS 并逐字节比对（需要 bun + 主题 node_modules）
./bin/test.sh                        # shell 语法检查 + tsc 类型检查 + vitest 单测
bun run build                      # tsc 编主题脚本 + hugo --minify
./bin/build-css.sh                   # UnoCSS：bun install --frozen-lockfile → unocss → uno.css + 指纹（幂等）
bun run check-dead-links           # 死链检查（本地默认严格、CI 只出 warning 不挡部署；--soft / --strict 可覆盖）
#   死链只算「确实打不开」的；403/429/451 与反爬域名（baike.baidu.com）下的任何响应都归「没能验证」，
#   正文里已注明失效的链接写进 scripts/check-dead-links.ts 的 ARCHIVED_URLS（连请求都不发，有测试守着）
```

- **`preflight.sh` 的六步**：① 文章文件名（`rename-posts --check`）② Markdown 格式（prettier）③ front matter 校验 ④ 类型检查（`tsc --noEmit`，三个项目：`scripts/**`、`themes/self/assets/ts/**`、`editor/`（Next 应用全套））⑤ 单测（vitest）⑥ 构建产物新鲜度（图片 / CSS / JS）。任一步失败都会汇总到最后一行，退出码非零即「CI 会红」。
- **产物新鲜度靠指纹，不靠 mtime**：`themes/self/assets/uno.css.sha256` 记的是「CSS 产物 + 主题目录全部源文件」的 sha256（sha256sum 格式，故意不用 JSON）。CI 不跑 build-css，它靠这份指纹发现「改了模板 / uno.config.ts 却忘了重建」。图片产物缺了则直接硬失败（提示跑 `bun run optimize-images`）。JS 产物走「重新编译到临时目录逐字节比对」（tsc 很快，每次都比）。
- 改了 `themes/self/` 里影响 CSS 的内容（模板里的类名、`uno.config.ts`）后跑 `bun run build-css`，**产物 `assets/uno.css` 与指纹 `assets/uno.css.sha256` 一起提交**（改 `app.css` / `custom.css` 不改变 `uno.css`，但指纹覆盖整个主题目录，仍要重跑一次让它重新 stamp）。
- 改了 `themes/self/assets/ts/**` 后跑 `bun run build:js`，**`assets/js/*.js` 与 ts 源码一起提交**；指纹覆盖整个主题目录，所以顺带也要 `bun run build-css` 重新 stamp。`./bin/artifacts.sh check` 会把 ts 重新编译到临时目录逐字节比对，忘了 build:js 会直接失败。
- 四个 workflow 都只剩这一层壳：`deploy.yml`（`preflight --fix` → `bun run build` → 上传 Pages → `publish-autofix.sh` 把修复提交回仓库）、`test-scripts.yml`、`validate-posts.yml`、`check-dead-links.yml`。

## 编码与命名规范

- TypeScript 脚本使用 2 空格缩进；由 `bun run` 调起、`bun` 直接执行（Bun 原生跑 TS），脚本零第三方依赖（只用 `node:` 内置 API）；仓库根的 `node_modules` 只装 prettier / vitest / typescript / @types/node。类型检查由 `bun run typecheck`（`tsc --noEmit`）负责，已接进 `bin/test.sh` 与 `bin/preflight.sh` 的 ④；`tsconfig.json` 同时服务编辑器（`noEmit` + `allowImportingTsExtensions` + `erasableSyntaxOnly` + `noUncheckedIndexedAccess`），TypeScript 7 是 Go 原生编译器，全项目不到 0.3s。
- Markdown 由 Prettier 3 格式化（钉在根 `package.json` 的 devDependencies，`3.9.6`；先 `bun install`），仓库无本地 Prettier 配置，沿用默认；`deploy.yml` 推送后会自动调用 `bun run format-markdown`。
- 文章文件名：`YYYY-MM-DD.md`（只有日期，与 changelog 同款；同一天多篇时其余加 `-2`、`-3` 后缀，按「时刻 → title → 内容 hash」排序定名）。文件名只由 front matter 的 `date` 决定，正文 / 标题改动都**不会**再触发改名（只有改日期才会）；脚本会自动把旧 URL 追加进该篇的 `aliases`（幂等），**别名不要手删**，否则旧链接 404。2026-11-19 起从旧的 `YYYYMMDD-标题-hash` 格式整体迁移过一次，历史 URL 全部在 aliases 里保活。
- Front matter 必填：`title`、`date`、`description`；无封面字段（cover 系统已删）。`description` 现在只喂 OG / Twitter 卡片与 schema（`og:description` / `twitter:description` / `itemprop=description`，来自 `_internal/*.html`），**不再**生成 `<meta name="description">`（那行已从 `head.html` 删除）。
- 背景图 / 头像：**原图放 `assets/src/`，发布图放 `static/`**。背景 cutouts 是 `assets/src/bg/*.png`（PNG 已用 `@imgly/background-removal-node` 预切），跑 `bun run optimize-images` 生成 `static/bg/*.avif`（640px q45，`--format webp` 可切 WebP）；头像是 `assets/src/avatar/avatar.jpg` → `static/avatar.webp`（192px，固定 WebP）。新增/删除图片会在待机屏保和 `/particles/` 自动生效（两处都靠 `readDir "static/bg"` 发现 `.avif` / `.webp`）。
- 文章内联图片：外链图床（Gitee / imgkr / idanmu）会烂掉，**原图丢了就换成 `static/images/image-lost.svg` 占位**，markdown 写成 `![alt](/images/image-lost.svg "原托管方 + 暂缺原因")`（`title` 由 `render-image.html` 渲染成图下小字）；新图建议放 `static/images/posts/<slug>/` 并提交进仓库。
- **碰过 `assets/src/**` 就必须重跑 `bun run optimize-images` 并提交产物**：CI 不跑图片转换，忘了就发布会陈旧/缺失的图。
- **CSS 管线（UnoCSS）**：`themes/self/assets/uno.css` 是 `unocss` CLI 的产物（reset + 主题变量 + typography + 工具类），不要手改；改模板类名 / `uno.config.ts` 后跑 `bun run build-css` 并提交 `uno.css` + `uno.css.sha256`（幂等，可反复跑）。搜索建议：预设与扫描范围在 `themes/self/uno.config.ts`，主题自己的规则在 `themes/self/assets/app.css`（普通 CSS，无 `@apply`），站点自有样式全在 `themes/self/assets/custom.css`。
- **待机屏保（2026-10-20 重做）**：`assets/js/page-bg.js` 从页面加载起计时，**24 秒没有任何输入**就进入待机；22 秒时先解码一张图，24 秒到点再合成、`build()`、组装。
  - **范围**：固定定位的**视口层**（`position:fixed; inset:0; z-index:100`），不是整个滚动文档 —— 按文档高度铺 2px 网格会到几十万粒子 / 几十 MB framebuffer。`page-bg` 自身是半透明底色 + `backdrop-filter` 毛玻璃（暗色单独 tint），所以正文仍然透出来，粒子间隙看到的是原页面而不是第二张图。
  - **2px 网格的预算**：backing store 用 CSS px、**不乘 dpr**，总像素上限 1.5MP；1440×900 是 720×450 = 324,000 个格子，但图是透明底 cutout，只有人物覆盖的格子会变成粒子（实测 5.3–7.4 万颗 @1440×900，随图不同），5.2MB/帧、30fps ≈ 156MB/s（旧徽标 60fps 约 138MB/s，同一量级）。屏幕太大时 `blockCss = max(2, sqrt(视口面积 / 400000))` 自动放大，且 backing 缩放后 step 会取整（1920 约 2.3px，2560 约 3.0px，4K 约 4.6px）；`maxParticles` 180k 只是引擎安全阀。
  - **构图**：`compose()` 只把 cutout 按 contain 画到**透明**画布上（不画底、不做 tint），引擎按 alpha > 128 采样，所以人物之外一个粒子都没有；合成图与画布同尺寸 ⇒ `fit` 1:1、`step=size`、目标位是整数，2px 方块严格平铺、没有白线。
  - **毛玻璃**：`.page-bg` 用 `color-mix(in srgb, var(--bg) 55%, transparent)` + `backdrop-filter: blur(10px) saturate(0.92)`；暗色 `#0b0b0b/55%`，手机降到 6px。canvas 背景全透明，`putImageData` 只覆盖人物像素，原博客内容从缝隙里透出来。
  - **组装**：Rust 的 `assemble_on(frames)` 按 `hash01(i)` 在 `assembleMs`（默认 1200ms）内随机放行；未放行的粒子**既不跑弹簧也不画**，放行后从 `build()` 撒好的远处（spread 2.4×画布）飞回目标位。`tick()` 在窗口内恒返回 1（单测 `assemble_gate_releases_by_hash_and_keeps_tick_reporting_motion` 守这条）。
  - **30Hz 固定步长**：rAF 只负责攒时间，攒够 1/30s 才调一次 `tick()`；60Hz / 120Hz 屏上组装时长一致，也把整屏 `putImageData` 压在 150–180MB/s。`float_on` 让 `tick()` 恒返回 1，所以画面持续跑 30Hz；淡入淡出结束、切后台或退出才停。
  - **漂浮 / 散开场**：`sizeRatio` 0.55 → 2px 网格里是 1px 方块 + 1px 缝隙；`floatAmp` 0.6 / `floatPeriod` 6000ms 让每颗粒子持续漂浮。鼠标经过时 `pointer_set(x, y, 240, 7)` 打开一个径向斥力场：半径内粒子按「目标位到指针的距离」受到每帧冲量（中心最强、半径处归零），从指针下方**散开**而不是淡出，alpha 始终 255；每颗粒子再叠一点索引哈希的力度 / 切向抖动（0.55–1.45 ×、±0.35 rad），边缘因此是蓬松的云而不是整齐的环；平衡位移约 `12.5 × scatterPower × jitter` 设备 px。指针移开 / 离开窗口时 `pointer_clear()`，弹簧把它们送回目标位。粒子从未删除，所以恢复后就是原图。
  - **退出**：**点击 / 按键**才 `exit()` 淡出（`hideMs()` 读 CSS 的 0.55s）；`pointermove` 只推开 / 散开粒子、不关闭；`wheel` / `touchmove` 被 wake 层吞掉，也不关闭。第一次点击的 `click` 由 capture 监听吞掉，避免误点链接。`keydown` 只拦普通键，组合键 / F5 / F12 交给浏览器。**每页只进一次**（`done`）；切后台停表，回来重新计 24s。
  - **降级**：`html[data-pt-engine]` = `waiting` / `prewarm` / `wasm` / `floating` / `settled` / `reduced` / `error` / `save-data`。`prefers-reduced-motion` 不启动引擎，24s 后淡入静态合成图；`saveData` 直接不进入；无 JS / 脚本缺失 → 页面完全不受影响（**没有 `<img>` 兜底**，也不再付首屏 50KB 图片）。
  - **调试**：`?pt-bg=now` 跳过 24 秒等待；`html[data-pt-particles]` / `html[data-pt-block]` / `html[data-pt-size]` 记录实际粒子数、采样步长与粒子边长（2px 网格下确认没被 `maxParticles` 推粗）。
  - **旧徽标已删**：`at-bottom`、`pt-bg-ready` / `pt-bg-photo`、双击切图、`<img>` 兜底、`wipe_on` 逐行显现、`float` / `ripple` 待机都不再被站点使用。引擎里 `wipe_on` / `float_on` / `ripple_on` 仍保留（`/particles/` 目前只用 `settle()`，以后可复用）；新增的 `assemble_on` 是屏保专用。

## 测试指南

- 框架：`vitest`（`bun run test` 运行，配置见根 `vitest.config.ts`），测试位于 `scripts/__tests__/*.test.ts` 与 `editor/__tests__/*.test.ts`。
- 断言直接用 vitest 的 `expect`，mock 用 `vi`；共享工具只剩 `temp-dir.ts`（`inTempDir` 会 `process.chdir()`，所以 pool 必须是 `forks`）。
- 新脚本须配套 `*.test.ts`；CI 通过 `.github/workflows/test-scripts.yml` 自动跑。

## 提交与 PR 规范

- 提交信息遵循 Conventional Commits，可选作用域：`chore(rename):`、`feat(seo):`、`ci(deploy):`、`chore(format):`、`chore(taxonomies):`、`docs(changelog):` 等。
- PR 目标分支为 `master`，描述需写清改动范围、关联任务，以及对 front matter / 工作流 / override 文件的潜在影响。
- 推送前跑一遍 `./bin/preflight.sh`（只读，等价于 CI 的检查；装了 `./bin/install-hooks.sh` 后 push 会自动跑）；不要提交 `public/` 或临时文件。
- **碰过 CSS 源就必须重新生成**：改了任何模板里的 class 或 `themes/self/uno.config.ts`，推送前跑 `bun run build-css`，把 `themes/self/assets/uno.css` 与 `themes/self/assets/uno.css.sha256` 一起提交。CI 不跑 build-css，`./bin/artifacts.sh check` 是唯一能逮住陈旧的关卡（本地用 `--rebuild` 做最强校验）。
- **推送前必须先检查远端是否有新提交**：`git fetch origin && git log HEAD..origin/master --oneline`；如果有新提交（例如 CI bot 的 `chore: auto-fix content` —— 它在 `deploy.yml` 里把改名的文章 / 格式化后的 Markdown 提交回来），必须先 rebase / merge 解决冲突再 push，避免推送时与远端历史分叉、需要 `--force` 才能推上去。`--force-with-lease` 仍是 rebase 后的合规选项，但**能避免就避免**。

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
