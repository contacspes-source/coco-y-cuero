// Íconos para las fichas de perfume: ingredientes (dentro de un círculo blanco) y momentos de uso.
// Todo dibujado con código. Cada dibujo cabe en un cuadro de -50 a 50.
import React from 'react';
import {INGREDIENTES} from './ingredientes';

const Citrico = ({color, interior}: {color: string; interior: string}) => (
  <g>
    <circle r={40} fill={color} />
    <circle r={32} fill={interior} />
    {Array.from({length: 8}).map((_, i) => (
      <line key={i} x1={0} y1={0} x2={Math.cos(i * 0.785) * 30} y2={Math.sin(i * 0.785) * 30} stroke={color} strokeWidth={3} />
    ))}
    <circle r={5} fill={color} />
  </g>
);

const Baya = ({color}: {color: string}) => (
  <g>
    {[[-14, 4], [12, 6], [0, -14], [-2, 18], [16, -12], [-16, -12]].map(([x, y], i) => (
      <circle key={i} cx={x} cy={y} r={14} fill={color} stroke="#00000022" strokeWidth={2} />
    ))}
    <path d="M0 -26 C-8 -40 -2 -46 8 -44" stroke="#4E7A35" strokeWidth={5} fill="none" strokeLinecap="round" />
  </g>
);

const Flor = ({color, centro = '#E8C24A'}: {color: string; centro?: string}) => (
  <g>
    {Array.from({length: 6}).map((_, i) => (
      <ellipse key={i} cx={0} cy={-22} rx={14} ry={24} fill={color} stroke="#D9C9A8" strokeWidth={2} transform={`rotate(${i * 60})`} />
    ))}
    <circle r={11} fill={centro} />
  </g>
);

const Hoja = ({color}: {color: string}) => (
  <g>
    <path d="M0 42 C-34 14 -30 -28 0 -44 C30 -28 34 14 0 42 Z" fill={color} />
    <path d="M0 40 L0 -38 M0 -10 L-14 -22 M0 8 L14 -6 M0 22 L-12 12" stroke="#FFFFFF66" strokeWidth={3} fill="none" />
  </g>
);

const Semilla = ({color}: {color: string}) => (
  <g>
    {[[-14, -8, -30], [14, 6, 30], [-2, 18, 0]].map(([x, y, r], i) => (
      <ellipse key={i} cx={x} cy={y} rx={13} ry={20} fill={color} transform={`rotate(${r} ${x} ${y})`} />
    ))}
  </g>
);

const Madera = ({color}: {color: string}) => (
  <g>
    <circle r={40} fill={color} />
    {[30, 21, 12, 5].map((r) => <circle key={r} r={r} fill="none" stroke="#00000033" strokeWidth={3} />)}
  </g>
);

const Humo = () => (
  <g fill="none" stroke="#9C8E80" strokeWidth={6} strokeLinecap="round">
    <path d="M-10 40 C-30 20 10 10 -8 -10 C-24 -26 6 -34 -4 -46" />
    <path d="M12 40 C-4 22 28 12 12 -6" opacity={0.6} />
  </g>
);

const Nube = () => (
  <g fill="#EADCF2">
    <circle cx={-16} cy={6} r={20} /><circle cx={10} cy={-4} r={24} /><circle cx={22} cy={14} r={16} /><circle cx={-2} cy={18} r={16} />
  </g>
);

