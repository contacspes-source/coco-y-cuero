// Piezas base de dibujo: cámara con capas (parallax), niebla, polvo de luz y viñeta.
import React, {createContext, useContext} from 'react';
import {random, useCurrentFrame} from 'remotion';
import {C} from './estilo';

export const ANCHO = 1080;
export const ALTO = 1920;

// ---------- Cámara con profundidad (efecto 2.5D / parallax) ----------
// Cada capa tiene una profundidad z: z pequeña = cerca (se mueve mucho), z grande = lejos (casi no se mueve).
type Camara = {zoom: number; dx: number; dy: number; cx: number; cy: number};
const CamaraCtx = createContext<Camara>({zoom: 1, dx: 0, dy: 0, cx: ANCHO / 2, cy: 1100});

export const Escenario: React.FC<{camara: Partial<Camara>; children: React.ReactNode}> = ({camara, children}) => (
  <CamaraCtx.Provider value={{zoom: 1, dx: 0, dy: 0, cx: ANCHO / 2, cy: 1100, ...camara}}>
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
      {children}
    </svg>
  </CamaraCtx.Provider>
);

export const Capa: React.FC<{z: number; children: React.ReactNode; opacidad?: number}> = ({z, children, opacidad = 1}) => {
  const {zoom, dx, dy, cx, cy} = useContext(CamaraCtx);
  const k = 1 / z;
  const s = 1 + (zoom - 1) * k;
  return (
    <g opacity={opacidad} transform={`translate(${cx + dx * k} ${cy + dy * k}) scale(${s}) translate(${-cx} ${-cy})`}>
      {children}
    </g>
  );
};



// ---------- Niebla que se desliza ----------
export const Niebla: React.FC<{y: number; alto: number; opacidad?: number; velocidad?: number; semilla?: string}> = ({
  y, alto, opacidad = 0.22, velocidad = 0.6, semilla = 'n',
}) => {
  const frame = useCurrentFrame();
  const id = `blur-${semilla}`;
  return (
    <g opacity={opacidad}>
      <defs>
        <filter id={id} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={alto * 0.35} />
        </filter>
      </defs>
      {Array.from({length: 6}).map((_, i) => {
        const base = random(`${semilla}${i}`) * 1800;
        const x = ((base + frame * velocidad * (0.6 + 0.4 * random(`${semilla}v${i}`))) % 1800) - 400;
        return <ellipse key={i} cx={x} cy={y + (random(`${semilla}y${i}`) - 0.5) * alto} rx={420} ry={alto / 2} fill={C.niebla} filter={`url(#${id})`} />;
      })}
    </g>
  );
};


// ---------- Polvo flotando en la luz ----------
export const Polvo: React.FC<{n?: number; x0?: number; y0?: number; ancho?: number; alto?: number; semilla?: string}> = ({
  n = 40, x0 = 0, y0 = 0, ancho = ANCHO, alto = ALTO, semilla = 'pol',
}) => {
  const frame = useCurrentFrame();
  return (
    <g fill={C.luzSuave}>
      {Array.from({length: n}).map((_, i) => {
        const bx = random(`${semilla}x${i}`) * ancho;
        const by = random(`${semilla}y${i}`) * alto;
        const x = x0 + bx + Math.sin(frame * 0.02 + i) * 24;
        const y = y0 + ((by - frame * (0.6 + random(`${semilla}v${i}`)) + alto * 10) % alto);
        return <circle key={i} cx={x} cy={y} r={1.5 + 2 * random(`${semilla}r${i}`)} opacity={0.15 + 0.3 * random(`${semilla}o${i}`)} />;
      })}
    </g>
  );
};

// ---------- Viñeta (bordes oscuros) ----------
export const Vineta: React.FC<{fuerza?: number}> = ({fuerza = 0.75}) => (
  <>
    <defs>
      <radialGradient id="vineta" cx="0.5" cy="0.5" r="0.75">
        <stop offset="0.45" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity={fuerza} />
      </radialGradient>
    </defs>
    <rect x={0} y={0} width={ANCHO} height={ALTO} fill="url(#vineta)" />
  </>
);

