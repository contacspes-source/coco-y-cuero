/**
 * Rifas: crea la rifa, aparta boletos tocando los números, cobra y sortea.
 *
 *   Centro de control (rifas-control.ts) → toca una rifa o un pendiente para abrirla
 *   Dentro, en pestañas (para no tener todo abierto a la vez):
 *     Boletos     → la cuadrícula: toca números libres para apartarlos,
 *                   o uno ocupado para ver de quién es, qué compró, cobrarlo o liberarlo
 *     Compradores → quién tiene qué números, qué compró y cuánto debe (WhatsApp)
 *     Sorteo      → al azar entre los que participan, o el número que salió por fuera; después, el acta
 *     Datos       → editar, cancelar o archivar la rifa, y su historial
 */
import type { MensajesYPermisos, TipoMensajeRifa, ActaSorteo, BoletoRifa, CompraDeBoleto, DatosRifas, PedidoAdmin, Rifa, RifaEditable, TipoRifaAutomatica } from "../../../compartido/tipos";
import { opcionesDePerfume, type PresentacionElegible } from "../../negocio/busqueda";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  aEditable,
  boletosDe,
  compradores,
  enlaceCompartir,
  fmtFechaSorteo,
  fmtHoraDelSorteo,
  fmtNumero,
  resumenRifa,
  rifaNueva,
  textoActa,
  textoCompra,
  textoDisponibles,
  textoEvento,
  textoVentasSinBoleto,
  validarRifa,
  NOMBRE_TIPO_AUTOMATICA,
  presentacionesBodyMist,
  rifaSiguiente,
  esperaA,
  siguienteDe,
  filaDeRifas,
  textoNoParticipan,
  textoVentasAnteriores,
  participacion,
  repartirParticipacion,
  ventasSinBoleto,
} from "../../negocio/rifas";
import { claveDe, faltanPorEscribir, mensajesDe, mensajesPosibles, NOMBRE_MENSAJE, participantes, ultimoEnviado, type Participante } from "../../negocio/participantes";
import { crearBuscador } from "../buscador";
import { asegurarClientes, estado, recargar, servicios } from "../estado";
import { avisar, campo, cargando, confirmar, conBotonOcupado, fmtPesos, h, iconoWhatsApp, marcarErrores, pedirMotivo, vaciar } from "../ui";
import { enlaceVolver } from "../navegacion";
import { miniatura } from "./catalogo";
import type { ChatPorAbrir } from "../abrir-whatsapp";
import { escribirle } from "../mensaje-rifa";
import type { ResultadoDeMensaje } from "../mensaje-whatsapp";
import { rutaDeParticipante } from "./participantes";
import { comoEntran, fotoPremio, pantallaControl } from "./rifas-control";

type Pestana = "boletos" | "compradores" | "sorteo" | "datos";
const PESTANAS: { clave: Pestana; nombre: string }[] = [
  { clave: "boletos", nombre: "Boletos" },
  { clave: "compradores", nombre: "Compradores" },
  { clave: "sorteo", nombre: "Sorteo" },
  { clave: "datos", nombre: "Datos" },
];

// la pestaña se recuerda mientras el panel esté abierto (por rifa)
let pestana: Pestana = "boletos";
let ultimaAbierta: number | null = null;
// el boleto que buscaste en el centro de control: se abre ya elegido
let porVer: number | null = null;
/** «Preparar la siguiente»: los datos con que se abre el formulario */
let porPreparar: RifaEditable | null = null;

const fechaCorta = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });

const leer = (v: string) => (v.trim() === "" ? Number.NaN : Number(v.replace(",", ".")));

/**
 * `abierta` viene de la ruta: #/rifas (lista), #/rifas/nueva o #/rifas/12.
 * Así "atrás" del navegador o del teléfono regresa de la rifa a la lista.
 */
