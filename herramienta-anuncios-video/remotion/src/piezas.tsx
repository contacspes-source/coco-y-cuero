// Piezas de dibujo reutilizables. Todo es SVG hecho con código: no hay imágenes.
import React, {createContext, useContext} from 'react';
import {random, useCurrentFrame} from 'remotion';
import {C, mezclar, parpadeo} from './estilo';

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

// ---------- Cielo y luna ----------
export const Cielo: React.FC<{horizonte?: number; luna?: [number, number]}> = ({horizonte = 1100, luna}) => (
  <>
    <defs>
      <linearGradient id="cielo" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={C.fondo} />
        <stop offset={horizonte / ALTO} stopColor={mezclar(C.noche, C.niebla, 0.25)} />
        <stop offset="1" stopColor={C.fondo} />
      </linearGradient>
      <radialGradient id="halo">
        <stop offset="0" stopColor="#DCE3EE" stopOpacity="0.35" />
        <stop offset="1" stopColor="#DCE3EE" stopOpacity="0" />
      </radialGradient>
    </defs>
    <rect x={-400} y={-400} width={ANCHO + 800} height={ALTO + 800} fill="url(#cielo)" />
    {luna ? (
      <>
        <circle cx={luna[0]} cy={luna[1]} r={260} fill="url(#halo)" />
        <circle cx={luna[0]} cy={luna[1]} r={62} fill="#D9DEE6" opacity={0.9} />
      </>
    ) : null}
  </>
);

// ---------- Árbol seco ----------
export const Arbol: React.FC<{x: number; y: number; alto: number; grosor: number; color: string; semilla: string; nRamas?: number; largoRamas?: number; borde?: number}> = ({
  x, y, alto, grosor, color, semilla, nRamas, largoRamas = 1, borde = 0,
}) => {
  const ramas = [];
  const n = nRamas ?? 5 + Math.floor(random(semilla + 'n') * 4);
  for (let i = 0; i < n; i++) {
    const r = (k: string) => random(`${semilla}-${i}-${k}`);
    const lado = i % 2 === 0 ? -1 : 1;
    const h = y - alto * (0.3 + 0.65 * r('h'));
    const largo = alto * (0.12 + 0.2 * r('l')) * largoRamas;
    const ang = (-25 - 40 * r('a')) * (Math.PI / 180);
    const x2 = x + lado * Math.cos(ang) * largo;
    const y2 = h + Math.sin(ang) * largo;
    const g = grosor * (0.18 + 0.15 * r('g'));
    ramas.push(
      <g key={i}>
        <line x1={x} y1={h} x2={x2} y2={y2} stroke={color} strokeWidth={g} strokeLinecap="round" />
        <line x1={x2} y1={y2} x2={x2 + lado * largo * 0.35} y2={y2 - largo * 0.4} stroke={color} strokeWidth={g * 0.55} strokeLinecap="round" />
        <line x1={(x + x2) / 2} y1={(h + y2) / 2} x2={(x + x2) / 2 + lado * largo * 0.2} y2={(h + y2) / 2 - largo * 0.45} stroke={color} strokeWidth={g * 0.45} strokeLinecap="round" />
      </g>,
    );
  }
  return (
    <g>
      <path
        d={`M ${x - grosor * 0.9} ${y + 4} Q ${x - grosor * 0.45} ${y - alto * 0.08} ${x - grosor * 0.18} ${y - alto}
            L ${x + grosor * 0.18} ${y - alto} Q ${x + grosor * 0.45} ${y - alto * 0.08} ${x + grosor * 0.9} ${y + 4} Z`}
        fill={color}
      />
      {borde > 0 ? (
        <path d={`M ${x + grosor * 0.85} ${y} Q ${x + grosor * 0.42} ${y - alto * 0.08} ${x + grosor * 0.16} ${y - alto * 0.9}`}
          stroke={C.luz} strokeWidth={Math.max(2, grosor * 0.06)} fill="none" opacity={borde} />
      ) : null}
      {ramas}
    </g>
  );
};

