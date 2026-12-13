/** 全站脚本链（顺序即依赖顺序）：
 *  loader      尽早移除加载遮罩
 *  pt-wasm     共享工具层（幂等）
 *  pt-engine   粒子引擎工厂
 *  home-title  首页 hero（无 .home-title / pt-title-config 时安静退出）
 *  page-bg     待机屏保（layout 全页存在）
 *  search      搜索页过滤（无 search-config 时安静退出）
 *  typewriter  打字机（无 data-typewriter 时安静退出） */
export const SITE_SCRIPTS = [
  '/js/loader.js',
  '/js/pt-wasm.js',
  '/js/pt-engine.js',
  '/js/home-title.js',
  '/js/page-bg.js',
  '/js/search.js',
  '/js/typewriter.js',
];
