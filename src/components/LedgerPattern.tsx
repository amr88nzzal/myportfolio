import React, { useId } from 'react';

/**
 * Decorative background: faint ledger rules plus a scatter of accounting and
 * programming symbols (∑, Dr | Cr, GL/AR/AP, binary, λ, </> …). Purely visual.
 *
 * variant="band"   – on the dark brand band (header/hero): gold glyphs.
 * variant="subtle" – behind the page body: ink glyphs in light mode, gold in dark mode.
 * Colors and opacities come from CSS variables in index.css (.ledger-band / .ledger-subtle).
 */
type Glyph = [text: string, x: number, y: number, rotate: number, size: number];

const TILE_W = 440;
const TILE_H = 420;

const GLYPHS: Glyph[] = [
  ['∑', 18, 48, -8, 32],
  ['{ }', 120, 34, 0, 20],
  ['GL', 214, 58, 0, 20],
  ['%', 300, 40, 10, 24],
  ['1010010110', 330, 96, 0, 12],
  ['</>', 40, 118, 0, 18],
  ['λ', 150, 120, 0, 28],
  ['Dr | Cr', 236, 140, 0, 14],
  ['AR', 392, 160, 0, 18],
  ['±', 96, 178, 0, 22],
  ['x => x * 1.19', 150, 206, 0, 13],
  ['=', 330, 206, 0, 26],
  ['0110', 14, 236, 0, 14],
  ['AP', 288, 258, 0, 20],
  ['÷', 214, 262, 0, 24],
  ['1,250.00', 60, 290, 0, 13],
  ['∆', 380, 286, -6, 22],
  ['IFRS', 160, 318, 0, 14],
  ['×', 30, 344, 0, 20],
  ['()=>', 250, 340, 0, 15],
  ['€', 350, 354, 0, 20],
  ['#', 104, 380, 12, 18],
  ['≠', 212, 396, 0, 20],
  ['SUM(debit)', 286, 404, 0, 12],
  ['01001', 8, 410, 0, 12],
  ['≈', 406, 230, 0, 18],
  ['λ', 410, 30, 0, 18],
  ['VAT 19%', 50, 76, 0, 12],
];

export default function LedgerPattern({ className = '', variant = 'band' }: { className?: string; variant?: 'band' | 'subtle' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg aria-hidden="true" className={`ledger-${variant} pointer-events-none absolute inset-0 h-full w-full ${className}`}>
      <defs>
        <pattern id={`rules-${id}`} width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 31.5H32" className="ledger-rule" />
        </pattern>
        <pattern id={`glyphs-${id}`} width={TILE_W} height={TILE_H} patternUnits="userSpaceOnUse">
          {GLYPHS.map(([g, x, y, r, size]) => (
            <text
              key={`${g}-${x}-${y}`}
              x={x}
              y={y}
              fontSize={size}
              transform={r ? `rotate(${r} ${x} ${y})` : undefined}
              className="ledger-glyph"
              fontFamily="'IBM Plex Mono', monospace"
              fontWeight="600"
              direction="ltr"
            >
              {g}
            </text>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#rules-${id})`} />
      <rect width="100%" height="100%" fill={`url(#glyphs-${id})`} />
    </svg>
  );
}
