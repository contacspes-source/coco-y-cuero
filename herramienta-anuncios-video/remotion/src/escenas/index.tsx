// Catálogo de escenas animadas. En el guion, cada toma dice cuál usar con "escena": "<nombre>".
import {AbsoluteFill} from 'remotion';
import {Frasco} from './frasco';
import {Producto} from './producto';
import {Notas} from './notas';
import {Noche} from './noche';
import {Cierre} from './cierre';
import {Familia} from './familia';
import {Ficha, Fila} from './claro';
import {Camion, DiaNoche, Heroe, Mensaje, Miradas, RocioEscena, Vitrina} from './ambientes';
import {PropsEscena} from './tipos';

const Vacia = (_: PropsEscena) => <AbsoluteFill style={{backgroundColor: '#140D08'}} />;

export const ESCENAS: Record<string, (p: PropsEscena) => JSX.Element> = {
  frasco: Frasco,
  producto: Producto,
  notas: Notas,
  noche: Noche,
  cierre: Cierre,
  familia: Familia,
  ficha: Ficha,
  fila: Fila,
  heroe: Heroe,
  rocio: RocioEscena,
  camion: Camion,
  miradas: Miradas,
  vitrina: Vitrina,
  dianoche: DiaNoche,
  mensaje: Mensaje,
  vacia: Vacia,
};
