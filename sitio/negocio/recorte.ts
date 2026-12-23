// Recorte por color de una foto con fondo blanco: el plan B para las fotos
// nuevas que todavía no tienen silueta (ver recortar en presentacion/movimiento.ts).

/** Más que esto (del tamaño del perfume) entre blanco y casi blanco ya no es orilla: es producto. */
const PERDIDA_MAXIMA = 0.03;

/**
 * Relleno desde las orillas: el blanco conectado al borde se vuelve
 * transparente. Devuelve false, sin tocar la foto, si con eso se borraría
 * una parte clara del perfume (una tapa o una caja casi blancas).
 */
export function quitarBlancoDeLasOrillas(px: Uint8ClampedArray, w: number, h: number): boolean {
  const visto = desdeLasOrillas(px, w, h, 232);
  const seguro = desdeLasOrillas(px, w, h, 250);
  let fondo = 0;
  let dudoso = 0;
  for (let i = 0; i < w * h; i++) {
    if (seguro[i]) fondo++;
    else if (visto[i]) dudoso++;
  }
  if (dudoso > (w * h - fondo) * PERDIDA_MAXIMA) return false;
  for (let i = 0; i < w * h; i++) if (visto[i]) px[i * 4 + 3] = 0;
  // orilla suave: los pixeles claros que tocan lo transparente quedan a medias
  for (let i = 0; i < w * h; i++) {
    if (visto[i]) continue;
    const x = i % w;
    const vecino = (x > 0 && visto[i - 1]) || (x < w - 1 && visto[i + 1]) || (i >= w && visto[i - w]) || (i < w * (h - 1) && visto[i + w]);
    if (!vecino) continue;
    const claro = (px[i * 4]! + px[i * 4 + 1]! + px[i * 4 + 2]!) / 3;
    if (claro > 200) px[i * 4 + 3] = Math.round(255 * (1 - (claro - 200) / 55) * 0.9 + 25);
  }
  return true;
}

/** Los pixeles más claros que `tono` a los que se llega desde el borde de la foto. */
function desdeLasOrillas(px: Uint8ClampedArray, w: number, h: number, tono: number): Uint8Array {
  const blanco = (i: number) => px[i * 4]! > tono && px[i * 4 + 1]! > tono && px[i * 4 + 2]! > tono;
  const visto = new Uint8Array(w * h);
  const cola = new Int32Array(w * h);
  let fin = 0;
  const meter = (i: number) => {
    if (!visto[i] && blanco(i)) {
      visto[i] = 1;
      cola[fin++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    meter(x);
    meter((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    meter(y * w);
    meter(y * w + w - 1);
  }
  for (let k = 0; k < fin; k++) {
    const i = cola[k]!;
    const x = i % w;
    if (x > 0) meter(i - 1);
    if (x < w - 1) meter(i + 1);
    if (i >= w) meter(i - w);
    if (i < w * (h - 1)) meter(i + w);
  }
  return visto;
}
