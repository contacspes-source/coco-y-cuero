// Escena de ejemplo para anuncios de perfume: el frasco aparece en un pedestal con un haz de luz,
// humo cálido y partículas doradas. La cámara se acerca despacio (efecto 2.5D por capas).
// Cópiala a remotion/src/escenas/ del proyecto nuevo y regístrala en escenas/index.tsx como "frasco".
//
// Params opcionales desde el guion (toma -> "params"):
//   "liquido": color del perfume (por defecto ámbar)   "tapa": color de la tapa (por defecto dorado)
//   "fondo":   color del fondo                          "giro": grados que se inclina la cámara
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import {mezclar} from '../estilo';
import {ANCHO, ALTO, Capa, Escenario, Niebla, Polvo, Vineta} from '../piezas';
import {PropsEscena} from './tipos';

export const Frasco = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const zoom = 1 + 0.22 * avance;
  const flota = Math.sin(frame * 0.05) * 6; // el frasco "respira"
  const brillo = interpolate(frame, [0, duracion], [-260, 260]); // reflejo que cruza el vidrio

  const liquido = (params.liquido as string) ?? '#C8862E';
  const tapa = (params.tapa as string) ?? '#C9A227';
  const fondo = (params.fondo as string) ?? '#140D08';
  const CX = ANCHO / 2;
  const PISO = 1600; // altura del pedestal: el frasco queda abajo para dejar libre el texto grande
  const Y = PISO - 1380; // cuánto baja el frasco respecto al dibujo original

  return (
    <Escenario camara={{zoom, cy: 1100, dx: Math.sin(frame * 0.02) * 20}}>
      <defs>
        <radialGradient id="fr-fondo" cx="0.5" cy="0.42" r="0.8">
          <stop offset="0" stopColor={mezclar(fondo, '#5A3A1E', 0.6)} />
          <stop offset="1" stopColor={fondo} />
        </radialGradient>
        <linearGradient id="fr-haz" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFE2B0" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FFE2B0" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="fr-liquido" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={mezclar(liquido, '#000000', 0.45)} />
          <stop offset="0.45" stopColor={liquido} />
          <stop offset="1" stopColor={mezclar(liquido, '#000000', 0.55)} />
        </linearGradient>
        <linearGradient id="fr-tapa" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={mezclar(tapa, '#000000', 0.5)} />
          <stop offset="0.5" stopColor={mezclar(tapa, '#FFFFFF', 0.25)} />
          <stop offset="1" stopColor={mezclar(tapa, '#000000', 0.5)} />
        </linearGradient>
        <clipPath id="fr-vidrio">
          <rect x={CX - 170} y={880} width={340} height={440} rx={46} />
        </clipPath>
      </defs>

      {/* Fondo lejano: casi no se mueve */}
      <Capa z={10}><rect x={-400} y={-400} width={ANCHO + 800} height={ALTO + 800} fill="url(#fr-fondo)" /></Capa>
      <Capa z={6}><Niebla y={1250} alto={300} opacidad={0.18} velocidad={0.4} semilla="fr-n1" /></Capa>

      {/* Haz de luz desde arriba */}
      <Capa z={4}>
        <path d={`M ${CX - 90} -200 L ${CX + 90} -200 L ${CX + 380} ${PISO + 40} L ${CX - 380} ${PISO + 40} Z`} fill="url(#fr-haz)" style={{mixBlendMode: 'screen'}} />
      </Capa>

      {/* Pedestal */}
      <Capa z={2.2}>
        <ellipse cx={CX} cy={PISO} rx={330} ry={60} fill={mezclar(fondo, '#000000', 0.4)} />
        <rect x={CX - 330} y={PISO} width={660} height={700} fill={mezclar(fondo, '#2A1A0E', 0.5)} />
        <ellipse cx={CX} cy={PISO} rx={330} ry={60} fill="none" stroke="#FFE2B0" strokeOpacity={0.25} strokeWidth={3} />
      </Capa>

      {/* El frasco */}
      <Capa z={2}>
        <g transform={`translate(0 ${flota + Y})`}>
          <ellipse cx={CX} cy={PISO - 20 - Y} rx={200} ry={26} fill="#000" opacity={0.45} />
          <rect x={CX - 170} y={880} width={340} height={440} rx={46} fill="url(#fr-liquido)" />
          <rect x={CX - 170} y={880} width={340} height={440} rx={46} fill="none" stroke="#FFF3DC" strokeOpacity={0.5} strokeWidth={5} />
          <g clipPath="url(#fr-vidrio)">
            {/* reflejo que cruza */}
            <rect x={CX + brillo - 30} y={840} width={50} height={540} fill="#FFFFFF" opacity={0.22} transform={`skewX(-12)`} />
            <rect x={CX - 140} y={900} width={22} height={400} rx={11} fill="#FFFFFF" opacity={0.18} />
          </g>
          {/* etiqueta lisa: el nombre va como "texto" del guion, no dentro del dibujo */}
          <rect x={CX - 110} y={1060} width={220} height={110} rx={10} fill="#F3E6CF" opacity={0.85} />
          <rect x={CX - 60} y={840} width={120} height={50} fill={mezclar(liquido, '#000000', 0.5)} />
          <rect x={CX - 95} y={720} width={190} height={130} rx={18} fill="url(#fr-tapa)" />
        </g>
      </Capa>

      {/* Partículas doradas por delante */}
      <Capa z={1.2}><Polvo n={60} semilla="fr-polvo" /></Capa>
      <Capa z={0.9}><Niebla y={1600} alto={260} opacidad={0.15} velocidad={0.9} semilla="fr-n2" /></Capa>
      <Vineta fuerza={0.7} />
    </Escenario>
  );
};
