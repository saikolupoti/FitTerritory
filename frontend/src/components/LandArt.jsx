// Two pieces of glass land, green against gold.
export default function LandArt() {
  return (
    <svg className="land-art" viewBox="0 0 320 210" aria-hidden="true">
      <defs>
        <linearGradient id="art-green" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#4ade80" /><stop offset="1" stopColor="#16a34a" /></linearGradient>
        <linearGradient id="art-gold" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffd257" /><stop offset="1" stopColor="#e09600" /></linearGradient>
      </defs>
      <g stroke="#fff" strokeOpacity=".16" strokeWidth="5" fill="none"><path d="M-10 150 120 95 330 130M60 220 110 0M210 220 260 0M-10 60 330 40" /></g>
      <path d="M36 112 36 132 84 188 172 168 186 104 186 84Z" fill="#0f6b34" />
      <path d="M36 112 122 52 186 84 172 148 84 168Z" fill="url(#art-green)" stroke="#d1fae0" strokeWidth="3" strokeLinejoin="round" />
      <path d="M186 140 186 158 250 168 300 122 300 104Z" fill="#8a5b00" />
      <path d="M196 86 262 56 300 104 250 150 186 140Z" fill="url(#art-gold)" stroke="#fff3cf" strokeWidth="3" strokeLinejoin="round" />
      <path d="M92 72 148 158 124 162 72 88Z" fill="#fff" opacity=".22" /><path d="M236 68 276 127 262 139 218 77Z" fill="#fff" opacity=".24" />
    </svg>
  );
}
