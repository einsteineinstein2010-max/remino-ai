// Preview frames of the v0.24 intro (same numbers as mobile/src/Intro.js), rendered as stills.
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const A = '/home/claude/remino-ai/mobile/assets';
const SW = 360, SH = 780, M = 180, top = 28;
const LEN = { stem: 480, ring: 943, leg: 252 };
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const outC = (x) => 1 - Math.pow(1 - x, 3);
const p = (t, d, dur, e = (x) => x) => e(clamp((t - d) / dur));
const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(A, f)).toString('base64');
const HANDS = b64('intro-hands.png'), SPARK = b64('intro-spark.png');

function frame(t, exit = 0) {
  const wash = p(t, 0, 260), stem = p(t, 80, 320, ease), ring = p(t, 320, 520, ease), leg = p(t, 760, 260, outC);
  const hands = p(t, 880, 380, outC), spark = Math.min(1.15, p(t, 1000, 340, outC) * 1.15) / (p(t, 1000, 340) >= 1 ? 1.15 : 1);
  const lock = p(t, 1380, 460, ease), word = p(t, 1700, 380, outC);
  const out = ease(exit);
  const logoX = -97 * lock, logoS = 1 - 0.42 * lock, wordX = -210 * (1 - word);
  const lockupW = 0.565 * M * 0.58 + 10 + 180;
  const gx = (20 + lockupW * 0.7 / 2 - SW / 2) * out, gy = (top + 34 - SH / 2) * out, gs = 1 - 0.3 * out;
  const go = out < 0.55 ? 1 : 1 - (out - 0.55) / 0.45;
  const cy = -SH * out;
  const s = M / 1024;
  const logo = `
    <g transform="translate(${SW / 2 + logoX} ${SH / 2}) scale(${logoS}) translate(${-M / 2} ${-M / 2})">
      <g transform="scale(${s}) translate(-30 34)" fill="none" stroke="#fff" stroke-width="92" stroke-linecap="round">
        ${stem > 0 ? `<path d="M 320 290 L 320 770" stroke-dasharray="${LEN.stem} ${LEN.stem}" stroke-dashoffset="${LEN.stem * (1 - stem)}"/>` : ''}
        ${ring > 0 ? `<path d="M 320 440 A 150 150 0 1 1 620 440 A 150 150 0 1 1 320 440" stroke-linecap="butt" stroke-dasharray="${LEN.ring} ${LEN.ring}" stroke-dashoffset="${LEN.ring * (1 - ring)}"/>` : ''}
        ${leg > 0 ? `<path d="M 480 590 L 655 770" stroke-dasharray="${LEN.leg} ${LEN.leg}" stroke-dashoffset="${LEN.leg * (1 - leg)}"/>` : ''}
      </g>
      <g opacity="${hands}" transform="translate(${-0.0703 * M + M / 2} ${-0.0371 * M + M / 2}) rotate(${-360 * (1 - hands)}) translate(${-M / 2} ${-M / 2})"><image href="${HANDS}" width="${M}" height="${M}"/></g>
      <g transform="translate(${0.2129 * M + M / 2} ${-0.208 * M + M / 2}) scale(${spark}) rotate(${-90 * (1 - Math.min(spark, 1))}) translate(${-M / 2} ${-M / 2})"><image href="${SPARK}" width="${M}" height="${M}"/></g>
    </g>`;
  const wordSvg = `
    <clipPath id="c"><rect x="${SW / 2 - 56}" y="${SH / 2 - 26}" width="210" height="52"/></clipPath>
    <g clip-path="url(#c)"><text x="${SW / 2 - 56 + wordX}" y="${SH / 2 + 12}" font-family="Poppins" font-weight="700" font-size="34" fill="#fff">Remino <tspan fill="#FFD966">AI</tspan></text></g>`;
  const app = `<rect width="${SW}" height="${SH}" fill="#FFF4E6"/>
    <rect x="18" y="${top + 14}" width="40" height="40" rx="9" fill="#4B3CC8"/>
    <text x="68" y="${top + 42}" font-family="Poppins" font-weight="700" font-size="22" fill="#8A4B08">Remino AI</text>
    <rect x="18" y="${top + 80}" width="${SW - 36}" height="200" rx="26" fill="#F5C27A"/>
    <text x="38" y="${top + 128}" font-family="Poppins" font-weight="700" font-size="24" fill="#1A1A1A">Good evening</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${SW}" height="${SH}">
    <defs><linearGradient id="g" x1="0" y1="0.3" x2="1" y2="0.7"><stop offset="0" stop-color="#4B3CC8"/><stop offset="0.5" stop-color="#7046DC"/><stop offset="1" stop-color="#A64FD6"/></linearGradient></defs>
    ${app}
    <g transform="translate(0 ${cy})"><rect width="${SW}" height="${SH}" fill="#4B3CC8"/><rect width="${SW}" height="${SH}" fill="url(#g)" opacity="${wash}"/></g>
    <g opacity="${go}" transform="translate(${SW / 2 + gx} ${SH / 2 + gy}) scale(${gs}) translate(${-SW / 2} ${-SH / 2})">${wordSvg}${logo}</g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

(async () => {
  const shots = [[150, 0], [450, 0], [800, 0], [1100, 0], [1650, 0], [1850, 0], [2300, 0], [2450, 0.45]];
  const bufs = await Promise.all(shots.map(([t, e]) => frame(t, e)));
  const scale = 0.5, w = SW * scale, h = SH * scale;
  const composites = await Promise.all(bufs.map(async (b, i) => ({
    input: await sharp(b).resize(Math.round(w), Math.round(h)).toBuffer(), left: Math.round(i * (w + 8)), top: 0,
  })));
  await sharp({ create: { width: Math.round(shots.length * (w + 8)), height: Math.round(h), channels: 3, background: '#ffffff' } })
    .composite(composites).png().toFile('/home/claude/intro-frames.png');
  console.log('ok');
})();
