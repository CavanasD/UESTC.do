const outline =
  'M0 0 C-32 -43 -75 -20 -102 -71 Q-106 -79 -96 -90 Q-93 -100 -80 -103 Q-79 -114 -62 -114 Q-56 -125 -43 -122 Q-29 -133 -16 -125 Q-9 -123 -9 -110 L-3 -76 Q0 -66 2 -80 L10 -119 Q13 -130 23 -126 Q34 -130 46 -120 Q58 -124 67 -113 Q80 -115 84 -102 Q97 -97 96 -86 Q107 -73 98 -63 C75 -25 33 -42 0 0Z'
function Leaf({ transform, subtle = false }: { transform: string; subtle?: boolean }) {
  return (
    <g transform={transform}>
      <path
        d="M0 -3 Q-1 23 -30 57"
        stroke={subtle ? '#ebbd61' : '#ffd870'}
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
      />
      <path d={outline} fill="url(#gold)" />
      <g clipPath="url(#blade)">
        <path d="M0 0Q-51 -45 -86 -110L-21 -149L-10 -71Z" fill="#fff2a5" opacity=".43" />
        <path d="M0 0 Q22 -110 64 -143 L100 -81 Q25 -53 0 0" fill="#ed951c" opacity=".42" />
        <path d="M0 0Q5 -79 29 -135L4 -144Z" fill="#fff6bd" opacity=".74" />
        {Array.from({ length: 42 }, (_, i) => {
          const side = i % 2 === 0 ? 1 : -1
          const p = Math.floor(i / 2) / 20
          return (
            <path
              key={i}
              d={`M0 0 Q${side * (12 + 35 * p)} ${-65 + p * 32} ${side * 134 * p} ${-155 + 71 * p * p}`}
              fill="none"
              stroke={i % 4 === 0 ? '#e59119' : '#fffae2'}
              strokeOpacity={i % 4 === 0 ? 0.42 : 0.63}
              strokeWidth={i % 7 === 0 ? 1.3 : 0.72}
            />
          )
        })}
      </g>
      <path d={outline} stroke="#ffe49c" strokeWidth=".9" fill="none" />
    </g>
  )
}
export function Ginkgo() {
  return (
    <svg
      className="ginkgo"
      viewBox="0 0 320 215"
      preserveAspectRatio="xMaxYMax slice"
      fill="none"
      aria-label="成电银杏叶"
      role="img"
    >
      <defs>
        <linearGradient id="gold" x1=".2" x2=".8" y1="0" y2=".95">
          <stop stopColor="#fff5af" />
          <stop offset=".42" stopColor="#ffcc48" />
          <stop offset="1" stopColor="#ef891b" />
        </linearGradient>
        <clipPath id="blade">
          <path d={outline} />
        </clipPath>
      </defs>
      <path d="M-8 230 C87 117 209 230 330 -23 L351 260" fill="#007cd0" fillOpacity=".38" />
      <path d="M-50 201 C129 265 138 87 361 132 L367 242 L-35 248Z" fill="#39b5f0" fillOpacity=".29" />
      <path d="M-45 184 Q45 138 158 199 T398 156 L384 274 L-45 270Z" fill="#0e3b88" fillOpacity=".33" />
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          d={`M-30 ${188 + i * 4} C100 ${102 + i * 9} 120 ${315 - i * 8} 338 ${86 - i * 5}`}
          stroke="#9fdbff"
          strokeWidth=".8"
          opacity=".25"
        />
      ))}
      <g opacity=".25" transform="translate(313 70) rotate(-17) scale(1.08)">
        <path d={outline} stroke="#acd6f6" strokeWidth="1" />
        {Array.from({ length: 18 }, (_, i) => (
          <path
            key={i}
            d={`M0 0Q${i * 6 - 54} -58 ${i * 13 - 110} ${-121 + Math.abs(i - 9) * 6}`}
            stroke="#acd6f6"
            strokeWidth=".7"
          />
        ))}
      </g>
      <Leaf transform="translate(225 149) rotate(22) scale(.78)" />
      <Leaf transform="translate(145 181) rotate(-28) scale(.30)" subtle />
      <Leaf transform="translate(86 171) rotate(-58) scale(.135)" subtle />
      <Leaf transform="translate(301 184) rotate(64) scale(.18)" subtle />
    </svg>
  )
}
