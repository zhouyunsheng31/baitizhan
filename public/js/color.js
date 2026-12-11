/* 百题斩 · Material 3 Expressive 配色引擎
   用 OKLCH 从一颗「种子色」生成整套 M3 色调面板（tone 0-100），
   支持 Material You 式多主题 + 明暗双模式。 */
(function (global) {
  'use strict';

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /** OKLCH -> sRGB（0-255） */
  function oklchToRgb(L, C, H) {
    const h = (H * Math.PI) / 180;
    const a = C * Math.cos(h);
    const b = C * Math.sin(h);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;

    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;

    let r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    let g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    let bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

    const gamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
    r = clamp(gamma(r), 0, 1);
    g = clamp(gamma(g), 0, 1);
    bl = clamp(gamma(bl), 0, 1);

    return [
      Math.round(clamp(r, 0, 1) * 255),
      Math.round(clamp(g, 0, 1) * 255),
      Math.round(clamp(bl, 0, 1) * 255),
    ];
  }

  const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

  /** 亮度越高（或越低）饱和度越收敛，避免色域溢出 */
  function chromaAt(tone, base) {
    const t = clamp((tone - 2) / 96, 0, 1);
    return base * Math.pow(Math.sin(Math.PI * t), 0.55);
  }

  const toneOf = (tone) => tone / 100;

  function palette(seed, chroma, dark) {
    const hue = seed;
    const secHue = hue + 24;
    const terHue = hue - 62;
    const errHue = 25;

    const c = (tone, h, ch) => hex(oklchToRgb(toneOf(tone), chromaAt(tone, ch), h));

    if (!dark) {
      return {
        primary: c(40, hue, chroma),
        'on-primary': c(100, hue, chroma * 0.2),
        'primary-container': c(90, hue, chroma),
        'on-primary-container': c(10, hue, chroma),
        'inverse-primary': c(80, hue, chroma),

        secondary: c(40, secHue, chroma * 0.62),
        'on-secondary': c(100, secHue, chroma * 0.2),
        'secondary-container': c(90, secHue, chroma * 0.7),
        'on-secondary-container': c(10, secHue, chroma * 0.7),

        tertiary: c(40, terHue, chroma * 0.78),
        'on-tertiary': c(100, terHue, chroma * 0.2),
        'tertiary-container': c(90, terHue, chroma * 0.8),
        'on-tertiary-container': c(10, terHue, chroma * 0.8),

        error: c(40, errHue, 0.19),
        'on-error': c(100, errHue, 0.1),
        'error-container': c(90, errHue, 0.19),
        'on-error-container': c(10, errHue, 0.19),

        surface: c(98, hue, 0.008),
        'surface-dim': c(87, hue, 0.008),
        'surface-bright': c(98, hue, 0.008),
        'surface-container-lowest': c(100, hue, 0.004),
        'surface-container-low': c(96, hue, 0.008),
        'surface-container': c(94, hue, 0.01),
        'surface-container-high': c(92, hue, 0.012),
        'surface-container-highest': c(90, hue, 0.014),
        'on-surface': c(10, hue, 0.012),
        'on-surface-variant': c(30, hue, 0.03),
        'outline': c(50, hue, 0.035),
        'outline-variant': c(80, hue, 0.028),
        'inverse-surface': c(20, hue, 0.012),
        'inverse-on-surface': c(95, hue, 0.012),
        shadow: '#000000',
        scrim: '#000000',
        'primary-fixed': c(90, hue, chroma),
        'primary-fixed-dim': c(80, hue, chroma),
        'on-primary-fixed': c(10, hue, chroma),
        'on-primary-fixed-variant': c(30, hue, chroma),
      };
    }

    return {
      primary: c(80, hue, chroma),
      'on-primary': c(20, hue, chroma),
      'primary-container': c(30, hue, chroma),
      'on-primary-container': c(90, hue, chroma),
      'inverse-primary': c(40, hue, chroma),

      secondary: c(80, secHue, chroma * 0.62),
      'on-secondary': c(20, secHue, chroma * 0.2),
      'secondary-container': c(30, secHue, chroma * 0.7),
      'on-secondary-container': c(90, secHue, chroma * 0.7),

      tertiary: c(80, terHue, chroma * 0.78),
      'on-tertiary': c(20, terHue, chroma * 0.2),
      'tertiary-container': c(30, terHue, chroma * 0.8),
      'on-tertiary-container': c(90, terHue, chroma * 0.8),

      error: c(80, errHue, 0.19),
      'on-error': c(20, errHue, 0.1),
      'error-container': c(30, errHue, 0.19),
      'on-error-container': c(90, errHue, 0.19),

      surface: c(6, hue, 0.008),
      'surface-dim': c(6, hue, 0.008),
      'surface-bright': c(24, hue, 0.01),
      'surface-container-lowest': c(4, hue, 0.006),
      'surface-container-low': c(10, hue, 0.008),
      'surface-container': c(12, hue, 0.01),
      'surface-container-high': c(17, hue, 0.012),
      'surface-container-highest': c(22, hue, 0.014),
      'on-surface': c(90, hue, 0.012),
      'on-surface-variant': c(80, hue, 0.03),
      'outline': c(60, hue, 0.035),
      'outline-variant': c(30, hue, 0.028),
      'inverse-surface': c(90, hue, 0.012),
      'inverse-on-surface': c(20, hue, 0.012),
      shadow: '#000000',
      scrim: '#000000',
      'primary-fixed': c(30, hue, chroma),
      'primary-fixed-dim': c(40, hue, chroma),
      'on-primary-fixed': c(90, hue, chroma),
      'on-primary-fixed-variant': c(70, hue, chroma),
    };
  }

  /** 内置主题种子 */
  const THEMES = [
    { id: 'indigo', name: '靛蓝', hue: 262, chroma: 0.17 },
    { id: 'ocean', name: '海盐', hue: 218, chroma: 0.13 },
    { id: 'teal', name: '青瓷', hue: 172, chroma: 0.09 },
    { id: 'forest', name: '林间', hue: 148, chroma: 0.11 },
    { id: 'amber', name: '琥珀', hue: 72, chroma: 0.14 },
    { id: 'lava', name: '熔岩', hue: 42, chroma: 0.17 },
    { id: 'rose', name: '蔷薇', hue: 12, chroma: 0.15 },
    { id: 'sakura', name: '樱粉', hue: 348, chroma: 0.11 },
    { id: 'violet', name: '紫藤', hue: 312, chroma: 0.16 },
    { id: 'graphite', name: '石墨', hue: 255, chroma: 0.02 },
  ];

  function apply(themeId, dark) {
    const theme = THEMES.find((t) => t.id === themeId) || THEMES[0];
    const pal = palette(theme.hue, theme.chroma, dark);
    const root = document.documentElement;
    Object.keys(pal).forEach((k) => root.style.setProperty(`--md-sys-color-${k}`, pal[k]));
    root.dataset.theme = theme.id;
    root.dataset.mode = dark ? 'dark' : 'light';
    root.style.colorScheme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', pal.surface);
    return theme;
  }

  global.BTZColor = { THEMES, apply, palette, oklchToRgb };
})(window);
