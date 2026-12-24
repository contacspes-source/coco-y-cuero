// Escenas "con mundo": cada perfume vive en su propio ambiente ilustrado (2.5D: capas con profundidad,
// luz de borde y sombras), y hay escenas de situaciones (alguien se pone perfume, el camión, las miradas).
//
// Mundos ("mundo"): playa, hielo, ciudad, dorado, fuego, oficina, jardin, estudio.
//
// "heroe"    params: foto, nombre, etiqueta, color, notas, nombres_notas, momento {icono, texto}, mundo,
//                    lado: "izquierda" | "derecha" | "centro"  (dónde va el frasco; así cada ficha se ve distinta)
// "rocio"    params: mundo, color (color del frasquito), figura: "hombre" | "mujer", texto (opcional, letrero grande)
// "camion"   params: color (color del aroma), calor: 38
// "miradas"  params: color, mundo ("calle" por omisión), figura
// "vitrina"  params: fotos [...], mundo, iconos [...] (opcional), destacar (opcional), titulo (opcional)
// "dianoche" params: dia: [fotos], noche: [fotos], textos: ["DÍA Y CALOR", "NOCHE Y FRÍO"]
import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {ANCHO, ALTO} from '../piezas';
import {Momento, Nota} from './iconos';
import {PropsEscena} from './tipos';

const CAFE = '#2A1A10';

type Mundo = {cielo: string[]; texto: string; suave: string; luz: string; oscuro: boolean};
const MUNDOS: Record<string, Mundo> = {
  playa: {cielo: ['#FF9E5E', '#FFC98A', '#FFE7C4'], texto: CAFE, suave: '#7A4A2A', luz: '#FFE2A8', oscuro: false},
  hielo: {cielo: ['#0A2244', '#1F5A92', '#3F86C0'], texto: '#FFFFFF', suave: '#CFE8FA', luz: '#DDF3FF', oscuro: true},
  ciudad: {cielo: ['#070A16', '#151C38', '#2A2350'], texto: '#FFFFFF', suave: '#C9C2F0', luz: '#FFC86A', oscuro: true},
  dorado: {cielo: ['#140B05', '#2E1C0C', '#5A3A16'], texto: '#FFF4DC', suave: '#E8C98A', luz: '#FFD27A', oscuro: true},
  fuego: {cielo: ['#0E0406', '#3A0B0E', '#8A2210'], texto: '#FFFFFF', suave: '#FFC0A0', luz: '#FF8A3A', oscuro: true},
  oficina: {cielo: ['#DCE6EE', '#EEF2F5', '#FAFBFC'], texto: CAFE, suave: '#5A6670', luz: '#FFFFFF', oscuro: false},
  jardin: {cielo: ['#BFE3C8', '#E4F3DA', '#FBF6E4'], texto: '#1E3A24', suave: '#3E6A45', luz: '#FFF6D0', oscuro: false},
  estudio: {cielo: ['#F6EADB', '#FBF4EA', '#FFFDF8'], texto: CAFE, suave: '#8A7258', luz: '#FFFFFF', oscuro: false},
  barberia: {cielo: ['#E9DCC6', '#F2E8D8', '#F8F1E6'], texto: CAFE, suave: '#5A4A3A', luz: '#FFF4DC', oscuro: false},
  cita: {cielo: ['#1A0A08', '#2E140E', '#4A2214'], texto: '#FFF1DE', suave: '#F2C9A0', luz: '#FFB45A', oscuro: true},
  calle: {cielo: ['#F7B48A', '#FBD3B0', '#FCEBD8'], texto: CAFE, suave: '#7A4A2A', luz: '#FFE8C8', oscuro: false},
};
const mundoDe = (m: unknown) => MUNDOS[(m as string) ?? 'estudio'] ?? MUNDOS.estudio;