// Fila de árboles a cierta distancia (cuanta más niebla, más lejos se ve).
export const FilaArboles: React.FC<{y: number; alto: number; grosor: number; color: string; n: number; semilla: string; desde?: number; hasta?: number}> = ({
  y, alto, grosor, color, n, semilla, desde = -200, hasta = ANCHO + 200,
}) => (
  <>
    {Array.from({length: n}).map((_, i) => {
      const r = (k: string) => random(`${semilla}-${i}-${k}`);
      const x = desde + ((hasta - desde) * (i + 0.2 + 0.6 * r('x'))) / n;
      return <Arbol key={i} x={x} y={y + 30 * r('y')} alto={alto * (0.75 + 0.5 * r('a'))} grosor={grosor * (0.7 + 0.6 * r('g'))} color={color} semilla={`${semilla}${i}`} />;
    })}
  </>
);

// ---------- Cráneo clavado ----------
export const Craneo: React.FC<{x: number; y: number; escala?: number; giro?: number; luz?: number}> = ({x, y, escala = 1, giro = 0, luz = 0.4}) => {
  const hueso = mezclar(mezclar('#CFC6B2', C.noche, 0.55), C.luzSuave, luz * 0.35);
  return (
    <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${escala})`}>
      <ellipse cx={0} cy={0} rx={30} ry={33} fill={hueso} />
      <rect x={-18} y={18} width={36} height={22} rx={8} fill={hueso} />
      <ellipse cx={-11} cy={4} rx={8} ry={9} fill={C.fondo} />
      <ellipse cx={11} cy={4} rx={8} ry={9} fill={C.fondo} />
      <path d="M 0 15 L -4 23 L 4 23 Z" fill={C.fondo} />
      {[-10, -3.5, 3.5, 10].map((d) => (
        <line key={d} x1={d} y1={31} x2={d} y2={39} stroke={C.fondo} strokeWidth={2} />
      ))}
      <circle cx={0} cy={-26} r={4} fill="#2A2F38" />
    </g>
  );
};

// ---------- Cuervo ----------
export const Cuervo: React.FC<{x: number; y: number; escala?: number; mira?: 1 | -1; semilla?: number}> = ({x, y, escala = 1, mira = 1, semilla = 0}) => {
  const frame = useCurrentFrame();
  // De vez en cuando gira la cabeza.
  const gira = Math.sin(frame * 0.07 + semilla) > 0.6 ? -1 : 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${escala * mira} ${escala})`} fill="#07090D">
      <path d="M -26 6 Q -5 -18 18 -4 Q 22 8 6 14 Q -12 18 -26 6 Z" />
      <path d="M -24 6 L -50 18 L -44 4 Z" />
      <g transform={`translate(18 -10) scale(${gira} 1)`}>
        <circle cx={0} cy={0} r={10} />
        <path d="M 7 -3 L 22 2 L 7 4 Z" />
      </g>
      <line x1={-2} y1={14} x2={-4} y2={26} stroke="#07090D" strokeWidth={2.5} />
      <line x1={6} y1={14} x2={6} y2={26} stroke="#07090D" strokeWidth={2.5} />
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

// ---------- Luz cálida (antorcha, vela) ----------
export const Luz: React.FC<{x: number; y: number; radio: number; fuerza?: number; semilla?: number}> = ({x, y, radio, fuerza = 0.55, semilla = 0}) => {
  const frame = useCurrentFrame();
  const f = parpadeo(frame, semilla);
  const id = `luz-${semilla}-${Math.round(x)}`;
  return (
    <g style={{mixBlendMode: 'screen'}}>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={C.luzSuave} stopOpacity={fuerza} />
          <stop offset="0.35" stopColor={C.luz} stopOpacity={fuerza * 0.45} />
          <stop offset="1" stopColor={C.luz} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={x} cy={y} r={radio * f} fill={`url(#${id})`} />
    </g>
  );
};

export const Llama: React.FC<{x: number; y: number; escala?: number; semilla?: number}> = ({x, y, escala = 1, semilla = 0}) => {
  const frame = useCurrentFrame();
  const f = parpadeo(frame, semilla);
  return (
    <g transform={`translate(${x} ${y}) scale(${escala} ${escala * f})`}>
      <path d="M 0 -34 Q 14 -12 9 0 Q 0 8 -9 0 Q -14 -12 0 -34 Z" fill={C.luz} />
      <path d="M 0 -20 Q 6 -8 4 0 Q 0 4 -4 0 Q -6 -8 0 -20 Z" fill={C.luzSuave} />
    </g>
  );
};

