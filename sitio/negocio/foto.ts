// Lectura de una foto de producto con fondo blanco (o transparente).
//
// Muchas fotos de proveedor vienen cortadas en línea recta por abajo:
// a la caja o al frasco le falta la base. Centrada en su ficha, esa
// línea queda flotando y el perfume se ve "recortado". Aquí solo se
// mide dónde se apoya el producto; la pantalla lo baja a una misma
// línea de piso y le pone una sombra de contacto, así el corte se lee
// como la base del producto.

/** Tono a partir del cual un pixel cuenta como fondo blanco. */
export const UMBRAL_FONDO = 238;
/** Menos ancho que esto no es un producto: es ruido de la imagen. */
const ANCHO_MINIMO = 0.15;
/** Qué tan arriba de la base puede acabar una columna y seguir "apoyada". */
const ALTO_DE_APOYO = 0.06;

export interface ApoyoDeFoto {
  /** Fracción del alto de la imagen donde termina el producto (0 a 1). */
  fin: number;
  /** Fracción del ancho donde empieza la parte que toca el piso. */
  izquierda: number;
  /** Fracción del ancho donde termina la parte que toca el piso. */
  derecha: number;
}

/**
 * Mide dónde se apoya el producto en los pixeles RGBA de una foto.
 * Devuelve null si no hay un producto sobre fondo blanco que medir
 * (foto vacía, o foto a sangre que llena todo el cuadro).
 */
export function apoyoDelProducto(px: ArrayLike<number>, ancho: number, alto: number, umbral = UMBRAL_FONDO): ApoyoDeFoto | null {
  if (ancho < 1 || alto < 1 || px.length < ancho * alto * 4) return null;
  const fondo = (x: number, y: number): boolean => {
    const i = (y * ancho + x) * 4;
    return px[i + 3]! < 16 || (px[i]! >= umbral && px[i + 1]! >= umbral && px[i + 2]! >= umbral);
  };

  // última fila con producto en cada columna (-1 si la columna está vacía)
  const abajo: number[] = [];
  let columnas = 0;
  let base = -1;
  for (let x = 0; x < ancho; x++) {
    let y = alto - 1;
    while (y >= 0 && fondo(x, y)) y--;
    abajo.push(y);
    if (y < 0) continue;
    columnas++;
    if (y > base) base = y;
  }
  if (columnas < ancho * ANCHO_MINIMO) return null;
  // a sangre: llena el cuadro de lado a lado hasta abajo, no hay piso que buscar
  if (base === alto - 1 && columnas >= ancho * 0.97) return null;

  const holgura = Math.max(1, Math.round(alto * ALTO_DE_APOYO));
  let izquierda = -1;
  let derecha = -1;
  for (let x = 0; x < ancho; x++) {
    if (abajo[x]! < base - holgura) continue;
    if (izquierda < 0) izquierda = x;
    derecha = x;
  }
  return { fin: (base + 1) / alto, izquierda: izquierda / ancho, derecha: (derecha + 1) / ancho };
}

export interface FotoEnSuCuadro {
  /** Cuánto baja la foto para que el producto toque el piso (fracción del alto del cuadro). */
  baja: number;
  /** Dónde empieza la sombra (fracción del ancho del cuadro). */
  sombraDesde: number;
  /** Ancho de la sombra (fracción del ancho del cuadro). */
  sombraAncho: number;
}

/**
 * Coloca el apoyo medido dentro del cuadro donde se ve la foto completa
 * (`object-fit: contain`): cuánto bajarla para que el producto descanse
 * en la orilla de abajo del cuadro y dónde va su sombra.
 */
export function colocarEnCuadro(apoyo: ApoyoDeFoto, fotoAncho: number, fotoAlto: number, cuadroAncho: number, cuadroAlto: number): FotoEnSuCuadro | null {
  if (fotoAncho <= 0 || fotoAlto <= 0 || cuadroAncho <= 0 || cuadroAlto <= 0) return null;
  const escala = Math.min(cuadroAncho / fotoAncho, cuadroAlto / fotoAlto);
  const ancho = fotoAncho * escala;
  const alto = fotoAlto * escala;
  const huecoX = (cuadroAncho - ancho) / 2;
  const huecoY = (cuadroAlto - alto) / 2;
  return {
    baja: Math.max(0, (cuadroAlto - huecoY - apoyo.fin * alto) / cuadroAlto),
    sombraDesde: (huecoX + apoyo.izquierda * ancho) / cuadroAncho,
    sombraAncho: ((apoyo.derecha - apoyo.izquierda) * ancho) / cuadroAncho,
  };
}

/** Rectángulo del producto dentro de su foto, en fracciones (0 a 1). */
export interface CajaDeFoto {
  arriba: number;
  abajo: number;
  izquierda: number;
  derecha: number;
}

/**
 * Dónde está el producto (o lo dibujado, en una imagen transparente):
 * el rectángulo que lo encierra. Una fila o columna cuenta solo si tiene
 * suficiente producto, para que una mota suelta no lo agrande. null si
 * no hay nada.
 */
