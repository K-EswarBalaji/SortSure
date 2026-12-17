/** Small inline icons (no icon library, so nothing extra to download). */
type P = { size?: number; className?: string };
const svg = (size: number, className: string | undefined, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>{children}</svg>
);

export const Camera = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></>);
export const Image = ({ size = 22, className }: P) => svg(size, className, <>
  <rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>);
export const Search = ({ size = 22, className }: P) => svg(size, className, <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>);
export const Lock = ({ size = 16, className }: P) => svg(size, className, <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>);
export const Battery = ({ size = 22, className }: P) => svg(size, className, <>
  <rect x="2" y="7" width="17" height="10" rx="2" /><path d="M22 11v2" /><path d="m11 9-2 3h3l-2 3" /></>);
export const Bin = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></>);
export const Alert = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4" /><path d="M12 17h.01" /></>);
export const Check = ({ size = 22, className }: P) => svg(size, className, <path d="m5 12 5 5 9-10" />);
export const Chevron = ({ size = 18, className }: P) => svg(size, className, <path d="m9 6 6 6-6 6" />);
export const Help = ({ size = 22, className }: P) => svg(size, className, <>
  <circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" /><path d="M12 17h.01" /></>);
export const Pin = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>);
export const Leaf = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15" /><path d="M5 19 13 11" /></>);

export const Bulb = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M9 17h6M10 21h4" /><path d="M9 17c0-2-.3-2.5-1-3a6 6 0 1 1 8 0c-.7.5-1 1-1 3" /></>);
export const Sound = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M4 10v4h4l5 4V6l-5 4z" /><path d="M16.5 9.5a4 4 0 0 1 0 5M19 7a8 8 0 0 1 0 10" /></>);
export const Move = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M3 12h18" /><path d="m7 8-4 4 4 4M17 8l4 4-4 4" /></>);
export const Heat = ({ size = 22, className }: P) => svg(size, className, <path d="M6 20c-3-4 3-5 0-9-1.5-2-1-4 0-6M12 20c-3-4 3-5 0-9-1.5-2-1-4 0-6M18 20c-3-4 3-5 0-9-1.5-2-1-4 0-6" />);
export const Plug = ({ size = 22, className }: P) => svg(size, className, <>
  <path d="M9 3v5M15 3v5" /><path d="M6 8h12v3a6 6 0 0 1-12 0z" /><path d="M12 17v4" /></>);

/** Picture of the bin for the result screen, painted in the stream's colour. */
export const BinArt = ({ colour, label, crossed }: { colour: string; label: string; crossed?: boolean }) => (
  <svg viewBox="0 0 160 170" width="150" height="160" role="img" aria-label={crossed ? "Do not use the bin" : `${label} bin`} className="bin-art">
    <ellipse cx="80" cy="160" rx="58" ry="7" fill="#000" opacity="0.08" />
    <rect x="66" y="8" width="28" height="10" rx="4" fill={colour} style={{ filter: "brightness(0.75)" }} />
    <rect x="22" y="16" width="116" height="20" rx="6" fill={colour} style={{ filter: "brightness(0.8)" }} />
    <path d="M30 38h100l-10 116H40z" fill={colour} />
    <path d="M58 52v88M80 52v88M102 52v88" stroke="#fff" strokeOpacity="0.28" strokeWidth="6" strokeLinecap="round" />
    {!crossed && <rect x="44" y="82" width="72" height="26" rx="6" fill="#fff" />}
    {!crossed && <text x="80" y="100" textAnchor="middle" fontSize={label.length > 6 ? 13 : 16} fontWeight="700" fill={colour} fontFamily="system-ui, sans-serif">{label.toUpperCase()}</text>}
    {crossed && <g stroke="#c62828" strokeWidth="11" strokeLinecap="round"><path d="M24 24l112 128" /><circle cx="80" cy="88" r="74" fill="none" /></g>}
  </svg>
);
