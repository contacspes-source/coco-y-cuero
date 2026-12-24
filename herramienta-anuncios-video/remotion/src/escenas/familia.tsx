// Familia de perfumes: varias fotos (sin fondo) llegan una tras otra y se acomodan en abanico.
// La "principal" llega al final, al centro y al frente.
//
// Params: "fotos": ["productos/a.png", "productos/b.png", ...] (2 a 4), "principal": "productos/x.png" (opcional),
//         "acento": color del resplandor.
import {AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {ANCHO, ALTO, Escenario, Polvo, Vineta} from '../piezas';
import {PropsEscena} from './tipos';

export const Familia = ({duracion, params}: PropsEscena) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const fotos = ((params.fotos as string[]) ?? []).slice(0, 4);
  const principal = params.principal as string | undefined;
  const acento = (params.acento as string) ?? '#E8A04A';
  const zoom = interpolate(frame, [0, duracion], [1, 1.1], {easing: Easing.inOut(Easing.quad)});
  const n = fotos.length;
  const paso = Math.max(10, Math.floor((duracion * 0.5) / Math.max(1, n + 1)));
  // Cuando llega la principal, las demás se hacen chicas y se van atrás.
  const llega = principal ? spring({frame: frame - n * paso, fps, config: {damping: 13, stiffness: 120}}) : 0;

  return (
    <AbsoluteFill style={{backgroundColor: '#120C08', transform: `scale(${zoom})`, transformOrigin: '50% 60%'}}>
      <AbsoluteFill style={{background: `radial-gradient(ellipse 700px 600px at 50% 62%, ${acento}50 0%, ${acento}00 100%)`}} />
      {/* Piso reflejante */}
      <div style={{position: 'absolute', left: -100, right: -100, top: 1560, height: 500,
        background: 'linear-gradient(180deg, #2A1A10 0%, #0B0705 100%)'}} />
      {fotos.map((f, i) => {
        const p = spring({frame: frame - i * paso, fps, config: {damping: 15, stiffness: 100}});
        const lado = i - (n - 1) / 2;
        const x = ANCHO / 2 + lado * (300 + 40 * llega);
        const desde = lado < 0 ? -900 : 900;
        return (
          <Img key={f} src={staticFile(f)} style={{position: 'absolute', bottom: ALTO - 1580, left: x - 210, width: 420, height: 520,
            objectFit: 'contain', objectPosition: 'bottom',
            transform: `translateX(${(1 - p) * desde}px) rotate(${lado * 4 + (1 - p) * lado * 20}deg) scale(${(0.9 - Math.abs(lado) * 0.06) * (1 - 0.3 * llega)}) translateY(${-260 * llega}px)`,
            transformOrigin: '50% 100%', opacity: Math.min(1, p * 1.4),
            filter: `brightness(${0.95 - 0.35 * llega}) drop-shadow(0 18px 30px rgba(0,0,0,0.6))`}} />
        );
      })}
      {principal ? (() => {
        const p = llega;
        return (
          <Img src={staticFile(principal)} style={{position: 'absolute', bottom: ALTO - 1640, left: ANCHO / 2 - 260, width: 520, height: 560,
            objectFit: 'contain', objectPosition: 'bottom',
            transform: `translateY(${(1 - p) * 800}px) scale(${0.8 + 0.2 * p})`, transformOrigin: '50% 100%',
            filter: 'drop-shadow(0 24px 40px rgba(0,0,0,0.7)) drop-shadow(0 0 60px rgba(255,200,130,0.25))'}} />
        );
      })() : null}
      <Escenario camara={{zoom: 1}}>
        <Polvo n={45} semilla="fa-polvo" />
        <Vineta fuerza={0.6} />
      </Escenario>
    </AbsoluteFill>
  );
};
