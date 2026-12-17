/** Pictures for the home page, drawn for SortSure: the bins by the courtyard wall, and one drawing per common item. */

/** One bin, 80 wide, standing on y = 178. `children` is the thing that drops in; it is drawn behind the front of the bin. */
function StandingBin({ x, body, dark, label, delay, children }: { x: number; body: string; dark: string; label: string; delay: number; children: React.ReactNode }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <ellipse cx="42" cy="180" rx="42" ry="6" fill="#000" opacity="0.16" />
      <path d="M9 92 15 50a6 6 0 0 1 6-5h38a6 6 0 0 1 6 5l6 42z" fill={dark} />
      <path d="M19 90 23 55a3 3 0 0 1 3-3h28a3 3 0 0 1 3 3l4 35z" fill="#000" opacity="0.2" />
      <g className="drop" style={{ animationDelay: `${delay}ms` }}>{children}</g>
      <circle cx="18" cy="175" r="6" fill="#2a2f33" /><circle cx="62" cy="175" r="6" fill="#2a2f33" />
      <path d="M6 94h68l-7 78a6 6 0 0 1-6 6H19a6 6 0 0 1-6-6z" fill={body} />
      <path d="M60 94h14l-7 78a6 6 0 0 1-6 6h-8z" fill="#000" opacity="0.13" />
      <path d="M12 100h7l5 70h-6z" fill="#fff" opacity="0.2" />
      <rect x="2" y="86" width="76" height="12" rx="5" fill={dark} /><rect x="6" y="88" width="68" height="3" rx="1.5" fill="#fff" opacity="0.25" />
      <rect x="12" y="118" width="56" height="22" rx="5" fill="#fffaf0" />
      <text x="40" y="133" textAnchor="middle" fontSize="11.5" fontWeight="600" fill={dark}>{label}</text>
    </g>
  );
}

/** The wall and the floor are CSS, so they can be wider than the picture. */
export const Courtyard = () => (
  <svg viewBox="0 0 400 200" aria-hidden="true" className="courtyard">
    <g className="sunlight"><path d="M196 0h52l-66 96h-52z" /><path d="M262 0h52l-66 96h-52z" /></g>
    <StandingBin x={8} body="#2e8b43" dark="#1c612c" label="Wet" delay={150}>
      {/* banana peel */}
      <path d="M40 46c3 0 4 2 4 5 7 4 14 12 14 24-5-2-8-5-11-10l-1 34H34l-1-34c-3 5-6 8-11 10 0-12 7-20 14-24 0-3 1-5 4-5z" fill="#f7cf3d" />
      <path d="M40 54c-4 8-5 18-5 30M40 54c4 8 5 18 5 30" stroke="#c9971a" strokeWidth="2" fill="none" strokeLinecap="round" /><rect x="37" y="43" width="6" height="7" rx="2" fill="#6b4a1f" />
    </StandingBin>
    <StandingBin x={92} body="#1f6fd0" dark="#114a94" label="Dry" delay={260}>
      <g transform="rotate(10 40 70)">
        <rect x="34" y="28" width="12" height="8" rx="2" fill="#e8543f" />
        <path d="M35 38h10v5c6 4 8 8 8 14v42H27V57c0-6 2-10 8-14z" fill="#d7efff" /><path d="M27 62h26v14H27z" fill="#e8543f" />
        <path d="M31 56c0-4 1-6 4-8" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
    </StandingBin>
    <StandingBin x={176} body="#cf3a3a" dark="#962323" label="Sanitary" delay={370}>
      <g transform="rotate(-24 40 70)">
        <rect x="29" y="38" width="23" height="60" rx="11.5" fill="#f3bf9b" /><rect x="29" y="58" width="23" height="20" fill="#fbe3d2" />
        <path d="M36 64h.01M44 64h.01M36 71h.01M44 71h.01M36 48h.01M44 48h.01" stroke="#b97b55" strokeWidth="3" strokeLinecap="round" />
      </g>
    </StandingBin>
    {/* batteries never go in a bin: a tin of their own */}
    <g transform="translate(262 0)">
      <ellipse cx="40" cy="180" rx="40" ry="6" fill="#000" opacity="0.16" />
      <g className="drop" style={{ animationDelay: "480ms" }} transform-origin="40 80">
        <g transform="rotate(8 40 84)">
          <rect x="34" y="50" width="12" height="7" rx="2" fill="#8d949b" /><path d="M27 60a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v54H27z" fill="#2b3338" /><path d="M27 60a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v13H27z" fill="#d98a2b" />
          <path d="M40 61v8M36 65h8" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      </g>
      <path d="M8 108h64v64a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z" fill="#f0ae22" /><path d="M58 108h14v64a6 6 0 0 1-6 6h-8z" fill="#000" opacity="0.1" />
      <rect x="4" y="101" width="72" height="11" rx="5" fill="#a86708" /><rect x="8" y="103" width="64" height="3" rx="1.5" fill="#fff" opacity="0.3" />
      <rect x="12" y="126" width="56" height="22" rx="5" fill="#fffaf0" /><text x="40" y="141" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#7a4a05">Battery</text>
    </g>
    {/* tulsi plant */}
    <g transform="translate(346 0)">
      <ellipse cx="26" cy="180" rx="24" ry="5" fill="#000" opacity="0.16" />
      <path d="M26 138V84M26 124 12 106M26 116l15-16M26 104l-9-16" stroke="#4d6b2f" strokeWidth="3" strokeLinecap="round" fill="none" />
      <g fill="#4f9a4a"><ellipse cx="26" cy="80" rx="7" ry="11" /><ellipse cx="11" cy="103" rx="7" ry="11" transform="rotate(-42 11 103)" /><ellipse cx="42" cy="97" rx="7" ry="11" transform="rotate(42 42 97)" /></g>
      <g fill="#3a7d3d"><ellipse cx="15" cy="86" rx="6" ry="10" transform="rotate(-30 15 86)" /><ellipse cx="36" cy="112" rx="6" ry="10" transform="rotate(58 36 112)" /><ellipse cx="14" cy="120" rx="6" ry="10" transform="rotate(-62 14 120)" /><ellipse cx="35" cy="84" rx="5" ry="9" transform="rotate(28 35 84)" /></g>
      <path d="M6 138h40l-5 36a5 5 0 0 1-5 4H16a5 5 0 0 1-5-4z" fill="#b5562f" /><rect x="3" y="132" width="46" height="10" rx="4" fill="#cf6b40" />
    </g>
  </svg>
);