// ------------------------------------------------------------------ Fondos
const Fondo: React.FC<{mundo: string; avance: number}> = ({mundo, avance}) => {
  const frame = useCurrentFrame();
  const M = mundoDe(mundo);
  const id = `f-${mundo}`;
  const par = (z: number) => `translate(${-avance * 40 / z} ${-avance * 18 / z}) scale(${1 + avance * 0.08 / z})`;
  const motas = (n: number, color: string, sube: number, tam: number, op: number, semilla: string) =>
    Array.from({length: n}).map((_, i) => {
      const vel = sube * (0.5 + random(`${semilla}v${i}`));
      const y = (((random(`${semilla}y${i}`) * ALTO - frame * vel) % ALTO) + ALTO) % ALTO;
      const x = random(`${semilla}x${i}`) * ANCHO + Math.sin(frame * 0.02 + i) * 18;
      return <circle key={i} cx={x} cy={y} r={tam * (0.4 + random(`${semilla}r${i}`))} fill={color} opacity={op * (0.4 + 0.6 * random(`${semilla}o${i}`))} />;
    });

  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
      <defs>
        <linearGradient id={`${id}-c`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={M.cielo[0]} />
          <stop offset="0.55" stopColor={M.cielo[1]} />
          <stop offset="1" stopColor={M.cielo[2]} />
        </linearGradient>
        <radialGradient id={`${id}-sol`}>
          <stop offset="0" stopColor={M.luz} stopOpacity="0.95" />
          <stop offset="0.25" stopColor={M.luz} stopOpacity="0.45" />
          <stop offset="1" stopColor={M.luz} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-mar`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3AA0C8" />
          <stop offset="1" stopColor="#1E6F96" />
        </linearGradient>
        <linearGradient id={`${id}-arena`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F4D9A8" />
          <stop offset="1" stopColor="#E2B97A" />
        </linearGradient>
        <filter id={`${id}-bl`}><feGaussianBlur stdDeviation="10" /></filter>
        <filter id={`${id}-bl2`}><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <rect width={ANCHO} height={ALTO} fill={`url(#${id}-c)`} />

      {mundo === 'playa' || mundo === 'calle' ? (
        <>
          <g transform={par(8)}><circle cx={300} cy={1020} r={520} fill={`url(#${id}-sol)`} /><circle cx={300} cy={1020} r={120} fill="#FFF3D6" /></g>
          {mundo === 'playa' ? (
            <>
              <g transform={par(5)}>
                <rect x={-100} y={1080} width={ANCHO + 200} height={360} fill={`url(#${id}-mar)`} />
                {Array.from({length: 26}).map((_, i) => (
                  <rect key={i} x={((random(`b${i}`) * ANCHO + frame * (0.6 + random(`bv${i}`))) % (ANCHO + 200)) - 100} y={1100 + random(`by${i}`) * 300}
                    width={30 + random(`bw${i}`) * 70} height={4} rx={2} fill="#FFF6DA" opacity={0.25 + 0.5 * Math.abs(Math.sin(frame * 0.05 + i))} />
                ))}
              </g>
              <g transform={par(3)}>
                <path d={`M-100 1380 C 300 1330 700 1350 ${ANCHO + 100} 1310 L ${ANCHO + 100} ${ALTO} L -100 ${ALTO} Z`} fill={`url(#${id}-arena)`} />
              </g>
              <g transform={par(1.6)} opacity={0.9}>
                <Palmera x={60} y={1900} alto={1150} lado={1} frame={frame} />
                <Palmera x={1040} y={1950} alto={900} lado={-1} frame={frame + 30} />
              </g>
            </>
          ) : (
            <>
              <g transform={par(5)} opacity={0.55}>
                {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={i * 170 - 40} y={760 + (i % 3) * 90} width={150} height={900} fill="#E8A07A" />)}
              </g>
              <g transform={par(3)}>
                {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={i * 250 - 60} y={880 + (i % 2) * 120} width={210} height={900} fill="#D9866A" />)}
                {Array.from({length: 40}).map((_, i) => <rect key={i} x={(i % 5) * 250 - 30 + (i % 2) * 70} y={960 + Math.floor(i / 5) * 90} width={40} height={56} fill="#FFE3B8" opacity={0.5} />)}
              </g>
              <rect x={0} y={1540} width={ANCHO} height={400} fill="#C9A68A" />
              <rect x={0} y={1530} width={ANCHO} height={18} fill="#B08A70" />
            </>
          )}
          {motas(14, '#FFFFFF', 0.4, 5, 0.35, 'pm')}
        </>
      ) : null}

      {mundo === 'hielo' ? (
        <>
          <g transform={par(6)} opacity={0.35}>
            {Array.from({length: 7}).map((_, i) => <path key={i} d={`M${120 + i * 150} -50 L${60 + i * 150} 1900 L${200 + i * 150} 1900 Z`} fill="#BFE6FF" opacity={0.25} transform={`rotate(${8} ${ANCHO / 2} 0)`} />)}
          </g>
          <g transform={par(3)}>
            {Array.from({length: 9}).map((_, i) => {
              const x = random(`ix${i}`) * ANCHO;
              const y = ((random(`iy${i}`) * ALTO + frame * (0.4 + random(`iv${i}`) * 0.6)) % (ALTO + 300)) - 150;
              const t = 50 + random(`it${i}`) * 90;
              return <Cubo key={i} x={x} y={y} t={t} giro={frame * 0.4 * (random(`ig${i}`) - 0.5) + i * 40} borroso={i % 3 === 0} />;
            })}
          </g>
          {motas(60, '#FFFFFF', -0.9, 4, 0.7, 'nieve')}
          <rect width={ANCHO} height={ALTO} fill="none" stroke="#E6F6FF" strokeWidth={90} opacity={0.25} filter={`url(#${id}-bl)`} />
        </>
      ) : null}

      {mundo === 'ciudad' ? (
        <>
          <circle cx={820} cy={420} r={260} fill="#9AA6FF" opacity={0.08} />
          <g transform={par(6)} opacity={0.7}>
            {Array.from({length: 12}).map((_, i) => {
              const alto = 500 + random(`ca${i}`) * 600;
              return <rect key={i} x={i * 95 - 40} y={1400 - alto} width={90} height={alto + 600} fill="#1D2448" />;
            })}
          </g>
          <g transform={par(3)}>
            {Array.from({length: 7}).map((_, i) => {
              const alto = 650 + random(`cb${i}`) * 500;
              const x = i * 165 - 60;
              return (
                <g key={i}>
                  <rect x={x} y={1500 - alto} width={150} height={alto + 600} fill="#10142C" />
                  {Array.from({length: 40}).map((_, k) => (
                    random(`w${i}-${k}`) > 0.55 ? <rect key={k} x={x + 14 + (k % 4) * 34} y={1530 - alto + Math.floor(k / 4) * 58} width={20} height={30}
                      fill="#FFC86A" opacity={0.35 + 0.5 * random(`wo${i}-${k}`)} /> : null
                  ))}
                </g>
              );
            })}
          </g>
          <rect x={0} y={1500} width={ANCHO} height={420} fill="#0A0D1E" />
          {Array.from({length: 14}).map((_, i) => (
            <circle key={i} cx={random(`bk${i}`) * ANCHO + Math.sin(frame * 0.01 + i) * 30} cy={300 + random(`bky${i}`) * 1400} r={30 + random(`bkr${i}`) * 60}
              fill={i % 3 ? '#FFB85A' : '#B48CFF'} opacity={0.12} filter={`url(#${id}-bl2)`} />
          ))}
        </>
      ) : null}

      {mundo === 'dorado' ? (
        <>
          <g transform={par(5)}>
            <rect x={640} y={360} width={360} height={560} rx={20} fill="#0B1424" stroke="#3A2610" strokeWidth={22} />
            <line x1={820} y1={360} x2={820} y2={920} stroke="#3A2610" strokeWidth={14} />
            <line x1={640} y1={640} x2={1000} y2={640} stroke="#3A2610" strokeWidth={14} />
            {Array.from({length: 30}).map((_, i) => {
              const y = 370 + ((random(`sn${i}`) * 540 + frame * (0.8 + random(`snv${i}`))) % 540);
              return <circle key={i} cx={650 + random(`snx${i}`) * 340} cy={y} r={3 + random(`snr${i}`) * 3} fill="#FFFFFF" opacity={0.7} />;
            })}
          </g>
          {Array.from({length: 18}).map((_, i) => (
            <circle key={i} cx={random(`gd${i}`) * ANCHO + Math.sin(frame * 0.015 + i) * 25} cy={200 + random(`gdy${i}`) * 1500} r={25 + random(`gdr${i}`) * 70}
              fill="#FFC85A" opacity={0.1 + 0.08 * Math.sin(frame * 0.05 + i)} filter={`url(#${id}-bl2)`} />
          ))}
          <ellipse cx={ANCHO / 2} cy={1500} rx={700} ry={300} fill="#FFB84A" opacity={0.12} filter={`url(#${id}-bl)`} />
        </>
      ) : null}

      {mundo === 'fuego' ? (
        <>
          <ellipse cx={ANCHO / 2} cy={ALTO + 100} rx={900} ry={700} fill="#FF5A1A" opacity={0.35} filter={`url(#${id}-bl)`} />
          {Array.from({length: 50}).map((_, i) => {
            const vel = 2 + random(`em${i}`) * 3;
            const y = (((random(`emy${i}`) * ALTO - frame * vel) % ALTO) + ALTO) % ALTO;
            const x = random(`emx${i}`) * ANCHO + Math.sin(frame * 0.05 + i * 2) * 30;
            return <circle key={i} cx={x} cy={y} r={2 + random(`emr${i}`) * 4} fill={i % 2 ? '#FFB04A' : '#FF6A2A'} opacity={0.5 + 0.5 * Math.sin(frame * 0.2 + i)} />;
          })}
          {[0, 1, 2].map((i) => (
            <ellipse key={i} cx={200 + i * 340 + Math.sin(frame * 0.01 + i) * 60} cy={500 + i * 300} rx={400} ry={120} fill="#FFFFFF" opacity={0.03} filter={`url(#${id}-bl)`} />
          ))}
        </>
      ) : null}

      {mundo === 'jardin' ? (
        <>
          <g transform={par(5)} opacity={0.6}>
            {Array.from({length: 9}).map((_, i) => <ellipse key={i} cx={i * 140} cy={1180 + (i % 2) * 60} rx={150} ry={220} fill="#7FB87F" />)}
          </g>
          <g transform={par(2)}>
            {Array.from({length: 14}).map((_, i) => (
              <path key={i} d={`M${i * 80} ${ALTO} C ${i * 80 - 40} 1500 ${i * 80 + 60} 1350 ${i * 80 + 20 + Math.sin(frame * 0.03 + i) * 10} 1250`} stroke="#3E7A45" strokeWidth={26} fill="none" strokeLinecap="round" opacity={0.8} />
            ))}
          </g>
          {motas(20, '#FFF3B0', 0.3, 6, 0.5, 'jd')}
        </>
      ) : null}

      {mundo === 'oficina' ? (
        <>
          <g transform={par(5)}>
            {[0, 1, 2].map((i) => <rect key={i} x={80 + i * 320} y={300} width={280} height={900} fill="#FFFFFF" opacity={0.7} />)}
            {[0, 1, 2].map((i) => <rect key={i} x={80 + i * 320} y={300} width={280} height={900} fill="none" stroke="#C9D3DC" strokeWidth={10} />)}
          </g>
          <rect x={0} y={1420} width={ANCHO} height={520} fill="#E3D6C6" />
        </>
      ) : null}

      {mundo === 'barberia' ? (
        <>
          <g transform={par(6)}>
            {Array.from({length: 14}).map((_, i) => <rect key={i} x={i * 80} y={0} width={40} height={1500} fill="#2E6F8A" opacity={0.12} />)}
            <circle cx={ANCHO / 2} cy={640} r={330} fill="#C9A86A" />
            <circle cx={ANCHO / 2} cy={640} r={300} fill="#DCEBF2" />
            <path d={`M${ANCHO / 2 - 200} 470 L${ANCHO / 2 - 60} 400`} stroke="#FFFFFF" strokeWidth={26} strokeLinecap="round" opacity={0.7} />
            <path d={`M${ANCHO / 2 - 230} 560 L${ANCHO / 2 - 150} 520`} stroke="#FFFFFF" strokeWidth={14} strokeLinecap="round" opacity={0.6} />
          </g>
          <g transform={par(3)}>
<g transform="translate(890 0)">
            <defs><clipPath id={`${id}-poste`}><rect x={60} y={300} width={70} height={620} rx={35} /></clipPath></defs>
            <rect x={50} y={270} width={90} height={40} rx={20} fill="#B8B8B8" />
            <rect x={50} y={910} width={90} height={40} rx={20} fill="#B8B8B8" />
            <g clipPath={`url(#${id}-poste)`}>
              <rect x={60} y={300} width={70} height={620} fill="#FFFFFF" />
              {Array.from({length: 14}).map((_, i) => (
                <path key={i} d={`M30 ${200 + i * 70 + (frame * 2) % 140} l140 -80 l0 36 l-140 80 Z`} fill={i % 2 ? '#C8202A' : '#2A4AC8'} />
              ))}
            </g>
            </g>
          </g>
          <rect x={0} y={1440} width={ANCHO} height={500} fill="#5A3A24" />
          <rect x={0} y={1430} width={ANCHO} height={24} fill="#7A5236" />
        </>
      ) : null}

      {mundo === 'cita' ? (
        <>
          {Array.from({length: 16}).map((_, i) => (
            <circle key={i} cx={random(`ct${i}`) * ANCHO + Math.sin(frame * 0.015 + i) * 20} cy={200 + random(`cty${i}`) * 1100} r={30 + random(`ctr${i}`) * 60}
              fill={i % 4 ? '#FFB45A' : '#FF7A6A'} opacity={0.12} filter={`url(#${id}-bl2)`} />
          ))}
          <ellipse cx={ANCHO / 2} cy={1500} rx={800} ry={260} fill="#FFB45A" opacity={0.18} filter={`url(#${id}-bl)`} />
          <rect x={-50} y={1500} width={ANCHO + 100} height={440} fill="#2A120A" />
          <rect x={-50} y={1490} width={ANCHO + 100} height={20} fill="#4A2414" />
          {[150, 930].map((x, i) => (
            <g key={i}>
              <ellipse cx={x} cy={1100 + 220} rx={150} ry={130} fill="#FFB45A" opacity={0.25 + 0.05 * Math.sin(frame * 0.3 + i)} filter={`url(#${id}-bl)`} />
              <rect x={x - 18} y={1390} width={36} height={110} rx={6} fill="#F2E2C2" />
              <path d={`M${x} ${1350 - Math.sin(frame * 0.4 + i) * 4} C ${x - 16} 1370 ${x - 10} 1386 ${x} 1390 C ${x + 10} 1386 ${x + 16} 1370 ${x} ${1350 - Math.sin(frame * 0.4 + i) * 4} Z`} fill="#FFC86A" />
            </g>
          ))}
          {[300, 780].map((x, i) => (
            <g key={i} opacity={0.75}>
              <path d={`M${x - 40} 1340 C ${x - 40} 1420 ${x + 40} 1420 ${x + 40} 1340 Z`} fill="#7A1A2A" />
              <path d={`M${x - 44} 1300 L${x - 40} 1340 C ${x - 40} 1420 ${x + 40} 1420 ${x + 40} 1340 L${x + 44} 1300`} fill="none" stroke="#F2E2C2" strokeWidth={4} />
              <rect x={x - 3} y={1410} width={6} height={80} fill="#F2E2C2" />
              <rect x={x - 30} y={1488} width={60} height={6} rx={3} fill="#F2E2C2" />
            </g>
          ))}
        </>
      ) : null}

      {mundo === 'estudio' ? (
        <ellipse cx={ANCHO / 2} cy={900} rx={700} ry={900} fill="#FFFFFF" opacity={0.3} filter={`url(#${id}-bl)`} />
      ) : null}
    </svg>
  );
};

