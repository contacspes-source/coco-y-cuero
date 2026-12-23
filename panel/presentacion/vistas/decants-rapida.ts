/**
 * Decants → Venta rápida: para el tianguis, cuando hay fila.
 *
 *   Toca el tamaño en la tarjeta del perfume (se agrega a la venta) y
 *   luego "Efectivo" o "Transferencia": queda registrada. Sin pasos ni
 *   confirmación; si te equivocas, "Deshacer" la borra y regresa los
 *   decants a la venta para corregirla.
 *
 * Solo salen los perfumes con frasco abierto, primero los que más se
 * venden. "＋ Frasco" agrega la botella completa a la misma venta (al
 * buscar salen también las botellas sin frasco abierto): cada botella se
 * registra como venta normal, descuenta su pieza y da boleto en la rifa
 * de botellas; los decants, en la de decants. El precio de cada decant se puede cambiar a mano (descuento).
 * "Fiado con anticipo · nota" (plegado) guarda lo que dejó a cuenta y
 * una nota interna: antes eso estaba en la pestaña "Con detalle".
 */
import type { ClienteAdmin, FormaPago, FrascoDecant, LineaDecant, NuevaVentaDecants, Rifa } from "../../../compartido/tipos";
import { sinAcentos } from "../../../compartido/texto";
import { clienteMostrador, opcionesDeCliente, opcionesDePerfume, puedeCrearCliente, type PresentacionElegible } from "../../negocio/busqueda";
import { diaMexico, fmtMl, frascoAbierto, mlEnVenta, precioDecant, precioFinalDecant, tamanosActivos, totalDecants, validarVentaDecants } from "../../negocio/decants";
import { masVendidos, ventasDecant } from "../../negocio/decants-estadisticas";
import { ErrorDeValidacion, esDeSesion, mensajeDe } from "../../negocio/errores";
import { armarEtiqueta, tamanoEtiqueta, type TextoEtiqueta } from "../../negocio/etiquetas";
import { problemasPorRifa } from "../../negocio/rifas";
import { FORMAS_PAGO, validarVentaRapida, type ClienteDeVenta } from "../../negocio/ventas";
import { planDeCobro, problemasDeBotellas, type DatosDeCobro } from "../../negocio/venta-con-botellas";
import { crearBuscador } from "../buscador";
import { compartirEtiqueta, imprimirEtiqueta, imprimirVarias, logoDeMarca, nombreDeEtiqueta, preferencias } from "../etiqueta";
import { estado, recargar, recargarDecants, recargarVentas, servicios } from "../estado";
import { avisoRifa, cargarRifaAbierta, casillaSinRifa, darBoletoDeVenta } from "../rifa-en-venta";
import { avisar, conBotonOcupado, fmtPesos, h, marcarErrores, vaciar } from "../ui";
import { barraFrasco } from "../abrir-frasco";
import { miniatura } from "./catalogo";
import { pantallaTransferencia } from "./transferencia";
import "../../decants-rapida.css";
import { avisoQrDeVenta } from "../qr-cuenta";
import { avisoDeRegalo, avisoDeSellos } from "../sellos";

interface Renglon {
  linea: LineaDecant;
  p: PresentacionElegible;
}

/** Un frasco completo (sellado) en la misma venta que los decants. */
interface RenglonBotella {
  p: PresentacionElegible;
  precio: number;
}

