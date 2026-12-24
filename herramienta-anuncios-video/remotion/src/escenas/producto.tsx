// Escena de producto: la FOTO REAL del perfume (ya sin fondo blanco) sobre un pedestal, con haz de luz,
// un brillo que cruza el frasco, humo cálido y partículas doradas. La cámara se mueve con profundidad (2.5D).
//
// La foto se prepara una vez con:  py preparar_foto.py "<url o archivo>" <nombre>
// y queda en remotion/public/productos/<nombre>.png
//
// Params desde el guion (toma -> "params"):
//   "foto":     "productos/<nombre>.png"   (obligatorio; sin foto se ve solo el escenario)
//   "encuadre": "lejos" | "medio" | "cerca"  (por defecto "medio")
//   "acento":   color del resplandor detrás del frasco (por ejemplo coral para notas frutales)
//   "fondo":    color del fondo (por defecto café oscuro)
//   "movimiento": "entra" (llega deslizándose y girando), "giro" (se balancea), "sube" (sube desde abajo)
import {AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {mezclar} from '../estilo';
import {ANCHO, ALTO, Capa, Escenario, Niebla, Polvo, Vineta} from '../piezas';
import {PropsEscena} from './tipos';

const ENCUADRES: Record<string, [number, number]> = {
  lejos: [1.0, 1.1],
  medio: [1.06, 1.2],
  cerca: [1.22, 1.38],
};

export const Producto = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const [z0, z1] = ENCUADRES[(params.encuadre as string) ?? 'medio'] ?? ENCUADRES.medio;
  const zoom = z0 + (z1 - z0) * avance;
  const dx = Math.sin(frame * 0.02) * 20;
  const cy = 1250;
  const flota = Math.sin(frame * 0.05) * 6;
  const entrada = interpolate(frame, [0, 12], [0, 1], {extrapolateRight: 'clamp'});
  const {fps} = useVideoConfig();
  const mov = params.movimiento as string | undefined;
  const golpe = spring({frame, fps, config: {damping: 14, stiffness: 120}});
  const extra =
    mov === 'entra' ? `translateX(${(1 - golpe) * 900}px) rotate(${(1 - golpe) * 18}deg)` :
    mov === 'sube' ? `translateY(${(1 - golpe) * 700}px) scale(${0.7 + 0.3 * golpe})` :
    mov === 'giro' ? `rotate(${Math.sin(frame * 0.12) * 4}deg) scale(${1 + 0.04 * Math.sin(frame * 0.2)})` : '';

  const foto = params.foto as string | undefined;
  const acento = (params.acento as string) ?? '#E8A04A';
  const fondo = (params.fondo as string) ?? '#140D08';
  const CX = ANCHO / 2;
  const PISO = 1640;
  const ALTO_FOTO = 660; // la foto cabe en una caja de 860 x 660 sobre el pedestal

  // La foto vive en la capa z=2, igual que el frasco dibujado: se escala con la misma cámara.
  const s = 1 + (zoom - 1) / 2;
  const transformar = `translate(${dx / 2}px, 0px) translate(${CX}px, ${cy}px) scale(${s}) translate(${-CX}px, ${-cy}px)`;
  const brillo = interpolate(frame, [0, duracion], [-60, 160]); // % de cruce del reflejo
  const url = foto ? staticFile(foto) : null;

  const camara = {zoom, cy, dx};
  return (
    <AbsoluteFill>
      <Escenario camara={camara}>
        <defs>
          <radialGradient id="pr-fondo" cx="0.5" cy="0.5" r="0.8">
            <stop offset="0" stopColor={mezclar(fondo, '#5A3A1E', 0.6)} />
            <stop offset="1" stopColor={fondo} />
          </radialGradient>
          <radialGradient id="pr-acento" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor={acento} stopOpacity="0.55" />
            <stop offset="1" stopColor={acento} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="pr-haz" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFE2B0" stopOpacity="0.4" />
            <stop offset="1" stopColor="#FFE2B0" stopOpacity="0" />
          </linearGradient>
        </defs>
        <Capa z={10}><rect x={-400} y={-400} width={ANCHO + 800} height={ALTO + 800} fill="url(#pr-fondo)" /></Capa>
        <Capa z={6}><Niebla y={1300} alto={300} opacidad={0.16} velocidad={0.4} semilla="pr-n1" /></Capa>
        <Capa z={4}>
          <ellipse cx={CX} cy={PISO - 330} rx={520} ry={460} fill="url(#pr-acento)" opacity={0.85 + 0.15 * Math.sin(frame * 0.06)} />
          <path d={`M ${CX - 90} -200 L ${CX + 90} -200 L ${CX + 420} ${PISO + 40} L ${CX - 420} ${PISO + 40} Z`}
            fill="url(#pr-haz)" style={{mixBlendMode: 'screen'}} />
        </Capa>
        <Capa z={2}>
          <ellipse cx={CX} cy={PISO} rx={400} ry={66} fill={mezclar(fondo, '#000000', 0.4)} />
          <rect x={CX - 400} y={PISO} width={800} height={700} fill={mezclar(fondo, '#2A1A0E', 0.5)} />
          <ellipse cx={CX} cy={PISO} rx={400} ry={66} fill="none" stroke="#FFE2B0" strokeOpacity={0.25} strokeWidth={3} />
          <ellipse cx={CX} cy={PISO - 8} rx={300} ry={30} fill="#000" opacity={0.5} />
        </Capa>
      </Escenario>

      {url ? (
        <AbsoluteFill style={{transform: transformar, transformOrigin: '0 0', opacity: entrada}}>
          <div style={{position: 'absolute', left: CX - 430, width: 860, top: PISO - 20 - ALTO_FOTO + flota, height: ALTO_FOTO,
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center', transform: extra, transformOrigin: '50% 100%'}}>
            <div style={{position: 'relative', lineHeight: 0}}>
              <Img src={url} style={{maxWidth: 860, maxHeight: ALTO_FOTO, display: 'block',
                filter: 'drop-shadow(0 18px 30px rgba(0,0,0,0.55)) drop-shadow(0 0 40px rgba(255,210,150,0.18))'}} />
              {/* Reflejo que cruza solo por encima del producto (usa la foto como máscara) */}
              <div style={{position: 'absolute', inset: 0, mixBlendMode: 'screen',
                background: `linear-gradient(105deg, transparent ${brillo - 12}%, rgba(255,240,215,0.45) ${brillo}%, transparent ${brillo + 12}%)`,
                WebkitMaskImage: `url("${url}")`, maskImage: `url("${url}")`,
                WebkitMaskSize: '100% 100%', maskSize: '100% 100%'}} />
            </div>
          </div>
        </AbsoluteFill>
      ) : null}

      <Escenario camara={camara}>
        <Capa z={1.2}><Polvo n={55} semilla="pr-polvo" /></Capa>
        <Capa z={0.9}><Niebla y={1680} alto={240} opacidad={0.14} velocidad={0.9} semilla="pr-n2" /></Capa>
        <Vineta fuerza={0.65} />
      </Escenario>
    </AbsoluteFill>
  );
};