const Palmera: React.FC<{x: number; y: number; alto: number; lado: number; frame: number}> = ({x, y, alto, lado, frame}) => {
  const tope = {x: x + lado * 160, y: y - alto};
  const mueve = Math.sin(frame * 0.03) * 4;
  return (
    <g>
      <path d={`M${x - 22} ${y} C ${x + lado * 40} ${y - alto * 0.5} ${tope.x - lado * 30} ${tope.y + 120} ${tope.x} ${tope.y} L ${tope.x + 14} ${tope.y + 8} C ${tope.x - lado * 10} ${tope.y + 140} ${x + lado * 70} ${y - alto * 0.5} ${x + 26} ${y} Z`} fill="#4A2E22" />
      {[-70, -30, 10, 50, 100, 150, 200].map((a, i) => (
        <path key={i} d="M0 0 C 80 -60 200 -50 300 30 C 200 -10 90 -10 0 0 Z" fill={i % 2 ? '#2F4A2A' : '#3A5A30'}
          transform={`translate(${tope.x} ${tope.y}) rotate(${a + mueve * (i % 2 ? 1 : -1)}) scale(${lado} 1)`} />
      ))}
    </g>
  );
};

const Cubo: React.FC<{x: number; y: number; t: number; giro: number; borroso: boolean}> = ({x, y, t, giro, borroso}) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`} opacity={borroso ? 0.45 : 0.85}>
    <rect x={-t / 2} y={-t / 2} width={t} height={t} rx={t * 0.18} fill="#DDF3FF" opacity={0.55} />
    <rect x={-t / 2} y={-t / 2} width={t} height={t} rx={t * 0.18} fill="none" stroke="#FFFFFF" strokeWidth={3} opacity={0.8} />
    <path d={`M${-t * 0.3} ${-t * 0.32} L${t * 0.15} ${-t * 0.32}`} stroke="#FFFFFF" strokeWidth={t * 0.08} strokeLinecap="round" />
    <rect x={-t * 0.2} y={-t * 0.1} width={t * 0.45} height={t * 0.45} rx={t * 0.1} fill="#FFFFFF" opacity={0.18} />
  </g>
);

// ------------------------------------------------------------------ El frasco real, con piso, sombra y reflejo
const FrascoReal: React.FC<{foto: string; x: number; base: number; ancho: number; alto: number; p: number; mundo: string; flota?: boolean}> = ({
  foto, x, base, ancho, alto, p, mundo, flota = true,
}) => {
  const frame = useCurrentFrame();
  const M = mundoDe(mundo);
  const dy = flota ? Math.sin(frame * 0.05) * 6 : 0;
  const piso = M.oscuro ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.55)';
  return (
    <div style={{position: 'absolute', left: x - ancho / 2, top: base - alto, width: ancho, height: alto + 160,
      opacity: p, transform: `translateY(${(1 - p) * 50}px) scale(${0.92 + 0.08 * p})`, transformOrigin: '50% 100%'}}>
      {/* halo detrás del frasco: lo separa del fondo (en hielo es oscuro porque la caja es azul clara) */}
      <div style={{position: 'absolute', left: -ancho * 0.15, right: -ancho * 0.15, top: -alto * 0.15, height: alto * 1.25, borderRadius: '50%',
        background: `radial-gradient(ellipse at 50% 55%, ${mundo === 'hielo' ? 'rgba(6,20,44,0.8)' : M.oscuro ? M.luz + '40' : 'rgba(255,255,255,0.55)'}, rgba(0,0,0,0) 68%)`}} />
      {/* plataforma de vidrio */}
      <div style={{position: 'absolute', left: -ancho * 0.08, right: -ancho * 0.08, top: alto - 18, height: 70, borderRadius: '50%',
        background: `radial-gradient(ellipse at 50% 40%, ${piso}, rgba(255,255,255,0) 70%)`}} />
      {/* sombra de contacto */}
      <div style={{position: 'absolute', left: ancho * 0.08, right: ancho * 0.08, top: alto - 22, height: 40, borderRadius: '50%',
        background: 'radial-gradient(ellipse, rgba(0,0,0,0.45), rgba(0,0,0,0) 70%)', filter: 'blur(4px)'}} />
      {/* reflejo */}
      <Img src={staticFile(foto)} style={{position: 'absolute', left: 0, top: alto - 6, width: ancho, height: alto, objectFit: 'contain',
        objectPosition: 'top', transform: 'scaleY(-1)', opacity: M.oscuro ? 0.22 : 0.16,
        WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.9), rgba(0,0,0,0) 35%)', maskImage: 'linear-gradient(to top, rgba(0,0,0,0.9), rgba(0,0,0,0) 35%)'}} />
      <Img src={staticFile(foto)} style={{position: 'absolute', left: 0, top: dy, width: ancho, height: alto, objectFit: 'contain', objectPosition: 'bottom',
        filter: `drop-shadow(0 24px 30px rgba(0,0,0,${M.oscuro ? 0.55 : 0.28})) drop-shadow(0 0 40px ${M.oscuro ? M.luz + '33' : 'transparent'})`}} />
    </div>
  );
};

const Chip: React.FC<{nota: string; nombre: string; p: number; M: Mundo}> = ({nota, nombre, p, M}) => (
  <div style={{display: 'flex', alignItems: 'center', gap: 18, opacity: p, transform: `translateX(${(1 - p) * 30}px)`,
    background: M.oscuro ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.75)', border: `2px solid ${M.oscuro ? 'rgba(255,255,255,0.22)' : 'rgba(120,90,50,0.15)'}`,
    borderRadius: 60, padding: '10px 28px 10px 10px', backdropFilter: 'blur(6px)', boxShadow: '0 8px 22px rgba(0,0,0,0.12)'}}>
    <svg width={86} height={86} viewBox="-60 -60 120 120">
      <circle r={58} fill="#FFFFFF" />
      <g transform="scale(0.9)"><Nota nombre={nota} /></g>
    </svg>
    <span style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 40, color: M.texto}}>{nombre}</span>
  </div>
);

const Pastilla: React.FC<{texto: string; color: string; p: number}> = ({texto, color, p}) => (
  <div style={{display: 'inline-block', padding: '10px 32px', borderRadius: 40, background: color, color: '#FFFFFF', fontFamily: 'Figtree',
    fontWeight: 700, fontSize: 36, letterSpacing: 4, opacity: p, boxShadow: '0 8px 20px rgba(0,0,0,0.25)'}}>{texto}</div>
);

// ------------------------------------------------------------------ heroe
export const Heroe = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = (d: number) => spring({frame: frame - d, fps, config: {damping: 200, stiffness: 45}});
  const mundo = (params.mundo as string) ?? 'estudio';
  const M = mundoDe(mundo);
  const lado = (params.lado as string) ?? 'centro';
  const color = (params.color as string) ?? '#C9A227';
  const notas = ((params.notas as string[]) ?? []).slice(0, 3);
  const nombres = (params.nombres_notas as string[]) ?? notas;
  const momento = params.momento as {icono: string; texto: string} | undefined;
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const nombre = String(params.nombre ?? '');
  const tam = nombre.length > 14 ? 82 : nombre.length > 10 ? 96 : 112;
  const paso = Math.max(6, Math.min(14, Math.floor(duracion / 10)));
  const centro = lado === 'centro';
  const izq = lado === 'izquierda';

  const titulo = (
    <div style={{fontFamily: 'Cinzel', fontWeight: 700, fontSize: tam, lineHeight: 1.02, color: M.texto,
      textShadow: M.oscuro ? '0 4px 24px rgba(0,0,0,0.6)' : '0 3px 16px rgba(255,255,255,0.7)'}}>{nombre}</div>
  );
  const chips = (
    <div style={{display: 'flex', flexDirection: 'column', gap: 18, alignItems: centro ? 'center' : izq ? 'flex-start' : 'flex-end'}}>
      {notas.map((n, i) => <Chip key={n} nota={n} nombre={nombres[i]} p={s(14 + i * paso)} M={M} />)}
    </div>
  );
  const momentoEl = momento ? (
    <div style={{display: 'inline-flex', alignItems: 'center', gap: 14, padding: '12px 30px 12px 14px', borderRadius: 50, background: '#FFFFFF',
      boxShadow: '0 10px 26px rgba(0,0,0,0.25)', opacity: s(14 + notas.length * paso + 4)}}>
      <svg width={60} height={60} viewBox="-60 -60 120 120"><Momento icono={momento.icono} /></svg>
      <span style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: centro ? 38 : 32, color: CAFE, maxWidth: centro ? 760 : 330, lineHeight: 1.15}}>{momento.texto}</span>
    </div>
  ) : null;

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Fondo mundo={mundo} avance={avance} />
      {centro ? (
        <>
          <div style={{position: 'absolute', left: 0, right: 0, top: 500, textAlign: 'center', opacity: s(2), transform: `translateY(${(1 - s(2)) * -16}px)`}}>
            {titulo}
            <div style={{marginTop: 16}}><Pastilla texto={String(params.etiqueta ?? '')} color={color} p={s(6)} /></div>
          </div>
          <FrascoReal foto={params.foto as string} x={ANCHO / 2} base={1150} ancho={700} alto={470} p={s(0)} mundo={mundo} />
          <div style={{position: 'absolute', left: 0, right: 0, top: 1175, display: 'flex', justifyContent: 'center', gap: 16}}>
            {notas.map((n, i) => (
              <div key={n} style={{opacity: s(14 + i * paso), transform: `translateY(${(1 - s(14 + i * paso)) * 20}px)`, textAlign: 'center', width: 220}}>
                <svg width={120} height={120} viewBox="-64 -64 128 128"><circle r={60} fill="#FFFFFF" /><circle r={60} fill="none" stroke={color} strokeWidth={4} /><Nota nombre={n} /></svg>
                <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 34, color: M.texto, marginTop: 6}}>{nombres[i]}</div>
              </div>
            ))}
          </div>
          {/* Zona segura: todo lo importante termina antes de y=1440 (botones de Reels, TikTok y Facebook) */}
          <div style={{position: 'absolute', left: 0, right: 0, top: 1350, textAlign: 'center'}}>{momentoEl}</div>
        </>
      ) : (
        <>
          <div style={{position: 'absolute', top: 520, left: izq ? 70 : 0, right: izq ? 0 : 70, textAlign: izq ? 'left' : 'right',
            opacity: s(2), transform: `translateX(${(1 - s(2)) * (izq ? -30 : 30)}px)`}}>
            {titulo}
            <div style={{marginTop: 16}}><Pastilla texto={String(params.etiqueta ?? '')} color={color} p={s(6)} /></div>
          </div>
          <FrascoReal foto={params.foto as string} x={izq ? 310 : ANCHO - 310} base={1460} ancho={580} alto={560} p={s(0)} mundo={mundo} />
          <div style={{position: 'absolute', top: 700, left: izq ? undefined : 50, right: izq ? 50 : undefined, width: 440}}>
            {chips}
            {/* El "momento" va debajo de las notas, del lado libre: fuera de la zona que tapan los botones de la app */}
            <div style={{marginTop: 34, display: 'flex', justifyContent: izq ? 'flex-start' : 'flex-end'}}>{momentoEl}</div>
          </div>
        </>
      )}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------ Personas (siluetas con luz de borde, sin cara)
const Busto: React.FC<{color: string; borde: string; figura?: string; luzX?: number}> = ({color, borde, figura = 'hombre', luzX = -1}) => {
  const cuerpo = 'M -60 -1010 C -20 -1062 70 -1062 102 -1010 C 120 -982 118 -958 122 -938 L 142 -906 L 122 -896 C 126 -882 124 -872 116 -864 C 120 -850 112 -836 96 -830 C 80 -828 70 -830 62 -820 L 62 -770 C 110 -756 170 -730 192 -680 C 214 -560 196 -300 186 0 L -186 0 C -196 -300 -206 -560 -172 -690 C -142 -740 -92 -760 -72 -776 C -82 -820 -102 -860 -102 -920 C -102 -970 -86 -1000 -60 -1010 Z';
  const pelo = figura === 'mujer'
    ? 'M -70 -1018 C -10 -1080 90 -1070 110 -1000 C 70 -1020 10 -1020 -20 -990 C -60 -930 -70 -840 -40 -700 C -120 -720 -170 -800 -150 -900 C -140 -970 -110 -1005 -70 -1018 Z'
    : 'M -66 -1012 C -20 -1072 80 -1068 108 -1004 C 80 -1022 30 -1026 -6 -1010 C -40 -1000 -70 -980 -96 -960 C -96 -990 -86 -1004 -66 -1012 Z';
  return (
    <g>
      <path d={cuerpo} fill={borde} transform={`translate(${luzX * 7} -3)`} />
      <path d={pelo} fill={borde} transform={`translate(${luzX * 7} -3)`} />
      <path d={cuerpo} fill={color} />
      <path d={pelo} fill={color} />
    </g>
  );
};

const Rocio: React.FC<{x: number; y: number; color: string; frame: number; dir?: number}> = ({x, y, color, frame, dir = -1}) => {
  const ciclo = frame % 55;
  return (
    <g>
      {Array.from({length: 70}).map((_, i) => {
        const t = (ciclo - random(`r${i}`) * 6) / 30;
        if (t < 0 || t > 1) return null;
        const ang = (random(`ra${i}`) - 0.5) * 0.9 + (dir < 0 ? Math.PI + 0.35 : -0.35);
        const d = 20 + t * (110 + random(`rd${i}`) * 90);
        return <circle key={i} cx={x + Math.cos(ang) * d} cy={y + Math.sin(ang) * d + t * 30} r={3 + t * 10 * random(`rr${i}`)} fill="#FFFFFF" opacity={(1 - t) * 0.95} />;
      })}
      <circle cx={x + dir * 70} cy={y + 20} r={40 + (ciclo / 55) * 70} fill="#FFFFFF" opacity={Math.max(0, 0.35 - ciclo / 90)} />
      <circle cx={x + dir * 70} cy={y + 20} r={20} fill={color} opacity={Math.max(0, 0.25 - ciclo / 120)} />
    </g>
  );
};

export const RocioEscena = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const mundo = (params.mundo as string) ?? 'playa';
  const M = mundoDe(mundo);
  const color = (params.color as string) ?? '#8A6AD8';
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const respira = 1 + Math.sin(frame * 0.06) * 0.006;
  const sil = M.oscuro ? '#0B0D18' : '#2A1D1A';
  const brazo = Math.sin(Math.min(1, frame / 12) * Math.PI / 2);
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Fondo mundo={mundo} avance={avance} />
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        <defs>
          <filter id="rs"><feGaussianBlur stdDeviation="16" /></filter>
        </defs>
        <g transform={`translate(${470 - avance * 20} ${ALTO + 40}) scale(${1.32 + avance * 0.06} ${(1.32 + avance * 0.06) * respira})`}>
          <ellipse cx={0} cy={-500} rx={260} ry={600} fill="#000000" opacity={0.18} filter="url(#rs)" transform="translate(-40 0)" />
          <Busto color={sil} borde={M.luz} figura={params.figura as string} />
          {/* brazo que sube con el frasquito */}
          <g transform={`rotate(${(1 - brazo) * 25} 150 -690)`}>
            <path d="M 150 -690 C 230 -650 290 -600 300 -560" stroke={M.luz} strokeWidth={84} fill="none" strokeLinecap="round" transform="translate(-6 -3)" />
            <path d="M 150 -690 C 230 -650 290 -600 300 -560" stroke={sil} strokeWidth={80} fill="none" strokeLinecap="round" />
            <path d="M 300 -560 C 320 -620 320 -690 300 -740" stroke={M.luz} strokeWidth={70} fill="none" strokeLinecap="round" transform="translate(-6 -3)" />
            <path d="M 300 -560 C 320 -620 320 -690 300 -740" stroke={sil} strokeWidth={66} fill="none" strokeLinecap="round" />
            <ellipse cx={296} cy={-760} rx={40} ry={44} fill={sil} />
            {/* frasquito */}
            <g transform="translate(300 -840) rotate(-8)">
              <rect x={-30} y={-10} width={60} height={92} rx={14} fill={color} stroke="#FFFFFF" strokeWidth={4} opacity={0.95} />
              <rect x={-20} y={0} width={14} height={70} rx={6} fill="#FFFFFF" opacity={0.45} />
              <rect x={-12} y={-34} width={24} height={26} rx={4} fill="#C8C8C8" />
              <rect x={-18} y={-44} width={36} height={14} rx={4} fill="#9A9A9A" />
            </g>
          </g>
        </g>
        {brazo > 0.9 ? <Rocio x={470 + 1.36 * 270} y={ALTO + 40 - 1.36 * 880} color={color} frame={frame - 12} /> : null}
      </svg>
      {params.texto ? (
        <div style={{position: 'absolute', left: 60, right: 60, bottom: 220, textAlign: 'right', fontFamily: 'Cinzel', fontWeight: 700, fontSize: 92,
          color: M.oscuro ? '#FFFFFF' : CAFE, lineHeight: 1.05, textShadow: '0 4px 24px rgba(0,0,0,0.25)',
          opacity: spring({frame: frame - 10, fps: 30, config: {damping: 200, stiffness: 40}})}}>{params.texto as string}</div>
      ) : null}
    </AbsoluteFill>
  );
};

// Silueta de cuerpo completo (para el camión y la calle). Mira a la derecha; "voltea" la gira.
const Cuerpo: React.FC<{x: number; y: number; escala: number; color: string; paso?: number; voltea?: number; abanico?: number}> = ({
  x, y, escala, color, paso, voltea = 1, abanico,
}) => {
  const camina = paso !== undefined;
  const a = camina ? Math.sin(paso!) * 13 : 0;
  return (
    <g transform={`translate(${x} ${y}) scale(${escala})`} fill={color}>
      {/* piernas */}
      <path d="M -50 -470 L -52 -30 L -6 -30 L 4 -470 Z" transform={`rotate(${a} -20 -470)`} />
      <path d="M -6 -470 L 6 -30 L 50 -30 L 50 -470 Z" transform={`rotate(${-a} 20 -470)`} />
      <ellipse cx={-30 + Math.sin((a * Math.PI) / 180) * 440} cy={-18} rx={42} ry={18} />
      <ellipse cx={30 - Math.sin((a * Math.PI) / 180) * 440} cy={-18} rx={42} ry={18} />
      {/* torso */}
      <path d="M -86 -790 C -92 -700 -72 -560 -60 -450 L 64 -450 C 76 -560 96 -700 86 -790 C 60 -838 -60 -838 -86 -790 Z" />
      {/* brazos */}
      {abanico !== undefined ? (
        <g transform={`rotate(${-150 + Math.sin(abanico) * 14} 76 -780)`}>
          <path d="M 76 -780 L 90 -560" stroke={color} strokeWidth={40} strokeLinecap="round" />
          <path d="M 90 -560 l -70 90 a 90 90 0 0 0 140 0 Z" fill="#F4E2C8" stroke={color} strokeWidth={8} />
        </g>
      ) : (
        <path d="M 76 -780 L 92 -500" stroke={color} strokeWidth={40} strokeLinecap="round" transform={`rotate(${-a * 0.8} 50 -790)`} />
      )}
      <path d="M -76 -780 L -92 -500" stroke={color} strokeWidth={40} strokeLinecap="round" transform={`rotate(${a * 0.8} -76 -780)`} />
      {/* cuello y cabeza (de perfil) */}
      <rect x={-16} y={-860} width={32} height={70} />
      <g transform={`translate(0 -910) scale(${voltea} 1)`}>
        <ellipse cx={0} cy={0} rx={56} ry={66} />
        <path d="M 46 -12 L 70 10 L 48 18 Z" />
      </g>
    </g>
  );
};

// ------------------------------------------------------------------ camion (en pleno calor te pueden odiar)
export const Camion = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const color = (params.color as string) ?? '#E8B84A';
  const calor = (params.calor as number) ?? 38;
  const elevador = params.lugar === 'elevador';
  const avance = interpolate(frame, [0, duracion], [0, 1]);
  const sil = elevador ? '#22252B' : '#2A1A14';
  return (
    <AbsoluteFill style={{background: elevador ? 'linear-gradient(90deg, #8A9098, #C9CED4 50%, #8A9098)' : 'linear-gradient(#FFD9A0, #F7B070)', overflow: 'hidden'}}>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        <defs><filter id="cb"><feGaussianBlur stdDeviation="6" /></filter></defs>
        {elevador ? (
          <g>
            {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={i * 230 - 20} y={300} width={6} height={1400} fill="#FFFFFF" opacity={0.35} />)}
            <rect x={340} y={330} width={400} height={130} rx={18} fill="#14161A" />
            <text x={540} y={425} textAnchor="middle" fontFamily="Figtree" fontWeight={700} fontSize={84} fill="#FF5A3A">
              {`▲ ${Math.min(14, 1 + Math.floor(frame / 12))}`}
            </text>
            <rect x={0} y={1640} width={ANCHO} height={300} fill="#5A5F66" />
            <rect x={0} y={1630} width={ANCHO} height={14} fill="#3A3E44" />
            <rect x={0} y={560} width={ANCHO} height={14} rx={7} fill="#E8E8E8" />
          </g>
        ) : (
        <g>
        {/* ventanas con la calle pasando */}
        <rect x={0} y={420} width={ANCHO} height={520} fill="#FFE7B8" />
        <g filter="url(#cb)">
          {Array.from({length: 10}).map((_, i) => {
            const x = ((i * 260 - frame * 9) % 2600 + 2600) % 2600 - 300;
            return <rect key={i} x={x} y={520 + (i % 3) * 60} width={200} height={500} fill={i % 2 ? '#E7A57A' : '#D88A64'} />;
          })}
        </g>
        {[0, 1, 2, 3].map((i) => <rect key={i} x={i * 290 - 30} y={400} width={60} height={560} fill="#7A4A30" />)}
        <rect x={0} y={380} width={ANCHO} height={40} fill="#7A4A30" />
        <rect x={0} y={940} width={ANCHO} height={1000} fill="#E39A62" />
        <rect x={0} y={1640} width={ANCHO} height={300} fill="#B8704A" />
        {/* barra de agarre */}
        <rect x={0} y={470} width={ANCHO} height={18} rx={9} fill="#C9C9C9" />
        </g>
        )}
        {/* pasajeros que se alejan y se echan aire */}
        <Cuerpo x={170 - avance * 40} y={1720} escala={1.15} color={sil} voltea={-1} abanico={frame * 0.6} />
        <Cuerpo x={900 + avance * 40} y={1720} escala={1.1} color={sil} voltea={1} abanico={frame * 0.7 + 1} />
        {/* el del perfume, al centro, con su "aura" */}
        {Array.from({length: 7}).map((_, i) => {
          const r = 140 + (((frame * 3 + i * 60) % 420));
          return <circle key={i} cx={540} cy={1250} r={r} fill="none" stroke={color} strokeWidth={10} opacity={Math.max(0, 0.5 - r / 900)} />;
        })}
        <Cuerpo x={540} y={1760} escala={1.3} color="#1A0F0A" voltea={1} />
        {/* gotas de sudor */}
        {[0, 1, 2, 3].map((i) => {
          const t = ((frame + i * 15) % 40) / 40;
          return <path key={i} d="M0 0 C -10 16 -10 28 0 30 C 10 28 10 16 0 0 Z" fill="#8FD0FF" opacity={1 - t}
            transform={`translate(${i < 2 ? 230 + i * 30 : 840 + i * 20} ${620 + t * 90})`} />;
        })}
      </svg>
      <div style={{position: 'absolute', right: 60, top: 1000, background: '#FFFFFF', borderRadius: 30, padding: '16px 30px',
        fontFamily: 'Figtree', fontWeight: 700, fontSize: 64, color: '#D8452A', boxShadow: '0 10px 30px rgba(0,0,0,0.25)'}}>
        🌡️ {Math.round(interpolate(frame, [0, 25], [28, calor], {extrapolateRight: 'clamp'}))}°C
      </div>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------ miradas (dejas miradas al pasar)
export const Miradas = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const color = (params.color as string) ?? '#8A6AD8';
  const mundo = (params.mundo as string) ?? 'calle';
  const avance = interpolate(frame, [0, duracion], [0, 1]);
  const x = interpolate(frame, [0, duracion], [-80, ANCHO + 80]);
  const sil = '#2A1A14';
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Fondo mundo={mundo} avance={avance * 0.5} />
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        {/* estela del aroma */}
        {Array.from({length: 26}).map((_, i) => {
          const px = x - 60 - i * 28;
          const py = 1060 + Math.sin(frame * 0.12 - i * 0.5) * 30;
          return <circle key={i} cx={px} cy={py} r={18 - i * 0.5} fill={color} opacity={Math.max(0, 0.55 - i * 0.02)} />;
        })}
        {Array.from({length: 10}).map((_, i) => {
          const px = x - 80 - i * 70;
          const op = Math.max(0, 0.9 - i * 0.09) * (0.5 + 0.5 * Math.sin(frame * 0.3 + i));
          return <path key={i} d="M0 -14 L4 -4 L14 0 L4 4 L0 14 L-4 4 L-14 0 L-4 -4 Z" fill="#FFFFFF" opacity={op}
            transform={`translate(${px} ${1000 + Math.sin(i * 1.7) * 60})`} />;
        })}
        <Cuerpo x={x} y={1560} escala={0.95} color="#1A0F0A" paso={frame * 0.25} voltea={1} />
        {/* quienes voltean a verlo */}
        <Cuerpo x={180} y={1820} escala={1.25} color={sil} voltea={x > 180 ? 1 : -1} />
        <Cuerpo x={880} y={1840} escala={1.3} color={sil} voltea={x > 880 ? 1 : -1} />
      </svg>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------ vitrina (la familia, con profundidad y aire)
export const Vitrina = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const fotos = ((params.fotos as string[]) ?? []).slice(0, 6);
  const mundo = (params.mundo as string) ?? 'estudio';
  const M = mundoDe(mundo);
  const destacar = params.destacar as number | undefined;
  const iconos = (params.iconos as string[]) ?? [];
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const n = fotos.length;
  const centro = destacar ?? Math.floor(n / 2);
  // Escalonado: el del centro adelante y grande; los demás atrás, un poco más arriba y más chicos.
  const orden = fotos.map((_, i) => i).sort((a, b) => Math.abs(b - centro) - Math.abs(a - centro));
  const deriva = Math.sin(frame * 0.02) * 12;

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Fondo mundo={mundo} avance={avance} />
      {params.titulo ? (
        <div style={{position: 'absolute', left: 0, right: 0, top: 520, textAlign: 'center', fontFamily: 'Cinzel', fontWeight: 700, fontSize: 104,
          color: M.texto, opacity: spring({frame: frame - 4, fps, config: {damping: 200, stiffness: 40}})}}>{params.titulo as string}</div>
      ) : null}
      {orden.map((i) => {
        const d = i - centro;
        const nivel = Math.abs(d);
        const escala = [1, 0.66, 0.5][Math.min(2, nivel)];
        const x = ANCHO / 2 + Math.sign(d) * (nivel === 1 ? 260 : 400) + deriva * (nivel + 1) * 0.5;
        const base = 1330 - nivel * 120;
        const p = spring({frame: frame - 3 - nivel * 6, fps, config: {damping: 200, stiffness: 50}});
        const apagado = destacar !== undefined && destacar !== i;
        return (
          <div key={fotos[i]} style={{position: 'absolute', inset: 0, filter: `${nivel ? `blur(${nivel * 0.8}px)` : ''} brightness(${apagado ? 0.6 : 1 - nivel * 0.06})`}}>
            <FrascoReal foto={fotos[i]} x={x} base={base} ancho={560 * escala} alto={470 * escala} p={p} mundo={mundo} flota={nivel === 0} />
          </div>
        );
      })}
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} width={ANCHO} height={ALTO} style={{position: 'absolute', inset: 0}}>
        {iconos.map((ic, i) => {
          const p = spring({frame: frame - 14 - i * 5, fps, config: {damping: 200, stiffness: 70}});
          const ang = (i / Math.max(1, iconos.length)) * Math.PI * 2 - Math.PI / 2;
          const cx = ANCHO / 2 + Math.cos(ang) * 430 + Math.sin(frame * 0.03 + i) * 6;
          const cy = 1080 + Math.sin(ang) * 520 + Math.cos(frame * 0.03 + i) * 6;
          return (
            <g key={ic + i} transform={`translate(${cx} ${cy}) scale(${p})`}>
              <circle r={62} cy={8} fill="#00000022" /><circle r={58} fill="#FFFFFF" />
              <Momento icono={ic} />
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------ dianoche (regla fácil)
export const DiaNoche = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const dia = (params.dia as string[]) ?? [];
  const noche = (params.noche as string[]) ?? [];
  const textos = (params.textos as string[]) ?? ['☀️ DÍA Y CALOR', '🌙 NOCHE Y FRÍO'];
  const mundos = (params.mundos as string[]) ?? ['playa', 'ciudad'];
  const colores = (params.colores as string[]) ?? ['#E8902A', '#4A3A8A'];
  const corte = interpolate(spring({frame: frame - 2, fps, config: {damping: 200, stiffness: 30}}), [0, 1], [ALTO * 1.2, ALTO / 2]);
  const grupo = (fotos: string[], top: number, mundo: string, retraso: number) =>
    fotos.map((f, i) => {
      const w = fotos.length > 2 ? 330 : 400;
      const x = ANCHO / 2 + (i - (fotos.length - 1) / 2) * (w + 20);
      return <FrascoReal key={f} foto={f} x={x} base={top} ancho={w} alto={w * 0.85} p={spring({frame: frame - retraso - i * 5, fps, config: {damping: 200, stiffness: 50}})} mundo={mundo} />;
    });
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <AbsoluteFill style={{clipPath: `polygon(0 0, 100% 0, 100% ${corte - 120}px, 0 ${corte + 120}px)`}}>
        <Fondo mundo={mundos[0]} avance={0} />
        <div style={{position: 'absolute', left: 60, top: 500}}><Pastilla texto={textos[0]} color={colores[0]} p={1} /></div>
        {grupo(dia, 900, mundos[0], 8)}
      </AbsoluteFill>
      <AbsoluteFill style={{clipPath: `polygon(0 ${corte + 120}px, 100% ${corte - 120}px, 100% 100%, 0 100%)`}}>
        <Fondo mundo={mundos[1]} avance={0} />
        <div style={{position: 'absolute', right: 60, top: 1080}}><Pastilla texto={textos[1]} color={colores[1]} p={1} /></div>
        {grupo(noche, 1640, mundos[1], 18)}
      </AbsoluteFill>
      {params.vs ? (
        <div style={{position: 'absolute', left: ANCHO / 2 - 80, top: corte - 80, width: 160, height: 160, borderRadius: 80, background: '#FFFFFF',
          boxShadow: '0 14px 40px rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          transform: `scale(${spring({frame: frame - 14, fps, config: {damping: 12, stiffness: 120}})})`,
          fontFamily: 'Cinzel', fontWeight: 700, fontSize: 64, color: CAFE}}>VS</div>
      ) : null}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------ mensaje (el celular vibra: "tu ex te escribe")
// params: mundo, foto (frasco abajo), de ("Ex 💔"), texto, hora ("2:07"), color
export const Mensaje = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const mundo = (params.mundo as string) ?? 'ciudad';
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const entra = spring({frame: frame - 2, fps, config: {damping: 200, stiffness: 50}});
  const llega = spring({frame: frame - 16, fps, config: {damping: 14, stiffness: 120}});
  const vibra = frame > 16 && frame < 40 ? Math.sin(frame * 2.2) * 6 : 0;
  const color = (params.color as string) ?? '#B8862A';
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Fondo mundo={mundo} avance={avance} />
      {params.foto ? <FrascoReal foto={params.foto as string} x={ANCHO - 250} base={1720} ancho={380} alto={420} p={entra} mundo={mundo} /> : null}
      <div style={{position: 'absolute', left: 150, top: 560, width: 560, height: 1120, borderRadius: 70, background: '#0C0D10',
        boxShadow: `0 40px 80px rgba(0,0,0,0.55), 0 0 60px ${color}55`, transform: `translateY(${(1 - entra) * 300}px) rotate(${-6 + vibra * 0.3}deg) translateX(${vibra}px)`,
        border: '10px solid #2A2C32', overflow: 'hidden'}}>
        <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(160deg, #2A1E3A, #121018 60%)'}} />
        <div style={{position: 'absolute', top: 120, left: 0, right: 0, textAlign: 'center', fontFamily: 'Figtree', fontWeight: 500, fontSize: 150, color: '#FFFFFF', opacity: 0.92}}>
          {(params.hora as string) ?? '2:07'}
        </div>
        <div style={{position: 'absolute', top: 290, left: 0, right: 0, textAlign: 'center', fontFamily: 'Figtree', fontSize: 34, color: '#FFFFFF', opacity: 0.6}}>sábado</div>
        <div style={{position: 'absolute', left: 26, right: 26, top: 420, borderRadius: 34, background: 'rgba(255,255,255,0.92)', padding: '22px 26px',
          transform: `translateY(${(1 - llega) * -80}px) scale(${0.9 + 0.1 * llega})`, opacity: Math.min(1, llega * 1.4), boxShadow: '0 12px 30px rgba(0,0,0,0.35)'}}>
          <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 34, color: '#111'}}>{(params.de as string) ?? 'Ex 💔'} <span style={{fontWeight: 500, color: '#888', fontSize: 28}}>· ahora</span></div>
          <div style={{fontFamily: 'Figtree', fontWeight: 500, fontSize: 38, color: '#222', marginTop: 8, lineHeight: 1.2}}>{(params.texto as string) ?? '¿Qué perfume traías? 👀'}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
