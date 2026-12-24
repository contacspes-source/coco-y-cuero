import {Composition} from 'remotion';
import {Episodio, PropsEpisodio} from './Episodio';
import ejemplo from './ejemplo.json';
import {ALTO_MINI, ALTO_VERT, ANCHO_MINI, ANCHO_VERT, Miniatura, MiniaturaVertical, PropsMiniatura} from './Miniatura';

export const Root = () => (
  <>
  <Composition
    id="Episodio"
    component={Episodio}
    fps={30}
    width={1080}
    height={1920}
    durationInFrames={300}
    defaultProps={ejemplo as unknown as PropsEpisodio}
    // La duración sale del guion (la suma de las tomas).
    calculateMetadata={({props}) => ({
      durationInFrames: Math.max(1, Math.round(props.duracion * 30)),
    })}
  />
  <Composition
    id="Miniatura"
    component={Miniatura}
    fps={30}
    width={ANCHO_MINI}
    height={ALTO_MINI}
    durationInFrames={300}
    defaultProps={{anio: 'Año 0', pregunta: '¿Existe el año cero?', marca: 'AÑO A AÑO'} as PropsMiniatura}
  />
  <Composition
    id="MiniaturaVertical"
    component={MiniaturaVertical}
    fps={30}
    width={ANCHO_VERT}
    height={ALTO_VERT}
    durationInFrames={300}
    defaultProps={{anio: 'Año 0', pregunta: '¿Existe el año cero?', marca: 'AÑO A AÑO'} as PropsMiniatura}
  />
  </>
);