/** Drawings for the common items, 56 x 56, by item name. */
const DRAWING: Record<string, React.ReactNode> = {
  "Plastic bottle": <><rect x="23" y="4" width="10" height="6" rx="2" fill="#e8543f" /><path d="M24 12h8v4c5 3 7 6 7 11v20a5 5 0 0 1-5 5H22a5 5 0 0 1-5-5V27c0-5 2-8 7-11z" fill="#a9d8f7" /><path d="M17 29h22v11H17z" fill="#e8543f" /><path d="M21 26c0-3 1-5 3-6" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" /></>,
  "Pizza box": <><path d="M6 24h44v22a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" fill="#c98f55" /><path d="M11 8h34l5 16H6z" fill="#e3b57e" /><path d="M28 10 38 22H18z" fill="#f7cf3d" /><circle cx="26" cy="19" r="2" fill="#cf3a3a" /><circle cx="31" cy="18" r="2" fill="#cf3a3a" /><path d="M22 34h12" stroke="#8a5a2a" strokeWidth="3" strokeLinecap="round" /></>,
  "Food scraps": <><path d="M18 13c6 4 14 4 20 0-5 10-5 20 0 30-6-4-14-4-20 0 5-10 5-20 0-30z" fill="#fff0c2" /><path d="M16 11c7 6 17 6 24 0l-3 7c-5 3-13 3-18 0zM16 45c7-6 17-6 24 0l-3-7c-5-3-13-3-18 0z" fill="#cf3a3a" /><path d="M28 13c0-5 2-8 5-9" stroke="#6b4a1f" strokeWidth="3" fill="none" strokeLinecap="round" /><path d="M28 24v5M25 31v3M31 31v3" stroke="#6b4a1f" strokeWidth="2.5" strokeLinecap="round" /></>,
  "Medicine": <><rect x="9" y="12" width="38" height="32" rx="5" fill="#b9c3cc" /><g fill="#e8543f"><circle cx="18" cy="22" r="4.5" /><circle cx="28" cy="22" r="4.5" /><circle cx="38" cy="34" r="4.5" /></g><g fill="#eef2f5"><circle cx="38" cy="22" r="4.5" /><circle cx="18" cy="34" r="4.5" /><circle cx="28" cy="34" r="4.5" /></g></>,
  "Mobile phone": <><rect x="15" y="5" width="26" height="46" rx="5" fill="#2b3338" /><rect x="18" y="10" width="20" height="34" rx="2" fill="#7cc4ee" /><path d="m18 36 7-8 6 6 3-3 4 5v8H18z" fill="#2e8b43" /><circle cx="32" cy="17" r="3" fill="#f7cf3d" /><path d="M26 47.500h4" stroke="#8d949b" strokeWidth="2" strokeLinecap="round" /></>,
  "Vape or e-cigarette": <><g transform="rotate(28 28 30)"><path d="M24 3h8l1 9H23z" fill="#8d949b" /><rect x="20" y="11" width="16" height="41" rx="4" fill="#6a4fa3" /><rect x="20" y="11" width="16" height="7" rx="3" fill="#4a3578" /><circle cx="28" cy="27" r="3" fill="#8ef0c0" /></g></>,
};
export const ItemArt = ({ name }: { name: string }) => <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">{DRAWING[name]}</svg>;

/** The four colours in one row, for the bin guide button. */
export const FourBins = () => (
  <svg viewBox="0 0 116 34" width="116" height="34" aria-hidden="true">
    {["#2e8b43", "#1f6fd0", "#cf3a3a", "#f0ae22"].map((c, i) => <g key={c} transform={`translate(${i * 30} 0)`}><path d="M3 10h20l-2 21a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" fill={c} /><rect x="1" y="4" width="24" height="6" rx="2" fill={c} /><rect x="1" y="4" width="24" height="6" rx="2" fill="#000" opacity="0.25" /></g>)}
  </svg>
);
