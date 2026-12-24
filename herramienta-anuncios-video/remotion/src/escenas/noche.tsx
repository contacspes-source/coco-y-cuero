// Ciudad del desierto de noche (torres, luna, dunas). La cámara avanza rápido entre capas (2.5D)
// y, si hay "foto", el perfume sube desde abajo al frente.
//
// Params: "foto": "productos/<nombre>.png" (opcional), "hora": "noche" | "atardecer" (colores del cielo).
import {AbsoluteFill, Easing, Img, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {mezclar} from '../estilo';
import {ANCHO, ALTO, Capa, Escenario, Niebla, Polvo, Vineta} from '../piezas';
import {PropsEscena} from './tipos';

const Torres = ({semilla, base, alto, color, ventanas, n}: {semilla: string; base: number; alto: number; color: string; ventanas: number; n: number}) => {
  const frame = useCurrentFrame();
  let x = -300;
  const torres: JSX.Element[] = [];
  for (let i = 0; i < n; i++) {
    const w = 70 + random(`${semilla}w${i}`) * 110;
    const h = alto * (0.35 + random(`${semilla}h${i}`) * 0.65);
    const aguja = random(`${semilla}a${i}`) > 0.75;
    const punta = random(`${semilla}p${i}`) > 0.5;
    torres.push(
      <g key={i}>
        <path d={punta
          ? `M ${x} ${base} L ${x} ${base - h} L ${x + w / 2} ${base - h - w * 0.5} L ${x + w} ${base - h} L ${x + w} ${base} Z`
          : `M ${x} ${base} L ${x} ${base - h} L ${x + w} ${base - h} L ${x + w} ${base} Z`} fill={color} />
        {aguja ? <rect x={x + w / 2 - 3} y={base - h - 160} width={6} height={160} fill={color} /> : null}
        {Array.from({length: Math.floor(h / 40)}).map((_, f) =>
          Array.from({length: Math.floor(w / 26)}).map((__, c) => {
            const id = `${semilla}${i}-${f}-${c}`;
            if (random(id) > ventanas) return null;
            const prende = Math.sin(frame * 0.08 + random(id + 'f') * 50) > -0.85;
            return prende ? <rect key={id} x={x + 8 + c * 26} y={base - h + 14 + f * 40} width={10} height={16} fill="#FFD08A" opacity={0.35 + 0.5 * random(id + 'o')} /> : null;
          })
        )}
      </g>
    );
    x += w + 10 + random(`${semilla}s${i}`) * 50;
  }
  return <>{torres}</>;
};

export const Noche = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.out(Easing.quad)});
  const zoom = 1 + 0.45 * avance; // avance rápido hacia la ciudad
  const dx = interpolate(avance, [0, 1], [-60, 60]);
  const atardecer = params.hora === 'atardecer';
  const cielo1 = atardecer ? '#2A1A3A' : '#0A0E1C';
  const cielo2 = atardecer ? '#E8874A' : '#5A3A2A';
  const foto = params.foto as string | undefined;
  const sube = spring({frame: frame - 10, fps, config: {damping: 14, stiffness: 90}});

  return (
    <AbsoluteFill>
      <Escenario camara={{zoom, cy: 1150, dx}}>
        <defs>
          <linearGradient id="nc-cielo" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={cielo1} />
            <stop offset="0.55" stopColor={mezclar(cielo1, cielo2, 0.5)} />
            <stop offset="0.7" stopColor={cielo2} />
            <stop offset="1" stopColor={cielo1} />
          </linearGradient>
        </defs>
        <Capa z={20}>
          <rect x={-600} y={-600} width={ANCHO + 1200} height={ALTO + 1200} fill="url(#nc-cielo)" />
          {Array.from({length: 90}).map((_, i) => (
            <circle key={i} cx={-300 + random(`st${i}`) * 1700} cy={-200 + random(`sy${i}`) * 1000} r={1 + random(`sr${i}`) * 2}
              fill="#FFF6E0" opacity={(0.3 + 0.7 * random(`so${i}`)) * (0.6 + 0.4 * Math.sin(frame * 0.15 + i))} />
          ))}
          {/* Luna creciente */}
          <mask id="nc-luna"><circle cx={800} cy={600} r={70} fill="#fff" /><circle cx={828} cy={582} r={62} fill="#000" /></mask>
          <circle cx={800} cy={600} r={170} fill="#FFE2B0" opacity={0.07} />
          <circle cx={800} cy={600} r={70} fill="#FFF1D0" mask="url(#nc-luna)" />
        </Capa>
        <Capa z={8}><Torres semilla="t1" base={1320} alto={650} color="#1C1626" ventanas={0.25} n={14} /></Capa>
        <Capa z={6}><Niebla y={1300} alto={220} opacidad={0.2} velocidad={0.5} semilla="nc-n1" /></Capa>
        <Capa z={4}><Torres semilla="t2" base={1400} alto={900} color="#120E18" ventanas={0.4} n={10} /></Capa>
        <Capa z={2.5}>
          <path d={`M -400 1460 C 0 1360 300 1420 600 1400 C 900 1380 1200 1450 1500 1420 L 1500 2400 L -400 2400 Z`} fill="#2A1A10" />
          <path d={`M -400 1560 C 100 1480 500 1600 800 1540 C 1100 1490 1300 1560 1500 1530 L 1500 2400 L -400 2400 Z`} fill="#1A100A" />
        </Capa>
        <Capa z={1.4}><Polvo n={50} semilla="nc-polvo" /></Capa>
      </Escenario>
      {foto ? (
        <AbsoluteFill style={{alignItems: 'center'}}>
          <Img src={staticFile(foto)} style={{position: 'absolute', top: 1080 + (1 - sube) * 900, maxHeight: 520, maxWidth: 700,
            transform: `rotate(${(1 - sube) * -10}deg)`, filter: 'drop-shadow(0 20px 40px rgba(0,0,0,0.7)) drop-shadow(0 0 60px rgba(255,200,130,0.25))'}} />
        </AbsoluteFill>
      ) : null}
      <Escenario camara={{zoom: 1}}><Vineta fuerza={0.7} /></Escenario>
    </AbsoluteFill>
  );
};
