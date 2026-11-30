// The chorbros mascot: a masked "chor" (thief) in a striped jumper, washing a
// plate. Drawn on a 512 grid with the figure inside the maskable safe zone so
// phones can crop the icon to a circle or squircle.
export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <clipPath id="torso"><path d="M138 470 Q140 352 256 340 Q372 352 374 470 Z"/></clipPath>
  </defs>
  <rect width="512" height="512" fill="#1D4ED8"/>
  <g transform="translate(256 290) scale(1.12) translate(-256 -290)">

  <g fill="#FFFFFF" stroke="#171717" stroke-width="5">
    <circle cx="372" cy="268" r="16"/>
    <circle cx="402" cy="230" r="10"/>
    <circle cx="372" cy="208" r="6"/>
    <circle cx="132" cy="300" r="11"/>
    <circle cx="112" cy="268" r="6"/>
  </g>

  <g clip-path="url(#torso)">
    <rect x="120" y="330" width="272" height="160" fill="#171717"/>
    <g fill="#FFFFFF">
      <rect x="120" y="372" width="272" height="16"/>
      <rect x="120" y="408" width="272" height="16"/>
      <rect x="120" y="444" width="272" height="16"/>
    </g>
  </g>
  <rect x="234" y="296" width="44" height="50" fill="#F2C9A0"/>

  <circle cx="256" cy="214" r="92" fill="#F2C9A0" stroke="#171717" stroke-width="6"/>
  <path d="M164 210 A92 92 0 0 1 348 210 Z" fill="#171717"/>
  <rect x="156" y="190" width="200" height="34" rx="17" fill="#171717"/>
  <rect x="170" y="200" width="172" height="8" rx="4" fill="#FFFFFF" opacity="0.9"/>
  <circle cx="256" cy="112" r="20" fill="#171717"/>

  <rect x="166" y="230" width="180" height="44" rx="22" fill="#171717"/>
  <ellipse cx="222" cy="252" rx="21" ry="15" fill="#FFFFFF"/>
  <ellipse cx="290" cy="252" rx="21" ry="15" fill="#FFFFFF"/>
  <circle cx="227" cy="257" r="7.5" fill="#171717"/>
  <circle cx="295" cy="257" r="7.5" fill="#171717"/>
  <path d="M230 284 Q256 300 284 284" fill="none" stroke="#171717" stroke-width="7" stroke-linecap="round"/>

  <circle cx="256" cy="404" r="64" fill="#FFFFFF" stroke="#171717" stroke-width="7"/>
  <circle cx="256" cy="404" r="38" fill="none" stroke="#DDD9D0" stroke-width="6"/>
  <path d="M232 372 Q244 364 258 364" fill="none" stroke="#9DB6F5" stroke-width="6" stroke-linecap="round"/>

  <rect x="300" y="352" width="54" height="34" rx="9" fill="#F5B700" stroke="#171717" stroke-width="6" transform="rotate(-18 327 369)"/>
  <circle cx="186" cy="404" r="21" fill="#F2C9A0" stroke="#171717" stroke-width="6"/>
  <circle cx="330" cy="386" r="21" fill="#F2C9A0" stroke="#171717" stroke-width="6"/>
  </g>
</svg>`;

export const LOGO_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(LOGO_SVG)}`;
