// Remino AI logo: a white "R" whose bowl is a clock face, with a yellow AI spark.
// Renders every app asset from one vector drawing.
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

const VIOLET_A = '#7B6BFF';
const VIOLET_B = '#4B3CC8';
const VIOLET_C = '#2E2296';
const SPARK = '#FFD966';
const BG = '#4B3CC8'; // splash and intro background

// The mark on a 1024 canvas, centred. dx/dy shift, s scale (around the centre).
// Parts: 'r' (stem, ring, leg), 'hands', 'spark'.
function mark({ color = '#FFFFFF', hands = '#FFFFFF', dot = SPARK, spark = SPARK, parts = ['r', 'hands', 'spark'], s = 1 } = {}) {
  const cx = 470, cy = 440, R = 150, W = 92; // ring centre, radius, stroke
  const legA = [cx + 10, cy + R];
  const g = [];
  if (parts.includes('r')) {
    g.push(`<line x1="${cx - R}" y1="${cy - R}" x2="${cx - R}" y2="${cy + 330}" stroke="${color}" stroke-width="${W}" stroke-linecap="round"/>`);
    g.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${color}" stroke-width="${W}"/>`);
    g.push(`<line x1="${legA[0].toFixed(1)}" y1="${legA[1].toFixed(1)}" x2="${cx + 185}" y2="${cy + 330}" stroke="${color}" stroke-width="${W}" stroke-linecap="round"/>`);
  }
  if (parts.includes('hands')) {
    g.push(`<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - 74}" stroke="${hands}" stroke-width="30" stroke-linecap="round"/>`);
    g.push(`<line x1="${cx}" y1="${cy}" x2="${cx + 52}" y2="${cy + 30}" stroke="${hands}" stroke-width="30" stroke-linecap="round"/>`);
    g.push(`<circle cx="${cx}" cy="${cy}" r="24" fill="${dot}"/>`);
  }
  if (parts.includes('spark')) g.push(sparkPath(cx + 290, cy - 175, 92, spark));
  // Visual centre of the mark is about (512+, 512); shift so it sits in the middle.
  const tx = 512 - 512 * s + (-30) * s, ty = 512 - 512 * s + (34) * s;
  return `<g transform="translate(${tx} ${ty}) scale(${s})">${g.join('')}</g>`;
}

function sparkPath(x, y, r, fill) {
  const k = r * 0.22;
  return `<path d="M ${x} ${y - r} C ${x + k} ${y - k} ${x + k} ${y - k} ${x + r} ${y} C ${x + k} ${y + k} ${x + k} ${y + k} ${x} ${y + r} C ${x - k} ${y + k} ${x - k} ${y + k} ${x - r} ${y} C ${x - k} ${y - k} ${x - k} ${y - k} ${x} ${y - r} Z" fill="${fill}"/>`;
}

const defs = `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${VIOLET_A}"/><stop offset="0.55" stop-color="${VIOLET_B}"/><stop offset="1" stop-color="${VIOLET_C}"/>
  </linearGradient>
  <radialGradient id="shine" cx="0.25" cy="0.15" r="0.75">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.28"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.35"/><stop offset="0.6" stop-color="#FFFFFF" stop-opacity="0.08"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </radialGradient>
  <filter id="drop" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#1A1060" flood-opacity="0.35"/></filter>
</defs>`;

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1024 1024">${defs}${body}</svg>`;
const tile = (rx) => `<rect width="1024" height="1024" rx="${rx}" fill="url(#bg)"/><rect width="1024" height="1024" rx="${rx}" fill="url(#shine)"/>`;

async function png(name, w, h, body, { flatten } = {}) {
  let img = sharp(Buffer.from(svg(w, h, body)), { density: 72 * (w / 1024) }).resize(w, h);
  if (flatten) img = img.flatten({ background: flatten });
  await img.png().toFile(path.join(OUT, name));
  console.log('wrote', name);
}

(async () => {
  // App icon (legacy launchers): full-bleed tile; the launcher rounds the corners.
  await png('icon.png', 1024, 1024, tile(0) + `<g filter="url(#drop)">${mark({ s: 0.86 })}</g>`, { flatten: VIOLET_B });
  // Adaptive icon: mark only, inside the safe zone; the background comes from adaptive-icon-bg.png.
  await png('adaptive-icon.png', 1024, 1024, mark({ s: 0.72 }));
  await png('adaptive-icon-bg.png', 1024, 1024, tile(0), { flatten: VIOLET_B });
  // In-app logo tile (Home header, login, chat bot face).
  await png('logo-small.png', 480, 480, tile(230) + mark({ s: 0.8 }));
  // Splash image: the white mark on the splash background colour.
  await png('logo.png', 1024, 1024, mark({ s: 1 }));
  // Splash is plain purple: the intro then draws the logo from nothing (v0.24).
  await png('splash.png', 1284, 1284, `<rect width="1024" height="1024" fill="${BG}"/>`, { flatten: BG });
  await png('splash-blank.png', 200, 200, '');
  // Notification icon: white silhouette only (Android tints it).
  await png('notification-icon.png', 96, 96, mark({ s: 1.12, hands: '#00000000', dot: '#00000000', spark: '#FFFFFF' }));
  // Intro animation layers: the R, the clock hands, the spark, and a soft glow. Same canvas, so they line up.
  await png('intro-r.png', 512, 512, mark({ parts: ['r'] }));
  // Hands drawn with the pivot (ring centre) in the middle of the picture, so the app can spin them.
  // In the mark the pivot sits at (440, 474) of 1024, i.e. 7.03% left and 3.71% up from the centre.
  await png('intro-hands.png', 512, 512, `<g transform="translate(${512 - 470} ${512 - 440})">${mark({ parts: ['hands'] }).replace(/<g transform="[^"]*">/, '<g>')}</g>`);
  // Spark centred too, so it can twinkle in place. In the mark it sits 21.29% right and 20.80% up from the centre.
  await png('intro-spark.png', 512, 512, `<g transform="translate(${512 - 760} ${512 - 265})">${mark({ parts: ['spark'] }).replace(/<g transform="[^"]*">/, '<g>')}</g>`);
  await png('intro-glow.png', 512, 512, `<circle cx="512" cy="512" r="512" fill="url(#glow)"/>`);
  // Preview sheet for checking.
  await png('preview.png', 1024, 1024, tile(230) + mark({ s: 0.8 }));
})();
