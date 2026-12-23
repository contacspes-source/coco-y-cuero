import { readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { fotoMejorada, fotosMejoradas } from "../compartido/fotos-mejoradas";
import { urlDeFoto, usarFotosPorNuestroDominio } from "../compartido/texto";

const BUCKET = "https://hsdthxlymeldxcoolmar.supabase.co/storage/v1/object/public/perfumes/";

describe("fotos restauradas del catálogo", () => {
  test("cada foto de la lista tiene su archivo, y no sobra ninguno", () => {
    const esperados = fotosMejoradas().map((f) => fotoMejorada(f)!.replace("assets/img/hd/", ""));
    expect(new Set(esperados).size).toBe(esperados.length);
    expect(readdirSync("publico/assets/img/hd").sort()).toEqual([...esperados].sort());
  });

  test("las del sitio y las de Supabase usan la restaurada, en el sitio y en el panel", () => {
    for (const activo of [true, false]) {
      usarFotosPorNuestroDominio(activo);
      expect(urlDeFoto("assets/img/parfums-de-marly-layton.jpg")).toBe("/assets/img/hd/parfums-de-marly-layton.webp");
      expect(urlDeFoto(`${BUCKET}afnan-9pm-mvrphhn9-enc.webp`)).toBe("/assets/img/hd/afnan-9pm-mvrphhn9-enc.webp");
    }
    usarFotosPorNuestroDominio(false);
  });

  test("una foto nueva subida desde el panel se muestra tal cual", () => {
    expect(urlDeFoto(`${BUCKET}afnan-9pm-zzzz9999-enc.webp`)).toBe(`${BUCKET}afnan-9pm-zzzz9999-enc.webp`);
  });

  test("una foto de otro dominio con el mismo nombre no se cambia", () => {
    expect(urlDeFoto("https://otro.com/parfums-de-marly-layton.jpg")).toBe("https://otro.com/parfums-de-marly-layton.jpg");
  });
});
