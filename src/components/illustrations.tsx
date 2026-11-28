/* Flat "Дом" illustrations drawn in SVG, used until real workshop photos are added. */

export function KitchenIllustration({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 480 360" className={className} role="img" aria-label="Светлая кухня с зелёными фасадами">
      <rect width="480" height="360" rx="28" fill="#edf6ef" />
      {/* window */}
      <rect x="300" y="44" width="124" height="96" rx="10" fill="#ffffff" stroke="#d6ebdc" strokeWidth="4" />
      <path d="M362 46v92M302 92h120" stroke="#d6ebdc" strokeWidth="4" />
      <circle cx="398" cy="70" r="12" fill="#f1dfc8" />
      {/* hanging lamp */}
      <path d="M200 0v54" stroke="#7d532b" strokeWidth="3" />
      <path d="M176 78c0-14 11-24 24-24s24 10 24 24z" fill="#b9844f" />
      <ellipse cx="200" cy="80" rx="10" ry="3" fill="#faf1e6" />
      {/* upper cabinets */}
      <rect x="40" y="60" width="220" height="84" rx="8" fill="#faf1e6" stroke="#dcb284" strokeWidth="3" />
      <path d="M113 62v80M186 62v80" stroke="#dcb284" strokeWidth="3" />
      <path d="M100 104h6M173 104h6M246 104h6" stroke="#7d532b" strokeWidth="4" strokeLinecap="round" />
      {/* shelf with plant and jars */}
      <rect x="292" y="168" width="140" height="8" rx="3" fill="#b9844f" />
      <rect x="304" y="140" width="18" height="28" rx="4" fill="#ffffff" stroke="#b2d8bd" strokeWidth="3" />
      <rect x="328" y="148" width="16" height="20" rx="4" fill="#ffffff" stroke="#b2d8bd" strokeWidth="3" />
      <path d="M398 168h24l-4-22h-16z" fill="#b9844f" />
      <path d="M410 146c-14-6-18-22-10-30 6 8 10 18 10 30zM410 146c10-10 26-12 30-4-10 6-20 6-30 4zM410 146c-2-14 4-28 14-30 2 12-4 24-14 30z" fill="#4fa673" />
      {/* countertop */}
      <rect x="28" y="214" width="424" height="14" rx="5" fill="#b9844f" />
      {/* lower cabinets */}
      <rect x="40" y="228" width="400" height="96" rx="8" fill="#2f8a58" />
      <path d="M140 230v92M240 230v92M340 230v92" stroke="#237049" strokeWidth="4" />
      <path d="M40 270h100" stroke="#237049" strokeWidth="4" />
      <path d="M78 250h24M78 296h24M178 276h24M278 276h24M378 276h24" stroke="#dcb284" strokeWidth="5" strokeLinecap="round" />
      {/* tap and sink */}
      <path d="M300 214v-26a10 10 0 0 1 10-10h8" stroke="#5c6b62" strokeWidth="5" fill="none" strokeLinecap="round" />
      <rect x="278" y="210" width="52" height="6" rx="3" fill="#5c6b62" />
      {/* cutting board and bowl */}
      <rect x="66" y="196" width="64" height="18" rx="6" fill="#dcb284" />
      <path d="M160 198h56a28 16 0 0 1-56 0z" fill="#ffffff" stroke="#d6ebdc" strokeWidth="3" />
      <circle cx="178" cy="194" r="7" fill="#f1dfc8" />
      <circle cx="194" cy="192" r="8" fill="#4fa673" />
      {/* floor */}
      <rect x="20" y="324" width="440" height="6" rx="3" fill="#d6ebdc" />
    </svg>
  );
}

/** Placeholder cover for a workshop without portfolio photos: wood grain + initial. */
export function WorkshopCover({ name, className = "" }: { name: string; className?: string }) {
  const initial = (name.trim()[0] ?? "S").toUpperCase();
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 2;
  const bg = hue ? "#faf1e6" : "#edf6ef";
  const grain = hue ? "#f1dfc8" : "#d6ebdc";
  const fg = hue ? "#7d532b" : "#1b5a3b";
  return (
    <svg viewBox="0 0 320 180" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="180" fill={bg} />
      {[20, 46, 74, 100, 128, 154].map((y, i) => (
        <path key={y} d={`M0 ${y} C 80 ${y - 10 + i * 3}, 160 ${y + 12}, 320 ${y - 4}`} stroke={grain} strokeWidth="6" fill="none" />
      ))}
      <circle cx="160" cy="90" r="40" fill="#ffffff" opacity="0.9" />
      <text x="160" y="104" textAnchor="middle" fontSize="40" fontWeight="700" fill={fg} fontFamily="inherit">
        {initial}
      </text>
    </svg>
  );
}
