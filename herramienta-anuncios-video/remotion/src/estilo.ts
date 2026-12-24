// Colores base (fondos oscuros heredados; las escenas claras usan su propia paleta).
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

// Mezcla dos colores hex (t = 0 da a, t = 1 da b). Sirve para "alejar" capas con niebla.
export const mezclar = (a: string, b: string, t: number) => {
  const h = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [h(a), h(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
