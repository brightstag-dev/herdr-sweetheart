// Draws the Sweetheart layout's full-bleed room (art/room.svg, 1920x1080): a sunlit
// after-school classroom corner. Render it to backgrounds/sweetheart/room.png with
// headless Edge (see AGENTS.local.md). Original art; replace the PNG with any picture.
const fs = require("fs");
const path = require("path");

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function windowPane(x, y, w, h) {
  return `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#sky)"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#sun)"/>
  <path d="M${x},${y + h * 0.78} C${x + w * 0.3},${y + h * 0.7} ${x + w * 0.6},${y + h * 0.82} ${x + w},${y + h * 0.72} L${x + w},${y + h} L${x},${y + h} Z" fill="#c98aa0" opacity="0.55"/>
  <rect x="${x + w / 2 - 6}" y="${y}" width="12" height="${h}" fill="#f4ece6"/>
  <rect x="${x}" y="${y + h / 2 - 6}" width="${w}" height="12" fill="#f4ece6"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#f4ece6" stroke-width="18"/>`;
}

function desk(x, y, s, shade) {
  return `<g transform="translate(${x},${y}) scale(${s})" opacity="${shade}">
    <rect x="-150" y="-20" width="300" height="34" rx="6" fill="#b07a52"/>
    <rect x="-150" y="10" width="300" height="10" fill="#7d5236"/>
    <rect x="-130" y="20" width="16" height="260" fill="#4a4f63"/>
    <rect x="114" y="20" width="16" height="260" fill="#4a4f63"/>
    <rect x="-130" y="120" width="260" height="10" fill="#4a4f63"/>
  </g>`;
}

function scene() {
  let petals = "";
  for (let i = 0; i < 40; i++) {
    const x = Math.round(rnd() * 1920), y = Math.round(rnd() * 760), r = Math.round(rnd() * 360), s = (0.7 + rnd()).toFixed(2);
    petals += `<path transform="translate(${x},${y}) rotate(${r}) scale(${s})" d="M0,0 C6,-10 16,-8 14,2 C12,10 4,12 0,8 C-4,12 -12,10 -14,2 C-16,-8 -6,-10 0,0 Z" fill="#ffc2d6" opacity="${(0.4 + rnd() * 0.5).toFixed(2)}"/>`;
  }
  let boards = "";
  for (let i = 0; i < 16; i++) {
    const y = 800 + i * 18 + i * i * 1.6;
    boards += `<path d="M0,${y} L1920,${y}" stroke="#6b4433" stroke-width="2" opacity="0.5"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f6e2d6"/><stop offset="1" stop-color="#e9c9bb"/>
    </linearGradient>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffd9b3"/><stop offset="0.6" stop-color="#ffb8a8"/><stop offset="1" stop-color="#f597b3"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.75" cy="0.35" r="0.6">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="0.4" stop-color="#fff3d6" stop-opacity="0.5"/><stop offset="1" stop-color="#fff3d6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9a6448"/><stop offset="1" stop-color="#5e3828"/>
    </linearGradient>
    <linearGradient id="ray" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff6e0" stop-opacity="0.55"/><stop offset="1" stop-color="#fff6e0" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="curtain" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#e98a8f"/><stop offset="0.5" stop-color="#f6aeb0"/><stop offset="1" stop-color="#d9727c"/>
    </linearGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75">
      <stop offset="0.6" stop-color="#2a1020" stop-opacity="0"/><stop offset="1" stop-color="#2a1020" stop-opacity="0.45"/>
    </radialGradient>
  </defs>
  <rect width="1920" height="1080" fill="url(#wall)"/>
  ${windowPane(420, 70, 560, 560)}
  ${windowPane(1060, 70, 560, 560)}
  <path d="M300,40 C330,250 300,500 340,700 L440,700 C410,480 440,250 410,40 Z" fill="url(#curtain)"/>
  <path d="M1600,40 C1630,250 1600,500 1640,700 L1740,700 C1710,480 1740,250 1710,40 Z" fill="url(#curtain)"/>
  <rect x="280" y="24" width="1480" height="22" rx="8" fill="#c9a48a"/>
  <rect x="0" y="690" width="1920" height="40" fill="#d9b3a3"/>
  <rect x="0" y="726" width="1920" height="10" fill="#b48e7e"/>
  <rect x="0" y="736" width="1920" height="344" fill="url(#floor)"/>
  ${boards}
  <path d="M980,70 L1620,70 L1920,1080 L1100,1080 Z" fill="url(#ray)" opacity="0.6"/>
  <path d="M420,70 L980,70 L1150,1080 L480,1080 Z" fill="url(#ray)" opacity="0.35"/>
  ${desk(230, 700, 1.25, 0.95)}
  ${desk(1720, 690, 1.3, 0.95)}
  ${desk(110, 860, 1.9, 1)}
  ${desk(1860, 880, 2.0, 1)}
  ${petals}
  <rect width="1920" height="1080" fill="url(#vignette)"/>
</svg>
`;
}

fs.writeFileSync(path.join(__dirname, "room.svg"), scene());
console.log("wrote room.svg");
