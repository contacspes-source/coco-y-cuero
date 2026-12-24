import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {C} from './estilo';

type Palabra = [string, number, number];
const MAX_PALABRAS = 7;
const MAX_LETRAS = 38;

// Parte las palabras en frases cortas: primero por oraciones y luego en pedazos parejos.
const agrupar = (palabras: Palabra[]) => {
  const oraciones: Palabra[][] = [];
  let actual: Palabra[] = [];
  for (const p of palabras) {
    actual.push(p);
    if (/[.!?:;]$/.test(p[0])) {
      oraciones.push(actual);
      actual = [];
    }
  }
  if (actual.length) oraciones.push(actual);

  const frases: Palabra[][] = [];
  for (const o of oraciones) {
    const letras = o.reduce((n, p) => n + p[0].length + 1, 0);
    const partes = Math.max(Math.ceil(o.length / MAX_PALABRAS), Math.ceil(letras / MAX_LETRAS));
    const tam = Math.ceil(o.length / partes);
    for (let i = 0; i < o.length; i += tam) frases.push(o.slice(i, i + tam));
  }
  return frases;
};

// Subtítulos tipo karaoke de la guía: frase en gris, la palabra que se dice en blanco y negrita.
export const Subtitulos = ({palabras, claro = false}: {palabras: Palabra[]; claro?: boolean}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = frame / fps;
  const frases = agrupar(palabras);

  const indice = frases.findIndex((f, i) => {
    const siguiente = frases[i + 1];
    const fin = siguiente && siguiente[0][1] - f[f.length - 1][2] < 0.6 ? siguiente[0][1] : f[f.length - 1][2] + 0.25;
    return t >= f[0][1] && t < fin;
  });
  if (indice < 0) return null;
  const frase = frases[indice];

  return (
    <AbsoluteFill style={{alignItems: 'center', top: 250}}>
      <div style={claro ? {fontFamily: 'Figtree', fontWeight: 500, fontSize: 58, lineHeight: 1.25, color: '#8A7258', textAlign: 'center',
        margin: '0 70px', padding: '16px 34px', borderRadius: 30, background: 'rgba(255,252,246,0.9)',
        boxShadow: '0 10px 30px rgba(40,20,5,0.25)'} : {fontFamily: 'Figtree', fontWeight: 500, fontSize: 64, lineHeight: 1.25, color: C.texto,
        textAlign: 'center', padding: '0 90px', textShadow: '0 3px 14px rgba(0,0,0,0.85)'}}>
        {frase.map(([p, ini], i) => {
          const siguiente = frase[i + 1];
          const activa = t >= ini && (!siguiente || t < siguiente[1]);
          return (
            <span key={i} style={activa ? {color: claro ? '#2A1A10' : C.blanco, fontWeight: 700} : undefined}>
              {p}{i < frase.length - 1 ? ' ' : ''}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
