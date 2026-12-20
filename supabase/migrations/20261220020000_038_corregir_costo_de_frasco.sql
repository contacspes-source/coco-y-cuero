-- =============================================================
-- 038 · Corregir lo que costó un frasco abierto para decants
--
-- El costo del frasco se captura al abrirlo y hasta hoy no se podía
-- cambiar: decant_frasco solo se lee desde el panel (021) y la única
-- función que lo toca, ajustar_frasco_decant, corrige ml o lo cierra.
-- Si el costo quedó mal (o se abrió sin costo), la ganancia de cada
-- decant de ese frasco sale mal en Reportes.
--
-- corregir_costo_frasco(p_frasco_id, p_costo):
--   · cambia decant_frasco.costo (lo que costó el frasco COMPLETO)
--   · recalcula el costo de los decants YA vendidos de ese frasco con
--     la misma fórmula de la venta (021/023/036):
--       costo del frasco / ml del frasco × ml del decant + envase
--     para que la ganancia en Reportes quede bien hacia atrás.
--   · NO toca los costos que corregiste a mano en un pedido
--     (pedido_costo.origen = 'manual'): esos mandan.
--   · devuelve cuántas ventas recalculó.
--
-- Dependencias revisadas:
--   decant_frasco.costo  -> lo leen vender_decant(s) y entregar_decant
--                           al momento de vender: las ventas nuevas
--                           toman el costo corregido solas.
--   pedido_costo         -> lo leen reporte_ventas y pedido_detalle;
--                           no guardan copia, así que se actualizan solos.
--   costo_proveedor / precios -> NO se tocan: esto es el costo de ESTE
--                           frasco, no el costo de catálogo del perfume.
--
-- Consecuencias: la ganancia de los reportes de fechas pasadas cambia
-- para los decants de ese frasco (ese es el propósito). El envase usa
-- el costo de envase vigente hoy. No cambia tablas, columnas ni
-- políticas. Para quitarla:
--   drop function public.corregir_costo_frasco(bigint, numeric);
--
-- Pruebas: supabase/pruebas/seguridad.sql (283 a 288).
-- =============================================================

create or replace function public.corregir_costo_frasco(p_frasco_id bigint, p_costo numeric)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  f        public.decant_frasco%rowtype;
  v_ventas integer := 0;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador puede corregir el costo de un frasco' using errcode = '42501';
  end if;
  if p_costo is null or p_costo < 0 or p_costo > 1000000 then
    raise exception 'Escribe lo que te costó el frasco (0 o más)' using errcode = 'P0001', hint = 'costo';
  end if;
  select * into f from public.decant_frasco where id = p_frasco_id for update;
  if not found then
    raise exception 'Ese frasco no existe' using errcode = 'P0002';
  end if;

  update public.decant_frasco set costo = round(p_costo, 2) where id = p_frasco_id;

  update public.pedido_costo pc
     set costo = round(round(p_costo, 2) / f.ml_inicial * p.decant_ml
                       + coalesce((select t.costo_envase from public.decant_tamano t where t.ml = p.decant_ml), 0), 2)
    from public.pedido p
   where p.id = pc.pedido_id
     and p.decant_frasco_id = p_frasco_id
     and p.decant_ml is not null
     and pc.origen = 'catalogo';
  get diagnostics v_ventas = row_count;

  return v_ventas;
end;
$$;

comment on function public.corregir_costo_frasco(bigint, numeric) is
  'Corrige lo que costó un frasco de decants y recalcula el costo de sus ventas (salvo las corregidas a mano). Solo admin.';

revoke execute on function public.corregir_costo_frasco(bigint, numeric) from public, anon;
grant  execute on function public.corregir_costo_frasco(bigint, numeric) to authenticated;
