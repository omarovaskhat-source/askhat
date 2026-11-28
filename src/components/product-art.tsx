/* Drawn furniture scenes, one per catalogue category, shown until a workshop adds real photos.
   The colours vary by product so a row of cards does not look identical. */

const WALLS = ["#eef3ee", "#f5eee4", "#ecf0f4", "#f4eeea"];
const FRONTS = ["#2f8a58", "#c9a27a", "#4a5560", "#e7e1d6", "#8c6a4b", "#7f9c8a"];
const WOOD = "#b9844f";
const DARK = "#3a2a1c";

function pick<T>(list: T[], seed: number, shift = 0) {
  return list[(seed + shift) % list.length];
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Darken a #rrggbb colour by a factor (0–1). */
function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
}

function Plant({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-12 0h24l-4 26h-16z" fill={WOOD} />
      <path d="M0 0c-16-8-20-26-10-34 7 9 11 21 10 34zM0 0c12-12 30-13 34-4-11 6-22 7-34 4zM0 0c-2-16 5-32 16-34 2 14-5 27-16 34z" fill="#4fa673" />
    </g>
  );
}

function Kitchen({ f }: { f: string }) {
  const d = shade(f, 0.82);
  return (
    <g>
      <rect x="40" y="56" width="200" height="70" rx="6" fill={f} />
      <path d="M106 58v66M173 58v66" stroke={d} strokeWidth="3" />
      <rect x="252" y="40" width="96" height="74" rx="8" fill="#fff" stroke="#dfe7e1" strokeWidth="4" />
      <path d="M300 42v70M254 77h92" stroke="#dfe7e1" strokeWidth="4" />
      <rect x="30" y="170" width="330" height="10" rx="4" fill={WOOD} />
      <rect x="40" y="180" width="310" height="62" rx="6" fill={f} />
      <path d="M118 182v58M196 182v58M274 182v58" stroke={d} strokeWidth="3" />
      <path d="M70 200h20M148 200h20M226 200h20M304 200h20" stroke={DARK} strokeWidth="3" strokeLinecap="round" />
      <rect x="130" y="150" width="44" height="20" rx="4" fill="#d9dee2" />
      <path d="M152 150v-14h14" stroke="#9aa3ab" strokeWidth="4" fill="none" strokeLinecap="round" />
      <Plant x={318} y={144} s={0.7} />
    </g>
  );
}

function Wardrobe({ f }: { f: string }) {
  const d = shade(f, 0.82);
  return (
    <g>
      <rect x="90" y="30" width="220" height="212" rx="8" fill={f} />
      <path d="M163 32v208M236 32v208" stroke={d} strokeWidth="3" />
      <rect x="170" y="44" width="60" height="186" rx="4" fill="#dfe9f0" opacity="0.85" />
      <path d="M180 60l18 30M190 60l26 44" stroke="#fff" strokeWidth="4" opacity="0.7" />
      <path d="M152 130v24M248 130v24" stroke={DARK} strokeWidth="4" strokeLinecap="round" />
      <rect x="84" y="236" width="232" height="8" rx="3" fill={shade(f, 0.7)} />
      <Plant x={344} y={214} s={0.8} />
    </g>
  );
}

