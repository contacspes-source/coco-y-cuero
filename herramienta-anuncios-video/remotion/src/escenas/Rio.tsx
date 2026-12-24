// Escena: un río de noche. En la orilla cercana, un romano con antorcha; en la lejana, un germano con lanza.
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import {random} from 'remotion';
import {C, ERAS, mezclar} from '../estilo';
import {Arbol, Capa, Cielo, Escenario, FilaArboles, Legionario, Luz, Niebla, Vineta, ANCHO} from '../piezas';
import {PropsEscena} from './tipos';

// Silueta de guerrero germano (de frente, sin cara): capa de piel, lanza y escudo redondo.
const Germano = ({x, y, escala, color}: {x: number; y: number; escala: number; color: string}) => (
  <g transform={`translate(${x} ${y}) scale(${escala})`} fill={color}>
    <rect x={-20} y={-95} width={15} height={95} rx={6} />
    <rect x={5} y={-95} width={15} height={95} rx={6} />
    <path d="M -36 -100 L -28 -205 Q 0 -222 28 -205 L 36 -100 Z" />
    <path d="M -36 -190 L -52 -120 L -30 -130 Z" />
    <circle cx={0} cy={-232} r={24} />
    <line x1={50} y1={-10} x2={44} y2={-340} stroke={color} strokeWidth={6} />
    <path d="M 44 -340 L 38 -320 L 50 -320 Z" />
    <circle cx={-46} cy={-150} r={42} stroke={C.luz} strokeWidth={3} strokeOpacity={0.3} />
  </g>
);

export const Rio = ({duracion, era, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const acento = ERAS[era]?.acento ?? ERAS[1].acento;
  const H = 1000;
  const agua0 = H + 40;
  const agua1 = 1500;
  const acercar = (params.acercar as number) ?? 1;

  return (
    <Escenario camara={{zoom: 1.04 + 0.2 * avance * acercar, dx: 30 * avance, cy: H}}>
      <Capa z={12}><Cielo horizonte={H} luna={[780, 520]} /></Capa>

      {/* Bosque lejano de la otra orilla */}
      <Capa z={6}>
        <FilaArboles y={H + 20} alto={520} grosor={22} color={mezclar(C.noche, C.niebla, 0.4)} n={16} semilla="r-lejos" />
      </Capa>
      <Capa z={5}><Niebla y={H + 20} alto={170} opacidad={0.3} semilla="r-n1" /></Capa>

      {/* Orilla lejana con el guerrero germano */}
      <Capa z={3.5}>
        <path d={`M -600 ${H + 30} L ${ANCHO + 600} ${H + 30} L ${ANCHO + 600} ${agua0 + 10} L -600 ${agua0 + 10} Z`} fill={mezclar(C.silueta, C.niebla, 0.2)} />
        <Germano x={760} y={agua0 + 10} escala={0.55} color={mezclar(C.silueta, C.niebla, 0.3)} />
      </Capa>

      {/* El agua, con reflejos que se mueven */}
      <Capa z={2.5}>
        <rect x={-600} y={agua0} width={ANCHO + 1200} height={agua1 - agua0 + 200} fill={mezclar(C.noche, C.fondo, 0.35)} />
        {Array.from({length: 26}).map((_, i) => {
          const f = random(`r-y${i}`);
          const y = agua0 + 30 + f * (agua1 - agua0 - 40);
          const largo = 60 + 160 * f;
          const x = ((random(`r-x${i}`) * 1500 + frame * (0.4 + f)) % 1500) - 200;
          return <line key={i} x1={x} y1={y} x2={x + largo} y2={y} stroke={C.niebla} strokeWidth={2 + 3 * f} strokeLinecap="round" opacity={0.12 + 0.18 * f} />;
        })}
        {/* Reflejo de la luna */}
        <line x1={780} y1={agua0 + 10} x2={760} y2={agua1} stroke="#DCE3EE" strokeWidth={26} strokeLinecap="round" opacity={0.1} />
      </Capa>

      {/* Orilla cercana, el romano con la antorcha */}
      <Capa z={1.4}>
        <path d={`M -600 ${agua1} Q 400 ${agua1 - 70} 1700 ${agua1 + 30} L 1700 2700 L -600 2700 Z`} fill={mezclar(C.fondo, C.noche, 0.25)} />
        <Luz x={250} y={1480} radio={560} fuerza={0.45} semilla={5} />
        <Legionario x={250} y={1900} escala={1.1} color="#07090D" acento={acento} fase={0} antorcha borde={0.5} />
      </Capa>

      <Capa z={0.8}><Niebla y={1750} alto={240} opacidad={0.18} velocidad={1} semilla="r-n2" /></Capa>

      <Capa z={0.6}>
        <Arbol x={1150} y={2100} alto={2600} grosor={200} color="#06080C" semilla="r-pp" nRamas={1} largoRamas={0.4} />
      </Capa>

      <Vineta fuerza={0.8} />
    </Escenario>
  );
};
