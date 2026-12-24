// Escena: caminas de noche hacia un bosque con cráneos clavados en los árboles.
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import {C, mezclar} from '../estilo';
import {Arbol, Capa, Cielo, Craneo, Cuervo, Escenario, FilaArboles, Legionario, Luz, Niebla, Vineta, ANCHO} from '../piezas';
import {PropsEscena} from './tipos';

export const Bosque = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const zoom = 1 + 0.38 * avance * ((params.acercar as number) ?? 1);
  const pasos = Math.sin(frame * 0.28) * 7; // balanceo de la caminata en primera persona
  const H = 1100; // línea del horizonte

  const lejos = mezclar(C.noche, C.niebla, 0.42);
  const medio = mezclar(C.silueta, C.niebla, 0.18);
  const cerca = mezclar(C.silueta, C.niebla, 0.1);

  return (
    <Escenario camara={{zoom, dy: pasos, cy: H}}>
      <Capa z={12}><Cielo horizonte={H} luna={[300, 640]} /></Capa>

      <Capa z={6}>
        <FilaArboles y={H + 20} alto={560} grosor={22} color={lejos} n={16} semilla="lejos" />
      </Capa>
      <Capa z={5}><Niebla y={H} alto={160} opacidad={0.3} semilla="n1" /></Capa>

      {/* La antorcha lejana: alguien te espera al fondo del camino */}
      <Capa z={4}>
        <Luz x={560} y={H - 20} radio={170} fuerza={0.6} semilla={1} />
        <Legionario x={560} y={H + 40} escala={0.22} color={mezclar(C.silueta, C.niebla, 0.25)} acento="#A0522D" fase={0} antorcha borde={0.6} />
      </Capa>

      <Capa z={3}>
        <FilaArboles y={H + 120} alto={900} grosor={40} color={medio} n={9} semilla="medio" />
      </Capa>

      {/* Suelo y camino */}
      <Capa z={2}>
        <path d={`M -600 ${H + 60} L ${ANCHO + 600} ${H + 60} L ${ANCHO + 600} 2600 L -600 2600 Z`} fill={mezclar(C.fondo, C.noche, 0.6)} />
        <path d={`M 520 ${H + 60} L 600 ${H + 60} L 1050 2600 L 60 2600 Z`} fill={mezclar(C.noche, C.niebla, 0.18)} />
      </Capa>

      {/* Árboles cercanos con cráneos y cuervos */}
      <Capa z={1.2}>
        <Arbol x={190} y={1700} alto={1700} grosor={150} color={cerca} semilla="izq" largoRamas={0.55} borde={0.12} />
        <Arbol x={910} y={1720} alto={1750} grosor={155} color={cerca} semilla="der" largoRamas={0.55} borde={0.1} />
        <Craneo x={196} y={1180} escala={1.35} giro={-8} luz={0.3} />
        <Craneo x={192} y={1400} escala={1.1} giro={6} luz={0.2} />
        <Craneo x={906} y={1250} escala={1.4} giro={7} luz={0.35} />
        <Cuervo x={300} y={900} escala={1.6} mira={1} semilla={0} />
        <Cuervo x={790} y={980} escala={1.4} mira={-1} semilla={2} />
      </Capa>

      <Capa z={0.9}><Niebla y={1650} alto={260} opacidad={0.22} velocidad={1.2} semilla="n2" /></Capa>

      {/* Primer plano: troncos enormes en los bordes */}
      <Capa z={0.6}>
        <Arbol x={-60} y={2100} alto={2600} grosor={190} color="#06080C" semilla="pp1" nRamas={1} largoRamas={0.4} />
        <Arbol x={1150} y={2100} alto={2600} grosor={200} color="#06080C" semilla="pp2" nRamas={1} largoRamas={0.4} />
      </Capa>

      <Vineta fuerza={0.8} />
    </Escenario>
  );
};
