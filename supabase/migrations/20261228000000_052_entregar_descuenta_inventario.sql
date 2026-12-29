-- =============================================================
-- 052 · Entregar un pedido descuenta la pieza del inventario
--
-- Necesita la 020 (inventario) y la 036 (pedidos de decants).
--
-- Antes solo salía del inventario lo que se vendía ya entregado. Un
-- pedido que pasaba por apartado → comprado → entregado no descontaba
-- nada: el inventario se quedaba con una pieza de más.
--
-- Ahora, al marcar "entregado" un pedido de frasco completo:
-- · sale una pieza, con su movimiento "venta" ligado al pedido;
-- · si ese perfume no tiene piezas (es sobre pedido), no pasa nada:
--   nunca queda en negativo, igual que en la venta directa;
-- · si el pedido ya tenía su movimiento de venta, no se repite.
-- Los decants no cambian: ellos descuentan ml de su frasco.
--
-- No corrige los pedidos que ya estaban entregados.
-- Pruebas: supabase/pruebas/seguridad.sql (528 a 531).
-- =============================================================

create or replace function privado.descontar_al_entregar()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.existencia_movimiento m where m.pedido_id = new.id and m.motivo = 'venta') then
    perform privado.descontar_existencia(new.presentacion_id, new.id);
  end if;
  return null;
end;
$$;
revoke execute on function privado.descontar_al_entregar() from public, anon, authenticated;

drop trigger if exists pedido_entregado_descuenta on public.pedido;
create trigger pedido_entregado_descuenta
  after update of estado on public.pedido
  for each row
  when (new.estado = 'entregado' and old.estado <> 'entregado' and new.decant_ml is null and new.presentacion_id is not null)
  execute function privado.descontar_al_entregar();
