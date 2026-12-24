// Ingredientes dibujados con código (sin texto) para mostrar las notas de un perfume.
// Cada uno mide más o menos 120 x 120, centrado en (0, 0).
import React from 'react';

const Manzana = () => (
  <g>
    <path d="M0 -38 C-30 -60 -70 -40 -62 4 C-56 44 -26 64 0 52 C26 64 56 44 62 4 C70 -40 30 -60 0 -38 Z" fill="#B3262E" />
    <path d="M-34 -30 C-46 -18 -48 4 -40 18" stroke="#FF8A80" strokeWidth={8} strokeLinecap="round" fill="none" opacity={0.6} />
    <path d="M0 -38 C2 -52 6 -60 12 -66" stroke="#4A2C14" strokeWidth={6} strokeLinecap="round" fill="none" />
    <path d="M10 -58 C26 -76 48 -70 52 -62 C40 -50 22 -50 10 -58 Z" fill="#5E8C2F" />
  </g>
);

const Canela = () => (
  <g transform="rotate(-25)">
    {[-22, 0, 22].map((y, i) => (
      <g key={i} transform={`translate(0 ${y})`}>
        <rect x={-70} y={-11} width={140} height={22} rx={11} fill={i === 1 ? '#8B4A22' : '#7A3F1C'} />
        <ellipse cx={70} cy={0} rx={6} ry={11} fill="#C47A45" />
        <path d={`M ${70} -6 C 62 -2 62 4 70 6`} stroke="#5A2C12" strokeWidth={3} fill="none" />
      </g>
    ))}
  </g>
);

const Lavanda = () => (
  <g>
    {[-22, 0, 22].map((dx, j) => (
      <g key={j} transform={`translate(${dx} 0) rotate(${dx * 0.6})`}>
        <line x1={0} y1={60} x2={0} y2={-30} stroke="#55734A" strokeWidth={5} />
        {Array.from({length: 7}).map((_, i) => (
          <g key={i}>
            <ellipse cx={-7} cy={-30 - i * 9 + 30} rx={7} ry={9} fill={i % 2 ? '#8E6BBF' : '#7A55AE'} />
            <ellipse cx={7} cy={-34 - i * 9 + 30} rx={7} ry={9} fill={i % 2 ? '#7A55AE' : '#9B7BCB'} />
          </g>
        )).slice(0, 7)}
      </g>
    ))}
  </g>
);

const Bergamota = () => (
  <g>
    <circle r={50} fill="#C8C83A" />
    <circle r={50} fill="none" stroke="#9AA02A" strokeWidth={4} />
    <ellipse cx={-16} cy={-18} rx={14} ry={8} fill="#F4F0A0" opacity={0.6} />
    <path d="M-6 -50 C-2 -62 8 -66 16 -64 C12 -56 4 -52 -6 -50 Z" fill="#5E8C2F" />
  </g>
);

const Azahar = () => (
  <g>
    {Array.from({length: 5}).map((_, i) => (
      <ellipse key={i} cx={0} cy={-30} rx={18} ry={32} fill="#FFF8EC" transform={`rotate(${i * 72})`} stroke="#E8DCC4" strokeWidth={2} />
    ))}
    <circle r={14} fill="#E8C24A" />
    {Array.from({length: 8}).map((_, i) => (
      <circle key={i} cx={Math.cos(i * 0.785) * 20} cy={Math.sin(i * 0.785) * 20} r={3.5} fill="#C9902A" />
    ))}
  </g>
);

const Muguet = () => (
  <g>
    <path d="M-10 60 C-10 10 10 -20 40 -50" stroke="#55734A" strokeWidth={5} fill="none" />
    {[[-4, 20], [6, -4], [22, -28], [36, -48]].map(([x, y], i) => (
      <path key={i} d={`M ${x - 12} ${y} C ${x - 12} ${y - 18} ${x + 12} ${y - 18} ${x + 12} ${y} L ${x + 8} ${y + 6} L ${x} ${y + 2} L ${x - 8} ${y + 6} Z`} fill="#FFFDF5" />
    ))}
    <path d="M-30 60 C-60 20 -40 -30 -20 -50 C-20 0 -14 30 -30 60 Z" fill="#6E9A4E" />
  </g>
);

