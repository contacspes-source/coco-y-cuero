import { entradaParaAtras } from "./atras";

/**
 * Menú del teléfono: una hoja que entra por la izquierda con las
 * secciones, la cuenta y el contacto. Es un <dialog>: el navegador
 * atrapa el foco, cierra con Esc y bloquea el fondo.
 */
export function iniciarMenu(opciones: { abrir: HTMLButtonElement; menu: HTMLDialogElement; cerrar: HTMLButtonElement }) {
  const { abrir, menu, cerrar } = opciones;
  const SALIDA_MS = 200;
  let saliendo: number | undefined;

  function cerrarMenu() {
    if (!menu.open || saliendo !== undefined) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      menu.close();
      return;
    }
    menu.classList.add("cerrando");
    saliendo = window.setTimeout(() => {
      saliendo = undefined;
      menu.classList.remove("cerrando");
      menu.close();
    }, SALIDA_MS);
  }

  abrir.addEventListener("click", () => {
    if (!menu.open) {
      entradaParaAtras();
      menu.showModal();
    }
    abrir.setAttribute("aria-expanded", "true");
  });
  cerrar.addEventListener("click", cerrarMenu);
  menu.addEventListener("close", () => abrir.setAttribute("aria-expanded", "false"));
  menu.addEventListener("cancel", (e) => {
    e.preventDefault();
    cerrarMenu();
  });
  // tocar el fondo oscuro o cualquier enlace o botón del menú lo cierra
  menu.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === menu || t.closest("a, .menu-cuenta button")) cerrarMenu();
  });
  // si la pantalla crece (se gira la tableta), el menú ya no hace falta
  matchMedia("(min-width: 1024px)").addEventListener("change", (e) => {
    if (e.matches && menu.open) menu.close();
  });
  abrir.setAttribute("aria-expanded", "false");
  return { cerrar: cerrarMenu };
}
