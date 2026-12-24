// Colores de la guía de estilo del canal (no cambian entre eras).
export const C = {
  fondo: '#0B0F17',
  noche: '#1B2433',
  niebla: '#8A93A0',
  texto: '#9AA0A8',
  blanco: '#FFFFFF',
  dorado: '#C9A227',
  silueta: '#0E1420',
  luz: '#F2A541', // antorcha / vela
  luzSuave: '#FFD08A',
};

// Color de acento por era (encima del azul noche).
export const ERAS: Record<number, {acento: string; acento2: string}> = {
  1: {acento: '#A0522D', acento2: '#4B2A5E'},
  2: {acento: '#3E4A3A', acento2: '#7A1F1F'},
  3: {acento: '#B5853A', acento2: '#23395B'},
  4: {acento: '#8B1E1E', acento2: '#1F3A5F'},
  5: {acento: '#704214', acento2: '#3B3F44'},
};

// Mezcla dos colores hex (t = 0 da a, t = 1 da b). Sirve para "alejar" capas con niebla.
export const mezclar = (a: string, b: string, t: number) => {
  const h = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [h(a), h(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
};

// Parpadeo suave y repetible (sin azar) para antorchas y velas.
export const parpadeo = (frame: number, semilla = 0) =>
  1 + 0.06 * Math.sin(frame * 0.9 + semilla) + 0.04 * Math.sin(frame * 2.3 + semilla * 2) + 0.03 * Math.sin(frame * 5.1 + semilla * 3);
