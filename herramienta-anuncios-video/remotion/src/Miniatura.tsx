import {loadFont} from '@remotion/fonts';
import {AbsoluteFill, Img, staticFile} from 'remotion';

loadFont({family: 'Figtree', url: staticFile('fuentes/Figtree-700.ttf'), weight: '700'});
loadFont({family: 'Cinzel', url: staticFile('fuentes/Cinzel-700.ttf'), weight: '700'});

// Miniaturas de Coco y Cuero: nombre del perfume en dorado, pregunta blanca, la foto del perfume (sin fondo)
// sobre café oscuro con una sola luz cálida, y la marca. Sin el reloj de arena de Año a Año.
export type PropsMiniatura = {
  anio: string;
  pregunta: string;
  marca: string;
  nombre?: string;
  foto?: string | null;
  [otro: string]: unknown;
};

export const ANCHO_MINI = 1280;
export const ALTO_MINI = 720;
export const ANCHO_VERT = 1080;
export const ALTO_VERT = 1920;

const CAFE = '#140D08';
const AMBAR = '#E8A04A';
const DORADO = '#E8C27A';
const sombra = '0 6px 30px rgba(0,0,0,0.6)';
const sombraFoto = 'drop-shadow(0 20px 40px rgba(0,0,0,0.6)) drop-shadow(0 0 50px rgba(255,200,130,0.2))';

export const Miniatura = (props: PropsMiniatura) => (
  <AbsoluteFill style={{backgroundColor: CAFE}}>
    <AbsoluteFill style={{background: `radial-gradient(ellipse 520px 420px at 76% 52%, ${AMBAR}40 0%, ${AMBAR}00 100%)`}} />
    {props.foto ? (
      <div style={{position: 'absolute', right: 70, top: 60, width: 520, height: 600, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
        <Img src={staticFile(props.foto)} style={{maxWidth: 520, maxHeight: 600, filter: sombraFoto}} />
      </div>
    ) : null}
    <div style={{position: 'absolute', left: 80, top: 0, bottom: 0, width: 640, display: 'flex', flexDirection: 'column', justifyContent: 'center'}}>
      <div style={{fontFamily: 'Cinzel', fontWeight: 700, fontSize: 84, lineHeight: 1.05, color: DORADO, textShadow: sombra}}>
        {props.nombre || props.anio}
      </div>
      <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 70, lineHeight: 1.1, color: '#FFFFFF', marginTop: 26, textShadow: sombra}}>
        {props.pregunta}
      </div>
    </div>
    <div style={{position: 'absolute', left: 80, bottom: 40, fontFamily: 'Figtree', fontWeight: 700, fontSize: 26, letterSpacing: 6, color: 'rgba(255,255,255,0.55)'}}>
      {props.marca}
    </div>
  </AbsoluteFill>
);

// Vertical (TikTok, Reels): todo en la franja central, porque las cuadrículas de perfil recortan a 3:4 o 4:5.
export const MiniaturaVertical = (props: PropsMiniatura) => (
  <AbsoluteFill style={{backgroundColor: CAFE}}>
    <AbsoluteFill style={{background: `radial-gradient(ellipse 620px 560px at 50% 62%, ${AMBAR}38 0%, ${AMBAR}00 100%)`}} />
    <div style={{position: 'absolute', left: 0, right: 0, top: 360, textAlign: 'center', padding: '0 90px'}}>
      <div style={{fontFamily: 'Cinzel', fontWeight: 700, fontSize: 110, lineHeight: 1.05, color: DORADO, textShadow: sombra}}>
        {props.nombre || props.anio}
      </div>
      <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 80, lineHeight: 1.1, color: '#FFFFFF', marginTop: 30, textShadow: sombra}}>
        {props.pregunta}
      </div>
    </div>
    {props.foto ? (
      <div style={{position: 'absolute', left: 0, right: 0, top: 820, height: 640, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
        <Img src={staticFile(props.foto)} style={{maxWidth: 820, maxHeight: 640, filter: sombraFoto}} />
      </div>
    ) : null}
    <div style={{position: 'absolute', left: 0, right: 0, top: 1500, textAlign: 'center', fontFamily: 'Figtree', fontWeight: 700,
      fontSize: 32, letterSpacing: 8, color: 'rgba(255,255,255,0.55)'}}>
      {props.marca}
    </div>
  </AbsoluteFill>
);