export function seccionVentaRapida(op: {
  alSesionVencida: () => void;
  /** se registró o deshizo una venta: los frascos cambiaron */
  alCambiarFrascos: () => void;
  /** "＋ Abrir frasco" (con lo que estabas buscando) */
  irAFrascos: (texto?: string) => void;
  irAVentas: () => void;
}): HTMLElement {
  const ticket: Renglon[] = [];
  const botellas: RenglonBotella[] = [];
  let cliente: ClienteDeVenta = { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null };
  let rifaAbierta: Rifa | null = null;
  // la rifa de botellas: cada frasco completo da un boleto ahí, no en la de decants
  let rifaBotellas: { rifa: Rifa; libres: number } | null = null;
  // "No entra a la rifa" (sin WhatsApp o no quiere): como si no hubiera rifa
  const sinRifa = casillaSinRifa((marcada) => {
    if (marcada && cliente.tipo === "existente" && !cliente.id) cliente = { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null };
    if (!marcada && cliente.tipo === "mostrador") cliente = { tipo: "existente", id: null };
    pintarCliente();
  });
  const rifaVigente = () => (sinRifa.marcada() ? null : rifaAbierta);
  const rifaBotellasVigente = () => (sinRifa.marcada() ? null : rifaBotellas?.rifa ?? null);
  /** Las rifas que piden los datos del cliente con lo que lleva esta venta. */
  const rifasQueAplican = () => [
    ...(ticket.length || !botellas.length ? [rifaVigente()] : []),
    ...(botellas.length ? [rifaBotellasVigente()] : []),
  ].filter((r): r is Rifa => r !== null);
  const vacia = () => !ticket.length && !botellas.length;
  let ocupado = false;

  const presentaciones = () => new Map(opcionesDePerfume(estado.perfumes).map((o) => [o.dato.presentacionId, o.dato]));
  const frascoDe = (id: number) => frascoAbierto(estado.decants, id);
  const lineas = () => ticket.map((r) => r.linea);

  // ------------------------------------------------------------ perfumes
  const filtro = h("input", { type: "search", clase: "rapida-filtro", placeholder: "Filtrar: khamrah, asad…", autocomplete: "off", autocapitalize: "off", spellcheck: false, "aria-label": "Filtrar perfumes" });
  const rejilla = h("div", { clase: "rapida-rejilla" });
  filtro.addEventListener("input", pintarRejilla);

  function pintarRejilla() {
    const mapa = presentaciones();
    const populares = masVendidos(estado.pedidos, new Date());
    const texto = sinAcentos(filtro.value.trim().toLowerCase());
    const tamanos = tamanosActivos(estado.decants);
    const items = estado.decants.frascos
      .map((f) => ({ f, p: mapa.get(f.presentacionId) }))
      .filter((x): x is { f: FrascoDecant; p: PresentacionElegible } => !!x.p)
      .filter((x) => !texto || sinAcentos(`${x.p.marca} ${x.p.nombre}`.toLowerCase()).includes(texto))
      .sort((a, b) => (populares.get(b.p.presentacionId) ?? 0) - (populares.get(a.p.presentacionId) ?? 0) || `${a.p.marca} ${a.p.nombre}`.localeCompare(`${b.p.marca} ${b.p.nombre}`));

    const tarjetas = items.map(({ f, p }) => {
      const apartados = mlEnVenta(lineas(), p.presentacionId);
      const enTicket = ticket.filter((r) => r.p.presentacionId === p.presentacionId).length + botellas.filter((b) => b.p.presentacionId === p.presentacionId).length;
      const botones = tamanos.map((t) => {
        const precio = precioDecant(estado.decants, { perfumeId: p.perfumeId, precio: p.precio, ml: p.ml }, t.ml).precio;
        const alcanza = f.sinMedir || t.ml + apartados <= f.mlRestante + 1e-9;
        return h(
          "button",
          {
            type: "button",
            clase: "rapida-tam",
            disabled: !alcanza || !(precio > 0),
            "aria-label": `Agregar ${p.nombre} de ${t.ml} ml, ${fmtPesos(precio)}`,
            al: { click: () => agregar(p, t.ml, precio) },
          },
          h("span", { clase: "rapida-tam-ml" }, `${t.ml} ml`),
          h("span", { clase: "rapida-tam-precio" }, !alcanza ? "no alcanza" : precio > 0 ? fmtPesos(precio) : "sin precio"),
        );
      });
      return h(
        "article",
        { clase: `rapida-tarjeta${enTicket ? " en-venta" : ""}` },
        enTicket ? h("span", { clase: "rapida-cuenta", "aria-label": `${enTicket} en esta venta` }, `×${enTicket}`) : null,
        // el frasco en grande para reconocerlo de un vistazo (sin fondo blanco)
        h("div", { clase: "rapida-frasco", "aria-hidden": "true" }, miniatura(p.imagenUrl, "", "rapida-foto")),
        h(
          "div",
          { clase: "rapida-cabeza" },
          h(
            "div",
            { clase: "rapida-nombre" },
            h("span", { clase: "rapida-marca" }, p.marca),
            h("strong", null, nombreDeEtiqueta(p.perfumeId, p.nombre)),
            f.sinMedir ? h("span", { clase: "ac-detalle" }, `colección · ${fmtMl(f.mlVendido)} vendidos`) : h("span", { clase: "ac-detalle" }, `quedan ${fmtMl(Math.max(0, f.mlRestante - apartados))}`),
          ),
        ),
        f.sinMedir ? null : barraFrasco(f, p.ml),
        h("div", { clase: "rapida-tams" }, ...botones),
        // los de tu colección no se venden como botella
        estado.decants.coleccion?.includes(p.perfumeId) ? null : botonFrasco(p),
      );
    });

    // al buscar, también las botellas del catálogo que no tienen frasco abierto
    const conFrasco = new Set(items.map((x) => x.p.presentacionId));
    const soloBotella = texto
      ? opcionesDePerfume(estado.perfumes)
          .map((o) => o.dato)
          .filter((p) => !conFrasco.has(p.presentacionId) && p.precio > 0 && sinAcentos(`${p.marca} ${p.nombre}`.toLowerCase()).includes(texto))
          // primero los que tienes en existencia
          .sort((a, b) => Number((b.existencia ?? 0) > 0) - Number((a.existencia ?? 0) > 0))
          .slice(0, 12)
      : [];
    const tarjetasBotella = soloBotella.map((p) => {
      const enTicket = botellas.filter((b) => b.p.presentacionId === p.presentacionId).length;
      return h(
        "article",
        { clase: `rapida-tarjeta rapida-solo-botella${enTicket ? " en-venta" : ""}` },
        enTicket ? h("span", { clase: "rapida-cuenta", "aria-label": `${enTicket} en esta venta` }, `×${enTicket}`) : null,
        h("div", { clase: "rapida-frasco", "aria-hidden": "true" }, miniatura(p.imagenUrl, "", "rapida-foto")),
        h("div", { clase: "rapida-cabeza" }, h("div", { clase: "rapida-nombre" }, h("span", { clase: "rapida-marca" }, p.marca), h("strong", null, p.nombre), h("span", { clase: "ac-detalle" }, "sin frasco abierto"))),
        botonFrasco(p),
      );
    });

    const abrir = h(
      "button",
      { type: "button", clase: "rapida-tarjeta rapida-abrir", al: { click: () => op.irAFrascos(filtro.value.trim()) } },
      h("span", { clase: "rapida-abrir-mas" }, "＋"),
      h("span", null, texto && !items.length ? `Abrir frasco de «${filtro.value.trim()}»` : "Abrir otro frasco"),
    );
    if (!estado.decants.frascos.length) {
      vaciar(rejilla, h("p", { clase: "campo-ayuda rapida-vacio" }, "Aún no hay frascos abiertos. Abre uno para empezar a vender."), abrir);
    } else {
      vaciar(rejilla, ...tarjetas, ...tarjetasBotella, abrir);
    }
  }

  /** "＋ Frasco 100 ml · $1,450": la botella completa a la venta, de un toque. */
  function botonFrasco(p: PresentacionElegible): HTMLElement | null {
    if (!(p.precio > 0)) return null;
    const enVenta = botellas.filter((b) => b.p.presentacionId === p.presentacionId).length;
    const piezas = p.existencia === null ? null : p.existencia - enVenta;
    return h(
      "button",
      {
        type: "button",
        clase: "rapida-frasco-boton",
        "aria-label": `Agregar el frasco completo de ${p.nombre} (${fmtMl(p.ml)}), ${fmtPesos(p.precio)}`,
        al: { click: () => agregarBotella(p) },
      },
      h("span", { clase: "rapida-frasco-txt" }, h("span", { "aria-hidden": "true" }, "＋ "), `Frasco ${fmtMl(p.ml)}`),
      h("strong", null, fmtPesos(p.precio)),
      piezas === null ? null : h("span", { clase: `rapida-frasco-piezas${piezas <= 0 ? " sin" : ""}` }, piezas <= 0 ? "sin piezas" : `${piezas} ${piezas === 1 ? "pieza" : "piezas"}`),
    );
  }

  function agregarBotella(p: PresentacionElegible) {
    exito.hidden = true; // empieza otra venta
    botellas.push({ p, precio: p.precio });
    // con rifa de botellas abierta se piden los datos del cliente para su boleto
    if (rifaBotellasVigente() && cliente.tipo === "mostrador") cliente = { tipo: "existente", id: null };
    pintarRejilla();
    pintarTicket();
    pintarRifa();
    pintarCliente();
  }

  function agregar(p: PresentacionElegible, ml: number, precio: number) {
    exito.hidden = true; // empieza otra venta
    ticket.push({ p, linea: { presentacionId: p.presentacionId, ml, precioLista: precio, descuento: 0, recordarPrecio: false } });
    if (rifaVigente() && cliente.tipo === "mostrador") cliente = { tipo: "existente", id: null };
    pintarRejilla();
    pintarTicket();
    pintarRifa();
    pintarCliente();
  }

  // ------------------------------------------------------------ cliente
  const nombreNuevo = h("input", { maxlength: 80, autocomplete: "off", autocapitalize: "words", placeholder: "Nombre" });
  const telNuevo = h("input", { type: "tel", inputmode: "tel", maxlength: 16, placeholder: "WhatsApp, 10 dígitos", autocomplete: "off" });
  nombreNuevo.addEventListener("input", () => { if (cliente.tipo === "nuevo") cliente.nombre = nombreNuevo.value; });
  telNuevo.addEventListener("input", () => { if (cliente.tipo === "nuevo") cliente.telefono = telNuevo.value; });
  const buscaCliente = crearBuscador<ClienteAdmin>({
    placeholder: "Nombre o teléfono del cliente…",
    fuente: () => opcionesDeCliente(estado.clientes),
    sinResultados: "Nadie con ese nombre todavía.",
    extra: (texto) =>
      puedeCrearCliente(texto, estado.clientes)
        ? { titulo: `Nuevo cliente: «${texto.trim()}»`, detalle: "Se da de alta al cobrar", al: () => { cliente = { tipo: "nuevo", nombre: texto.trim(), telefono: "" }; nombreNuevo.value = texto.trim(); telNuevo.value = ""; pintarCliente(); setTimeout(() => telNuevo.focus(), 0); } }
        : null,
    alElegir: (o) => {
      if (o) cliente = { tipo: "existente", id: o.dato.id };
      else if (cliente.tipo === "existente") cliente = { tipo: "existente", id: null };
      pintarCliente();
    },
  });
  const cajaRifa = h("div");
  // si el cliente elegido ya ganó un decant, se le entrega desde aquí
  const cajaRegalo = h("div");
  let regaloDe: number | null = null;
  function pintarRegalo() {
    const id = cliente.tipo === "existente" ? cliente.id : null;
    if (id === regaloDe) return;
    regaloDe = id;
    vaciar(cajaRegalo);
    if (!id) return;
    void avisoDeRegalo(id, {
      alSesionVencida: op.alSesionVencida,
      alEntregar: () => {
        regaloDe = null;
        pintarRegalo();
        op.alCambiarFrascos();
        pintarRejilla();
        void recargarVentas().then(pintarHoy, () => {});
      },
    }).then((a) => { if (a && regaloDe === id) vaciar(cajaRegalo, a); });
  }
  const cajaMostrador = h(
    "div",
    { clase: "rapida-mostrador" },
    h("span", null, "Cliente: ", h("strong", null, "sin datos")),
    h("button", { type: "button", clase: "enlace", al: { click: () => { cliente = { tipo: "existente", id: null }; pintarCliente(); setTimeout(() => buscaCliente.enfocar(), 0); } } }, "Poner nombre"),
  );
  const sinDatos = h("button", { type: "button", clase: "enlace", al: { click: () => { cliente = { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null }; buscaCliente.elegir(null); pintarCliente(); } } }, "Sin datos");
  const cajaBusca = h("div", { clase: "campo", dataset: { campo: "cliente" } }, buscaCliente.elemento, sinDatos, h("p", { clase: "campo-error", role: "alert" }));
  const cajaNuevo = h(
    "div",
    { clase: "rapida-nuevo" },
    h("div", { clase: "campo", dataset: { campo: "cliente-nombre" } }, nombreNuevo, h("p", { clase: "campo-error", role: "alert" })),
    h("div", { clase: "campo", dataset: { campo: "cliente-telefono" } }, telNuevo, h("p", { clase: "campo-error", role: "alert" })),
    h("button", { type: "button", clase: "enlace", al: { click: () => { cliente = { tipo: "existente", id: null }; pintarCliente(); } } }, "Buscar uno que ya existe"),
  );
  function pintarCliente() {
    sinDatos.hidden = rifasQueAplican().length > 0;
    cajaMostrador.hidden = cliente.tipo !== "mostrador";
    cajaBusca.hidden = cliente.tipo !== "existente";
    cajaNuevo.hidden = cliente.tipo !== "nuevo";
    pintarRegalo();
    pintarBotones();
  }
  function clienteInicial() {
    sinRifa.quitar();
    cliente = rifaAbierta ? { tipo: "existente", id: null } : { tipo: "mostrador", id: clienteMostrador(estado.clientes)?.id ?? null };
    buscaCliente.elegir(null);
    nombreNuevo.value = "";
    telNuevo.value = "";
  }
  let avisoDecants: { rifa: Rifa; libres: number } | null = null;
  /** El aviso de cada rifa que aplica (decants y/o botellas) y "No entra a la rifa". */
  function pintarRifa() {
    const avisos = [
      ...(avisoDecants && (ticket.length || !botellas.length) ? [avisoRifa(avisoDecants)] : []),
      ...(rifaBotellas && botellas.length ? [avisoRifa(rifaBotellas)] : []),
    ];
    vaciar(cajaRifa, ...avisos, ...(avisos.length ? [sinRifa.elemento] : []));
  }
  void cargarRifaAbierta("decant").then((a) => {
    rifaAbierta = a?.rifa ?? null;
    avisoDecants = a;
    if (!a) return;
    pintarRifa();
    if (cliente.tipo === "mostrador") cliente = { tipo: "existente", id: null };
    pintarCliente();
  });
  void cargarRifaAbierta("frasco").then((a) => {
    rifaBotellas = a;
    pintarRifa();
    if (a && botellas.length && cliente.tipo === "mostrador" && !sinRifa.marcada()) cliente = { tipo: "existente", id: null };
    pintarCliente();
  });

  // ------------------------------------------------------------ ticket
  const listaTicket = h("ul", { clase: "rapida-lineas" });
  const totalTxt = h("p", { clase: "rapida-total" });
  const errorGeneral = h("p", { clase: "campo-error", role: "alert" });
  const efectivo = h("button", { type: "button", clase: "boton boton-primario rapida-cobrar" }, "Efectivo");
  const transferencia = h("button", { type: "button", clase: "boton boton-primario rapida-cobrar" }, "Transferencia");
  const fiado = h("button", { type: "button", clase: "boton boton-fantasma boton-chico" }, "Me lo debe (fiado)");
  const vaciarBoton = h("button", { type: "button", clase: "enlace", al: { click: () => { ticket.length = 0; botellas.length = 0; pintarRejilla(); pintarTicket(); pintarRifa(); pintarCliente(); } } }, "Vaciar");
  efectivo.addEventListener("click", () => void cobrar("pagado", "efectivo", efectivo));
  transferencia.addEventListener("click", () => void cobrar("pagado", "transferencia", transferencia));
  fiado.addEventListener("click", () => void cobrar("fiado", Number(abono.value) > 0 ? formaAbono.value as FormaPago : null, fiado));
  // fiado con anticipo y nota interna: plegado para no estorbar
  const abono = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric", placeholder: "0", clase: "rapida-precio", "aria-label": "Anticipo" });
  const formaAbono = h("select", { "aria-label": "Cómo dejó el anticipo" }, h("option", { value: "efectivo" }, "Efectivo"), h("option", { value: "transferencia" }, "Transferencia"));
  const nota = h("textarea", { rows: 2, maxlength: 1000, placeholder: "Nota interna (solo la ves tú)" });
  const masOpciones = h(
    "details",
    { clase: "rapida-mas" },
    h("summary", null, "Fiado con anticipo · nota"),
    h("div", { clase: "campo rapida-anticipo", dataset: { campo: "abono" } }, h("label", null, "Si es fiado, ¿dejó algo a cuenta?"), h("div", { clase: "rapida-anticipo-fila" }, abono, formaAbono), h("p", { clase: "campo-error", role: "alert" })),
    nota,
  );
  abono.addEventListener("input", () => pintarBotones());
  // enseñarle la CLABE al cliente; al ver el comprobante, "Ya transfirió" registra la venta
  const verClabe = h("button", { type: "button", clase: "boton boton-fantasma boton-chico rapida-clabe" }, "Enseñar CLABE");
  verClabe.addEventListener("click", () =>
    pantallaTransferencia(totalVenta(), { alConfirmar: () => void cobrar("pagado", "transferencia", transferencia) }),
  );

  /** Decants + botellas (NaN si algún precio está vacío). */
  const totalVenta = () => (ticket.length ? totalDecants(lineas()) : 0) + botellas.reduce((s, b) => s + b.precio, 0);

  function pintarTicket() {
    vaciarBoton.hidden = vacia();
    // en el teléfono, sin nada en la venta queda solo una barrita abajo
    ticketCaja.classList.toggle("vacio", vacia());
    const renglonesBotella = botellas.map((b, i) => {
      const precio = h("input", { type: "number", min: 0, step: 10, inputmode: "numeric", value: String(b.precio), clase: "rapida-precio", "aria-label": `Precio del frasco de ${b.p.nombre}` });
      precio.addEventListener("input", () => {
        const v = Number(precio.value);
        b.precio = precio.value !== "" && Number.isFinite(v) ? v : Number.NaN;
        pintarBotones();
      });
      return h(
        "li",
        { clase: "rapida-linea-botella" },
        miniatura(b.p.imagenUrl, "", "rapida-linea-foto"),
        h("span", { clase: "rapida-linea-nombre" }, h("span", { clase: "rapida-chip-frasco" }, "Frasco"), h("strong", null, b.p.nombre), ` ${fmtMl(b.p.ml)}`),
        precio,
        h("button", { type: "button", clase: "rapida-quitar", "aria-label": `Quitar el frasco de ${b.p.nombre}`, al: { click: () => { botellas.splice(i, 1); pintarRejilla(); pintarTicket(); pintarRifa(); pintarCliente(); } } }, "×"),
      );
    });
    vaciar(
      listaTicket,
      ...renglonesBotella,
      ...(ticket.length || botellas.length
        ? ticket.map((r, i) => {
            const precio = h("input", { type: "number", min: 0, step: 5, inputmode: "numeric", value: String(precioFinalDecant(r.linea)), clase: "rapida-precio", "aria-label": `Precio de ${r.p.nombre}` });
            precio.addEventListener("input", () => {
              const v = Number(precio.value);
              r.linea = { ...r.linea, precioLista: Number.isFinite(v) ? v : Number.NaN, descuento: 0 };
              pintarBotones();
            });
            return h(
              "li",
              null,
              miniatura(r.p.imagenUrl, "", "rapida-linea-foto"),
              h("span", { clase: "rapida-linea-nombre" }, h("strong", null, nombreDeEtiqueta(r.p.perfumeId, r.p.nombre)), ` ${fmtMl(r.linea.ml)}`),
              precio,
              h("button", { type: "button", clase: "rapida-quitar", "aria-label": `Quitar ${r.p.nombre}`, al: { click: () => { ticket.splice(i, 1); pintarRejilla(); pintarTicket(); pintarRifa(); pintarCliente(); } } }, "×"),
            );
          })
        : [h("li", { clase: "rapida-ticket-vacio" }, "Toca un tamaño (5 ml, 10 ml) o «Frasco» en el perfume para agregarlo.")]),
    );
    errorGeneral.textContent = "";
    pintarBotones();
  }

  function pintarBotones() {
    const total = totalVenta();
    const hay = !vacia() && Number.isFinite(total) && total > 0;
    totalTxt.textContent = hay ? fmtPesos(total) : "$0";
    efectivo.disabled = transferencia.disabled = verClabe.disabled = !hay || ocupado;
    fiado.disabled = !hay || ocupado || cliente.tipo === "mostrador";
    fiado.title = cliente.tipo === "mostrador" ? "Para fiar pon el nombre del cliente" : "";
    const anticipo = Number(abono.value);
    fiado.textContent = anticipo > 0 && hay ? `Fiado · deja ${fmtPesos(anticipo)}` : "Me lo debe (fiado)";
    efectivo.textContent = hay ? `Efectivo · ${fmtPesos(total)}` : "Efectivo";
    transferencia.textContent = hay ? `Transferencia · ${fmtPesos(total)}` : "Transferencia";
  }

  // ------------------------------------------------------------ cobrar
  const exito = h("div", { clase: "rapida-exito", hidden: true, "aria-live": "polite" });

  async function cobrar(pago: "pagado" | "fiado", forma: FormaPago | null, boton: HTMLButtonElement) {
    if (ocupado || vacia()) return;
    marcarErrores(ticketCaja, []);
    errorGeneral.textContent = "";
    const anticipo = pago === "fiado" && abono.value !== "" ? Number(abono.value) : 0;
    const datosCobro: DatosDeCobro = {
      totalDecants: ticket.length ? totalDecants(lineas()) : 0,
      hayDecants: ticket.length > 0,
      botellas: botellas.map((b) => ({ presentacionId: b.p.presentacionId, precio: b.precio })),
      pago,
      forma,
      anticipo,
      notaInterna: nota.value,
    };
    const plan = planDeCobro(datosCobro);
    // sin botellas, todo igual que siempre (el fiado y su anticipo los revisan los decants)
    const cobroDec = plan.decants && botellas.length ? plan.decants : { pago, abono: anticipo, formaPago: forma };
    const v: NuevaVentaDecants = { clienteId: cliente.tipo === "nuevo" ? null : cliente.id, lineas: lineas(), pago: cobroDec.pago, abono: cobroDec.abono, formaPago: cobroDec.formaPago, notaInterna: nota.value };
    const problemas = [
      ...(ticket.length ? validarVentaDecants(v, frascoDe, cliente) : []),
      ...problemasDeBotellas(datosCobro),
      ...plan.botellas.flatMap((b) => validarVentaRapida(b, cliente)),
      ...rifasQueAplican().flatMap((r) => problemasPorRifa(r, cliente)),
    ].filter((x, i, todos) => todos.findIndex((y) => y.campo === x.campo) === i);
    if (problemas.length) {
      mostrarProblemas(problemas);
      return;
    }
    const boletoDecants = ticket.length > 0 && rifaVigente() !== null;
    const boletoBotellas = rifaBotellasVigente() !== null;
    const vendidos = ticket.map((r) => ({ ...r }));
    const botellasVendidas: RenglonBotella[] = [];
    const total = totalVenta();
    const alCrear = (id: number) => {
      cliente = cliente.tipo === "mostrador" ? { tipo: "mostrador", id } : { tipo: "existente", id };
    };
    ocupado = true;
    let idsDecants: number[] = [];
    const idsBotellas: number[] = [];
    try {
      await conBotonOcupado(boton, "Guardando…", async () => {
        if (vendidos.length === 1) {
          const l = v.lineas[0]!;
          const r = await servicios.decants.vender({ ...l, clienteId: v.clienteId, pago: v.pago, abono: v.abono, formaPago: v.formaPago, notaInterna: v.notaInterna }, frascoDe(l.presentacionId), cliente, alCrear);
          idsDecants = [r.pedidoId];
        } else if (vendidos.length > 1) {
          idsDecants = (await servicios.decants.venderVarios(v, frascoDe, cliente, alCrear)).pedidoIds;
        }
        ticket.length = 0; // los decants ya quedaron
        // cada botella es una venta normal: descuenta su pieza del inventario
        for (const [i, n] of plan.botellas.entries()) {
          const r = await servicios.ventas.registrarVenta(n, cliente, alCrear);
          idsBotellas.push(r.pedidoId);
          botellasVendidas.push(botellas[i]!);
        }
        botellas.length = 0;
      });
      clienteInicial();
      abono.value = "";
      nota.value = "";
      masOpciones.open = false;
      terminar(pago === "fiado" ? "fiado" : FORMAS_PAGO[forma!].toLowerCase());
    } catch (e) {
      if (idsDecants.length || idsBotellas.length) {
        // una parte sí quedó: se quita de la venta y lo que falta se puede volver a cobrar
        botellas.splice(0, botellasVendidas.length);
        terminar(pago === "fiado" ? "fiado" : FORMAS_PAGO[forma!].toLowerCase());
        const falta = botellas[0];
        errorGeneral.textContent = `${falta ? `No se guardó el frasco de ${falta.p.nombre}` : "Algo falló"}: ${mensajeDe(e)}. Lo demás sí quedó; vuelve a cobrar lo que sigue en la lista.`;
        avisar(errorGeneral.textContent, "error");
      } else if (e instanceof ErrorDeValidacion) mostrarProblemas(e.problemas);
      else {
        errorGeneral.textContent = mensajeDe(e);
        avisar(mensajeDe(e), "error");
        await recargarDecants().catch(() => {});
      }
      if (esDeSesion(e)) op.alSesionVencida();
    } finally {
      ocupado = false;
      pintarRejilla();
      pintarTicket();
      pintarRifa();
      pintarCliente();
    }

    function terminar(como: string) {
      const ids = [...idsDecants, ...idsBotellas];
      const cobrado = idsBotellas.length === plan.botellas.length && (idsDecants.length > 0 || !vendidos.length) ? total : Number.NaN;
      pintarExito(idsDecants, vendidos.length && idsDecants.length ? vendidos : [], botellasVendidas, cobrado, como);
      const texto = exito.querySelector(".rapida-exito-texto");
      // cada pieza da su boleto en su rifa: decants en la de decants, frascos en la de botellas
      void (async () => {
        if (boletoDecants && idsDecants.length) await darBoletoDeVenta(idsDecants, texto);
        if (boletoBotellas && idsBotellas.length) await darBoletoDeVenta(idsBotellas, texto);
      })();
      // los ml del frasco, ya: así la siguiente venta no se pasa
      void recargarDecants().then(() => op.alCambiarFrascos(), () => {});
      // las piezas del inventario cambiaron
      if (idsBotellas.length) void recargar().then(() => pintarRejilla(), () => {});
      // ventas del día y clientes nuevos: sin hacerte esperar. Si el
      // cliente no tiene cuenta, aparece el botón del QR en el aviso verde
      void recargarVentas().then(() => {
        pintarHoy();
        const qr = ids.length ? avisoQrDeVenta(ids[0]!, { alSesionVencida: op.alSesionVencida }) : null;
        if (qr && !exito.hidden) exito.append(qr);
        // cuántos sellos lleva (si ya empezó otra venta, no estorba)
        const suyo = estado.pedidos.find((x) => x.id === ids[0])?.clienteId;
        const venta = exito.firstElementChild;
        if (suyo && idsDecants.length) {
          void avisoDeSellos(suyo, { alSesionVencida: op.alSesionVencida }).then((a) => {
            if (a && !exito.hidden && exito.firstElementChild === venta) exito.append(a);
          }, () => {});
        }
      }, () => {});
    }
  }

  function mostrarProblemas(problemas: { campo: string; mensaje: string }[]) {
    marcarErrores(ticketCaja, problemas);
    if (problemas.some((p) => p.campo === "abono" || p.campo === "forma")) masOpciones.open = true;
    // los que no son del cliente (precio, ml, frasco…) van en un solo renglón
    const otros = problemas.filter((p) => !p.campo.startsWith("cliente"));
    if (otros.length) errorGeneral.textContent = otros[0]!.mensaje;
  }

  function pintarExito(ids: number[], vendidos: Renglon[], frascos: RenglonBotella[], total: number, como: string) {
    const textos: TextoEtiqueta[] = vendidos.map(({ linea, p }) =>
      armarEtiqueta(
        { nombre: nombreDeEtiqueta(p.perfumeId, p.nombre), marca: p.marca, tipo: estado.perfumes.find((x) => x.id === p.perfumeId)?.tipo, ml: linea.ml, precio: precioFinalDecant(linea), logoMarca: logoDeMarca(p.marca) },
        preferencias().campos,
      ),
    );
    const imprimir = h("button", { type: "button", clase: "boton boton-primario boton-chico", hidden: !textos.length }, textos.length > 1 ? `Imprimir ${textos.length} etiquetas` : "Imprimir etiqueta");
    imprimir.addEventListener("click", () => void conBotonOcupado(imprimir, "Imprimiendo…", () => imprimirEtiquetas(textos)));
    // una botella es una venta normal: no se borra aquí (se ve en Pedidos)
    const deshacer = h("button", { type: "button", clase: "boton boton-fantasma boton-chico", hidden: frascos.length > 0 || !ids.length }, "Deshacer");
    deshacer.addEventListener("click", () =>
      void conBotonOcupado(deshacer, "Deshaciendo…", async () => {
        try {
          for (const id of ids) await servicios.decants.borrarVenta(id);
          ticket.push(...vendidos);
          exito.hidden = true;
          avisar(rifaAbierta ? "Venta deshecha: los decants regresaron a la venta. Si le tocó boleto, quítalo en Rifas." : "Venta deshecha: los decants regresaron a la venta para corregirla.", "info");
          await recargarDecants().catch(() => {});
          op.alCambiarFrascos();
          pintarRejilla();
          pintarTicket();
          void recargarVentas().then(pintarHoy, () => {});
        } catch (e) {
          avisar(`No se pudo deshacer: ${mensajeDe(e)}. Bórrala en la pestaña Ventas.`, "error");
          if (esDeSesion(e)) op.alSesionVencida();
        }
      }),
    );
    const resumen = [
      ...frascos.map(({ p }) => `Frasco ${p.nombre} ${fmtMl(p.ml)}`),
      ...vendidos.map(({ linea, p }) => `${nombreDeEtiqueta(p.perfumeId, p.nombre)} ${fmtMl(linea.ml)}`),
    ].join(", ");
    vaciar(
      exito,
      h("p", { clase: "rapida-exito-texto" }, h("strong", null, Number.isFinite(total) ? `✓ Registrada · ${fmtPesos(total)} ${como}` : `✓ Registrado en parte · ${como}`), h("span", null, resumen), frascos.length ? h("span", { clase: "ac-detalle" }, "Los frascos se ven en Pedidos (ahí se corrigen).") : null),
      h("div", { clase: "rapida-exito-acciones" }, imprimir, deshacer),
    );
    exito.hidden = false;
    // imprime sola si así lo pediste y la impresora ya está conectada
    if (preferencias().alVender && servicios.etiquetas.conectada()) {
      (async () => { for (const t of textos) await imprimirEtiqueta(t); })().catch((e) => avisar(`No se imprimió: ${mensajeDe(e)}`, "error"));
    }
  }

  // ------------------------------------------------------------ hoy
  const hoyTxt = h("button", { type: "button", clase: "rapida-hoy", al: { click: op.irAVentas } });
  function pintarHoy() {
    const hoy = diaMexico(new Date());
    const del = ventasDecant(estado.pedidos).filter((p) => diaMexico(p.creadoEn) === hoy);
    const total = del.reduce((s, p) => s + p.precioPactado, 0);
    vaciar(hoyTxt, h("span", null, "Hoy"), h("strong", null, `${del.length} ${del.length === 1 ? "decant" : "decants"} · ${fmtPesos(total)}`), h("span", { clase: "rapida-hoy-ver" }, "Ver resumen →"));
  }

  const ticketCaja = h(
    "aside",
    { clase: "panel rapida-ticket", "aria-label": "Esta venta" },
    hoyTxt,
    exito,
    h("div", { clase: "rapida-ticket-cabeza" }, h("h2", null, "Esta venta"), vaciarBoton),
    listaTicket,
    h("div", { clase: "rapida-total-fila" }, h("span", null, "Total"), totalTxt),
    cajaRifa,
    cajaMostrador,
    cajaBusca,
    cajaNuevo,
    cajaRegalo,
    errorGeneral,
    h("div", { clase: "rapida-pagos" }, efectivo, transferencia),
    h("div", { clase: "rapida-otros-pagos" }, verClabe, fiado),
    masOpciones,
  );

  pintarRejilla();
  pintarTicket();
  pintarCliente();
  pintarHoy();

  return h(
    "div",
    { clase: "rapida" },
    h("section", { clase: "rapida-perfumes" }, h("div", { clase: "rapida-barra" }, filtro), rejilla),
    ticketCaja,
  );
}

/**
 * Las etiquetas de la venta: impresora de la tienda (una sola ventana de
 * imprimir) o Niimbot. Sin ninguna (Safari en el iPad), una sola se
 * comparte como imagen.
 */
async function imprimirEtiquetas(textos: TextoEtiqueta[]): Promise<void> {
  const t = tamanoEtiqueta(preferencias().tamano);
  if (!t.tienda && !servicios.etiquetas.disponible() && textos.length === 1) {
    try {
      await compartirEtiqueta(textos[0]!, t);
    } catch (e) {
      if ((e as { name?: string }).name !== "AbortError") avisar(`No se pudo compartir: ${mensajeDe(e)}`, "error");
    }
    return;
  }
  await imprimirVarias(textos);
}
