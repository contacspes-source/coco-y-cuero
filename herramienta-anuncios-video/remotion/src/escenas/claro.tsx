// Escenas de fondo claro (estilo "ficha"): rayos de sol cálidos, el frasco real, nombre grande,
// las notas en círculos blancos y el momento de uso. Para guiones con "tema": "claro".
//
// "ficha" params: "foto", "nombre", "etiqueta" (por ejemplo "EL NEGRO"), "color" (color de la etiqueta y de los rayos),
//                 "notas": ["manzana", "canela", "lavanda"], "nombres_notas": ["Manzana", "Canela", "Lavanda"],
//                 "momento": {"icono": "luna", "texto": "Para salir de noche"}, "desde": "izquierda" | "derecha"
// "fila"  params: "fotos": [...], "titulo" (opcional, texto grande), "iconos": ["luna", "sol", ...] (burbujas que flotan),
//                 "destacar": índice del frasco que se resalta (opcional)
import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {ANCHO, ALTO} from '../piezas';
import {Momento, Nota} from './iconos';
import {PropsEscena} from './tipos';

const CAFE = '#2A1A10';
const CREMA = '#FBF3E6';

export const FondoClaro: React.FC<{color?: string; sinPiso?: boolean}> = ({color = '#F2B04A', sinPiso = false}) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{background: `radial-gradient(ellipse 1300px 1600px at 50% 45%, #FFFDF8 0%, ${CREMA} 60%, #F2E6D2 100%)`}}>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        <g transform={`translate(${ANCHO / 2} 900) rotate(${frame * 0.03})`} opacity={0.07}>
          {Array.from({length: 16}).map((_, i) => (
            <path key={i} d="M0 0 L-70 -1500 L70 -1500 Z" fill={color} transform={`rotate(${i * 22.5})`} />
          ))}
        </g>
        {sinPiso ? null : <ellipse cx={ANCHO / 2} cy={1390} rx={420} ry={50} fill="#C9A87A" opacity={0.35} />}
        {Array.from({length: 12}).map((_, i) => {
          const y = ((random(`cy${i}`) * ALTO - frame * (0.3 + 0.3 * random(`cv${i}`))) % ALTO + ALTO) % ALTO;
          return <circle key={i} cx={random(`cx${i}`) * ANCHO + Math.sin(frame * 0.03 + i) * 20} cy={y} r={2 + 3 * random(`cr${i}`)} fill={color} opacity={0.18} />;
        })}
      </svg>
    </AbsoluteFill>
  );
};

const Circulo: React.FC<{x: number; y: number; r: number; escala: number; children: React.ReactNode}> = ({x, y, r, escala, children}) => (
  <g transform={`translate(${x} ${y}) scale(${escala})`}>
    <circle r={r + 6} fill="#00000014" cy={6} />
    <circle r={r} fill="#FFFFFF" stroke="#E8D6BA" strokeWidth={4} />
    <g transform={`scale(${r / 60})`}>{children}</g>
  </g>
);

export const Ficha = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = (retraso: number, rigidez = 140) => spring({frame: frame - retraso, fps, config: {damping: 200, stiffness: rigidez * 0.4}});
  const color = (params.color as string) ?? '#C9A227';
  const notas = ((params.notas as string[]) ?? []).slice(0, 3);
  const nombres = (params.nombres_notas as string[]) ?? notas;
  const momento = params.momento as {icono: string; texto: string} | undefined;
  const lado = params.desde === 'izquierda' ? -1 : 1;
  const zoom = interpolate(frame, [0, duracion], [1, 1.06], {easing: Easing.inOut(Easing.quad)});
  const entra = s(0, 120);
  const n = notas.length;
  const paso = Math.max(6, Math.min(14, Math.floor(duracion / 10)));

  return (
    <AbsoluteFill style={{transform: `scale(${zoom})`}}>
      <FondoClaro color={color} />
      {/* Nombre y etiqueta */}
      <div style={{position: 'absolute', left: 0, right: 0, top: 520, textAlign: 'center',
        opacity: s(4), transform: `translateY(${(1 - s(4)) * -20}px)`}}>
        <div style={{fontFamily: 'Cinzel', fontWeight: 700, fontSize: String(params.nombre ?? '').length > 14 ? 80 : String(params.nombre ?? '').length > 11 ? 94 : 108,
          lineHeight: 1, color: CAFE, letterSpacing: 2, padding: '0 40px'}}>
          {params.nombre as string}
        </div>
        {params.etiqueta ? (
          <div style={{display: 'inline-block', marginTop: 22, padding: '10px 34px', borderRadius: 40, background: color,
            fontFamily: 'Figtree', fontWeight: 700, fontSize: 40, letterSpacing: 4, color: '#FFFFFF',
            transform: `scale(${s(10)})`, boxShadow: '0 6px 18px rgba(0,0,0,0.18)'}}>
            {params.etiqueta as string}
          </div>
        ) : null}
      </div>
      {/* Frasco */}
      {params.foto ? (
        <AbsoluteFill style={{alignItems: 'center'}}>
          <Img src={staticFile(params.foto as string)} style={{position: 'absolute', top: 780, height: 600, width: 760, objectFit: 'contain',
            opacity: entra, transform: `translateX(${(1 - entra) * lado * 40}px) translateY(${(1 - entra) * 30 + Math.sin(frame * 0.05) * 4}px) scale(${0.96 + 0.04 * entra})`,
            filter: 'drop-shadow(0 26px 30px rgba(60,35,10,0.35))'}} />
        </AbsoluteFill>
      ) : null}
      {/* Notas en círculos */}
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        {notas.map((nota, i) => {
          const x = ANCHO / 2 + (i - (n - 1) / 2) * 250;
          return (
            <g key={nota}>
              <Circulo x={x} y={1470} r={72} escala={s(14 + i * paso, 180)}><Nota nombre={nota} /></Circulo>
              <text x={x} y={1590} textAnchor="middle" fontFamily="Figtree" fontWeight={700} fontSize={36} fill={CAFE} opacity={s(18 + i * paso)}>
                {nombres[i]}
              </text>
            </g>
          );
        })}
      </svg>
      {/* Momento de uso */}
      {momento ? (
        <div style={{position: 'absolute', left: 0, right: 0, top: 1630, display: 'flex', justifyContent: 'center',
          opacity: s(20 + n * paso), transform: `translateY(${(1 - s(20 + n * paso)) * 20}px)`}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 18, padding: '12px 34px 12px 16px', borderRadius: 60,
            background: '#FFFFFF', boxShadow: '0 8px 24px rgba(60,35,10,0.2)'}}>
            <svg width={70} height={70} viewBox="-50 -50 100 100"><Momento icono={momento.icono} /></svg>
            <span style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 42, color: CAFE}}>{momento.texto}</span>
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

