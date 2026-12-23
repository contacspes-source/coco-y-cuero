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

/** Un cuadrado en pixeles de la escena (la corona o el cuadro del frasco). */
export interface Cuadro {
  x: number;
  y: number;
  lado: number;
}

/** El cuadro del frasco como lo deja estilos.css, y cómo queda su foto dentro. */
export interface FrascoEnEscena {
  /** centro horizontal y orilla de abajo del cuadro, en px */
  centro: number;
  base: number;
  /** lado del cuadro, en px */
  lado: number;
  /** ancho y alto de la foto dentro del cuadro (object-fit: contain), en fracción del lado */
  fotoAncho: number;
  fotoAlto: number;
  /** el producto dentro de la foto */
  caja: CajaDeFoto;
  /** cuánto baja la foto para apoyarse en el piso, en fracción del lado */
  baja: number;
}

/**
 * Acomoda la corona de notas y el frasco juntos para que todas las
 * coronas se vean del mismo tamaño: la corona va arriba, con un ancho fijo
 * (`anchoCorona` px de contenido) y centrada con el frasco; el frasco se
 * achica lo necesario (apoyado en su misma base) para quedar debajo de
 * ella con `aire` px, sin encimarse. Las puntas de la corona pueden bajar
 * a los lados del frasco. Si ni con el frasco al mínimo cabe, la corona se
 * achica un poco.
 */
export function acomodarCorona(
  corona: CoronaMedida,
  frasco: FrascoEnEscena,
  escena: { ancho: number; techo: number },
  anchoCorona: number,
  aire: number,
  frascoMinimo = 0.6,
): { corona: Cuadro; frasco: Cuadro } | null {
  const { caja, perfil } = corona;
  const contenido = caja.derecha - caja.izquierda;
  if (contenido <= 0 || frasco.lado <= 0 || escena.ancho <= 0 || anchoCorona <= 0 || !perfil.length) return null;
  const p = frasco.caja;
  let ancho = Math.min(anchoCorona, escena.ancho * 0.96);
  for (let vuelta = 0; vuelta < 12; vuelta++, ancho *= 0.92) {
    const lado = ancho / contenido;
    let x = frasco.centro - (lado * (caja.izquierda + caja.derecha)) / 2;
    x = Math.min(Math.max(x, -lado * caja.izquierda), escena.ancho - lado * caja.derecha);
    const y = escena.techo - lado * caja.arriba;
    for (let s = 1; s >= frascoMinimo - 1e-9; s -= 0.02) {
      const l = frasco.lado * s;
      const fx = frasco.centro - l / 2;
      const fy = frasco.base - l;
      const x0 = fx + (l * (1 - frasco.fotoAncho)) / 2 + p.izquierda * frasco.fotoAncho * l;
      const x1 = fx + (l * (1 - frasco.fotoAncho)) / 2 + p.derecha * frasco.fotoAncho * l;
      const y0 = fy + (l * (1 - frasco.fotoAlto)) / 2 + p.arriba * frasco.fotoAlto * l + frasco.baja * l;
      // ¿lo que pasa por encima del frasco queda arriba de su tapa, con aire?
      const libre = perfil.every((fondo, i) => {
        if (fondo < 0) return true;
        const izq = x + (lado * i) / perfil.length;
        const der = x + (lado * (i + 1)) / perfil.length;
        if (der < x0 - aire || izq > x1 + aire) return true;
        return y + lado * fondo <= y0 - aire;
      });
      if (libre) return { corona: { x, y, lado }, frasco: { x: fx, y: fy, lado: l } };
    }
  }
  return null;
}
