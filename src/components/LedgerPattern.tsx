import React from 'react';

/**
 * Decorative background for dark brand bands: faint ledger rules plus a scatter of
 * accounting and programming symbols (∑ % ± = { } </> 0 1 …). Purely visual.
 */
const GLYPHS: Array<[string, number, number, number, number]> = [
  // [glyph, x, y, rotation, size]
  ['∑', 18, 44, -8, 30],
  ['{ }', 120, 30, 0, 20],
  ['%', 210, 70, 10, 24],
  ['</>', 52, 120, 0, 18],
  ['±', 160, 132, 0, 22],
  ['Dr | Cr', 222, 150, 0, 14],
  ['=', 98, 190, 0, 26],
  ['0 1', 14, 214, 0, 16],
  ['÷', 196, 214, 0, 24],
  ['∆', 132, 262, -6, 22],
  ['×', 40, 290, 0, 20],
  ['()=>', 220, 286, 0, 15],
  ['€', 268, 40, 0, 20],
  ['#', 80, 78, 12, 18],
  ['≈', 264, 236, 0, 20],
  ['1,250.00', 150, 176, 0, 13],
];

export default function LedgerPattern({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}>
      <defs>
        <pattern id="ledger-rules" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 31.5H32" stroke="currentColor" strokeOpacity="0.06" />
        </pattern>
        <pattern id="ledger-glyphs" width="300" height="320" patternUnits="userSpaceOnUse">
          {GLYPHS.map(([g, x, y, r, size]) => (
            <text
              key={`${g}-${x}-${y}`}
              x={x}
              y={y}
              fontSize={size}
              transform={r ? `rotate(${r} ${x} ${y})` : undefined}
              fill="var(--gold)"
              fillOpacity="0.13"
              fontFamily="'IBM Plex Mono', 'Cairo', monospace"
              fontWeight="600"
              direction="ltr"
            >
              {g}
            </text>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#ledger-rules)" />
      <rect width="100%" height="100%" fill="url(#ledger-glyphs)" />
    </svg>
  );
}