export const Fila = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const fotos = ((params.fotos as string[]) ?? []).slice(0, 6);
  const iconos = (params.iconos as string[]) ?? [];
  const destacar = params.destacar as number | undefined;
  const n = fotos.length;
  const ancho = Math.min(300, 1000 / Math.max(1, n));
  const zoom = interpolate(frame, [0, duracion], [1, 1.08], {easing: Easing.inOut(Easing.quad)});
  const titulo = params.titulo as string | undefined;

  return (
    <AbsoluteFill style={{transform: `scale(${zoom})`}}>
      <FondoClaro />
      {titulo ? (
        <div style={{position: 'absolute', left: 0, right: 0, top: 600, textAlign: 'center', fontFamily: 'Cinzel', fontWeight: 700,
          fontSize: 100, color: CAFE, padding: '0 60px', lineHeight: 1.05,
          opacity: spring({frame: frame - 4, fps, config: {damping: 200, stiffness: 50}})}}>
          {titulo}
        </div>
      ) : null}
      {fotos.map((f, i) => {
        const p = spring({frame: frame - 3 - i * 4, fps, config: {damping: 200, stiffness: 60}});
        // Con 4 o más frascos van en dos filas (atrás y adelante) para que se vean grandes.
        const dos = n >= 4;
        const atras = Math.floor(n / 2);
        const fila = dos ? (i < atras ? 0 : 1) : 1;
        const j = dos ? (fila === 0 ? i : i - atras) : i;
        const cuantos = dos ? (fila === 0 ? atras : n - atras) : n;
        const w = dos ? (fila === 0 ? 310 : 315) : ancho;
        const x = ANCHO / 2 + (j - (cuantos - 1) / 2) * w;
        const arriba = dos ? (fila === 0 ? 640 : 930) : 900;
        const alto = dos ? (fila === 0 ? 340 : 380) : 400;
        const opaco = destacar === undefined || destacar === i;
        const brinco = 0;
        return (
          <Img key={f} src={staticFile(f)} style={{position: 'absolute', left: x - w * 0.52, top: arriba, width: w * 1.04, height: alto,
            zIndex: fila,
            objectFit: 'contain', objectPosition: 'bottom', transformOrigin: '50% 100%',
            transform: `translateY(${(1 - p) * 40 + brinco}px) scale(${destacar === i ? 1.08 : 1})`,
            ...{opacity: (opaco ? 1 : 0.35) * p},
            filter: 'drop-shadow(0 20px 22px rgba(60,35,10,0.35))'}} />
        );
      })}
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        {iconos.map((ic, i) => {
          const p = spring({frame: frame - 12 - i * 5, fps, config: {damping: 200, stiffness: 80}});
          const ang = (i / Math.max(1, iconos.length)) * Math.PI * 2 - Math.PI / 2;
          const x = ANCHO / 2 + Math.cos(ang) * 440 + Math.sin(frame * 0.03 + i) * 5;
          const y = 1060 + Math.sin(ang) * 480 + Math.cos(frame * 0.03 + i) * 5;
          return <Circulo key={ic + i} x={x} y={y} r={58} escala={p}><Momento icono={ic} /></Circulo>;
        })}
      </svg>
    </AbsoluteFill>
  );
};
