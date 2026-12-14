// Draws the five default characters and the stage backdrop as SVG files in this folder.
// Run: node make-art.cjs   (they are plain SVG; edit or replace them freely)
const fs = require("fs");
const path = require("path");

const CHARS = [
  { id: "aiko", hair: "#f49ac1", hairDark: "#d9739f", eyes: ["#7a3b8f", "#e58ad8"], skin: "#ffe3d3", outfit: "sailor", outfitColor: "#ffffff", trim: "#3d4f8f", style: "twintails", acc: "ribbons", accColor: "#ff5d8f" },
  { id: "ren", hair: "#2f3d63", hairDark: "#1d2744", eyes: ["#1f6f8b", "#7fd3e6"], skin: "#f6dccb", outfit: "coat", outfitColor: "#4b5568", trim: "#c94b4b", style: "short", acc: "glasses", accColor: "#30343c" },
  { id: "mika", hair: "#b79cf0", hairDark: "#8e74cf", eyes: ["#3c6b3f", "#9fe0a0"], skin: "#ffe6d8", outfit: "cardigan", outfitColor: "#f2c6a0", trim: "#ffffff", style: "long", acc: "clip", accColor: "#ffd166" },
  { id: "sora", hair: "#ff9a4d", hairDark: "#e0702a", eyes: ["#8b4a1f", "#ffcf7a"], skin: "#fbd9c0", outfit: "hoodie", outfitColor: "#4ec3b0", trim: "#ffffff", style: "messy", acc: "none", accColor: "#000" },
  { id: "yuki", hair: "#dfe6f0", hairDark: "#aab6c8", eyes: ["#3a4fb0", "#a8c4ff"], skin: "#fff0e8", outfit: "dress", outfitColor: "#3b3f6e", trim: "#f5d06b", style: "bob", acc: "beret", accColor: "#c0395b" },
];

const W = 600, H = 900;

function eye(cx, cy, c, flip) {
  const s = flip ? -1 : 1;
  return `
  <g>
    <ellipse cx="${cx}" cy="${cy}" rx="31" ry="37" fill="#ffffff"/>
    <ellipse cx="${cx}" cy="${cy + 3}" rx="25" ry="33" fill="url(#iris-${c.id})"/>
    <ellipse cx="${cx}" cy="${cy + 6}" rx="12" ry="17" fill="#1b1424" opacity="0.85"/>
    <circle cx="${cx - 9 * s}" cy="${cy - 11}" r="8" fill="#ffffff"/>
    <circle cx="${cx + 9 * s}" cy="${cy + 14}" r="3.5" fill="#ffffff" opacity="0.9"/>
    <path d="M${cx - 36 * s},${cy - 22} Q${cx},${cy - 50} ${cx + 36 * s},${cy - 26}" stroke="#2a1c2c" stroke-width="7" fill="none" stroke-linecap="round"/>
    <path d="M${cx + 33 * s},${cy - 25} l${9 * s},-6" stroke="#2a1c2c" stroke-width="5" stroke-linecap="round"/>
    <path d="M${cx - 22 * s},${cy + 38} Q${cx},${cy + 44} ${cx + 22 * s},${cy + 37}" stroke="#2a1c2c" stroke-width="2" fill="none" opacity="0.5"/>
  </g>`;
}

function backHair(c) {
  return `<ellipse cx="300" cy="245" rx="152" ry="138" fill="${c.hair}"/>` + backHairShape(c);
}

function backHairShape(c) {
  switch (c.style) {
    case "long": return `<path d="M160,250 C125,450 140,700 175,860 L425,860 C460,700 475,450 440,250 Z" fill="${c.hairDark}"/>`;
    case "twintails": return `
      <path d="M170,230 C80,300 60,520 95,700 C105,760 140,800 165,790 C140,700 150,520 205,330 Z" fill="${c.hairDark}"/>
      <path d="M430,230 C520,300 540,520 505,700 C495,760 460,800 435,790 C460,700 450,520 395,330 Z" fill="${c.hairDark}"/>
      <path d="M175,260 C170,360 175,420 195,470 L405,470 C425,420 430,360 425,260 Z" fill="${c.hairDark}"/>`;
    case "bob": return `<path d="M165,250 C150,370 160,470 190,520 L410,520 C440,470 450,370 435,250 Z" fill="${c.hairDark}"/>`;
    default: return `<path d="M170,250 C160,360 170,430 195,470 L405,470 C430,430 440,360 430,250 Z" fill="${c.hairDark}"/>`;
  }
}

