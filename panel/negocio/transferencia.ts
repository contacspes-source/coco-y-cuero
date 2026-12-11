/**
 * Cobro por transferencia (SPEI): los datos de la cuenta de Jorge y lo
 * que se le muestra o se le manda al cliente.
 *
 * Los datos (banco, titular, CLABE) NO viven en el código: el repositorio
 * es público. Jorge los escribe una vez en Tianguis → Transferencia y se
 * guardan en el aparato.
 */

export interface DatosTransferencia {
  banco: string;
  titular: string;
  /** 18 dígitos, sin espacios */
  clabe: string;
}

/** Los 3 primeros dígitos de la CLABE dicen el banco (catálogo de Banxico, los más comunes). */
const BANCOS: Record<string, string> = {
  "002": "Banamex",
  "012": "BBVA",
  "014": "Santander",
  "021": "HSBC",
  "030": "BanBajío",
  "036": "Inbursa",
  "044": "Scotiabank",
  "058": "Banregio",
  "072": "Banorte",
  "127": "Banco Azteca",
  "130": "Compartamos",
  "137": "BanCoppel",
  "638": "Nu",
  "646": "STP",
  "699": "Fondeadora",
  "722": "Mercado Pago",
  "728": "Spin by OXXO",
};

/** Deja solo los dígitos (acepta que la peguen con espacios o guiones). */
export function limpiarClabe(texto: string): string {
  return texto.replace(/\D/g, "");
}

/**
 * Dígito verificador de la CLABE: los primeros 17 dígitos se multiplican
 * por 3, 7, 1, 3, 7, 1…, se suma la unidad de cada producto y el último
 * dígito es lo que le falta a esa suma para llegar a la siguiente decena.
 */
export function digitoVerificador(primeros17: string): number {
  const pesos = [3, 7, 1];
  let suma = 0;
  for (let i = 0; i < 17; i++) suma += (Number(primeros17[i]) * pesos[i % 3]!) % 10;
  return (10 - (suma % 10)) % 10;
}

export function clabeValida(texto: string): boolean {
  const c = limpiarClabe(texto);
  return /^\d{18}$/.test(c) && digitoVerificador(c) === Number(c[17]);
}

/** Banco según la CLABE, o null si no lo conocemos. */
export function bancoDeClabe(texto: string): string | null {
  const c = limpiarClabe(texto);
  return c.length >= 3 ? (BANCOS[c.slice(0, 3)] ?? null) : null;
}

/** "0143 2014 0142 0536 64": en grupos de 4 para leerla en voz alta sin perderse. */
export function formatearClabe(texto: string): string {
  return limpiarClabe(texto).replace(/(\d{4})(?=\d)/g, "$1 ");
}

export interface ProblemaTransferencia {
  campo: "banco" | "titular" | "clabe";
  mensaje: string;
}

export function validarDatosTransferencia(d: DatosTransferencia): ProblemaTransferencia[] {
  const p: ProblemaTransferencia[] = [];
  const c = limpiarClabe(d.clabe);
  if (!c) p.push({ campo: "clabe", mensaje: "Escribe tu CLABE." });
  else if (c.length !== 18) p.push({ campo: "clabe", mensaje: `La CLABE lleva 18 dígitos (llevas ${c.length}).` });
  else if (!clabeValida(c)) p.push({ campo: "clabe", mensaje: "Esa CLABE no cuadra: revisa que no falte ni sobre un número." });
  if (!d.titular.trim()) p.push({ campo: "titular", mensaje: "Escribe el nombre del titular, como sale en tu banco." });
  if (!d.banco.trim()) p.push({ campo: "banco", mensaje: "Escribe el banco." });
  return p;
}

/** Lo guardado en el aparato, o null si falta algo o está mal. */
export function leerDatosTransferencia(x: unknown): DatosTransferencia | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.banco !== "string" || typeof o.titular !== "string" || typeof o.clabe !== "string") return null;
  const d = { banco: o.banco.trim(), titular: o.titular.trim(), clabe: limpiarClabe(o.clabe) };
  return validarDatosTransferencia(d).length ? null : d;
}

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** Mensaje para mandar por WhatsApp. La CLABE va sola en su renglón y sin espacios: así se copia completa. */
export function mensajeTransferencia(d: DatosTransferencia, monto: number | null, concepto: string): string {
  const renglones = [
    "Datos para tu pago a Coco & Cuero:",
    "",
    `Banco: ${d.banco}`,
    `Titular: ${d.titular}`,
    "CLABE:",
    limpiarClabe(d.clabe),
  ];
  if (monto !== null && monto > 0) renglones.push(`Monto: ${pesos.format(monto)}`);
  if (concepto.trim()) renglones.push(`Concepto: ${concepto.trim()}`);
  renglones.push("", "Cuando transfieras, mándame tu comprobante por aquí. ¡Gracias!");
  return renglones.join("\n");
}

/**
 * Enlace de WhatsApp con el mensaje. Con teléfono (10 dígitos de México)
 * abre directo el chat del cliente; sin teléfono, WhatsApp pregunta a quién.
 */
export function enlaceWhatsAppTransferencia(texto: string, telefono = ""): string {
  const t = telefono.replace(/\D/g, "");
  const numero = t.length === 10 ? `52${t}` : t.length === 12 && t.startsWith("52") ? t : "";
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}
