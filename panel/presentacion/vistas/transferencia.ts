/**
 * Tianguis → Transferencia (#/vitrina/transferencia): los datos de la
 * cuenta para que el cliente pague por transferencia.
 *
 * - Pantalla completa con el monto, banco, titular y la CLABE en grande.
 * - QR con la CLABE: al escanearlo con la cámara, el celular la muestra
 *   para copiarla y pegarla en su app del banco. (No abre la app del banco
 *   sola: eso solo lo hace el QR de CoDi/DiMo, que se tramita con el banco.)
 * - Copiar CLABE y mandar los datos por WhatsApp.
 *
 * Los datos se guardan en este aparato (localStorage), no en el código.
 * Venta rápida usa pantallaTransferencia() para enseñarlos al cobrar.
 */
import {
  bancoDeClabe,
  enlaceWhatsAppTransferencia,
  formatearClabe,
  leerDatosTransferencia,
  limpiarClabe,
  mensajeTransferencia,
  validarDatosTransferencia,
  type DatosTransferencia,
} from "../../negocio/transferencia";
import { avisar, campo, fmtPesos, h, iconoWhatsApp, marcarErrores, vaciar } from "../ui";
import { svgQr } from "../qr";
import { capaCompleta } from "./vitrina";

const CLAVE = "cyc-transferencia";
const LOGO = "/assets/img/logo-marca.png";
const CONCEPTO = "Coco y Cuero";

export function datosGuardados(): DatosTransferencia | null {
  try {
    return leerDatosTransferencia(JSON.parse(localStorage.getItem(CLAVE) ?? "null"));
  } catch {
    return null;
  }
}
function guardarDatos(d: DatosTransferencia) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(d));
  } catch {
    /* modo privado: solo dura mientras esté abierto */
  }
}

export async function copiarClabe(d: DatosTransferencia): Promise<void> {
  try {
    await navigator.clipboard.writeText(limpiarClabe(d.clabe));
    avisar("CLABE copiada.", "exito");
  } catch {
    avisar(`No se pudo copiar. La CLABE es ${limpiarClabe(d.clabe)}`, "info");
  }
}

export function abrirWhatsApp(d: DatosTransferencia, monto: number | null, concepto: string, telefono = "") {
  window.open(enlaceWhatsAppTransferencia(mensajeTransferencia(d, monto, concepto), telefono), "_blank", "noopener");
}

/** La tarjeta que ve el cliente (en el panel y en pantalla completa). */
function contenido(d: DatosTransferencia, monto: number | null, concepto: string): Node[] {
  return [
    h(
      "div",
      { clase: "tr-cabeza" },
      h("img", { clase: "qr-logo", src: LOGO, alt: "" }),
      h("p", { clase: "qr-marca" }, "Coco & Cuero"),
      h("h2", { clase: "tr-titulo" }, "Paga por transferencia"),
      monto !== null && monto > 0 ? h("p", { clase: "tr-monto" }, fmtPesos(monto)) : null,
    ),
    h(
      "div",
      { clase: "tr-cuerpo" },
      h(
        "dl",
        { clase: "tr-datos" },
        h("div", null, h("dt", null, "Banco"), h("dd", null, d.banco)),
        h("div", null, h("dt", null, "Titular"), h("dd", null, d.titular)),
        h("div", { clase: "tr-clabe" }, h("dt", null, "CLABE"), h("dd", null, formatearClabe(d.clabe))),
        concepto.trim() ? h("div", null, h("dt", null, "Concepto"), h("dd", null, concepto.trim())) : null,
      ),
      h("figure", { clase: "tr-qr" }, svgQr(limpiarClabe(d.clabe), "qr-codigo tr-qr-codigo"), h("figcaption", null, "Escanéalo con la cámara para copiar la CLABE")),
    ),
  ];
}

/**
 * Pantalla completa para enseñarle al cliente. Con `alConfirmar`, la barra
 * (aparece al tocar) trae "Ya transfirió" para registrar la venta.
 */
export function pantallaTransferencia(monto: number | null, opciones: { concepto?: string; alConfirmar?: () => void } = {}): boolean {
  const d = datosGuardados();
  if (!d) {
    avisar("Primero guarda tu CLABE en Tianguis → Transferencia.", "info");
    return false;
  }
  const concepto = opciones.concepto ?? CONCEPTO;
  const { capa, cerrar, barra } = capaCompleta("vt-qr-completo tr-completo", () => {});
  const botones: Node[] = [h("button", { type: "button", clase: "vt-boton", "aria-label": "Copiar CLABE", al: { click: () => void copiarClabe(d) } }, "Copiar")];
  const alConfirmar = opciones.alConfirmar;
  if (alConfirmar) botones.push(h("button", { type: "button", clase: "vt-boton vt-salir", al: { click: () => { cerrar(); alConfirmar(); } } }, "✓ Ya transfirió"));
  vaciar(
    barra,
    ...botones,
    h("button", { type: "button", clase: `vt-boton${opciones.alConfirmar ? "" : " vt-salir"}`, al: { click: () => cerrar() } }, "✕ Salir"),
  );
  capa.append(h("div", { clase: "tr-tarjeta tr-grande" }, ...contenido(d, monto, concepto)));
  return true;
}

