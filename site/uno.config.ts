/*
 * 站点 UnoCSS 配置（自 themes/self/uno.config.ts 平移）。
 *
 * 差异只有扫描范围：Hugo 时代扫 layouts/**，现在扫本目录的 app/ 与
 * components/（React 组件里的类名）。预设与主题 token 一字未动，保证
 * 视觉零漂移；`@unocss/postcss` 在 next build/dev 里按需生成，不再有
 * 独立的 build-css CLI 步骤。
 */
import presetWind4 from '@unocss/preset-wind4';
import presetTypography from '@unocss/preset-typography';

export default {
  presets: [presetWind4(), presetTypography()],
  /*
   * Anthropic 的官方配色（2026-10-24）：纸面 ivory #f0eee6 · 正文 ink
   * #191919 · 强调 clay #d97757。覆盖 black / white 让 text-black、
   * bg-black/[3%] 这类工具类一起换成暖色。与 --bg（页面底色）是两层。
   */
  theme: {
    colors: {
      black: '#191919',
      white: '#f0eee6',
      clay: '#d97757',
    },
  },
  content: {
    filesystem: ['app/**/*.tsx', 'components/**/*.tsx'],
  },
};
