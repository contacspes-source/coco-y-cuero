/** Datos de contacto del negocio. Cámbialos aquí y en ningún otro lado. */
export const CONFIG = {
  // Con lada de país, sin + ni espacios. México = 52.
  whatsapp: "525654454067",
  instagram: "https://instagram.com/cocoycuero",
  facebook: "https://facebook.com/cocoycuero",
  // Spes Systems (quien hizo la página): aviso del pie "¿Te interesa una página como esta?"
  spesWhatsapp: "522206172818",
};

export const linkWhatsApp = (texto: string) => `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(texto)}`;

/** Mensaje para Spes Systems desde el pie de la tienda. */
export const MENSAJE_SPES = "Hola, vi la página de Coco y Cuero y me interesa algo similar para mi negocio.";
export const linkSpes = () => `https://wa.me/${CONFIG.spesWhatsapp}?text=${encodeURIComponent(MENSAJE_SPES)}`;