const Vainilla = () => (
  <g transform="rotate(20)">
    {[-12, 6].map((x, i) => (
      <path key={i} d={`M ${x} -70 C ${x + 10} -30 ${x + 10} 30 ${x} 70`} stroke={i ? '#3B2418' : '#2A170E'} strokeWidth={12} strokeLinecap="round" fill="none" />
    ))}
    <g transform="translate(30 -40) rotate(-20)">
      {Array.from({length: 5}).map((_, i) => (
        <ellipse key={i} cx={0} cy={-16} rx={9} ry={18} fill="#F3E3B0" transform={`rotate(${i * 72})`} />
      ))}
      <circle r={7} fill="#E3B44A" />
    </g>
  </g>
);

const Ambar = () => (
  <g>
    <polygon points="-40,-30 0,-56 44,-26 50,22 10,54 -42,36" fill="#D98A2B" opacity={0.9} />
    <polygon points="-40,-30 0,-56 4,-6 -42,36" fill="#F2B055" opacity={0.7} />
    <polygon points="4,-6 44,-26 50,22 10,54" fill="#B8681C" opacity={0.7} />
    <circle cx={-14} cy={-20} r={6} fill="#FFE2B0" opacity={0.8} />
  </g>
);

const Tonka = () => (
  <g>
    {[[-26, -6, -20], [20, 8, 25]].map(([x, y, r], i) => (
      <g key={i} transform={`translate(${x} ${y}) rotate(${r})`}>
        <ellipse rx={34} ry={14} fill="#2E1A10" />
        <path d="M-24 -3 C-10 3 8 -5 24 1 M-20 5 C-6 9 10 3 22 7" stroke="#4A2C1A" strokeWidth={2.5} fill="none" />
      </g>
    ))}
  </g>
);

const Pachuli = () => (
  <g>
    {[-30, 0, 30].map((r, i) => (
      <path key={i} d="M0 50 C-30 20 -30 -30 0 -60 C30 -30 30 20 0 50 Z" fill={i === 1 ? '#3F6B35' : '#4F7D42'} transform={`rotate(${r}) translate(0 -10)`} />
    ))}
    <line x1={0} y1={60} x2={0} y2={-40} stroke="#2E4F26" strokeWidth={3} />
  </g>
);

const Coco = () => (
  <g>
    <circle r={52} fill="#5A3A22" />
    <circle r={40} fill="#FFFBF2" />
    <circle r={52} fill="none" stroke="#3E2614" strokeWidth={6} />
  </g>
);

const Cuero = () => (
  <g>
    <path d="M-60 -40 C-20 -56 30 -50 60 -36 L56 40 C20 52 -24 52 -58 40 Z" fill="#6B3A1E" />
    <path d="M-52 -30 C-18 -44 28 -40 52 -28 L48 32 C18 42 -22 42 -50 32 Z" fill="none" stroke="#C9A227" strokeWidth={3} strokeDasharray="8 6" />
  </g>
);

export const INGREDIENTES: Record<string, () => JSX.Element> = {
  manzana: Manzana, canela: Canela, lavanda: Lavanda, bergamota: Bergamota, azahar: Azahar,
  muguet: Muguet, vainilla: Vainilla, ambar: Ambar, tonka: Tonka, pachuli: Pachuli, coco: Coco, cuero: Cuero,
};

export const Ingrediente: React.FC<{nombre: string}> = ({nombre}) => {
  const Dibujo = INGREDIENTES[nombre];
  return Dibujo ? <Dibujo /> : <circle r={30} fill="#E8C27A" opacity={0.6} />;
};