// Ingredientes para las fichas (los de ingredientes.tsx también sirven).
const NOTAS: Record<string, () => JSX.Element> = {
  limon: () => <Citrico color="#E6C619" interior="#FFF3A6" />,
  mandarina: () => <Citrico color="#F08A1C" interior="#FFC680" />,
  naranja: () => <Citrico color="#F07A10" interior="#FFB260" />,
  toronja: () => <Citrico color="#E8655A" interior="#FFB0A0" />,
  frambuesa: () => <Baya color="#D6334F" />,
  grosella: () => <Baya color="#4A1E4F" />,
  rosa: () => <Flor color="#E8708A" centro="#C2405A" />,
  peonia: () => <Flor color="#F4A6C0" centro="#E07898" />,
  jazmin: () => <Flor color="#FFF4D6" />,
  violeta: () => <Flor color="#8A5BC4" centro="#F2D24A" />,
  iris: () => <Flor color="#6E7FD6" centro="#F2D24A" />,
  menta: () => <Hoja color="#3FA65A" />,
  cardamomo: () => <Semilla color="#8FAF5A" />,
  nuez: () => <Semilla color="#8A5A34" />,
  pimienta: () => <Semilla color="#E37A8A" />,
  cedro: () => <Madera color="#B07A4A" />,
  sandalo: () => <Madera color="#D6A878" />,
  incienso: () => <Humo />,
  almizcle: () => <Nube />,
  labdano: () => <Hoja color="#6B5A2A" />,
  salvia: () => <Hoja color="#8AA68A" />,
  coco: () => (
    <g><circle r={38} fill="#6B4226" /><circle r={30} fill="#FFFDF7" stroke="#E8DCC6" strokeWidth={3} />
      <path d="M-38 0 C-34 -24 -18 -36 0 -38" stroke="#4A2A14" strokeWidth={5} fill="none" /></g>
  ),
  tonka: () => (
    <g><ellipse rx={36} ry={17} fill="#3A2416" transform="rotate(-20)" /><path d="M-26 6 C-8 -2 10 -2 26 -14" stroke="#6A4A34" strokeWidth={4} fill="none" /></g>
  ),
  ciruela: () => (
    <g><ellipse rx={34} ry={38} fill="#5A2A6A" /><ellipse cx={-12} cy={-14} rx={8} ry={12} fill="#9A6AAA" opacity={0.6} />
      <path d="M0 -36 C4 -46 10 -50 16 -50" stroke="#4E7A35" strokeWidth={5} fill="none" /></g>
  ),
  pera: () => (
    <g><path d="M0 -30 C-14 -30 -14 -8 -22 4 C-36 22 -24 44 0 44 C24 44 36 22 22 4 C14 -8 14 -30 0 -30 Z" fill="#B8C83A" />
      <path d="M0 -30 L4 -46" stroke="#5A3A1A" strokeWidth={5} /><path d="M4 -42 C16 -52 28 -46 30 -40 C20 -36 10 -38 4 -42 Z" fill="#5E8C2F" /></g>
  ),
  pina: () => (
    <g><ellipse cy={10} rx={28} ry={36} fill="#E8B02A" />
      {[-12, 0, 12].map((x) => [-10, 6, 22].map((y) => <path key={`${x}${y}`} d={`M${x - 6} ${y} L${x} ${y - 6} L${x + 6} ${y}`} stroke="#A0701A" strokeWidth={3} fill="none" />))}
      {[-20, -8, 4, 16].map((r, i) => <path key={i} d="M0 -24 C-6 -40 -4 -50 0 -56 C4 -50 6 -40 0 -24 Z" fill="#4E8A35" transform={`rotate(${r * 1.5})`} />)}</g>
  ),
  anis: () => (
    <g>{Array.from({length: 8}).map((_, i) => <ellipse key={i} cx={0} cy={-22} rx={9} ry={20} fill="#8A4A2A" transform={`rotate(${i * 45})`} />)}
      <circle r={8} fill="#5A2A14" /></g>
  ),
  marino: () => (
    <g fill="none" stroke="#2A9AD6" strokeWidth={7} strokeLinecap="round">
      <path d="M-40 -14 C-26 -28 -14 0 0 -14 C14 -28 26 0 40 -14" /><path d="M-40 10 C-26 -4 -14 24 0 10 C14 -4 26 24 40 10" opacity={0.7} />
      <path d="M-30 32 C-18 22 -8 40 4 30" opacity={0.4} /></g>
  ),
  abedul: () => <Madera color="#6A4A34" />,
  jengibre: () => (
    <g><path d="M-36 10 C-30 -10 -10 -6 -4 -20 C2 -34 20 -30 22 -16 C34 -14 40 4 28 14 C20 30 -10 30 -36 10 Z" fill="#D8A860" />
      <path d="M-20 8 C-8 4 6 10 18 4" stroke="#A87A3A" strokeWidth={3} fill="none" /></g>
  ),
  benjui: () => (
    <g><polygon points="-30,-20 4,-40 36,-14 30,26 -6,40 -36,16" fill="#C07A3A" /><polygon points="-30,-20 4,-40 2,0 -36,16" fill="#E09A50" opacity={0.7} /></g>
  ),
  higo: () => (
    <g><path d="M0 -38 C-10 -24 -38 -6 -34 18 C-30 40 30 40 34 18 C38 -6 10 -24 0 -38 Z" fill="#6A8A3A" />
      <path d="M0 -38 L2 -48" stroke="#4A3A1A" strokeWidth={5} /><ellipse cx={-10} cy={6} rx={6} ry={12} fill="#A8C86A" opacity={0.6} /></g>
  ),
  agua_coco: () => (
    <g><circle r={38} fill="#6A9A3A" /><circle r={30} fill="#FFFBF2" /><circle r={22} fill="#DCEFF8" />
      <rect x={10} y={-56} width={6} height={44} rx={3} fill="#E8605A" transform="rotate(20)" /></g>
  ),
};

