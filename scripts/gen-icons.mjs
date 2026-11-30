// Generates PWA icons (192, 512, maskable 512, apple-touch 180) and favicon.svg from one SVG source.
// Run: node scripts/gen-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const mark = (pad) => `
  <g transform="translate(${pad} ${pad}) scale(${(512 - pad * 2) / 512})">
    <path d="M150 300 a106 106 0 0 1 212 0 z" fill="#ffffff"/>
    <rect x="128" y="300" width="256" height="26" rx="13" fill="#ffffff"/>
    <circle cx="256" cy="180" r="14" fill="#ffffff"/>
    <rect x="236" y="186" width="40" height="18" rx="6" fill="#ffffff"/>
    <path d="M160 360 h192" stroke="#F59E0B" stroke-width="18" stroke-linecap="round"/>
  </g>`;

const icon = (size, { maskable = false, rounded = true } = {}) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563EB"/><stop offset="1" stop-color="#1D4ED8"/></linearGradient>
  </defs>
  <rect width="512" height="512" rx="${maskable || !rounded ? 0 : 112}" fill="url(#g)"/>
  ${mark(maskable ? 96 : 40)}
</svg>`;

mkdirSync('public/icons', { recursive: true });
const png = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
writeFileSync('public/icons/pwa-192.png', png(icon(192), 192));
writeFileSync('public/icons/pwa-512.png', png(icon(512), 512));
writeFileSync('public/icons/maskable-512.png', png(icon(512, { maskable: true }), 512));
writeFileSync('public/icons/apple-touch-icon.png', png(icon(180, { rounded: false }), 180));
writeFileSync('public/favicon.svg', icon(64).trim());
console.log('icons written');
