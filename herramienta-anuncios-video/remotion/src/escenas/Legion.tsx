// Escena: una columna de legionarios entra al bosque bajo la lluvia.
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import {C, ERAS, mezclar} from '../estilo';
import {Arbol, Capa, Cielo, Escenario, FilaArboles, Legionario, Lluvia, Luz, Niebla, Vineta, ANCHO} from '../piezas';
import {PropsEscena} from './tipos';

const H = 1080; // horizonte
const PUNTO_X = 560; // punto de fuga del camino

export const Legion = ({duracion, era, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const avance = interpolate(frame, [0, duracion], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const acento = ERAS[era]?.acento ?? ERAS[1].acento;
  const filas = (params.filas as number) ?? 7;

  // Cada soldado tiene una profundidad z que crece con el tiempo: se aleja hacia el bosque.
  const soldados = [];
  for (let fila = 0; fila < filas; fila++) {
    for (const lado of [-1, 1]) {
      const z = 0.8 + fila * 0.5 + frame * 0.004;
      const escala = 1.75 / z;
      const x = PUNTO_X + (lado * 210) / z - 30 / z;
      const y = H + 820 / z;
      const niebla = Math.min(0.75, Math.max(0, (z - 0.8) * 0.17));
      soldados.push({z, escala, x, y, niebla, fase: frame * 0.22 + fila * 1.3 + (lado > 0 ? Math.PI : 0), lado, fila});
    }
  }
  soldados.sort((a, b) => b.z - a.z);
  const frente = soldados[0];

  return (
    <Escenario camara={{zoom: 1.05 + 0.12 * avance, dx: -30 * avance, cy: H}}>
      <Capa z={12}><Cielo horizonte={H} /></Capa>
      <Capa z={6}><FilaArboles y={H + 20} alto={620} grosor={24} color={mezclar(C.noche, C.niebla, 0.4)} n={18} semilla="l-lejos" /></Capa>
      <Capa z={4.5}><Niebla y={H} alto={180} opacidad={0.32} semilla="l-n1" /></Capa>
      <Capa z={3}><FilaArboles y={H + 100} alto={950} grosor={42} color={mezclar(C.silueta, C.niebla, 0.18)} n={8} semilla="l-medio" /></Capa>

      <Capa z={2}>
        <path d={`M -600 ${H + 50} L ${ANCHO + 600} ${H + 50} L ${ANCHO + 600} 2600 L -600 2600 Z`} fill={mezclar(C.fondo, C.noche, 0.55)} />
        <path d={`M ${PUNTO_X - 40} ${H + 50} L ${PUNTO_X + 40} ${H + 50} L 1180 2600 L -100 2600 Z`} fill={mezclar('#2A2320', C.noche, 0.5)} />
      </Capa>

      {/* La luz de la antorcha que va al frente */}
      <Capa z={1}>
        <Luz x={frente.x - 60 * frente.escala} y={frente.y - 300 * frente.escala} radio={520 * frente.escala + 120} fuerza={0.5} semilla={3} />
        {soldados.map((s, i) => (
          <Legionario
            key={i}
            x={s.x}
            y={s.y}
            escala={s.escala}
            color={mezclar(C.silueta, C.niebla, s.niebla)}
            acento={acento}
            fase={s.fase}
            antorcha={s === frente}
            borde={0.15 + 0.5 * (1 - s.niebla)}
          />
        ))}
      </Capa>

      <Capa z={0.7}>
        <Arbol x={-40} y={2050} alto={2500} grosor={170} color="#06080C" semilla="l-pp1" nRamas={1} largoRamas={0.4} />
        <Arbol x={1130} y={2050} alto={2500} grosor={180} color="#06080C" semilla="l-pp2" nRamas={1} largoRamas={0.4} />
      </Capa>

      <Lluvia gotas={160} opacidad={0.3} />
      <Vineta fuerza={0.8} />
    </Escenario>
  );
};
