import { describe, expect, it } from "vitest";
import { CONFIG, MENSAJE_SPES, linkSpes } from "../sitio/presentacion/config";

describe("aviso de Spes Systems en el pie", () => {
  it("abre el WhatsApp de Spes (no el de la tienda) con el mensaje precargado", () => {
    const url = new URL(linkSpes());
    expect(url.origin + url.pathname).toBe("https://wa.me/522206172818");
    expect(CONFIG.spesWhatsapp).not.toBe(CONFIG.whatsapp);
    expect(url.searchParams.get("text")).toBe(MENSAJE_SPES);
    expect(MENSAJE_SPES).toContain("Coco y Cuero");
  });
});
