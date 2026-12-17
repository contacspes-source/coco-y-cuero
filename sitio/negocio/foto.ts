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
