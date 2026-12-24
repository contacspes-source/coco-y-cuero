// Cuadro final, SIN voz: el perfume con su nombre y cómo pedirlo. Es lo único de venta en el anuncio.
//
// Params: "foto", "nombre" (por ejemplo "Afnan 9pm"), "detalle" (por ejemplo "100 ml · Eau de Parfum"),
//         "accion" (por ejemplo "Pídelo por WhatsApp"), "contacto" (por ejemplo "565 445 4067").
import {FondoClaro} from './claro';
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

const DORADO = '#E8C27A';

export const Cierre = ({params}: {duracion: number; era: number; params: Record<string, unknown>}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const foto = params.foto as string | undefined;
  const entra = (retraso: number) => spring({frame: frame - retraso, fps, config: {damping: 15, stiffness: 120}});
  const linea = (retraso: number) => ({opacity: entra(retraso), transform: `translateY(${(1 - entra(retraso)) * 40}px)`});
  const claro = params.tema === 'claro';
  const texto = claro ? '#2A1A10' : '#FFFFFF';
  const brillo = interpolate(frame, [0, 60], [-30, 130], {extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill style={{backgroundColor: '#0F0A06'}}>
      {claro ? <FondoClaro sinPiso /> : <AbsoluteFill style={{background: 'radial-gradient(ellipse 600px 520px at 50% 40%, #E8A04A44 0%, #E8A04A00 100%)'}} />}
      {Array.isArray(params.fotos) ? (
        <AbsoluteFill style={{flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', top: 440, height: 520, gap: 0}}>
          {(params.fotos as string[]).map((f, i) => (
            <Img key={f} src={staticFile(f)} style={{width: 196, height: 400, objectFit: 'contain', objectPosition: 'bottom',
              transform: `translateY(${(1 - entra(i * 3)) * 500}px)`, filter: 'drop-shadow(0 18px 20px rgba(60,35,10,0.35))'}} />
          ))}
        </AbsoluteFill>
      ) : null}
      {foto ? (
        <AbsoluteFill style={{alignItems: 'center'}}>
          <Img src={staticFile(foto)} style={{position: 'absolute', top: 360, maxHeight: 620, maxWidth: 780,
            transform: `scale(${0.85 + 0.15 * entra(0)})`, opacity: entra(0),
            filter: 'drop-shadow(0 24px 40px rgba(0,0,0,0.7)) drop-shadow(0 0 60px rgba(255,200,130,0.2))'}} />
        </AbsoluteFill>
      ) : null}
      <div style={{position: 'absolute', left: 0, right: 0, top: 1060, textAlign: 'center', padding: '0 70px'}}>
        <div style={{fontFamily: 'Cinzel', fontWeight: 700, fontSize: 96, color: claro ? '#8A5A1A' : DORADO, lineHeight: 1.05, ...linea(6)}}>
          {params.nombre as string}
        </div>
        {params.detalle ? (
          <div style={{fontFamily: 'Figtree', fontWeight: 500, fontSize: 44, color: claro ? '#6B5440' : '#E9DCC6', marginTop: 18, ...linea(10)}}>
            {params.detalle as string}
          </div>
        ) : null}
        <div style={{width: 160, height: 3, background: DORADO, margin: '48px auto', opacity: 0.7 * entra(14)}} />
        <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 50, color: texto, ...linea(16)}}>
          {(params.accion as string) ?? 'Pídelo por WhatsApp'}
        </div>
        <div style={{fontFamily: 'Figtree', fontWeight: 700, fontSize: 84, color: '#FFFFFF', marginTop: 12, letterSpacing: 2,
          backgroundImage: `linear-gradient(100deg, ${texto} ${brillo - 15}%, ${DORADO} ${brillo}%, ${texto} ${brillo + 15}%)`,
          WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent', ...linea(20)}}>
          {params.contacto as string}
        </div>
      </div>
    </AbsoluteFill>
  );
};