// ---------- Legionario romano (silueta vista de espaldas) ----------
export const Legionario: React.FC<{x: number; y: number; escala: number; color: string; acento: string; fase: number; antorcha?: boolean; borde?: number}> = ({
  x, y, escala, color, acento, fase, antorcha = false, borde = 0.25,
}) => {
  const pierna = Math.sin(fase) * 16;
  const rebote = Math.abs(Math.sin(fase)) * 5;
  const escudo = mezclar(acento, C.noche, 0.45);
  return (
    <g transform={`translate(${x} ${y - rebote * escala}) scale(${escala})`}>
      {/* piernas */}
      <g transform={`rotate(${pierna} 0 -95)`}><rect x={-22} y={-95} width={17} height={95} rx={6} fill={color} /></g>
      <g transform={`rotate(${-pierna} 0 -95)`}><rect x={5} y={-95} width={17} height={95} rx={6} fill={color} /></g>
      {/* cuerpo y capa */}
      <path d="M -38 -100 L -30 -205 Q 0 -222 30 -205 L 38 -100 Z" fill={color} />
      {/* lanza */}
      <line x1={44} y1={-20} x2={58} y2={-330} stroke={color} strokeWidth={6} />
      <path d="M 58 -330 L 52 -312 L 64 -312 Z" fill={color} />
      {/* casco con penacho */}
      <circle cx={0} cy={-232} r={25} fill={color} />
      <rect x={-27} y={-232} width={54} height={14} rx={5} fill={color} />
      <path d="M -26 -250 Q 0 -292 26 -250 L 20 -246 Q 0 -278 -20 -246 Z" fill={escudo} />
      {/* escudo rojo (scutum) */}
      <rect x={-62} y={-205} width={56} height={120} rx={10} fill={escudo} stroke={color} strokeWidth={5} />
      <circle cx={-34} cy={-145} r={9} fill={mezclar(C.dorado, C.noche, 0.5)} />
      {/* borde de luz */}
      <path d="M 30 -205 L 38 -100" stroke={C.luz} strokeWidth={3} opacity={borde} />
      {antorcha ? (
        <>
          <line x1={-44} y1={-150} x2={-60} y2={-300} stroke="#3A2A1A" strokeWidth={8} strokeLinecap="round" />
          <Llama x={-61} y={-302} escala={1.1} semilla={3} />
        </>
      ) : null}
    </g>
  );
};

// ---------- Lluvia ----------
export const Lluvia: React.FC<{gotas?: number; opacidad?: number}> = ({gotas = 140, opacidad = 0.35}) => {
  const frame = useCurrentFrame();
  return (
    <g opacity={opacidad} stroke={C.niebla} strokeWidth={2.2} strokeLinecap="round">
      {Array.from({length: gotas}).map((_, i) => {
        const x0 = random(`lx${i}`) * (ANCHO + 300) - 150;
        const v = 38 + random(`lv${i}`) * 22;
        const y = ((random(`ly${i}`) * 2200 + frame * v) % 2200) - 150;
        const x = x0 - (y * 0.12);
        return <line key={i} x1={x} y1={y} x2={x - 7} y2={y + 46} />;
      })}
    </g>
  );
};

// ---------- Estrellas que titilan ----------
export const Estrellas: React.FC<{n?: number; yMax?: number; semilla?: string}> = ({n = 60, yMax = 900, semilla = 'est'}) => {
  const frame = useCurrentFrame();
  return (
    <g fill="#DCE3EE">
      {Array.from({length: n}).map((_, i) => {
        const x = random(`${semilla}x${i}`) * ANCHO;
        const y = random(`${semilla}y${i}`) * yMax;
        const r = 1.2 + 2.2 * random(`${semilla}r${i}`);
        const o = 0.35 + 0.35 * Math.sin(frame * 0.08 + random(`${semilla}o${i}`) * 20);
        return <circle key={i} cx={x} cy={y} r={r} opacity={Math.max(0.1, o)} />;
      })}
    </g>
  );
};