export function cajaDelProducto(px: ArrayLike<number>, ancho: number, alto: number, umbral = UMBRAL_FONDO): CajaDeFoto | null {
  if (ancho < 1 || alto < 1 || px.length < ancho * alto * 4) return null;
  const filas = new Array<number>(alto).fill(0);
  const columnas = new Array<number>(ancho).fill(0);
  // Si la foto ya viene recortada (con transparencia), el fondo es solo lo
  // transparente: una tapa o caja blanca opaca es parte del frasco.
  let transparentes = 0;
  for (let i = 3; i < ancho * alto * 4; i += 4) if (px[i]! < 16) transparentes++;
  const recortada = transparentes >= ancho * alto * 0.01;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4;
      const fondo = px[i + 3]! < 16 || (!recortada && px[i]! >= umbral && px[i + 1]! >= umbral && px[i + 2]! >= umbral);
      if (fondo) continue;
      filas[y]!++;
      columnas[x]!++;
    }
  }
  const minFila = Math.max(2, ancho * 0.015);
  const minColumna = Math.max(2, alto * 0.015);
  const arriba = filas.findIndex((n) => n >= minFila);
  const izquierda = columnas.findIndex((n) => n >= minColumna);
  if (arriba < 0 || izquierda < 0) return null;
  const abajo = alto - 1 - [...filas].reverse().findIndex((n) => n >= minFila);
  const derecha = ancho - 1 - [...columnas].reverse().findIndex((n) => n >= minColumna);
  return { arriba: arriba / alto, abajo: (abajo + 1) / alto, izquierda: izquierda / ancho, derecha: (derecha + 1) / ancho };
}

/** Una tira vertical de la silueta, en fracciones de la foto (0 a 1). */
export interface TiraDeFoto {
  izquierda: number;
  derecha: number;
  arriba: number;
  abajo: number;
}

/**
 * La silueta del producto en tiras verticales: en cada una, de dónde a dónde
 * llega. Con ella un ingrediente puede acomodarse en el hueco que queda sobre
 * un frasco bajo junto a su caja. Pide una foto ya recortada (transparente).
 */
export function siluetaDelProducto(px: ArrayLike<number>, ancho: number, alto: number, tiras: number): TiraDeFoto[] {
  const r: TiraDeFoto[] = [];
  for (let t = 0; t < tiras; t++) {
    const desde = Math.floor((t * ancho) / tiras);
    const hasta = Math.max(desde + 1, Math.floor(((t + 1) * ancho) / tiras));
    let arriba = -1;
    let abajo = -1;
    for (let y = 0; y < alto; y++) {
      let llenos = 0;
      for (let x = desde; x < hasta; x++) if (px[(y * ancho + x) * 4 + 3]! >= 40) llenos++;
      if (!llenos) continue;
      if (arriba < 0) arriba = y;
      abajo = y;
    }
    if (arriba >= 0) r.push({ izquierda: desde / ancho, derecha: hasta / ancho, arriba: arriba / alto, abajo: (abajo + 1) / alto });
  }
  return r;
}

export interface FotoMedida {
  /** dónde está el producto dentro de la foto */
  caja: CajaDeFoto;
  /** tamaño natural de la foto */
  ancho: number;
  alto: number;
}

export interface ZonaDelFrasco {
  izquierda: number;
  derecha: number;
  piso: number;
  /** dónde se quiere el centro del producto */
  eje: number;
  anchoMaximo: number;
  altoMaximo: number;
  /** superficie que no debe pasar: las cajas cuadradas llenan más que un frasco */
  areaMaxima: number;
}

/** Cuánto sube un producto bajito (parte del alto que no usó). */
const SUBE = 0.24;

export interface Encuadre {
  /** el cuadro de la foto (cuadrado, `object-fit: contain`) */
  x: number;
  y: number;
  lado: number;
  /** el rectángulo que ocupa el producto ya en la escena */
  producto: { x: number; y: number; ancho: number; alto: number };
}

/**
 * Encuadra el producto, no su foto: así un frasco bajo y ancho pesa en la
 * portada lo mismo que uno alto. Llena lo más que puede la zona, con la base
 * en `zona.piso` y lo más cerca posible de `eje`. Uno bajito sube un poco,
 * para no dejar vacía la mitad de arriba. La foto se apoya en la orilla de
 * abajo de su cuadro (piso.ts), por eso la base del producto es la del cuadro.
 */
export function encuadrar(foto: FotoMedida, zona: ZonaDelFrasco): Encuadre | null {
  const mayor = Math.max(foto.ancho, foto.alto);
  const fw = ((foto.caja.derecha - foto.caja.izquierda) * foto.ancho) / mayor;
  const fh = ((foto.caja.abajo - foto.caja.arriba) * foto.alto) / mayor;
  const hueco = zona.derecha - zona.izquierda;
  if (!(fw > 0 && fh > 0 && hueco > 0 && zona.altoMaximo > 0)) return null;
  const lado = Math.min(Math.min(hueco, zona.anchoMaximo) / fw, zona.altoMaximo / fh, Math.sqrt(zona.areaMaxima / (fw * fh)));
  const ancho = fw * lado;
  const alto = fh * lado;
  const centro = Math.min(Math.max(zona.eje, zona.izquierda + ancho / 2), zona.derecha - ancho / 2);
  const piso = zona.piso - (zona.altoMaximo - alto) * SUBE;
  // el producto no siempre viene centrado en su foto
  const enLaFoto = 0.5 + (((foto.caja.izquierda + foto.caja.derecha) / 2 - 0.5) * foto.ancho) / mayor;
  return { x: centro - enLaFoto * lado, y: piso - lado, lado, producto: { x: centro - ancho / 2, y: piso - alto, ancho, alto } };
}
