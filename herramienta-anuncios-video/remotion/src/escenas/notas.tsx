// Notas del perfume: los ingredientes (dibujados) llegan volando desde las orillas y giran alrededor del frasco.
// Unos pasan por delante (grandes y borrosos) y otros por detrás (chicos): eso da la profundidad.
//
// Params: "foto": "productos/<nombre>.png", "notas": ["manzana", "canela", "lavanda"], "acento": color del resplandor,
//         "fondo": color del fondo. Ingredientes disponibles en ingredientes.tsx.
import {AbsoluteFill, Easing, Img, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {mezclar} from '../estilo';
import {ANCHO, ALTO, Polvo, Vineta} from '../piezas';
import {Ingrediente} from './ingredientes';
import {PropsEscena} from './tipos';

const CX = ANCHO / 2;
const CY = 1180;

export const Notas = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const notas = ((params.notas as string[]) ?? ['ambar']).slice(0, 4);
  const acento = (params.acento as string) ?? '#E8A04A';
  const fondo = (params.fondo as string) ?? '#140D08';
  const foto = params.foto as string | undefined;
  const zoom = interpolate(frame, [0, duracion], [1.0, 1.15], {easing: Easing.inOut(Easing.quad)});
  const giroCamara = Math.sin(frame * 0.03) * 2;

  // 3 copias de cada nota, repartidas en un anillo con distintas profundidades.
  const piezas = notas.flatMap((n, i) => [0, 1, 2].map((k) => ({nombre: n, i, k})));
  const total = piezas.length;

  const delante: JSX.Element[] = [];
  const detras: JSX.Element[] = [];
  piezas.forEach(({nombre, i, k}, j) => {
    const llegada = spring({frame: frame - i * 6 - k * 3, fps, config: {damping: 16, stiffness: 70}});
    const angulo = (j / total) * Math.PI * 2 + frame * 0.018 * (k % 2 ? 1 : -1) * 0.7 + random(`a${j}`) * 0.6;
    const radio = 330 + 120 * random(`r${j}`);
    const profundidad = Math.sin(angulo); // -1 atrás, +1 adelante
    const lejos = 1600; // de dónde llegan
    const x = CX + Math.cos(angulo) * radio * (0.4 + 0.6 * llegada) + Math.cos(angulo) * lejos * (1 - llegada);
    const y = CY + Math.sin(angulo) * radio * 0.55 + (random(`y${j}`) - 0.5) * 380 + Math.sin(angulo) * lejos * (1 - llegada);
    const escala = (0.8 + 0.6 * random(`s${j}`)) * (1 + 0.45 * profundidad);
    const rot = frame * (1 + 2 * random(`g${j}`)) * (j % 2 ? 1 : -1) + random(`q${j}`) * 360;
    const desenfoque = profundidad > 0.5 ? (profundidad - 0.5) * 8 : profundidad < -0.4 ? 2 : 0;
    const el = (
      <g key={`${nombre}${j}`} transform={`translate(${x} ${y}) rotate(${rot}) scale(${escala})`}
        opacity={0.55 + 0.45 * (profundidad + 1) / 2} style={{filter: desenfoque ? `blur(${desenfoque}px)` : undefined}}>
        <Ingrediente nombre={nombre} />
      </g>
    );
    (profundidad > 0 ? delante : detras).push(el);
  });

  const aparece = spring({frame, fps, config: {damping: 13, stiffness: 110}});
  return (
    <AbsoluteFill style={{transform: `scale(${zoom}) rotate(${giroCamara}deg)`, transformOrigin: `${CX}px ${CY}px`}}>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        <defs>
          <radialGradient id="no-fondo" cx="0.5" cy="0.6" r="0.8">
            <stop offset="0" stopColor={mezclar(fondo, acento, 0.45)} />
            <stop offset="1" stopColor={fondo} />
          </radialGradient>
          <radialGradient id="no-halo" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor={acento} stopOpacity="0.6" />
            <stop offset="1" stopColor={acento} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect x={-200} y={-200} width={ANCHO + 400} height={ALTO + 400} fill="url(#no-fondo)" />
        {/* Rayos de luz que giran detrás */}
        <g transform={`translate(${CX} ${CY}) rotate(${frame * 0.4})`} opacity={0.18}>
          {Array.from({length: 12}).map((_, i) => (
            <path key={i} d="M0 0 L-60 -1400 L60 -1400 Z" fill="#FFE2B0" transform={`rotate(${i * 30})`} />
          ))}
        </g>
        <ellipse cx={CX} cy={CY} rx={460} ry={460} fill="url(#no-halo)" />
        {detras}
      </svg>
      {foto ? (
        <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
          <Img src={staticFile(foto)} style={{position: 'absolute', top: CY - 300, maxHeight: 600, maxWidth: 780,
            transform: `scale(${0.6 + 0.4 * aparece}) translateY(${Math.sin(frame * 0.06) * 8}px)`, opacity: Math.min(1, aparece * 1.5),
            filter: 'drop-shadow(0 22px 34px rgba(0,0,0,0.6))'}} />
        </AbsoluteFill>
      ) : null}
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        {delante}
        <Polvo n={45} semilla="no-polvo" />
        <Vineta fuerza={0.6} />
      </svg>
    </AbsoluteFill>
  );
};
