/**
 * L'année du jeu sur des cadrans, un chiffre chacun, d'après le calendrier de
 * Luminalia. Le dernier s'allume quand la nouvelle année commence. Couleurs
 * dans `app/season.css`. Le même composant dans l'app
 * (`src/components/season/year-dials.tsx`).
 */

const STAR =
  "M0-1C.09-.22.22-.09 1 0 .22.09.09.22 0 1-.09.22-.22.09-1 0-.22-.09-.09-.22 0-1Z";

/** Un cadre aux coins rentrants, comme un carton d'invitation. */
function frame(inset: number, radius: number): string {
  const right = 120 - inset;
  const bottom = 150 - inset;
  const arc = `A${radius} ${radius} 0 0 0`;
  return [
    `M${inset + radius} ${inset}H${right - radius}`,
    `${arc} ${right} ${inset + radius}V${bottom - radius}`,
    `${arc} ${right - radius} ${bottom}H${inset + radius}`,
    `${arc} ${inset} ${bottom - radius}V${inset + radius}`,
    `${arc} ${inset + radius} ${inset}Z`,
  ].join("");
}

/** Les rayons du cadran ; un sur quatre est plus long et plus épais. */
function rays(long: boolean): string {
  const [from, to] = long ? [26, 43] : [31, 39];
  let path = "";
  for (let i = 0; i < 48; i += 1) {
    if ((i % 4 === 0) !== long) continue;
    const angle = (i * Math.PI) / 24;
    const at = (r: number) =>
      `${(60 + Math.cos(angle) * r).toFixed(1)} ${(75 + Math.sin(angle) * r).toFixed(1)}`;
    path += `M${at(from)}L${at(to)}`;
  }
  return path;
}

const LONG_RAYS = rays(true);
const SHORT_RAYS = rays(false);
const FRAME = frame(5, 9);
const INNER_FRAME = frame(8, 9);
const CORNERS = [
  [9, 9],
  [111, 9],
  [9, 141],
  [111, 141],
];

function Dial({ digit, lit }: { digit: string; lit: boolean }) {
  return (
    <svg viewBox="0 0 120 150" className={lit ? "year-dial is-lit" : "year-dial"}>
      <rect className="dial-card" x=".5" y=".5" width="119" height="149" rx="3" />
      <g className="dial-frame">
        <path d={FRAME} strokeWidth=".9" />
        <path d={INNER_FRAME} strokeWidth=".45" opacity=".6" />
      </g>
      <g className="dial-corner">
        {CORNERS.map(([x, y]) => (
          <path key={`${x}-${y}`} d={STAR} transform={`translate(${x} ${y}) scale(3.6)`} />
        ))}
      </g>
      <circle className="dial-ring" cx="60" cy="75" r="46" />
      <path className="dial-ray" d={LONG_RAYS} strokeWidth="1.8" />
      <path className="dial-ray" d={SHORT_RAYS} strokeWidth=".7" />
      <path className="dial-star" d={STAR} transform="translate(60 75) scale(42)" />
      <text className="dial-digit" x="60" y="103" textAnchor="middle">
        {digit}
      </text>
    </svg>
  );
}

export function YearDials({
  year,
  begun,
  className = "",
}: {
  year: number;
  begun: boolean;
  className?: string;
}) {
  const digits = [...String(year)];
  return (
    <div role="img" aria-label={String(year)} className={`flex ${className}`}>
      {digits.map((digit, index) => (
        <Dial
          key={index}
          digit={digit}
          lit={begun && index === digits.length - 1}
        />
      ))}
    </div>
  );
}