export function vistaRifas(abierta: number | "nueva" | null, navegar: (ruta: string) => void, alSesionVencida: () => void): HTMLElement {
  if (typeof abierta === "number" && abierta !== ultimaAbierta) pestana = "boletos";
  if (typeof abierta === "number") ultimaAbierta = abierta;
  const raiz = h("div", { clase: "vista vista-rifas" });
  let datos: DatosRifas = { rifas: [], boletos: [] };
  // qué se compró en cada venta con boleto de la rifa abierta; null = no se pudo leer
  let compras: Map<number, CompraDeBoleto> | null = new Map();
  // el acta de la rifa abierta, si ya se sorteó
  let acta: ActaSorteo | null = null;
  // mensajes y permisos; null = falta la migración 049 o no se pudieron leer
  let registro: MensajesYPermisos | null = null;
  // ventas entregadas que se quedaron sin boleto, por rifa
  let faltantes: Map<number, number> = new Map();

  const fallo = (e: unknown) => {
    avisar(mensajeDe(e), "error");
    if (esDeSesion(e)) alSesionVencida();
  };

  async function cargar() {
    // sin la cuenta de faltantes la pantalla sirve igual
    [datos, faltantes] = await Promise.all([servicios.rifas.cargar(), servicios.rifas.ventasSinBoleto().catch(() => new Map<number, number>())]);
    if (typeof abierta === "number" && !datos.rifas.some((r) => r.id === abierta)) abierta = null;
    // sin las compras la rifa se usa igual: solo no se ve el detalle
    const r = datos.rifas.find((x) => x.id === abierta);
    acta = null;
    if (abierta === null) {
      const canceladas = new Set(datos.rifas.filter((x) => x.estado === "cancelada").map((x) => x.id));
      compras = await servicios.rifas.comprasDeBoletos(datos.boletos.filter((b) => !canceladas.has(b.rifaId))).catch(() => null);
    }
    if (r) {
      [compras, acta, registro] = await Promise.all([
        servicios.rifas.comprasDeBoletos(boletosDe(datos, r.id)).catch(() => null),
        r.estado === "sorteada" ? servicios.rifas.acta(r.id).catch(() => null) : null,
        servicios.participantes.cargarMensajes().catch(() => null),
        asegurarClientes().catch(() => undefined),
      ]);
    }
  }

  vaciar(raiz, cargando("Cargando rifas…"));
  Promise.all([cargar(), estado.perfumes.length ? Promise.resolve() : recargar()])
    .then(() => pintar())
    .catch((e) => {
      vaciar(raiz, h("div", { clase: "vacio" }, h("p", null, mensajeDe(e))));
      if (esDeSesion(e)) alSesionVencida();
    });

  /** recarga desde la base y vuelve a pintar (la base es la fuente de verdad) */
  async function refrescar() {
    await cargar();
    pintar();
  }

  function pintar() {
    if (abierta === "nueva") return pintarNueva();
    const r = datos.rifas.find((x) => x.id === abierta);
    if (r) return pintarRifa(r);
    abierta = null;
    pintarLista();
  }

  /** abre otra pantalla de rifas (queda en el historial para "atrás") */
  function abrir(id: number | "nueva" | null) {
    location.hash = id === null ? "#/rifas" : `#/rifas/${id}`;
  }

  // ---------------------------------------------------------- centro de control
  function pintarLista() {
    vaciar(
      raiz,
      ...pantallaControl({
        datos,
        compras,
        faltantes,
        nueva: () => abrir("nueva"),
        abrir: (id, enPestana, numero) => {
          pestana = enPestana;
          ultimaAbierta = id;
          porVer = numero ?? null;
          abrir(id);
        },
      }),
    );
  }

  // ---------------------------------------------------------- crear / editar
  function formularioRifa(base: RifaEditable, apartados: BoletoRifa[], alGuardar: (id: number) => void): HTMLFormElement {
    const nombre = h("input", { type: "text", maxlength: 80, value: base.nombre, placeholder: "Rifa navideña" });
    const premio = h("input", { type: "text", maxlength: 120, value: base.premio, placeholder: "Lattafa Khamrah 100 ml" });
    const precio = h("input", { type: "number", inputmode: "decimal", min: 1, step: "1", value: String(base.precioBoleto) });
    const boletos = h("input", { type: "number", inputmode: "numeric", min: 2, max: 1000, step: "1", value: String(base.boletos) });
    const costo = h("input", { type: "number", inputmode: "decimal", min: 0, step: "1", value: base.costoPremio ? String(base.costoPremio) : "" , placeholder: "0" });
    const fecha = h("input", { type: "date", value: base.fechaSorteo ?? "" });
    const notas = h("textarea", { rows: 2, maxlength: 500, placeholder: "Bases, cómo se transmite el sorteo, etc." });
    notas.value = base.notas ?? "";
    let presentacionId = base.presentacionId;
    const tipo = h(
      "select",
      null,
      h("option", { value: "" }, "Se venden boletos"),
      h("option", { value: "decant" }, "Automática: cada decant vendido"),
      h("option", { value: "frasco" }, "Automática: cada botella vendida"),
      h("option", { value: "body_mist" }, "Automática: cada body mist vendido"),
    );
    tipo.value = base.automatica ?? "";
    const automatica = (): TipoRifaAutomatica | null => (tipo.value === "decant" || tipo.value === "frasco" || tipo.value === "body_mist" ? tipo.value : null);

    const calculo = h("p", { clase: "rifa-calculo" });
    const actualizar = () => {
      const p = leer(precio.value);
      const n = leer(boletos.value);
      const a = automatica();
      campoPrecio.hidden = a !== null;
      if (a) {
        calculo.textContent = n > 0
          ? `Cada cliente que compre ${NOMBRE_TIPO_AUTOMATICA[a].uno} (con nombre) entra solo con el siguiente número. Se llena con ${n} ventas y la sorteas.${a === "body_mist" ? " Mientras esté abierta, los body mist entran aquí y ya no en la rifa de botellas." : ""}`
          : "";
        return;
      }
      const c = leer(costo.value) || 0;
      if (!(p > 0) || !(n > 0)) {
        calculo.textContent = "";
        return;
      }
      const todos = p * n;
      calculo.textContent = c > 0
        ? `Si vendes los ${n}: ${fmtPesos(todos)} · ganas ${fmtPesos(todos - c)}. Cubres el premio con ${Math.ceil(c / p)} boletos pagados.`
        : `Si vendes los ${n}: ${fmtPesos(todos)}.`;
    };
    [precio, boletos, costo].forEach((x) => x.addEventListener("input", actualizar));
    const campoPrecio = campo("Precio del boleto", precio, { nombre: "precioBoleto", obligatorio: true });
    tipo.addEventListener("change", () => {
      const a = automatica();
      // nombre y boletos de una vez, si no los habías tocado
      if (a && (!nombre.value.trim() || /^Rifa de (decants|botellas|body mist)$/.test(nombre.value.trim()))) nombre.value = `Rifa de ${NOMBRE_TIPO_AUTOMATICA[a].plural}`;
      if (a && base.id === null && boletos.value === "100") boletos.value = "50";
      if (!a && !(leer(precio.value) > 0)) precio.value = "50";
      actualizar();
    });
    actualizar();

    const elegido = h("div", { clase: "rifa-premio-elegido" });
    const pintarElegido = () => {
      const p = presentacionId === null ? null : estado.perfumes.find((x) => x.presentaciones.some((pr) => pr.id === presentacionId));
      const pr = p?.presentaciones.find((x) => x.id === presentacionId);
      vaciar(
        elegido,
        ...(p && pr
          ? [
              miniatura(p.imagenUrl, "", "ac-foto"),
              h("span", null, `${p.marca} ${p.nombre} ${pr.ml} ml`),
              h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => { presentacionId = null; pintarElegido(); } } }, "Quitar"),
            ]
          : []),
      );
      elegido.hidden = !(p && pr);
    };
    pintarElegido();

    const buscador = crearBuscador<PresentacionElegible>({
      placeholder: "Busca el perfume (opcional)",
      fuente: () => opcionesDePerfume(estado.perfumes),
      foto: (d) => miniatura(d.imagenUrl, "", "ac-foto"),
      alElegir: (o) => {
        if (!o) return;
        const d = o.dato;
        presentacionId = d.presentacionId;
        if (!premio.value.trim()) premio.value = `${d.marca} ${d.nombre} ${d.ml} ml`;
        if (!costo.value.trim() && d.costo !== null) costo.value = String(d.costo);
        if (!nombre.value.trim()) nombre.value = `Rifa ${d.nombre}`;
        actualizar();
        pintarElegido();
        buscador.elegir(null);
        buscador.entrada.value = "";
      },
    });

    const boton = h("button", { type: "submit", clase: "boton boton-primario boton-grande" }, base.id === null ? "Crear rifa" : "Guardar cambios");
    const form = h(
      "form",
      { clase: "panel rifa-form", novalidate: true },
      campo("¿Cómo entran los clientes?", tipo, { nombre: "automatica", ayuda: "Automática: al registrar la venta te pide los datos del cliente y le da su boleto solo." }),
      campo("Perfume del catálogo", buscador.elemento, { ayuda: "Si el premio es un perfume tuyo, elígelo: se llenan el premio y su costo." }),
      elegido,
      h("div", { clase: "campos-2" }, campo("Nombre de la rifa", nombre, { nombre: "nombre", obligatorio: true }), campo("Premio", premio, { nombre: "premio", obligatorio: true })),
      h(
        "div",
        { clase: "campos-3" },
        campoPrecio,
        campo("¿Cuántos boletos?", boletos, { nombre: "boletos", obligatorio: true, ayuda: "Del 1 al número que pongas." }),
        campo("Te cuesta el premio", costo, { nombre: "costoPremio" }),
      ),
      calculo,
      h("div", { clase: "campos-2" }, campo("Día del sorteo", fecha, { nombre: "fechaSorteo" }), campo("Notas", notas, { nombre: "notas" })),
      h("div", { clase: "panel-pie" }, boton),
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const r: RifaEditable = {
        id: base.id,
        nombre: nombre.value,
        premio: premio.value,
        presentacionId,
        costoPremio: costo.value.trim() === "" ? 0 : leer(costo.value),
        precioBoleto: automatica() ? 0 : leer(precio.value),
        boletos: leer(boletos.value),
        fechaSorteo: fecha.value || null,
        notas: notas.value,
        automatica: automatica(),
      };
      const problemas = validarRifa(r, apartados);
      marcarErrores(form, problemas);
      if (problemas.length) return;
      void conBotonOcupado(boton, "Guardando…", async () => {
        try {
          const id = await servicios.rifas.guardar(r, apartados);
          avisar(base.id === null ? "Rifa creada." : "Rifa guardada.", "exito");
          alGuardar(id);
          if (base.id === null) window.scrollTo({ top: 0 }); // en teléfono quedaba a media rejilla
        } catch (err) {
          if (err instanceof ErrorDeValidacion) marcarErrores(form, err.problemas);
          else fallo(err);
        }
      });
    });
    return form;
  }

  function pintarNueva() {
    // «Preparar la siguiente» la deja llena con los datos de la actual
    const base = porPreparar;
    porPreparar = null;
    vaciar(
      raiz,
      enlaceVolver("#/rifas"),
      h("header", { clase: "vista-cabecera" }, h("div", null, h("h1", null, base ? "Preparar la siguiente rifa" : "Nueva rifa"), h("p", { clase: "vista-sub" }, base ? "Cambia el premio si es otro. Empieza a llenarse sola cuando se acabe la actual." : "Después puedes cambiar todo mientras no la sortees."))),
      // ya creada: se muestra en lugar de "Nueva rifa" (atrás no regresa al formulario)
      formularioRifa(base ?? rifaNueva(), [], (id) => navegar(`#/rifas/${id}`)),
    );
  }

  // ---------------------------------------------------------- una rifa
  function pintarRifa(r: Rifa) {
    const b = boletosDe(datos, r.id);
    const pestanas = h(
      "div",
      { clase: "pestanas pestanas-decants", role: "tablist", "aria-label": "Secciones de la rifa" },
      PESTANAS.map((p) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            clase: `pestana${pestana === p.clave ? " activa" : ""}`,
            "aria-selected": String(pestana === p.clave),
            al: { click: () => { pestana = p.clave; pintar(); } },
          },
          p.nombre,
        ),
      ),
    );
    const fecha = fmtFechaSorteo(r.fechaSorteo);
    let cuerpo: HTMLElement;
    switch (pestana) {
      case "boletos":
        cuerpo = seccionBoletos(r, b);
        break;
      case "compradores":
        cuerpo = seccionCompradores(r, b);
        break;
      case "sorteo":
        cuerpo = seccionSorteo(r, b);
        break;
      case "datos":
        cuerpo = seccionDatos(r, b);
        break;
    }
    vaciar(
      raiz,
      enlaceVolver("#/rifas"),
      h(
        "header",
        { clase: "vista-cabecera rifa-cabecera" },
        fotoPremio(r, "mini mini-grande"),
        h(
          "div",
          null,
          h("h1", null, r.nombre),
          h("p", { clase: "vista-sub" }, [r.premio, comoEntran(r), r.estado === "sorteada" ? "ya sorteada" : r.estado === "cancelada" ? "cancelada" : fecha ? `sorteo el ${fecha}` : null].filter(Boolean).join(" · ")),
        ),
      ),
      avisoSiguiente(r),
      pestanas,
      cuerpo,
    );
  }

  /** La fila de las automáticas: qué sigue cuando esta se llene, o a cuál espera. */
  function avisoSiguiente(r: Rifa): HTMLElement | null {
    if (!r.automatica || r.estado !== "abierta") return null;
    const ir = (x: Rifa) => h("a", { clase: "enlace", href: `#/rifas/${x.id}` }, x.nombre);
    const antes = esperaA(datos, r);
    if (antes) return h("p", { clase: "rifa-aviso" }, "Ya está lista. Empieza a llenarse sola cuando se llene la ", ir(antes), ".");
    const sigue = siguienteDe(datos, r);
    if (sigue) return h("p", { clase: "rifa-aviso" }, "Cuando se llene, las ventas entran solas a la ", ir(sigue), ".");
    if (filaDeRifas(datos, r.automatica).length > 1) return null; // la anterior ya se llenó y falta sortearla
    const boton = h("button", { type: "button", clase: "boton boton-primario boton-chico", al: { click: () => { porPreparar = rifaSiguiente(r); abrir("nueva"); } } }, "Preparar la siguiente");
    return h("div", { clase: "rifa-aviso rifa-preparar" }, h("span", null, `Deja lista la siguiente y, al llenarse esta, las ventas de ${NOMBRE_TIPO_AUTOMATICA[r.automatica].plural} pasan solas a ella.`), boton);
  }

  function kpis(r: Rifa, b: BoletoRifa[]): HTMLElement {
    const s = resumenRifa(r, b);
    const tarjeta = (titulo: string, valor: string, nota: string, alerta = false) =>
      h("div", { clase: `tarjeta-resumen${alerta ? " alerta" : ""}` }, h("p", { clase: "tarjeta-titulo" }, titulo), h("p", { clase: "tarjeta-valor" }, valor), h("p", { clase: "tarjeta-nota" }, nota));
    if (r.automatica) {
      const tipo = NOMBRE_TIPO_AUTOMATICA[r.automatica];
      const x = repartirParticipacion(b, compras);
      const esperan = x.sin_entregar.length;
      return h(
        "div",
        { clase: "tarjetas-resumen rifa-kpis" },
        tarjeta("Boletos dados", `${s.apartados}/${r.boletos}`, `por ${tipo.plural} vendidos`),
        tarjeta("Faltan", String(s.libres), s.libres ? `ventas para llenarla` : "¡ya se llenó! sortéala", s.libres === 0),
        r.estado === "abierta" ? tarjeta("Entran al sorteo", String(x.participa.length), esperan ? `${esperan} ${esperan === 1 ? "espera" : "esperan"} a que entregues su compra` : "todos los boletos dados") : null,
        tarjeta("Te cuesta el premio", fmtPesos(r.costoPremio), r.premio),
      );
    }
    return h(
      "div",
      { clase: "tarjetas-resumen rifa-kpis" },
      tarjeta("Apartados", `${s.apartados}/${r.boletos}`, `${s.libres} libres`),
      tarjeta("Cobrado", fmtPesos(s.recaudado), `${s.pagados} pagados`),
      tarjeta("Por cobrar", fmtPesos(s.porCobrarMonto), `${s.porCobrar} sin pagar`, s.porCobrar > 0),
      tarjeta(
        "Ganancia",
        fmtPesos(s.ganancia),
        r.costoPremio > 0 ? (s.ganancia >= 0 ? "ya cubriste el premio" : `faltan ${Math.max(0, s.paraCubrirPremio - s.pagados)} pagados para cubrirlo`) : "sin costo del premio",
        s.ganancia < 0,
      ),
    );
  }

  // ---------------------------------------------------------- la compra de un boleto
  const compraDe = (x: BoletoRifa): CompraDeBoleto | null => (x.pedidoId === null ? null : (compras?.get(x.pedidoId) ?? null));

  /** Lo que hay que saber de esa compra para el sorteo: cancelada, sin entregar o fiada. */
  function notaDeCompra(c: CompraDeBoleto, x: BoletoRifa): string {
    switch (participacion(x, c)) {
      case "cancelada":
        return " · venta cancelada";
      case "sin_entregar":
        return " · sin entregar: aún no participa";
      default:
        return c.saldo > 0 ? ` · fiado, debe ${fmtPesos(c.saldo)}` : "";
    }
  }

  /** "Lattafa Khamrah · 100 ml", o por qué no hay compra que enseñar. null = rifa de boletos vendidos. */
  function queCompro(r: Rifa, x: BoletoRifa): string | null {
    const c = compraDe(x);
    if (c) return `${textoCompra(c)}${notaDeCompra(c, x)}`;
    if (x.pedidoId !== null) return "No se pudo cargar su compra";
    return r.automatica ? "Sin compra ligada (apartado a mano)" : null;
  }

  /** Renglón con foto, perfume, precio, fecha y enlace a la venta. */
  function detalleCompra(r: Rifa, x: BoletoRifa): HTMLElement | null {
    const c = compraDe(x);
    const texto = queCompro(r, x);
    if (!c) return texto ? h("p", { clase: "renglon-detalle" }, texto) : null;
    return h(
      "div",
      { clase: "rifa-compra" },
      miniatura(c.imagenUrl, "", "ac-foto"),
      h(
        "div",
        { clase: "rifa-compra-texto" },
        h("p", { clase: "rifa-compra-perfume" }, texto),
        h("p", { clase: "renglon-detalle" }, `${fmtPesos(c.precioPactado)} · ${fechaCorta.format(new Date(c.creadoEn))} · `, h("a", { clase: "enlace", href: `#/pedidos/${c.id}` }, `Ver venta #${c.id}`)),
      ),
    );
  }

  // ---------------------------------------------------------- boletos
  function seccionBoletos(r: Rifa, b: BoletoRifa[]): HTMLElement {
    const porNumero = new Map(b.map((x) => [x.numero, x]));
    const seleccion = new Set<number>();
    let viendo: number | null = porVer !== null && porNumero.has(porVer) ? porVer : null;
    porVer = null;
    const abiertaR = r.estado === "abierta";

    const detalle = h("div", { clase: "rifa-detalle" });
    const apartar = h("div", { clase: "rifa-apartar" });
    const cuadricula = h("div", { clase: "rifa-numeros", role: "group", "aria-label": "Números de la rifa" });

    const botones: HTMLButtonElement[] = [];
    for (let n = 1; n <= r.boletos; n++) {
      const x = porNumero.get(n);
      const clase = r.ganador === n ? "ganador" : x ? (x.pagado ? "pagado" : "apartado") : "libre";
      const boton = h(
        "button",
        {
          type: "button",
          clase: `rifa-numero ${clase}`,
          title: x ? [x.nombre, queCompro(r, x), x.pagado ? "pagado" : "sin pagar"].filter(Boolean).join(" · ") : "Libre",
          "aria-label": `${n}${x ? `, ${x.nombre}, ${x.pagado ? "pagado" : "sin pagar"}` : ", libre"}`,
          al: { click: () => tocar(n) },
        },
        fmtNumero(n, r.boletos),
      );
      botones[n] = boton;
      cuadricula.append(boton);
    }

    function tocar(n: number) {
      if (porNumero.has(n)) {
        viendo = viendo === n ? null : n;
        seleccion.clear();
      } else {
        if (!abiertaR) return;
        viendo = null;
        if (seleccion.has(n)) seleccion.delete(n);
        else seleccion.add(n);
      }
      marcar();
    }

    function marcar() {
      botones.forEach((bt, n) => {
        if (!bt) return;
        bt.classList.toggle("elegido", seleccion.has(n));
        bt.classList.toggle("viendo", viendo === n);
        bt.setAttribute("aria-pressed", String(seleccion.has(n) || viendo === n));
      });
      pintarDetalle();
      pintarApartar();
    }

    function pintarDetalle() {
      const x = viendo === null ? undefined : porNumero.get(viendo);
      detalle.hidden = !x;
      if (!x) return vaciar(detalle);
      const persona = participantes({ rifas: [r], boletos: b }, compras, estado.clientes).find((p) => p.clave === claveDe(x, compras))!;
      vaciar(
        detalle,
        h("p", { clase: "rifa-detalle-numero" }, fmtNumero(x.numero, r.boletos)),
        h(
          "div",
          { clase: "rifa-detalle-texto" },
          h("p", { clase: "renglon-titulo" }, h("a", { clase: "enlace-suave", href: rutaDeParticipante(persona.clave) }, x.nombre)),
          h("p", { clase: "renglon-detalle" }, [x.telefono ?? "sin WhatsApp", r.automatica ? null : x.pagado ? "pagado" : `debe ${fmtPesos(r.precioBoleto)}`].filter(Boolean).join(" · ")),
          detalleCompra(r, x),
        ),
        h(
          "div",
          { clase: "rifa-detalle-acciones" },
          botonEscribir(r, persona),
          // el boleto de una automática es gratis: no hay pago que quitar
          abiertaR && !(r.automatica && x.pagado)
            ? h(
                "button",
                {
                  type: "button",
                  clase: `boton boton-chico ${x.pagado ? "boton-fantasma" : "boton-primario"}`,
                  al: {
                    click: async (e) => {
                      const bt = e.currentTarget as HTMLButtonElement;
                      const motivo = x.pagado
                        ? await pedirMotivo({ titulo: `¿Quitar el pago del ${fmtNumero(x.numero, r.boletos)}?`, texto: `Sigue a nombre de ${x.nombre}, pero debe ${fmtPesos(r.precioBoleto)} y no entra al sorteo.`, aceptar: "Quitar pago", ejemplo: "No llegó la transferencia" })
                        : null;
                      if (x.pagado && motivo === null) return;
                      await conBotonOcupado(bt, "Guardando…", async () => {
                        try {
                          await (motivo === null ? servicios.rifas.cobrar(r.id, [x.numero]) : servicios.rifas.quitarPago(r.id, [x.numero], motivo));
                          avisar(motivo === null ? "Boleto cobrado." : "Quitaste el pago.", "exito");
                          await refrescar();
                        } catch (err) {
                          fallo(err);
                        }
                      });
                    },
                  },
                },
                x.pagado ? "Quitar pago" : "Ya pagó",
              )
            : null,
          // uno pagado no se libera: primero se quita el pago
          abiertaR && (r.automatica || !x.pagado)
            ? h(
                "button",
                {
                  type: "button",
                  clase: "boton boton-fantasma boton-chico boton-texto-peligro",
                  al: {
                    click: async (e) => {
                      const bt = e.currentTarget as HTMLButtonElement;
                      const motivo = await pedirMotivo({ titulo: `¿Liberar el ${fmtNumero(x.numero, r.boletos)}?`, texto: `Deja de estar a nombre de ${x.nombre} y queda libre otra vez.`, aceptar: "Liberar", ejemplo: "Ya no quiso participar" });
                      if (motivo === null) return;
                      await conBotonOcupado(bt, "Liberando…", async () => {
                        try {
                          await servicios.rifas.liberar(r, [x], motivo);
                          avisar("Número liberado.", "exito");
                          await refrescar();
                        } catch (err) {
                          fallo(err);
                        }
                      });
                    },
                  },
                },
                "Liberar",
              )
            : null,
        ),
      );
    }

    // datos del comprador: se conservan entre selecciones
    const nombre = h("input", { type: "text", maxlength: 80, autocomplete: "off", placeholder: "Nombre" });
    const telefono = h("input", { type: "tel", inputmode: "tel", maxlength: 20, autocomplete: "off", placeholder: "33 1234 5678" });
    const pagado = h("input", { type: "checkbox" });
    const lista = h("datalist", { id: `rifa-nombres-${r.id}` }, compradores(b).map((c) => h("option", { value: c.nombre })));
    nombre.setAttribute("list", lista.id);
    // si escribes el nombre de alguien que ya compró, se pone su WhatsApp
    nombre.addEventListener("change", () => {
      const c = compradores(b).find((x) => x.nombre.toLowerCase() === nombre.value.trim().toLowerCase());
      if (c?.telefono && !telefono.value.trim()) telefono.value = c.telefono;
    });
    const resumen = h("p", { clase: "rifa-apartar-resumen", dataset: { campo: "numeros" } });
    const botonApartar = h("button", { type: "submit", clase: "boton boton-primario" }, "Apartar");
    const formApartar = h(
      "form",
      { clase: "rifa-apartar-form", novalidate: true },
      resumen,
      h("div", { clase: "rifa-apartar-campos" }, campo("¿A nombre de quién?", nombre, { nombre: "nombreComprador" }), campo("WhatsApp (opcional)", telefono, { nombre: "telefono" })),
      lista,
      h(
        "div",
        { clase: "rifa-apartar-pie" },
        r.automatica ? null : h("label", { clase: "casilla" }, pagado, "Ya pagó"),
        h("button", { type: "button", clase: "boton boton-fantasma", al: { click: () => { seleccion.clear(); marcar(); } } }, "Quitar selección"),
        botonApartar,
      ),
    );
    formApartar.addEventListener("submit", (e) => {
      e.preventDefault();
      // en las automáticas el boleto viene con la compra: siempre cuenta para el sorteo
      const a = { numeros: [...seleccion], nombre: nombre.value, telefono: telefono.value, pagado: r.automatica ? true : pagado.checked };
      void conBotonOcupado(botonApartar, "Apartando…", async () => {
        try {
          await servicios.rifas.apartar(r, b, a);
          avisar(`${a.numeros.length === 1 ? "Número apartado" : `${a.numeros.length} números apartados`} para ${a.nombre.trim()}.`, "exito");
          await refrescar();
        } catch (err) {
          if (err instanceof ErrorDeValidacion) marcarErrores(formApartar, err.problemas);
          else fallo(err);
        }
      });
    });

    function pintarApartar() {
      const n = seleccion.size;
      apartar.hidden = n === 0;
      if (n === 0) return;
      const numeros = [...seleccion].sort((x, y) => x - y).map((x) => fmtNumero(x, r.boletos));
      vaciar(
        resumen,
        h("span", null, h("strong", null, `${n} ${n === 1 ? "número" : "números"}: `), numeros.join(", "), r.automatica ? "" : ` · ${fmtPesos(n * r.precioBoleto)}`),
        h("span", { clase: "campo-error", role: "alert" }),
      );
      botonApartar.textContent = n === 1 ? "Apartar número" : `Apartar ${n} números`;
      if (!apartar.contains(formApartar)) vaciar(apartar, formApartar);
    }

    const texto = textoDisponibles(r, b);
    marcar();
    return h(
      "div",
      { clase: "rifa-boletos" },
      kpis(r, b),
      h(
        "section",
        { clase: "panel" },
        h(
          "div",
          { clase: "panel-cabecera rifa-numeros-cabecera" },
          h(
            "ul",
            { clase: "rifa-leyenda" },
            h("li", null, h("span", { clase: "rifa-numero libre" }), "Libre"),
            r.automatica && b.every((x) => x.pagado) ? null : h("li", null, h("span", { clase: "rifa-numero apartado" }), "Sin pagar"),
            h("li", null, h("span", { clase: "rifa-numero pagado" }), r.automatica ? "Con boleto" : "Pagado"),
            r.ganador !== null ? h("li", null, h("span", { clase: "rifa-numero ganador" }), "Ganador") : null,
          ),
          abiertaR
            ? h(
                "div",
                { clase: "rifa-compartir" },
                h(
                  "button",
                  {
                    type: "button",
                    clase: "boton boton-fantasma boton-chico",
                    al: {
                      click: async () => {
                        try {
                          await navigator.clipboard.writeText(texto);
                          avisar("Copiado: pégalo en WhatsApp o en tu historia.", "exito");
                        } catch {
                          avisar("No se pudo copiar. Usa el botón de WhatsApp.", "error");
                        }
                      },
                    },
                  },
                  r.automatica ? "Copiar invitación" : "Copiar números libres",
                ),
                h("a", { clase: "boton boton-fantasma boton-chico boton-con-icono", href: enlaceCompartir(texto), target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Enviar"),
              )
            : null,
        ),
        abiertaR
          ? h(
              "p",
              { clase: "panel-ayuda" },
              r.automatica
                ? "Los boletos se dan solos con cada venta. Para meter a alguien a mano (por ejemplo, una venta que registraste sin su nombre): toca un número libre y abajo pones su nombre. Toca uno ocupado para ver de quién es y qué compró."
                : "Toca los números libres que quiere alguien y abajo pones su nombre. Toca uno ocupado para ver de quién es, cobrarlo o liberarlo.",
            )
          : null,
        detalle,
        cuadricula,
      ),
      r.automatica && abiertaR ? seccionVentasAnteriores(r, b) : null,
      apartar,
    );
  }

  // ---------------------------------------------------------- ventas anteriores
  /**
   * Rifa automática: los clientes que ya te habían comprado antes de
   * abrirla. Se cargan sus ventas, eliges a quiénes y cada venta da un
   * boleto (como si la acabaras de registrar). Una venta nunca da dos.
   */
  function seccionVentasAnteriores(r: Rifa, b: BoletoRifa[]): HTMLElement {
    const tipo = NOMBRE_TIPO_AUTOMATICA[r.automatica!];
    const libres = resumenRifa(r, b).libres;
    const espera = esperaA(datos, r);
    const sigue = siguienteDe(datos, r);
    const enTotal = libres + (sigue ? resumenRifa(sigue, boletosDe(datos, sigue.id)).libres : 0);
    const faltan = textoVentasSinBoleto(faltantes.get(r.id) ?? 0);
    const cuerpo = h("div", { clase: "rifa-anteriores-cuerpo" });
    const abrirLista = h("button", { type: "button", clase: "boton boton-fantasma" }, "Ver clientes que ya me compraron");
    const caja = h(
      "section",
      { clase: "panel rifa-anteriores" },
      faltan ? h("p", { clase: "rifa-aviso alerta" }, `${faltan} Ábrelas aquí abajo y elige a quién dárselo.`) : null,
      h("h2", null, "¿Ya te habían comprado antes?"),
      h(
        "p",
        { clase: "panel-ayuda" },
        `Mete a la rifa a quienes compraron ${tipo.plural} antes de abrirla. Cada venta entregada da 1 boleto (igual que una venta nueva) y nunca da dos.`,
      ),
      cuerpo,
    );
    vaciar(cuerpo, abrirLista);
    if (espera || libres === 0) {
      vaciar(cuerpo, h("p", { clase: "panel-ayuda" }, espera ? `Primero se llena la ${espera.nombre}: hazlo desde ahí.` : sigue ? `La rifa ya está llena: hazlo desde la ${sigue.nombre}.` : "La rifa ya está llena: prepara la siguiente y hazlo desde ahí."));
      return caja;
    }

    abrirLista.addEventListener("click", () => {
      void conBotonOcupado(abrirLista, "Buscando ventas…", async () => {
        try {
          const [pedidos, x] = await Promise.all([servicios.ventas.listarPedidos(), servicios.rifas.ventasQueNoParticipan()]);
          estado.pedidos = pedidos;
          estado.pedidosCompletos = true;
          const todas = ventasSinBoleto(r, pedidos, datos, presentacionesBodyMist(estado.perfumes), x.regalo);
          pintarLista(todas.filter((p) => !x.noQuiso.has(p.id)));
          const noQuisieron = todas.filter((p) => x.noQuiso.has(p.id));
          if (noQuisieron.length) cuerpo.append(listaNoQuisieron(noQuisieron));
        } catch (err) {
          fallo(err);
        }
      });
    });

    /** Quienes dijeron que no: por si cambian de opinión o fue un error. */
    function listaNoQuisieron(ventas: PedidoAdmin[]): HTMLElement {
      return h(
        "details",
        { clase: "rifa-no-quisieron" },
        h("summary", null, `No quisieron participar (${ventas.length})`),
        ventas.map((p) => {
          const boton = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Sí quiere");
          boton.addEventListener("click", () =>
            void conBotonOcupado(boton, "Guardando…", async () => {
              try {
                await servicios.rifas.marcarSinRifa([p.id], false);
                avisar(`${p.clienteNombre} ya aparece en la lista para darle su boleto.`, "exito");
                abrirLista.click();
              } catch (err) {
                fallo(err);
              }
            }),
          );
          return h(
            "div",
            { clase: "rifa-anterior" },
            h("span", { clase: "rifa-anterior-texto" }, h("span", { clase: "renglon-titulo" }, p.clienteNombre ?? ""), h("span", { clase: "renglon-detalle" }, `${textoCompra(p)} · ${fechaCorta.format(new Date(p.creadoEn))}`)),
            boton,
          );
        }),
      );
    }

    function pintarLista(ventas: PedidoAdmin[]) {
      if (!ventas.length) {
        vaciar(
          cuerpo,
          h("p", { clase: "panel-ayuda" }, `No hay ventas de ${tipo.plural} entregadas con nombre de cliente que no tengan boleto. Si vendiste sin anotar el nombre, mételo a mano: toca un número libre arriba.`),
        );
        return;
      }
      // nadie elegido de entrada: tú decides quién entra
      const elegidas = new Set<number>();
      const resumen = h("p", { clase: "rifa-anteriores-resumen", dataset: { campo: "ventas" } });
      const boton = h("button", { type: "button", clase: "boton boton-primario" });
      const casillas: HTMLInputElement[] = [];
      const todas = h("input", { type: "checkbox" });

      const pintarResumen = () => {
        const n = elegidas.size;
        vaciar(resumen, h("span", null, `${n} de ${ventas.length} elegidas · quedan ${enTotal} boletos libres`));
        if (n > enTotal) resumen.append(h("span", { clase: "campo-error", role: "alert" }, ` · solo alcanzan ${enTotal}; entran los primeros`));
        boton.textContent = n === 0 ? "Elige a quién darle boleto" : n === 1 ? "Darle su boleto" : `Darles boleto a ${n}`;
        boton.disabled = n === 0;
        todas.checked = n === ventas.length;
      };

      const renglones = ventas.map((p) => {
        const c = h("input", { type: "checkbox" });
        c.checked = elegidas.has(p.id);
        c.addEventListener("change", () => {
          if (c.checked) elegidas.add(p.id);
          else elegidas.delete(p.id);
          pintarResumen();
        });
        casillas.push(c);
        return h(
          "label",
          { clase: "rifa-anterior", role: "listitem" },
          c,
          h(
            "span",
            { clase: "rifa-anterior-texto" },
            h("span", { clase: "renglon-titulo" }, p.clienteNombre ?? ""),
            h("span", { clase: "renglon-detalle" }, `${textoCompra(p)} · ${fechaCorta.format(new Date(p.creadoEn))}${p.clienteTelefono ? "" : " · sin WhatsApp"}`),
          ),
        );
      });
      todas.addEventListener("change", () => {
        elegidas.clear();
        if (todas.checked) ventas.forEach((p) => elegidas.add(p.id));
        casillas.forEach((c) => (c.checked = todas.checked));
        pintarResumen();
      });

      boton.addEventListener("click", () => {
        // en orden de compra: el que compró primero, número más bajo
        const ids = ventas.filter((p) => elegidas.has(p.id)).map((p) => p.id);
        void conBotonOcupado(boton, "Dando boletos…", async () => {
          try {
            const x = await servicios.rifas.boletosPorVentasAnteriores(ids);
            const t = textoVentasAnteriores(r, x);
            avisar(t.texto, t.alerta ? "error" : "exito");
            pestana = "compradores";
            await refrescar();
          } catch (err) {
            if (err instanceof ErrorDeValidacion) avisar(err.problemas[0]?.mensaje ?? "Revisa la lista.", "error");
            else fallo(err);
            await refrescar().catch(() => undefined);
          }
        });
      });

      pintarResumen();
      vaciar(
        cuerpo,
        h("label", { clase: "casilla rifa-anteriores-todas" }, todas, "Elegir todas"),
        h("div", { clase: "rifa-anteriores-lista", role: "list" }, renglones),
        h("div", { clase: "rifa-anteriores-pie" }, resumen, boton),
      );
    }

    return caja;
  }

  // ---------------------------------------------------------- compradores
  /** Abre el mensaje para esa persona. null = no hay a dónde o qué escribirle. */
  function botonEscribir(r: Rifa, p: Participante): HTMLElement | null {
    if (!p.telefono || !mensajesPosibles(r, p.boletos, compras, p.sinCuenta).length) return null;
    return h("button", { type: "button", clase: "boton-wa", title: "Escribirle por WhatsApp", "aria-label": `Escribirle a ${p.nombre}`, al: { click: () => void escribirA(r, p) } }, iconoWhatsApp());
  }

  async function escribirA(r: Rifa, p: Participante, tipo?: TipoMensajeRifa) {
    const x = await escribirle({ rifa: r, participante: p, boletos: p.boletos, compras, registro, tipo });
    if (x.cambio) await refrescar().catch(fallo);
  }

  /** Uno por uno: a quiénes todavía no les mandas cada mensaje. Tú das enviar en cada chat. */
  function seccionEscribirles(r: Rifa, personas: Participante[]): HTMLElement | null {
    const reg = registro;
    if (!reg || r.estado === "cancelada") return null;
    const tipos = (["recordatorio_pago", "confirmacion", "aviso_sorteo", "seguimiento", "cuenta"] as const)
      .map((tipo) => ({ tipo, faltan: faltanPorEscribir(r, tipo, personas, compras, reg) }))
      .filter((x) => x.faltan.length);
    if (!tipos.length) return null;
    const empezar = async (tipo: TipoMensajeRifa, faltan: Participante[]) => {
      let cambio = false;
      let chat: ChatPorAbrir | null = null;
      for (const [i, p] of faltan.entries()) {
        const x: ResultadoDeMensaje = await escribirle({ rifa: r, participante: p, boletos: p.boletos, compras, registro: reg, tipo, avance: `${i + 1} de ${faltan.length}`, haySiguiente: i + 1 < faltan.length, chat });
        cambio ||= x.cambio;
        chat = x.chat;
        if (!x.seguir) break;
      }
      if (cambio) await refrescar().catch(fallo);
    };
    return h(
      "section",
      { clase: "panel" },
      h("h2", null, "Escribirles uno por uno"),
      h("p", { clase: "panel-ayuda" }, "Se abre WhatsApp con el mensaje ya escrito y tú lo envías. Aquí queda a quién le falta."),
      h("div", { clase: "chips-forma rifa-escribirles" }, tipos.map((x) => h("button", { type: "button", clase: "chip-forma", al: { click: () => void empezar(x.tipo, x.faltan) } }, `${NOMBRE_MENSAJE[x.tipo]} (${x.faltan.length})`))),
    );
  }

  function seccionCompradores(r: Rifa, b: BoletoRifa[]): HTMLElement {
    const personas = participantes({ rifas: [r], boletos: b }, compras, estado.clientes);
    const porPagar = (p: Participante) => p.boletos.filter((x) => !x.pagado).length;
    const lista = [...personas].sort((x, y) => porPagar(y) - porPagar(x));
    if (!lista.length) {
      return h("div", { clase: "vacio" }, h("p", null, "Nadie ha apartado números todavía."), h("p", { clase: "panel-ayuda" }, "Ve a la pestaña Boletos y toca los números para apartarlos."));
    }
    const abiertaR = r.estado === "abierta";
    return h(
      "div",
      { clase: "rifa-compradores" },
      kpis(r, b),
      seccionEscribirles(r, personas),
      h(
        "div",
        { clase: "lista", role: "list" },
        lista.map((c) => {
          const suyos = c.boletos;
          const enviado = registro ? ultimoEnviado(mensajesDe(c, registro.mensajes).filter((m) => m.rifaId === r.id)) : null;
          const sinPagar = suyos.filter((x) => !x.pagado).map((x) => x.numero);
          const participan = repartirParticipacion(suyos, compras).participa.length;
          const chip = (x: BoletoRifa) => h("span", { clase: `rifa-chip ${r.ganador === x.numero ? "ganador" : x.pagado ? "pagado" : "apartado"}` }, fmtNumero(x.numero, r.boletos));
          return h(
            "article",
            { clase: "rifa-comprador", role: "listitem" },
            h(
              "div",
              { clase: "rifa-comprador-texto" },
              h("p", { clase: "renglon-titulo" }, h("a", { clase: "enlace-suave", href: rutaDeParticipante(c.clave) }, c.nombre)),
              h("p", { clase: "renglon-detalle" }, `${suyos.length} ${suyos.length === 1 ? "boleto" : "boletos"} · ${c.telefono ?? "sin WhatsApp"}${enviado ? ` · ${NOMBRE_MENSAJE[enviado.tipo].toLowerCase()}: enviado el ${fechaCorta.format(new Date(enviado.enviadoEn!))}` : ""}`),
              r.automatica
                ? h(
                    "ul",
                    { clase: "rifa-comprador-compras" },
                    suyos.map((x) => h("li", null, chip(x), h("span", null, queCompro(r, x)))),
                  )
                : h("p", { clase: "rifa-comprador-numeros" }, suyos.map(chip)),
            ),
            h(
              "div",
              { clase: "rifa-comprador-acciones" },
              // en las automáticas el boleto es gratis: lo que importa es si ya entra al sorteo
              r.automatica
                ? h("p", { clase: `rifa-comprador-debe${suyos.length > participan ? " debe" : ""}` }, participan === suyos.length ? "Participa" : participan ? `Participan ${participan} de ${suyos.length}` : "Aún no participa")
                : h("p", { clase: `rifa-comprador-debe${sinPagar.length ? " debe" : ""}` }, sinPagar.length ? `Debe ${fmtPesos(sinPagar.length * r.precioBoleto)}` : "Pagado"),
              botonEscribir(r, c),
              abiertaR && sinPagar.length
                ? h(
                    "button",
                    {
                      type: "button",
                      clase: "boton boton-primario boton-chico",
                      al: {
                        click: (e) =>
                          void conBotonOcupado(e.currentTarget as HTMLButtonElement, "Guardando…", async () => {
                            try {
                              await servicios.rifas.cobrar(r.id, sinPagar);
                              avisar(`Cobrado: ${c.nombre}.`, "exito");
                              await refrescar();
                            } catch (err) {
                              fallo(err);
                            }
                          }),
                      },
                    },
                    sinPagar.length === 1 ? "Ya pagó" : `Pagó los ${sinPagar.length}`,
                  )
                : null,
            ),
          );
        }),
      ),
    );
  }

  // ---------------------------------------------------------- sorteo
  /** Ya sorteada: abre otra igual (mismo premio, boletos y tipo) para seguir. */
  function botonSiguiente(r: Rifa): HTMLElement | null {
    if (r.automatica && datos.rifas.some((x) => x.automatica === r.automatica && x.estado === "abierta")) return null;
    const boton: HTMLButtonElement = h("button", { type: "button", clase: "boton boton-fantasma rifa-siguiente" }, "Abrir la siguiente igual");
    boton.addEventListener("click", () =>
      void conBotonOcupado(boton, "Abriendo…", async () => {
        try {
          const id = await servicios.rifas.guardar(rifaSiguiente(r));
          avisar(r.automatica ? `Lista: las próximas ventas de ${NOMBRE_TIPO_AUTOMATICA[r.automatica].plural} entran a la nueva rifa.` : "Rifa creada.", "exito");
          await cargar();
          abrir(id);
        } catch (e) {
          fallo(e);
        }
      }),
    );
    return boton;
  }

  /** Lo que sigue después de sortear. Lo marcas tú: abrir WhatsApp no significa que el mensaje se mandó. */
  function seccionSeguimiento(r: Rifa): HTMLElement {
    const paso = (clave: "avisado" | "entregado", fecha: string | null, pendiente: string, hecho: string, marcar: string) => {
      const boton: HTMLButtonElement = h("button", { type: "button", clase: `boton boton-chico ${fecha ? "boton-fantasma" : "boton-primario"}` }, fecha ? "Quitar marca" : marcar);
      boton.addEventListener("click", () =>
        void conBotonOcupado(boton, "Guardando…", async () => {
          try {
            await servicios.rifas.marcarGanador(r.id, clave, fecha === null);
            avisar(fecha ? "Marca quitada." : `${hecho}.`, "exito");
            await refrescar();
          } catch (e) {
            fallo(e);
          }
        }),
      );
      return h("li", { clase: fecha ? "hecho" : "" }, h("span", null, fecha ? `✓ ${hecho}` : pendiente, fecha ? h("span", { clase: "renglon-detalle" }, ` · ${fechaCorta.format(new Date(fecha))}`) : null), boton);
    };
    return h(
      "section",
      { clase: "panel" },
      h("h2", null, "Después del sorteo"),
      h(
        "ul",
        { clase: "rifa-seguimiento" },
        paso("avisado", r.ganadorAvisadoEn, "Avisarle a quien ganó", "Ya le avisaste", "Ya le avisé"),
        paso("entregado", r.premioEntregadoEn, "Entregar el premio", "Premio entregado", "Ya lo entregué"),
      ),
    );
  }

  /** Qué pasó en el sorteo, tal como lo guardó la base. */
  function seccionActa(r: Rifa): HTMLElement {
    if (!acta) return h("section", { clase: "panel" }, h("h2", null, "Acta del sorteo"), h("p", { clase: "panel-ayuda" }, "No se encontró el acta de esta rifa. Recarga la página; si sigue igual, se sorteó antes de que existieran las actas."));
    const a = acta;
    const dato = (nombre: string, valor: string) => h("div", null, h("dt", null, nombre), h("dd", null, valor));
    const descargar = () => {
      const url = URL.createObjectURL(new Blob([textoActa(a)], { type: "text/plain;charset=utf-8" }));
      const enlace = h("a", { href: url, download: `acta-rifa-${r.id}.txt` });
      document.body.append(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    return h(
      "section",
      { clase: "panel" },
      h("h2", null, "Acta del sorteo"),
      h("p", { clase: "panel-ayuda" }, "La guardó la base al momento de sortear. Nadie puede cambiarla ni borrarla."),
      h(
        "dl",
        { clase: "rifa-acta" },
        dato("Cuándo", fmtHoraDelSorteo(a.sorteadoEn)),
        dato("Cómo", a.modalidad === "azar" ? "Al azar, en la base de datos" : `Por fuera: ${a.evidencia ?? ""}`),
        dato("Participaron", `${a.participantes.length} de ${a.boletos} números`),
        dato("No participaron", a.fuera.length ? a.fuera.map((x) => fmtNumero(x.numero, a.boletos)).join(", ") : "Ninguno se quedó fuera"),
        a.hechoPor ? dato("Quién sorteó", a.hechoPor) : null,
      ),
      h("button", { type: "button", clase: "boton boton-fantasma", al: { click: descargar } }, "Descargar acta"),
    );
  }

  function seccionSorteo(r: Rifa, b: BoletoRifa[]): HTMLElement {
    const pagados = b.filter((x) => x.pagado);
    const reparto = repartirParticipacion(b, compras);
    const entran = reparto.participa;
    const noEntran = textoNoParticipan(reparto);

    if (r.estado === "cancelada") {
      return h(
        "section",
        { clase: "panel rifa-ganador" },
        h("p", { clase: "tarjeta-titulo" }, "Rifa cancelada"),
        h("p", { clase: "rifa-ganador-nombre" }, "No hubo ganador"),
        h("p", { clase: "panel-ayuda" }, `Motivo: ${r.cancelacionMotivo ?? "sin motivo"}.`),
        botonSiguiente(r),
      );
    }

    if (r.estado === "sorteada" && r.ganador !== null) {
      const g = b.find((x) => x.numero === r.ganador);
      const quienGano = g ? participantes({ rifas: [r], boletos: b }, compras, estado.clientes).find((p) => p.clave === claveDe(g, compras)) : undefined;
      return h(
        "div",
        { clase: "rifa-sorteo" },
        h(
          "section",
          { clase: "panel rifa-ganador" },
          h("p", { clase: "tarjeta-titulo" }, "Número ganador"),
          h("p", { clase: "rifa-ganador-numero" }, fmtNumero(r.ganador, r.boletos)),
          h("p", { clase: "rifa-ganador-nombre" }, g?.nombre ?? "—"),
          h("p", { clase: "renglon-detalle" }, [quienGano?.telefono ?? "sin WhatsApp", r.premio].join(" · ")),
          g && detalleCompra(r, g),
          quienGano?.telefono ? h("button", { type: "button", clase: "boton boton-primario boton-con-icono", al: { click: () => void escribirA(r, quienGano, "ganador") } }, iconoWhatsApp(), "Avisarle que ganó") : null,
          botonSiguiente(r),
        ),
        seccionSeguimiento(r),
        seccionActa(r),
      );
    }

    const pantalla = h("p", { clase: "rifa-ganador-numero rifa-girando" }, "?");
    const quien = h("p", { clase: "rifa-ganador-nombre" });
    const numeroFuera = h("input", { type: "number", inputmode: "numeric", min: 1, max: r.boletos, step: "1", placeholder: "Ej. 27" });
    const deDonde = h("input", { type: "text", maxlength: 500, placeholder: "Lotería Nacional del 24 de diciembre" });

    async function sortear(numero: number | null, boton: HTMLButtonElement) {
      const texto = numero === null
        ? `Se escoge al azar uno de los ${entran.length} boletos que participan.${noEntran ? ` ${noEntran}` : ""} Después ya no se pueden mover los boletos.`
        : `Registras el ${fmtNumero(numero, r.boletos)} como ganador. Después ya no se pueden mover los boletos.`;
      if (!(await confirmar({ titulo: "¿Sortear ahora?", texto, aceptar: numero === null ? "Sortear" : "Registrar ganador" }))) return;
      await conBotonOcupado(boton, "Sorteando…", async () => {
        try {
          const ganador = await servicios.rifas.sortear(r, b, numero, compras, deDonde.value);
          // unos segundos de números pasando, para el en vivo
          if (numero === null) await girar(ganador);
          const g = b.find((x) => x.numero === ganador);
          pantalla.textContent = fmtNumero(ganador, r.boletos);
          pantalla.classList.remove("rifa-girando");
          quien.textContent = g ? `¡${g.nombre}!` : "";
          avisar(`Ganó el ${fmtNumero(ganador, r.boletos)}.`, "exito");
          setTimeout(() => void refrescar().catch(fallo), 3500);
        } catch (err) {
          if (err instanceof ErrorDeValidacion) marcarErrores(raiz, err.problemas);
          else fallo(err);
        }
      });
    }

    function girar(ganador: number): Promise<void> {
      const numeros = entran.map((x) => x.numero);
      pantalla.classList.add("rifa-girando");
      return new Promise((listo) => {
        let paso = 0;
        const total = 28;
        const siguiente = () => {
          paso++;
          const n = paso >= total ? ganador : numeros[Math.floor(Math.random() * numeros.length)]!;
          pantalla.textContent = fmtNumero(n, r.boletos);
          if (paso >= total) return listo();
          // cada vez más lento, como una tómbola
          setTimeout(siguiente, 50 + paso * paso * 0.45);
        };
        siguiente();
      });
    }

    const botonAzar = h("button", { type: "button", clase: "boton boton-primario boton-grande", disabled: entran.length === 0, al: { click: (e) => void sortear(null, e.currentTarget as HTMLButtonElement) } }, "🎲 Sortear al azar");
    const botonFuera = h(
      "button",
      {
        type: "button",
        clase: "boton boton-fantasma",
        disabled: entran.length === 0,
        al: {
          click: (e) => {
            const n = leer(numeroFuera.value);
            if (!Number.isInteger(n)) return marcarErrores(raiz, [{ campo: "numeroGanador", mensaje: "Escribe el número que salió." }]);
            void sortear(n, e.currentTarget as HTMLButtonElement);
          },
        },
      },
      "Registrar ganador",
    );
    return h(
      "div",
      { clase: "rifa-sorteo" },
      h(
        "section",
        { clase: "panel rifa-ganador", dataset: { campo: "sorteo" } },
        h("p", { clase: "tarjeta-titulo" }, "Sorteo"),
        pantalla,
        quien,
        h(
          "p",
          { clase: "panel-ayuda" },
          pagados.length === 0
            ? "Todavía no hay boletos pagados. Solo entran al sorteo los pagados."
            : `${entran.length === 1 ? "Entra 1 boleto" : `Entran ${entran.length} boletos`}.${noEntran ? ` ${noEntran}` : ""}`,
        ),
        botonAzar,
        h("p", { clase: "campo-error", role: "alert" }),
      ),
      h(
        "section",
        { clase: "panel panel-angosto" },
        h("h2", null, "¿Sorteaste por fuera?"),
        h("p", { clase: "panel-ayuda" }, "Si usaste la Lotería Nacional, una tómbola o una app en vivo, escribe el número que salió y de dónde. Las dos cosas quedan en el acta."),
        h("div", { clase: "rifa-fuera" }, campo("Número ganador", numeroFuera, { nombre: "numeroGanador" }), campo("¿De dónde salió?", deDonde, { nombre: "evidencia" }), botonFuera),
      ),
    );
  }

  // ---------------------------------------------------------- datos
  function seccionDatos(r: Rifa, b: BoletoRifa[]): HTMLElement {
    const accion = (texto: string, clase: string, hacer: () => Promise<void>) => {
      const boton: HTMLButtonElement = h("button", { type: "button", clase: `boton ${clase}` }, texto);
      boton.addEventListener("click", () => void hacer().catch(fallo));
      return boton;
    };
    const seccion = (titulo: string, ayuda: string, boton: HTMLElement) =>
      h("section", { clase: "panel panel-angosto" }, h("h2", null, titulo), h("p", { clase: "panel-ayuda" }, ayuda), h("div", null, boton));

    if (r.estado !== "abierta") {
      const archivada = r.archivadaEn !== null;
      return h(
        "div",
        { clase: "rifa-datos" },
        h("p", { clase: "panel-ayuda" }, r.estado === "cancelada" ? `Esta rifa se canceló (${r.cancelacionMotivo ?? "sin motivo"}), así que sus datos ya no cambian.` : "Esta rifa ya se sorteó, así que sus datos ya no cambian."),
        seccion(
          archivada ? "Rifa archivada" : "Archivar la rifa",
          archivada ? "Está guardada con todos sus boletos. Puedes regresarla a la lista." : "Sale de la lista, pero se guarda con sus boletos y su acta. La encuentras abajo, en «Archivadas».",
          accion(archivada ? "Regresar a la lista" : "Archivar", "boton-fantasma", async () => {
            await servicios.rifas.archivar(r.id, !archivada);
            avisar(archivada ? "La rifa regresó a la lista." : "Rifa archivada.", "exito");
            navegar("#/rifas");
          }),
        ),
        historial(r),
      );
    }

    const pagados = b.filter((x) => x.pagado).length;
    const cerrar = b.length
      ? seccion(
          "Cancelar la rifa",
          "Se cierra sin ganador. Sus boletos quedan guardados y no se puede deshacer.",
          accion("Cancelar rifa", "boton-peligro", async () => {
            const devolver = !r.automatica && pagados ? ` Hay ${pagados === 1 ? "1 boleto pagado" : `${pagados} boletos pagados`}: te toca devolver ${fmtPesos(pagados * r.precioBoleto)}.` : "";
            const motivo = await pedirMotivo({
              titulo: `¿Cancelar "${r.nombre}"?`,
              texto: `Tiene ${b.length === 1 ? "1 boleto" : `${b.length} boletos`} y ya no se podrá sortear.${devolver}${r.automatica ? " Esas ventas podrán entrar a la siguiente rifa." : ""}`,
              aceptar: "Cancelar rifa",
              ejemplo: "Cambió el premio",
            });
            if (motivo === null) return;
            await servicios.rifas.cancelar(r.id, motivo);
            avisar("Rifa cancelada.", "exito");
            await refrescar();
          }),
        )
      : seccion(
          "Borrar la rifa",
          "Todavía no tiene boletos, así que se puede borrar.",
          accion("Borrar rifa", "boton-peligro", async () => {
            if (!(await confirmar({ titulo: `¿Borrar "${r.nombre}"?`, texto: "No tiene boletos apartados.", aceptar: "Borrar", peligro: true }))) return;
            await servicios.rifas.borrar(r.id);
            avisar("Rifa borrada.", "exito");
            navegar("#/rifas");
          }),
        );
    return h("div", { clase: "rifa-datos" }, formularioRifa(aEditable(r), b, () => void refrescar().catch(fallo)), historial(r), cerrar);
  }

  /** La bitácora: se lee al abrirla. */
  function historial(r: Rifa): HTMLElement {
    const lista = h("ul", { clase: "rifa-historial" });
    const caja = h("details", { clase: "panel rifa-historial-caja" }, h("summary", null, "Historial de la rifa"), lista);
    caja.addEventListener("toggle", () => {
      if (!caja.open || lista.childElementCount) return;
      vaciar(lista, h("li", null, "Cargando…"));
      servicios.rifas
        .historial(r.id)
        .then((eventos) =>
          vaciar(
            lista,
            ...(eventos.length
              ? eventos.map((e) => h("li", null, h("span", null, textoEvento(e, r.boletos)), h("time", { datetime: e.creadoEn }, fmtHoraDelSorteo(e.creadoEn))))
              : [h("li", null, "Todavía no hay movimientos anotados.")]),
          ),
        )
        .catch((e) => {
          vaciar(lista);
          caja.open = false;
          fallo(e);
        });
    });
    return caja;
  }

  return raiz;
}
