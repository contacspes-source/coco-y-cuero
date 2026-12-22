-- =============================================================
-- 039 · Decants: pesos extra en lugar de % extra
--
-- Requiere la 034.
--
-- Jorge (2026-12-22): con +25 % / +20 % los perfumes caros subían
-- demasiado. Ahora cada decant cuesta lo que valen sus ml en el frasco
-- más una cantidad fija por tamaño (empieza en $10 para todos y se
-- cambia en el panel → Decants → Ajustes), redondeado a decenas:
--   precio del frasco ÷ ml × ml del decant + extra
--
-- No toca los precios fijos (decant_precio) ni las ventas ya hechas.
-- La columna recargo (el % anterior) se queda, sin usarse, para poder
-- regresar. El panel funciona igual antes de aplicarla (usa $10); lo
-- que la necesita es editar los tamaños y el precio de los perfumes que
-- en la página solo se venden en decant.
--
-- Se puede correr más de una vez.
-- Pruebas: supabase/pruebas/seguridad.sql (247).
-- =============================================================

alter table public.decant_tamano
  add column if not exists extra numeric(10,2) not null default 10 check (extra >= 0 and extra <= 1000);
comment on column public.decant_tamano.extra is 'Pesos que se suman al precio por ml del frasco en ese tamaño.';
comment on column public.decant_tamano.recargo is 'SIN USO desde la 039: era el % extra. Lo reemplaza extra (pesos).';
comment on table public.decant_tamano is 'Tamaños de decant: pesos extra sobre el precio por ml del frasco y costo del atomizador vacío. Solo admin.';

-- Precios de decant que se enseñan de un perfume (solo los tamaños listos).
create or replace function public.precios_decant_publicos(p_perfume_id bigint)
returns json
language sql stable security definer
set search_path = ''
as $$
  with base as (
    select pr.ml, pr.precio_venta
    from public.presentacion pr
    where pr.perfume_id = p_perfume_id and pr.ml > 0 and pr.precio_venta > 0
    order by pr.ml desc, pr.precio_venta asc
    limit 1
  )
  select coalesce(json_agg(json_build_object('ml', t.ml, 'precio',
           coalesce(dp.precio,
                    round((b.precio_venta / b.ml * t.ml + t.extra) / 10) * 10))
         order by t.ml), '[]'::json)
  from public.decant_tamano t
  cross join base b
  left join public.decant_precio dp on dp.perfume_id = p_perfume_id and dp.ml = t.ml
  where t.ml = any (public.decants_publicos(p_perfume_id))
    and (b.ml > t.ml or dp.precio is not null);
$$;
revoke execute on function public.precios_decant_publicos(bigint) from public;
grant  execute on function public.precios_decant_publicos(bigint) to anon, authenticated;