// ---------- Vela (la base queda en x, y) ----------
export const Vela: React.FC<{x: number; y: number; alto?: number; escala?: number; semilla?: number}> = ({x, y, alto = 70, escala = 1, semilla = 0}) => (
  <g transform={`translate(${x} ${y}) scale(${escala})`}>
    <rect x={-13} y={-alto} width={26} height={alto} rx={4} fill="#CDBFA0" />
    <rect x={-13} y={-alto} width={26} height={10} rx={4} fill="#E6DAB8" />
    <line x1={0} y1={-alto} x2={0} y2={-alto - 8} stroke="#2A1D14" strokeWidth={3} />
    <Llama x={0} y={-alto - 6} escala={0.9} semilla={semilla} />
  </g>
);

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

// ---------- Farol chino colgante (la cuerda sale de arriba; se balancea) ----------
export const Farol: React.FC<{x: number; y: number; escala?: number; color?: string; semilla?: number; largoCuerda?: number}> = ({
  x, y, escala = 1, color = '#8E2B1C', semilla = 0, largoCuerda = 160,
}) => {
  const frame = useCurrentFrame();
  const giro = Math.sin(frame * 0.05 + semilla) * 3;
  const f = parpadeo(frame, semilla);
  return (
    <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${escala})`}>
      <line x1={0} y1={-largoCuerda} x2={0} y2={0} stroke="#07090D" strokeWidth={3} />
      <rect x={-16} y={0} width={32} height={10} rx={3} fill="#07090D" />
      <ellipse cx={0} cy={52} rx={44} ry={46} fill={color} opacity={0.55 + 0.1 * f} />
      <ellipse cx={0} cy={52} rx={26} ry={36} fill={C.luzSuave} opacity={0.55 * f} />
      <line x1={-44} y1={52} x2={44} y2={52} stroke="#07090D" strokeWidth={2} opacity={0.5} />
      <rect x={-16} y={96} width={32} height={9} rx={3} fill="#07090D" />
      <line x1={0} y1={105} x2={0} y2={150} stroke={C.luz} strokeWidth={3} />
    </g>
  );
};

// ---------- Funcionario de la corte Han (silueta con túnica larga y sombrero plano; base en x, y) ----------
export const Funcionario: React.FC<{x: number; y: number; escala?: number; color?: string; borde?: number; voltea?: boolean; sentado?: boolean}> = ({
  x, y, escala = 1, color = '#07090D', borde = 0.35, voltea = false, sentado = false,
}) => (
  <g transform={`translate(${x} ${y}) scale(${voltea ? -escala : escala} ${escala})`}>
    {sentado ? (
      <>
        <path d="M -70 0 L -50 -120 Q 0 -150 50 -120 L 70 0 Z" fill={color} />
        <path d="M -50 -118 L -96 -70 L -64 -56 L -40 -86 Z" fill={color} />
        <path d="M 50 -118 L 96 -70 L 64 -56 L 40 -86 Z" fill={color} />
      </>
    ) : (
      <>
        <path d="M -52 0 L -36 -190 Q 0 -215 36 -190 L 52 0 Z" fill={color} />
        <path d="M -36 -188 L -92 -110 L -62 -92 L -30 -140 Z" fill={color} />
        <path d="M 36 -188 L 92 -110 L 62 -92 L 30 -140 Z" fill={color} />
      </>
    )}
    <rect x={-9} y={sentado ? -140 : -218} width={18} height={26} fill={color} />
    <circle cx={0} cy={sentado ? -164 : -242} r={24} fill={color} />
    <rect x={-34} y={sentado ? -192 : -270} width={68} height={9} rx={3} fill={color} />
    <rect x={-17} y={sentado ? -204 : -282} width={34} height={14} rx={3} fill={color} />
    <path d={sentado ? 'M 46 -118 L 66 0' : 'M 34 -190 L 50 -2'} stroke={C.luz} strokeWidth={3} opacity={borde} fill="none" />
  </g>
);

// ---------- Casa campesina Han (muro, tejado a dos aguas; base centrada en x, y; ventana con luz opcional) ----------
export const Casa: React.FC<{x: number; y: number; ancho?: number; color?: string; techo?: string; luz?: number}> = ({
  x, y, ancho = 200, color = '#0A0D14', techo = '#06080C', luz = 0,
}) => (
  <g>
    <rect x={x - ancho / 2} y={y - ancho * 0.45} width={ancho} height={ancho * 0.45} fill={color} />
    <path d={`M ${x - ancho * 0.62} ${y - ancho * 0.4} Q ${x - ancho * 0.3} ${y - ancho * 0.5} ${x} ${y - ancho * 0.85} Q ${x + ancho * 0.3} ${y - ancho * 0.5} ${x + ancho * 0.62} ${y - ancho * 0.4} Z`} fill={techo} />
    {luz > 0 ? <rect x={x - ancho * 0.1} y={y - ancho * 0.32} width={ancho * 0.2} height={ancho * 0.22} rx={3} fill={C.luzSuave} opacity={luz} /> : null}
  </g>
);

// ---------- Tejado de palacio chino con aleros curvos (silueta; centro en x, base en y) ----------
export const Tejado: React.FC<{x: number; y: number; ancho: number; color: string; pisos?: number}> = ({x, y, ancho, color, pisos = 2}) => (
  <g fill={color}>
    {Array.from({length: pisos}).map((_, i) => {
      const w = ancho * (1 - i * 0.28);
      const yy = y - i * ancho * 0.22;
      return (
        <g key={i}>
          <path d={`M ${x - w / 2 - 50} ${yy - 40} Q ${x - w / 2 + 40} ${yy + 6} ${x - w / 4} ${yy - 8} L ${x} ${yy - 70} L ${x + w / 4} ${yy - 8} Q ${x + w / 2 - 40} ${yy + 6} ${x + w / 2 + 50} ${yy - 40} Q ${x + w / 2 + 10} ${yy + 30} ${x + w / 2 - 30} ${yy + 30} L ${x - w / 2 + 30} ${yy + 30} Q ${x - w / 2 - 10} ${yy + 30} ${x - w / 2 - 50} ${yy - 40} Z`} />
          <rect x={x - w / 2 + 40} y={yy + 28} width={w - 80} height={ancho * 0.1} />
        </g>
      );
    })}
  </g>
);

// ---------- Romano con toga (silueta; base en x, y; levanta el brazo si brazo = 1) ----------
export const Romano: React.FC<{x: number; y: number; escala?: number; color?: string; borde?: number; voltea?: boolean; brazo?: number}> = ({
  x, y, escala = 1, color = '#07090D', borde = 0.35, voltea = false, brazo = 0,
}) => (
  <g transform={`translate(${x} ${y}) scale(${voltea ? -escala : escala} ${escala})`}>
    <path d="M -46 0 L -30 -180 Q 0 -200 30 -180 L 46 0 Z" fill={color} />
    <path d="M -30 -176 Q -70 -120 -20 -70 L 10 -100 Z" fill={color} />
    <path d={`M 28 -176 L ${70 + 20 * brazo} ${-110 - 90 * brazo} L ${50 + 20 * brazo} ${-90 - 90 * brazo} L 20 -130 Z`} fill={color} />
    <rect x={-8} y={-206} width={16} height={26} fill={color} />
    <circle cx={0} cy={-228} r={23} fill={color} />
    <path d="M 30 -180 L 44 -2" stroke={C.luz} strokeWidth={3} opacity={borde} fill="none" />
  </g>
);

// ---------- Columna romana (base en x, y) ----------
export const ColumnaRoma: React.FC<{x: number; y: number; alto: number; ancho?: number; color: string}> = ({x, y, alto, ancho = 70, color}) => (
  <g fill={color}>
    <rect x={x - ancho * 0.75} y={y - alto * 0.04} width={ancho * 1.5} height={alto * 0.04} />
    <rect x={x - ancho / 2} y={y - alto * 0.94} width={ancho} height={alto * 0.9} />
    <rect x={x - ancho * 0.75} y={y - alto} width={ancho * 1.5} height={alto * 0.06} />
  </g>
);

// ---------- Brasero con llama (base en x, y) ----------
export const Brasero: React.FC<{x: number; y: number; escala?: number; semilla?: number}> = ({x, y, escala = 1, semilla = 0}) => (
  <g transform={`translate(${x} ${y}) scale(${escala})`}>
    <path d="M -50 -90 L 50 -90 L 30 -60 L 10 -60 L 16 0 L 40 0 L 40 14 L -40 14 L -40 0 L -16 0 L -10 -60 L -30 -60 Z" fill="#05070B" />
    <Llama x={0} y={-92} escala={2} semilla={semilla} />
  </g>
);