export const Nota: React.FC<{nombre: string}> = ({nombre}) => {
  const Dibujo = NOTAS[nombre] ?? INGREDIENTES[nombre];
  if (!Dibujo) return <circle r={30} fill="#E8C27A" />;
  // Los de ingredientes.tsx miden ~120: los encogemos para que quepan en el círculo.
  return NOTAS[nombre] ? <Dibujo /> : <g transform="scale(0.62)"><Dibujo /></g>;
};

// Momentos de uso.
const MOMENTOS: Record<string, () => JSX.Element> = {
  luna: () => <g><circle r={34} fill="#3A3A6A" /><circle cx={12} cy={-8} r={28} fill="#FFFFFF" /></g>,
  sol: () => (
    <g>
      {Array.from({length: 8}).map((_, i) => <rect key={i} x={-4} y={-46} width={8} height={16} rx={4} fill="#F2B02A" transform={`rotate(${i * 45})`} />)}
      <circle r={24} fill="#F2B02A" />
    </g>
  ),
  corazon: () => <path d="M0 34 C-50 0 -36 -40 0 -18 C36 -40 50 0 0 34 Z" fill="#E0405A" />,
  copa: () => (
    <g fill="none" stroke="#B8862A" strokeWidth={6} strokeLinecap="round">
      <path d="M-22 -36 L22 -36 C22 -6 -22 -6 -22 -36 Z" fill="#E8C27A" /><line x1={0} y1={-12} x2={0} y2={26} /><line x1={-16} y1={30} x2={16} y2={30} />
    </g>
  ),
  maletin: () => (
    <g><rect x={-36} y={-20} width={72} height={48} rx={8} fill="#8A5A34" /><rect x={-14} y={-32} width={28} height={14} rx={4} fill="none" stroke="#8A5A34" strokeWidth={6} /><rect x={-36} y={-2} width={72} height={6} fill="#6B4224" /></g>
  ),
  ola: () => (
    <g fill="none" stroke="#2A9AD6" strokeWidth={7} strokeLinecap="round">
      <path d="M-40 -6 C-26 -20 -14 8 0 -6 C14 -20 26 8 40 -6" /><path d="M-40 16 C-26 2 -14 30 0 16 C14 2 26 30 40 16" opacity={0.6} />
    </g>
  ),
  copo: () => (
    <g stroke="#6AB0D8" strokeWidth={6} strokeLinecap="round">
      {[0, 60, 120].map((r) => <line key={r} x1={0} y1={-38} x2={0} y2={38} transform={`rotate(${r})`} />)}
    </g>
  ),
  fuego: () => <path d="M0 40 C-30 30 -30 0 -10 -16 C-12 -2 -2 2 0 -6 C2 -24 10 -34 6 -46 C30 -26 34 30 0 40 Z" fill="#E8602A" />,
};

export const Momento: React.FC<{icono: string}> = ({icono}) => {
  const Dibujo = MOMENTOS[icono];
  return Dibujo ? <Dibujo /> : <circle r={30} fill="#E8C27A" />;
};
