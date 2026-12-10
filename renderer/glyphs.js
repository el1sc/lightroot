'use strict';
// Own line glyphs in a Zonai-like idiom (circles, spirals, notched rings, angular cuts). No game assets.
window.GLYPHS = {
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 5.5a6.5 6.5 0 1 1-6.1 4.3"/><path d="M12 9a3 3 0 1 1-2.8 2"/><circle cx="12" cy="12" r=".9" class="fill"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><path d="M13 4.5l2 2.5-2 2.5M9 14.5l-2 2.5 2 2.5"/><path d="M4 12h16" class="faint"/></svg>',
  saves: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V8.5a6 6 0 0 1 12 0V21z"/><path d="M9 13h6M9 16.5h6" class="faint"/><circle cx="12" cy="8.8" r="1.6"/></svg>',
  build: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><path d="M12 7.5v4.5l4 2.3M12 12l-4 2.3"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>',
  cross: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5V18a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-8L9.5 5.5h-5a1 1 0 0 0-1 1z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 7l5 5-5 5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  // stacked plates, the top one whole: the load order
  mods: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l8 4.2-8 4.2-8-4.2z"/><path d="M4 12l8 4.2 8-4.2" class="faint"/><path d="M4 16.3l8 4.2 8-4.2"/><circle cx="12" cy="7.7" r=".9" class="fill"/></svg>',
  // a folded sheet with a ringed mark
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.2L9 4l6 2.2L20.5 4v13.8L15 20l-6-2.2-5.5 2.2z"/><path d="M9 4v13.8M15 6.2V20" class="faint"/><circle cx="12" cy="11" r="2.2"/></svg>',
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5l1.2 1.2L9 7.9 7.8 6.7zM15 5.5l1.2 1.2L15 7.9l-1.2-1.2zM9 10.8l1.2 1.2L9 13.2 7.8 12zM15 10.8l1.2 1.2-1.2 1.2-1.2-1.2zM9 16.1l1.2 1.2L9 18.5l-1.2-1.2zM15 16.1l1.2 1.2-1.2 1.2-1.2-1.2z"/></svg>',
  // Discord's logo (Simple Icons, CC0), filled
  discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189z"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  fit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 14.5L12 9l5.5 5.5"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 9.5L12 15l5.5-5.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/><path d="M10.5 11v5.5M13.5 11v5.5" class="faint"/></svg>'
};

// The ring of the start page: a notched outer band, a segmented middle band and a spiral core.
window.RING = (() => {
  const c = 300, ticks = [], segs = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const long = i % 6 === 0;
    const r1 = 268, r2 = long ? 250 : 260;
    ticks.push(`<line x1="${(c + r1 * Math.cos(a)).toFixed(1)}" y1="${(c + r1 * Math.sin(a)).toFixed(1)}" x2="${(c + r2 * Math.cos(a)).toFixed(1)}" y2="${(c + r2 * Math.sin(a)).toFixed(1)}"/>`);
  }
  const arc = (r, a0, a1) => {
    const p = (a) => `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`;
    return `M${p(a0)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`;
  };
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2 + 0.06, a1 = ((i + 1) / 12) * Math.PI * 2 - 0.06;
    segs.push(`<path d="${arc(205, a0, a1)}"/>`);
  }
  const cuts = [];
  for (let i = 0; i < 3; i++) {
    const a0 = (i / 3) * Math.PI * 2 + 0.3, a1 = a0 + Math.PI * 2 / 3 - 0.6;
    cuts.push(`<path d="${arc(150, a0, a1)}"/>`);
  }
  // spiral core: a polyline of a logarithmic spiral
  const sp = [];
  for (let t = 0; t <= 4.2 * Math.PI; t += 0.08) {
    const r = 9 * Math.exp(0.155 * t);
    sp.push(`${(c + r * Math.cos(t - 1.2)).toFixed(1)},${(c + r * Math.sin(t - 1.2)).toFixed(1)}`);
  }
  return `<svg class="ring" viewBox="0 0 600 600" aria-hidden="true">
    <defs>
      <radialGradient id="ringGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#7fd6b9" stop-opacity=".22"/>
        <stop offset=".55" stop-color="#7fd6b9" stop-opacity=".05"/>
        <stop offset="1" stop-color="#7fd6b9" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="300" cy="300" r="290" fill="url(#ringGlow)" class="ring-glow"/>
    <g class="ring-outer">
      <circle cx="300" cy="300" r="276"/>
      <circle cx="300" cy="300" r="243" class="thin"/>
      <g class="ticks">${ticks.join('')}</g>
    </g>
    <g class="ring-mid">${segs.join('')}</g>
    <g class="ring-cut">${cuts.join('')}</g>
    <g class="ring-core">
      <circle cx="300" cy="300" r="112" class="thin"/>
      <polyline points="${sp.join(' ')}"/>
      <circle cx="300" cy="300" r="5" class="dot"/>
    </g>
  </svg>`;
})();
