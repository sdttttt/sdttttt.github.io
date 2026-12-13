/**
 * 首页 hero 粒子标题（home-title.html 平移）：真实文字 + 绝对定位 canvas +
 * pt-title-config JSON；三个 defer 脚本（pt-wasm → pt-engine → home-title，
 * defer 保序）。只在首页第 1 页渲染。字体栈 / 交叉淡入由 custom.css 的
 * .home-title 负责，JS 从 computed style 读字体与颜色。
 */

const TITLE_CONFIG = {
  pitchCss: 1.5,
  sizeRatio: 0.8,
  maxParticles: 60000,
  dprCap: 2,
  ink: 0.6,
  waveAmpX: 0.8,
  waveAmpY: 2.2,
  wavelength: 140,
  jitter: 1.0,
  sizeJitter: 0.45,
  wobbleAmpX: 0.6,
  wobbleAmpY: 0.9,
  wavePeriod: 4200,
};

export function HomeTitle() {
  return (
    <>
      <h1 className="home-title">
        <span className="home-title__text">海边</span>
        <canvas className="home-title__canvas" aria-hidden="true" />
      </h1>
      <script
        id="pt-title-config"
        type="application/json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(TITLE_CONFIG) }}
      />
      <script defer src="/js/pt-wasm.js" />
      <script defer src="/js/pt-engine.js" />
      <script defer src="/js/home-title.js" />
    </>
  );
}
