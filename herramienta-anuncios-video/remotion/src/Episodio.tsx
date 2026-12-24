import {loadFont} from '@remotion/fonts';
import React from 'react';
import {AbsoluteFill, Audio, Easing, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {ESCENAS} from './escenas';
import {C} from './estilo';
import {Subtitulos} from './Subtitulos';

// Las mismas fuentes de la guía de estilo: Figtree (subtítulos) y Cinzel (años y títulos).
loadFont({family: 'Figtree', url: staticFile('fuentes/Figtree-500.ttf'), weight: '500'});
loadFont({family: 'Figtree', url: staticFile('fuentes/Figtree-700.ttf'), weight: '700'});
loadFont({family: 'Cinzel', url: staticFile('fuentes/Cinzel-700.ttf'), weight: '700'});

export type Toma = {
  escena: string; // nombre de la escena animada (ver src/escenas/index.ts)
  inicio: number; // segundo en que empieza
  duracion: number; // segundos
  texto?: string | null; // texto grande en pantalla (opcional)
  params?: Record<string, unknown>;
};

export type PropsEpisodio = {
  anio: string;
  era: number;
  camara?: boolean;
  marca: string;
  tema?: string; // "claro" u "oscuro"
  audio?: string | null; // archivo dentro de public/
  duracion: number;
  tomas: Toma[];
  palabras: [string, number, number][]; // palabra, inicio, fin (segundos)
};

const Anio = ({texto}: {texto: string}) => {
  const frame = useCurrentFrame();
  const opacidad = interpolate(frame, [0, 8, 62, 78], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const escala = interpolate(frame, [0, 78], [1.08, 1]);
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', top: -120}}>
      <div
        style={{
          fontFamily: 'Cinzel', fontWeight: 700, fontSize: 170, color: C.dorado, letterSpacing: 6,
          opacity: opacidad, transform: `scale(${escala})`, textShadow: '0 6px 30px rgba(0,0,0,0.7)',
        }}
      >
        {texto}
      </div>
    </AbsoluteFill>
  );
};

const TextoGrande = ({texto}: {texto: string}) => {
  const frame = useCurrentFrame();
  const opacidad = interpolate(frame, [0, 8], [0, 1], {extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', top: -160}}>
      <div style={{fontFamily: 'Cinzel', fontWeight: 700, fontSize: 92, color: C.blanco, textAlign: 'center',
        padding: '0 80px', opacity: opacidad, textShadow: '0 4px 24px rgba(0,0,0,0.8)'}}>
        {texto}
      </div>
    </AbsoluteFill>
  );
};

// Cada toma entra con un fundido cruzado suave: empieza CRUCE cuadros antes, encima de la anterior.
const CRUCE = 10;
const Entrada = ({children, primera, cuadros, camara}: {children: React.ReactNode; primera: boolean; cuadros: number; camara: boolean}) => {
  const frame = useCurrentFrame();
  const opacidad = primera ? 1 : interpolate(frame, [0, CRUCE], [0, 1], {extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad)});
  // Cámara: acercamiento muy lento (3.5 % en toda la toma). Da vida y profundidad sin marear.
  const acerca = 1 + 0.035 * interpolate(frame, [0, cuadros], [0, 1], {extrapolateRight: 'clamp', easing: Easing.inOut(Easing.sin)});
  return <AbsoluteFill style={{opacity: opacidad, transform: `scale(${camara ? acerca : 1})`, transformOrigin: '50% 45%'}}>{children}</AbsoluteFill>;
};

export const Episodio = (props: PropsEpisodio) => {
  const {fps} = useVideoConfig();
  const frame = useCurrentFrame();
  const final = Math.round(props.duracion * fps);
  const fundido = interpolate(frame, [0, 10, final - 15, final], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill style={{backgroundColor: C.fondo}}>
      <AbsoluteFill style={{opacity: fundido}}>
        {props.tomas.map((toma, i) => {
          const Escena = ESCENAS[toma.escena] ?? ESCENAS.vacia;
          const adelanto = i === 0 ? 0 : CRUCE;
          const desde = Math.round(toma.inicio * fps) - adelanto;
          const cuadros = Math.max(1, Math.round(toma.duracion * fps)) + adelanto;
          return (
            <Sequence key={i} from={desde} durationInFrames={cuadros} name={`${i + 1}. ${toma.escena}`}>
              <Entrada primera={i === 0} cuadros={cuadros} camara={props.camara !== false}>
                <Escena duracion={cuadros} era={props.era} params={toma.params ?? {}} />
              </Entrada>
              {toma.texto && toma.texto !== props.anio ? <TextoGrande texto={toma.texto} /> : null}
            </Sequence>
          );
        })}
      </AbsoluteFill>

      <Sequence durationInFrames={80}>
        <Anio texto={props.anio} />
      </Sequence>

      <Subtitulos palabras={props.palabras} claro={props.tema === 'claro'} />

      {/* Marca de agua: abajo, para no tapar el producto */}
      <AbsoluteFill style={{alignItems: 'center', top: 1780}}>
        <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 38, letterSpacing: 6, color: props.tema === 'claro' ? 'rgba(42,26,16,0.4)' : 'rgba(255,255,255,0.35)'}}>
          {props.marca}
        </div>
      </AbsoluteFill>

      {props.audio ? <Audio src={staticFile(props.audio)} /> : null}
    </AbsoluteFill>
  );
};