function bangs(c) {
  const base = "";
  const fringe = c.style === "messy"
    ? `<path d="M150,300 C150,170 225,105 300,108 C380,105 452,170 450,300 L428,312 L412,238 L385,318 L360,228 L322,316 L300,232 L270,318 L246,226 L215,314 L192,240 L172,312 Z" fill="${c.hair}"/>
       <path d="M300,110 L282,62 L318,98 L340,58 L338,112 Z" fill="${c.hair}"/>`
    : c.style === "bob"
    ? `<path d="M152,300 C152,175 225,112 300,112 C375,112 448,175 448,300 C440,290 420,280 300,272 C180,280 160,290 152,300 Z" fill="${c.hair}"/>`
    : `<path d="M155,300 C160,175 230,115 300,115 C370,115 440,175 445,300 L420,306 L402,240 L374,308 L346,232 L310,312 L280,232 L248,306 L222,244 L192,308 Z" fill="${c.hair}"/>`;
  const locks = `
    <path d="M172,262 C160,360 166,440 186,500 L212,300 Z" fill="${c.hair}"/>
    <path d="M428,262 C440,360 434,440 414,500 L388,300 Z" fill="${c.hair}"/>`;
  const shine = `<path d="M215,190 Q300,150 385,190" stroke="#ffffff" stroke-opacity="0.35" stroke-width="10" fill="none" stroke-linecap="round"/>`;
  return base + fringe + locks + shine;
}

function outfit(c) {
  const body = `<path d="M110,900 C110,660 180,585 300,568 C420,585 490,660 490,900 Z" fill="${c.outfitColor}"/>`;
  switch (c.outfit) {
    case "sailor": return body + `
      <path d="M190,600 L300,700 L410,600 L470,660 L300,760 L130,660 Z" fill="${c.trim}"/>
      <path d="M205,612 L300,700 L395,612" stroke="#ffffff" stroke-width="6" fill="none"/>
      <path d="M300,700 L262,760 L300,742 L338,760 Z" fill="#ff5d8f"/>
      <circle cx="300" cy="705" r="12" fill="#ff5d8f"/>`;
    case "coat": return body + `
      <path d="M255,575 L300,690 L345,575 L330,570 L300,640 L270,570 Z" fill="#f4f1ea"/>
      <path d="M300,640 L292,700 L300,760 L308,700 Z" fill="${c.trim}"/>
      <path d="M210,590 L300,900 M390,590 L300,900" stroke="#353c4c" stroke-width="5"/>
      <path d="M215,560 C250,600 350,600 385,560 L395,590 C350,630 250,630 205,590 Z" fill="${c.trim}"/>`;
    case "cardigan": return body + `
      <path d="M262,572 L300,660 L338,572 Z" fill="#ffffff"/>
      <path d="M240,580 L300,700 L300,900 M360,580 L300,700" stroke="#d9a47c" stroke-width="6" fill="none"/>
      <circle cx="292" cy="740" r="6" fill="#ffffff"/><circle cx="292" cy="800" r="6" fill="#ffffff"/>`;
    case "hoodie": return `
      <path d="M170,600 C170,520 230,505 300,520 C370,505 430,520 430,600 Z" fill="${c.outfitColor}" opacity="0.8"/>` + body + `
      <path d="M232,585 C250,630 350,630 368,585" stroke="#2f9c8a" stroke-width="8" fill="none"/>
      <path d="M270,615 L262,720 M330,615 L338,720" stroke="${c.trim}" stroke-width="5" stroke-linecap="round"/>
      <rect x="225" y="780" width="150" height="70" rx="18" fill="#2f9c8a" opacity="0.6"/>`;
    case "dress": return body + `
      <path d="M248,574 C270,610 330,610 352,574 L360,595 C330,640 270,640 240,595 Z" fill="#ffffff"/>
      <path d="M300,622 L285,650 L300,645 L315,650 Z" fill="${c.trim}"/>
      <circle cx="300" cy="680" r="7" fill="${c.trim}"/><circle cx="300" cy="730" r="7" fill="${c.trim}"/>`;
  }
  return body;
}

function accessory(c) {
  switch (c.acc) {
    case "ribbons": return `
      <g transform="translate(168,190) rotate(-20)"><path d="M0,0 L-38,-24 L-38,24 Z M0,0 L38,-24 L38,24 Z" fill="${c.accColor}"/><circle r="10" fill="${c.accColor}"/></g>
      <g transform="translate(432,190) rotate(20)"><path d="M0,0 L-38,-24 L-38,24 Z M0,0 L38,-24 L38,24 Z" fill="${c.accColor}"/><circle r="10" fill="${c.accColor}"/></g>`;
    case "glasses": return `
      <rect x="210" y="325" width="82" height="70" rx="20" fill="#ffffff" fill-opacity="0.08" stroke="${c.accColor}" stroke-width="5"/>
      <rect x="308" y="325" width="82" height="70" rx="20" fill="#ffffff" fill-opacity="0.08" stroke="${c.accColor}" stroke-width="5"/>
      <path d="M292,350 Q300,343 308,350" stroke="${c.accColor}" stroke-width="5" fill="none"/>`;
    case "clip": return `
      <g transform="translate(395,215) rotate(25)"><rect x="-30" y="-8" width="60" height="16" rx="8" fill="${c.accColor}"/><path d="M-18,-20 L0,-34 L18,-20 L0,-6 Z" fill="#ff8fab"/></g>`;
    case "beret": return `
      <ellipse cx="285" cy="128" rx="150" ry="52" fill="${c.accColor}" transform="rotate(-10 285 128)"/>
      <circle cx="270" cy="78" r="12" fill="${c.accColor}"/>`;
  }
  return "";
}