function Sofa({ f }: { f: string }) {
  const d = shade(f, 0.8);
  return (
    <g>
      <rect x="150" y="50" width="100" height="70" rx="4" fill="#fff" stroke={WOOD} strokeWidth="4" />
      <path d="M160 108l26-30 18 20 14-12 22 22z" fill="#cfe3d6" />
      <rect x="60" y="130" width="280" height="70" rx="22" fill={f} />
      <rect x="48" y="150" width="52" height="80" rx="18" fill={d} />
      <rect x="300" y="150" width="52" height="80" rx="18" fill={d} />
      <rect x="92" y="176" width="216" height="50" rx="12" fill={shade(f, 0.92)} />
      <path d="M200 178v46" stroke={d} strokeWidth="3" />
      <rect x="108" y="142" width="44" height="34" rx="10" fill="#f1dfc8" />
      <path d="M74 230v12M326 230v12" stroke={DARK} strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

function Bedroom({ f }: { f: string }) {
  return (
    <g>
      <rect x="90" y="70" width="220" height="110" rx="14" fill={f} />
      <rect x="80" y="170" width="240" height="56" rx="10" fill="#fff" stroke="#e2e6e3" strokeWidth="3" />
      <rect x="80" y="196" width="240" height="30" rx="8" fill="#cfe3d6" />
      <rect x="104" y="146" width="80" height="30" rx="12" fill="#faf6ef" stroke="#e2e6e3" strokeWidth="3" />
      <rect x="216" y="146" width="80" height="30" rx="12" fill="#faf6ef" stroke="#e2e6e3" strokeWidth="3" />
      <path d="M90 226v14M310 226v14" stroke={DARK} strokeWidth="6" strokeLinecap="round" />
      <rect x="20" y="180" width="50" height="60" rx="6" fill={WOOD} />
      <path d="M30 210h30" stroke={DARK} strokeWidth="3" strokeLinecap="round" />
      <path d="M45 180v-26" stroke="#9aa3ab" strokeWidth="3" />
      <path d="M30 156h30l-6-22h-18z" fill="#f1dfc8" />
    </g>
  );
}

function TableChairs({ f }: { f: string }) {
  const chair = (x: number, flip = false) => (
    <g transform={`translate(${x} 0) ${flip ? "scale(-1 1)" : ""}`}>
      <rect x="-26" y="120" width="12" height="72" rx="5" fill={f} />
      <rect x="-26" y="178" width="52" height="12" rx="5" fill={f} />
      <path d="M-20 190v50M20 190v50" stroke={DARK} strokeWidth="5" strokeLinecap="round" />
    </g>
  );
  return (
    <g>
      <path d="M200 0v60" stroke={DARK} strokeWidth="3" />
      <path d="M176 84c0-14 11-24 24-24s24 10 24 24z" fill={WOOD} />
      {chair(80)}
      {chair(320, true)}
      <rect x="110" y="160" width="180" height="12" rx="5" fill={WOOD} />
      <path d="M130 172v68M270 172v68" stroke={shade(WOOD, 0.7)} strokeWidth="7" strokeLinecap="round" />
      <path d="M186 160c0-12 6-20 14-20s14 8 14 20z" fill="#fff" stroke="#e2e6e3" strokeWidth="3" />
      <path d="M200 140c-8-14-4-28 6-30 2 12-1 22-6 30z" fill="#4fa673" />
    </g>
  );
}

function Kids({ f }: { f: string }) {
  return (
    <g>
      <rect x="70" y="40" width="180" height="70" rx="8" fill={f} />
      <rect x="80" y="50" width="160" height="40" rx="6" fill="#fff" />
      <rect x="80" y="76" width="160" height="14" rx="4" fill="#f6c9a8" />
      <path d="M70 40v200M250 40v200" stroke={shade(f, 0.8)} strokeWidth="8" />
      <path d="M250 70h40M250 110h40M250 150h40M250 190h40M290 40v200" stroke={WOOD} strokeWidth="6" />
      <rect x="84" y="160" width="150" height="10" rx="4" fill={WOOD} />
      <path d="M96 170v70M222 170v70" stroke={shade(WOOD, 0.7)} strokeWidth="6" />
      <rect x="110" y="136" width="30" height="24" rx="3" fill="#cfe3d6" />
      <circle cx="190" cy="148" r="12" fill="#f3b27a" />
      <path d="M330 240l18-60 18 60z" fill="#7fb3d5" />
      <circle cx="348" cy="168" r="10" fill="#f3d27a" />
    </g>
  );
}

function Hallway({ f }: { f: string }) {
  return (
    <g>
      <rect x="70" y="40" width="70" height="140" rx="35" fill="#e3ecf2" stroke={WOOD} strokeWidth="5" />
      <path d="M86 70l20 30M96 64l28 44" stroke="#fff" strokeWidth="4" opacity="0.8" />
      <rect x="170" y="60" width="160" height="8" rx="3" fill={WOOD} />
      {[190, 230, 270, 310].map((x) => <circle key={x} cx={x} cy="76" r="5" fill={DARK} />)}
      <path d="M230 80c-12 20-14 60-4 80h30c8-24 4-60-8-80z" fill={shade(f, 0.95)} />
      <path d="M270 80c-6 16-6 40 0 54h20c4-16 2-38-6-54z" fill="#c8b89f" />
      <rect x="160" y="180" width="180" height="56" rx="6" fill={f} />
      <path d="M220 182v52M280 182v52" stroke={shade(f, 0.8)} strokeWidth="3" />
      <rect x="166" y="166" width="168" height="14" rx="6" fill="#f1dfc8" />
    </g>
  );
}

function Bathroom({ f }: { f: string }) {
  return (
    <g>
      <rect x="120" y="36" width="160" height="100" rx="50" fill="#e3ecf2" stroke="#c9d3da" strokeWidth="5" />
      <path d="M150 70l24 36M164 62l32 50" stroke="#fff" strokeWidth="5" opacity="0.8" />
      <rect x="110" y="150" width="180" height="14" rx="6" fill="#fff" stroke="#e2e6e3" strokeWidth="3" />
      <path d="M200 150v-14h16" stroke="#9aa3ab" strokeWidth="5" fill="none" strokeLinecap="round" />
      <rect x="118" y="164" width="164" height="64" rx="6" fill={f} />
      <path d="M200 166v60" stroke={shade(f, 0.8)} strokeWidth="3" />
      <path d="M180 196h10M210 196h10" stroke={DARK} strokeWidth="4" strokeLinecap="round" />
      <rect x="320" y="110" width="40" height="130" rx="6" fill={f} />
      <rect x="40" y="170" width="18" height="40" rx="6" fill="#cfe3d6" />
      <rect x="62" y="180" width="14" height="30" rx="5" fill="#f1dfc8" />
    </g>
  );
}

function Office({ f }: { f: string }) {
  return (
    <g>
      <rect x="250" y="40" width="110" height="200" rx="6" fill={f} />
      <path d="M250 90h110M250 140h110M250 190h110" stroke={shade(f, 0.78)} strokeWidth="4" />
      <rect x="262" y="58" width="14" height="30" fill="#f1dfc8" />
      <rect x="280" y="64" width="12" height="24" fill="#cfe3d6" />
      <rect x="300" y="110" width="40" height="28" rx="3" fill={WOOD} />
      <rect x="40" y="150" width="190" height="10" rx="4" fill={WOOD} />
      <path d="M56 160v80M214 160v80" stroke={DARK} strokeWidth="6" strokeLinecap="round" />
      <rect x="96" y="98" width="80" height="50" rx="5" fill="#3a4350" />
      <rect x="102" y="104" width="68" height="38" rx="3" fill="#8fb7d3" />
      <path d="M136 148v4" stroke="#3a4350" strokeWidth="6" />
      <path d="M180 140c0-8 4-12 8-12s8 4 8 12z" fill={WOOD} />
    </g>
  );
}

function LightingDecor({ f }: { f: string }) {
  return (
    <g>
      <path d="M120 0v70M200 0v100M280 0v60" stroke={DARK} strokeWidth="3" />
      <circle cx="120" cy="84" r="16" fill="#fff6dc" stroke="#e7d7a8" strokeWidth="3" />
      <path d="M172 126c0-16 13-28 28-28s28 12 28 28z" fill={f} />
      <circle cx="280" cy="74" r="14" fill="#fff6dc" stroke="#e7d7a8" strokeWidth="3" />
      <rect x="90" y="150" width="220" height="8" rx="3" fill={WOOD} />
      <rect x="110" y="122" width="34" height="28" rx="3" fill="#cfe3d6" />
      <path d="M170 150c-4-18 4-30 14-30s16 12 12 30z" fill="#f1dfc8" />
      <rect x="230" y="114" width="46" height="36" rx="4" fill="#fff" stroke={WOOD} strokeWidth="3" />
      <rect x="120" y="200" width="160" height="40" rx="6" fill={f} />
      <path d="M200 202v36" stroke={shade(f, 0.8)} strokeWidth="3" />
      <Plant x={340} y={214} s={0.8} />
    </g>
  );
}

function Accessories({ f }: { f: string }) {
  return (
    <g>
      <rect x="70" y="110" width="260" height="120" rx="8" fill={f} />
      <rect x="84" y="124" width="232" height="92" rx="6" fill={shade(f, 0.85)} />
      <rect x="100" y="136" width="60" height="68" rx="4" fill="#faf6ef" />
      <path d="M112 150h36M112 166h36M112 182h36" stroke="#b9c2bb" strokeWidth="4" strokeLinecap="round" />
      <rect x="176" y="136" width="124" height="30" rx="4" fill="#faf6ef" />
      <rect x="176" y="174" width="124" height="30" rx="4" fill="#faf6ef" />
      <path d="M190 151h96M190 189h96" stroke={WOOD} strokeWidth="5" strokeLinecap="round" />
      <path d="M150 40c40-8 70 10 70 40" stroke="#9aa3ab" strokeWidth="8" fill="none" strokeLinecap="round" />
      <circle cx="150" cy="40" r="12" fill="#9aa3ab" />
      <rect x="250" y="50" width="70" height="12" rx="6" fill={DARK} />
      <path d="M262 62v18M308 62v18" stroke={DARK} strokeWidth="6" />
    </g>
  );
}

const SCENES: Record<string, (p: { f: string }) => React.JSX.Element> = {
  kitchen: Kitchen,
  wardrobe: Wardrobe,
  sofa: Sofa,
  bedroom: Bedroom,
  table_chairs: TableChairs,
  kids: Kids,
  hallway: Hallway,
  bathroom: Bathroom,
  office: Office,
  lighting_decor: LightingDecor,
  accessories: Accessories,
};

export function ProductArt({ category, seed, label, className = "" }: { category: string; seed: string; label: string; className?: string }) {
  const h = hash(seed);
  const wall = pick(WALLS, h);
  const front = pick(FRONTS, h, 3);
  const Scene = SCENES[category] ?? Sofa;
  return (
    <svg viewBox="0 0 400 300" className={className} role="img" aria-label={label} preserveAspectRatio="xMidYMid slice">
      <rect width="400" height="300" fill={wall} />
      <rect y="240" width="400" height="60" fill={shade(wall, 0.93)} />
      <path d="M0 240h400" stroke={shade(wall, 0.85)} strokeWidth="2" />
      <ellipse cx="200" cy="244" rx="170" ry="6" fill={shade(wall, 0.86)} />
      <Scene f={front} />
    </svg>
  );
}
