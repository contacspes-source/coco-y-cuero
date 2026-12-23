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
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4;
      const fondo = px[i + 3]! < 16 || (px[i]! >= umbral && px[i + 1]! >= umbral && px[i + 2]! >= umbral);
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

/**
 * Hasta dónde baja lo dibujado en cada franja vertical de una imagen
 * transparente (`franjas` franjas, fracción del alto; -1 si la franja
 * está vacía). Sirve para acomodar la corona de notas sobre el frasco:
 * sus puntas pueden bajar a los lados, pero no encimarse.
 */
export function perfilDeAbajo(px: ArrayLike<number>, ancho: number, alto: number, franjas: number): number[] {
  const perfil = new Array<number>(franjas).fill(-1);
  if (ancho < 1 || alto < 1 || px.length < ancho * alto * 4) return perfil;
  for (let x = 0; x < ancho; x++) {
    const f = Math.min(franjas - 1, Math.floor((x / ancho) * franjas));
    for (let y = alto - 1; y >= 0; y--) {
      if (px[(y * ancho + x) * 4 + 3]! < 40) continue;
      perfil[f] = Math.max(perfil[f]!, (y + 1) / alto);
      break;
    }
  }
  return perfil;
}

/** La corona de notas de un perfume, medida en su imagen cuadrada. */
export interface CoronaMedida {
  caja: CajaDeFoto;
  /** perfilDeAbajo de la imagen */
  perfil: number[];
}

/** Dónde va la imagen cuadrada de la corona, en pixeles de la escena. */
export interface LugarDeCorona {
  x: number;
  y: number;
  lado: number;
}

/**
 * Acomoda la corona sobre el frasco: centrada con él, de un ancho
 * proporcional al frasco y sin encimarse (queda `aire` px arriba de él;
 * las puntas pueden bajar a los lados). Si no cabe entre `techo` y el
 * frasco, se achica. Todo dentro del ancho de la escena.
 */
export function colocarCorona(
  corona: CoronaMedida,
  producto: { x0: number; x1: number; y0: number },
  escena: { ancho: number; techo: number },
  aire: number,
): LugarDeCorona | null {
  const { caja, perfil } = corona;
  const contenido = caja.derecha - caja.izquierda;
  const anchoProducto = producto.x1 - producto.x0;
  if (contenido <= 0 || anchoProducto <= 0 || escena.ancho <= 0 || !perfil.length) return null;
  const centro = (producto.x0 + producto.x1) / 2;
  // la corona un poco más ancha que el frasco, sin quedar diminuta ni salirse
  let ancho = Math.min(Math.max(anchoProducto * 1.35, escena.ancho * 0.5), escena.ancho * 0.96);
  for (let vuelta = 0; vuelta < 24; vuelta++) {
    const lado = ancho / contenido;
    let x = centro - lado * (caja.izquierda + caja.derecha) / 2;
    x = Math.min(Math.max(x, -lado * caja.izquierda), escena.ancho - lado * caja.derecha);
    // lo más abajo posible sin tocar el frasco (ni su aire alrededor)
    let y = Infinity;
    perfil.forEach((fondo, i) => {
      if (fondo < 0) return;
      const izq = x + (lado * i) / perfil.length;
      const der = x + (lado * (i + 1)) / perfil.length;
      if (der < producto.x0 - aire || izq > producto.x1 + aire) return;
      y = Math.min(y, producto.y0 - aire - lado * fondo);
    });
    // nada de la corona pasa sobre el frasco: que su orilla de abajo quede a la altura de la tapa
    if (!Number.isFinite(y)) y = producto.y0 - aire - lado * caja.abajo;
    if (y + lado * caja.arriba >= escena.techo) return { x, y, lado };
    ancho *= 0.92;
  }
  return null;
}