// ------------------------------------------------------------ pestaña del Tianguis
export function panelTransferencia(): HTMLElement {
  const raiz = h("div", { clase: "tr-ajustes" });
  let editando = datosGuardados() === null;
  let monto: number | null = null;
  let concepto = CONCEPTO;
  let telefono = "";

  function formulario(): HTMLElement {
    const actual = datosGuardados();
    const clabe = h("input", { type: "text", inputmode: "numeric", autocomplete: "off", maxlength: 24, placeholder: "18 dígitos", value: actual ? formatearClabe(actual.clabe) : "" });
    const banco = h("input", { type: "text", autocomplete: "off", value: actual?.banco ?? "" });
    const titular = h("input", { type: "text", autocomplete: "off", autocapitalize: "words", placeholder: "Como sale en tu banco", value: actual?.titular ?? "" });
    // la CLABE ya dice el banco: se llena solo
    clabe.addEventListener("input", () => {
      const b = bancoDeClabe(clabe.value);
      if (b && (!banco.value.trim() || banco.dataset.auto === "1")) {
        banco.value = b;
        banco.dataset.auto = "1";
      }
    });
    banco.addEventListener("input", () => delete banco.dataset.auto);
    const forma = h(
      "form",
      { clase: "panel tr-formulario", novalidate: true },
      h("h2", { clase: "vitrina-subtitulo" }, "Tu cuenta"),
      h("p", { clase: "vitrina-ayuda" }, "Se guarda solo en este aparato. Escríbela una vez en el iPad y otra en el teléfono."),
      campo("CLABE interbancaria", clabe, { nombre: "clabe", obligatorio: true, ayuda: "La encuentras en tu app de Santander, en los datos de tu cuenta." }),
      campo("Titular", titular, { nombre: "titular", obligatorio: true, ayuda: "El cliente lo ve en su app al transferir: así sabe que la cuenta es tuya." }),
      campo("Banco", banco, { nombre: "banco", obligatorio: true }),
      h(
        "div",
        { clase: "qr-acciones" },
        h("button", { type: "submit", clase: "boton boton-primario" }, "Guardar"),
        actual ? h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { editando = false; pintar(); } } }, "Cancelar") : null,
      ),
    );
    forma.addEventListener("submit", (e) => {
      e.preventDefault();
      const d = { banco: banco.value.trim(), titular: titular.value.trim(), clabe: limpiarClabe(clabe.value) };
      const problemas = validarDatosTransferencia(d);
      marcarErrores(forma, problemas);
      if (problemas.length) return;
      guardarDatos(d);
      editando = false;
      avisar("Datos guardados en este aparato.", "exito");
      pintar();
    });
    return forma;
  }

  function cobro(d: DatosTransferencia): HTMLElement {
    const tarjeta = h("div", { clase: "tr-tarjeta" });
    const montoIn = h("input", { type: "number", min: 0, step: 1, inputmode: "decimal", placeholder: "Opcional", value: monto ? String(monto) : "" });
    const conceptoIn = h("input", { type: "text", autocomplete: "off", value: concepto });
    const telIn = h("input", { type: "tel", inputmode: "tel", autocomplete: "off", placeholder: "Opcional: 10 dígitos", value: telefono });
    const repintar = () => vaciar(tarjeta, ...contenido(d, monto, concepto));
    montoIn.addEventListener("input", () => {
      const v = Number(montoIn.value);
      monto = montoIn.value && Number.isFinite(v) && v > 0 ? v : null;
      repintar();
    });
    conceptoIn.addEventListener("input", () => {
      concepto = conceptoIn.value;
      repintar();
    });
    telIn.addEventListener("input", () => (telefono = telIn.value));
    repintar();
    const whats = h("button", { type: "button", clase: "boton boton-fantasma tr-whatsapp", al: { click: () => abrirWhatsApp(d, monto, concepto, telefono) } }, iconoWhatsApp(), "Mandar por WhatsApp");
    return h(
      "div",
      { clase: "qr-ajustes" },
      h(
        "div",
        { clase: "panel qr-opciones" },
        h("p", { clase: "vitrina-ayuda" }, "Enséñale la pantalla al cliente o mándale los datos por WhatsApp. Cuando veas el comprobante, registra la venta como Transferencia."),
        campo("Monto a cobrar", montoIn, { nombre: "monto" }),
        campo("Concepto", conceptoIn, { nombre: "concepto", ayuda: "Lo que el cliente escribe en su transferencia." }),
        h(
          "div",
          { clase: "qr-acciones" },
          h("button", { type: "button", clase: "boton boton-primario", al: { click: () => pantallaTransferencia(monto, { concepto }) } }, "⛶ Mostrar en pantalla completa"),
          h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => void copiarClabe(d) } }, "Copiar CLABE"),
        ),
        h("h2", { clase: "vitrina-subtitulo" }, "Mandar por WhatsApp"),
        campo("Teléfono del cliente", telIn, { nombre: "telefono", ayuda: "Si lo dejas vacío, WhatsApp te deja elegir el chat." }),
        h("div", { clase: "qr-acciones" }, whats),
        h("p", { clase: "tr-cuenta" }, `${d.banco} · ${d.titular} · termina en ${limpiarClabe(d.clabe).slice(-4)} `, h("button", { type: "button", clase: "enlace", al: { click: () => { editando = true; pintar(); } } }, "Cambiar datos")),
      ),
      tarjeta,
    );
  }

  function pintar() {
    const d = datosGuardados();
    vaciar(raiz, editando || !d ? formulario() : cobro(d));
  }
  pintar();
  return raiz;
}