function face(c) {
  const mouth = c.id === "ren"
    ? `<path d="M286,445 Q300,452 314,443" stroke="#7a3b3b" stroke-width="4" fill="none" stroke-linecap="round"/>`
    : `<path d="M280,438 Q300,468 320,438 Q300,447 280,438 Z" fill="#c94f63"/>`;
  return `
    <circle cx="300" cy="268" r="128" fill="${c.skin}"/>
    <path d="M178,262 C178,385 228,462 300,486 C372,462 422,385 422,262 Z" fill="${c.skin}"/>
    ${eye(250, 362, c, false)}
    ${eye(350, 362, c, true)}
    <path d="M222,302 Q250,290 278,300" stroke="${c.hairDark}" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M322,300 Q350,290 378,302" stroke="${c.hairDark}" stroke-width="5" fill="none" stroke-linecap="round"/>
    <ellipse cx="222" cy="418" rx="24" ry="11" fill="#ff8fa3" opacity="0.45"/>
    <ellipse cx="378" cy="418" rx="24" ry="11" fill="#ff8fa3" opacity="0.45"/>
    <path d="M212,414 l6,-8 M222,414 l6,-8 M232,414 l6,-8 M368,414 l6,-8 M378,414 l6,-8 M388,414 l6,-8" stroke="#e86a86" stroke-width="2" opacity="0.6"/>
    <path d="M298,404 l4,6" stroke="#d9a090" stroke-width="3" stroke-linecap="round"/>
    ${mouth}`;
}

function character(c) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <linearGradient id="iris-${c.id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${c.eyes[0]}"/><stop offset="1" stop-color="${c.eyes[1]}"/>
    </linearGradient>
  </defs>
  <g transform="translate(300,500) scale(1.18) translate(-300,-500)">${backHair(c)}</g>
  <rect x="270" y="440" width="60" height="140" fill="${c.skin}"/>
  <path d="M270,520 Q300,545 330,520 L330,560 L270,560 Z" fill="#e8bfae"/>
  ${outfit(c)}
  <g transform="translate(300,500) scale(1.18) translate(-300,-500)">
  ${face(c)}
  ${bangs(c)}
  ${accessory(c)}
  </g>
</svg>
`;
}

function backdrop() {
  let petals = "";
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 36; i++) {
    const x = Math.round(rnd() * 600), y = Math.round(rnd() * 900), r = Math.round(rnd() * 360), s = (0.6 + rnd() * 0.9).toFixed(2);
    petals += `<path transform="translate(${x},${y}) rotate(${r}) scale(${s})" d="M0,0 C6,-10 16,-8 14,2 C12,10 4,12 0,8 C-4,12 -12,10 -14,2 C-16,-8 -6,-10 0,0 Z" fill="#ffc2d6" opacity="${(0.35 + rnd() * 0.5).toFixed(2)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2b1838"/><stop offset="0.45" stop-color="#7a3a6e"/><stop offset="0.8" stop-color="#f08a8a"/><stop offset="1" stop-color="#ffc59a"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.62" r="0.5">
      <stop offset="0" stop-color="#ffe0c2" stop-opacity="0.55"/><stop offset="1" stop-color="#ffe0c2" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="600" height="900" fill="url(#sky)"/>
  <circle cx="300" cy="560" r="300" fill="url(#glow)"/>
  <circle cx="545" cy="70" r="30" fill="#fff4e0" opacity="0.85"/>
  <g fill="#ffffff" opacity="0.7">
    <circle cx="80" cy="90" r="2"/><circle cx="160" cy="40" r="1.5"/><circle cx="260" cy="120" r="2"/><circle cx="380" cy="60" r="1.5"/><circle cx="540" cy="260" r="2"/><circle cx="40" cy="240" r="1.5"/>
  </g>
  <path d="M0,700 C120,660 220,690 300,670 C400,645 500,690 600,660 L600,900 L0,900 Z" fill="#3a1f3f" opacity="0.55"/>
  <path d="M0,760 C150,730 260,770 360,745 C460,720 540,760 600,740 L600,900 L0,900 Z" fill="#2a1630" opacity="0.7"/>
  ${petals}
</svg>
`;
}

for (const c of CHARS) fs.writeFileSync(path.join(__dirname, `${c.id}.svg`), character(c));
fs.writeFileSync(path.join(__dirname, "backdrop.svg"), backdrop());
console.log("wrote", CHARS.map(c => c.id).join(", "), "and backdrop");
