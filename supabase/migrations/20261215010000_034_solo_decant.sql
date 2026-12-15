-- =============================================================
-- 034 · Perfumes "solo decant" en el sitio público
--
-- Requiere la 033.
--
-- Jorge (2026-12-14): los perfumes ocultos (Mi colección, probadores)
-- que tienen frasco abierto también están a la venta en decant, así
-- que deben salir en la página, pero SOLO como decant.
--
-- catalogo_publico es security_invoker: el visitante no ve perfumes
-- ocultos por RLS. Esta función (security definer) agrega únicamente
-- los ocultos que tienen frasco abierto con ml para algún tamaño, y
-- de ellos solo enseña lo que se ve en la página: nombre, marca, foto,
-- notas y el PRECIO DEL DECANT. No manda el precio de la botella,
-- piezas, ml restantes ni costos (presentaciones = []).
--
-- Precio del decant = el fijo del panel (decant_precio) o, si no hay,
-- el sugerido: precio del frasco más grande ÷ ml × ml × (1 + % extra),
-- a decenas, igual que el panel y el sitio.
--
-- Pruebas: supabase/pruebas/seguridad.sql (245 a 250).
-- =============================================================

-- Antes solo contaba perfumes publicados; ahora también los ocultos
-- con frasco abierto (sin frasco abierto sigue devolviendo {}).
create or replace function public.decants_publicos(p_perfume_id bigint)
returns smallint[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(t.ml order by t.ml), '{}'::smallint[])
  from public.decant_tamano t
  where t.activo
    and exists (
      select 1
      from public.decant_frasco f
      join public.presentacion pr on pr.id = f.presentacion_id
      where pr.perfume_id = p_perfume_id
        and f.cerrado_en is null
        and (f.sin_medir or f.ml_restante >= t.ml)
    );
$$;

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
                    round(b.precio_venta / b.ml * t.ml * (1 + t.recargo / 100) / 10) * 10))
         order by t.ml), '[]'::json)
  from public.decant_tamano t
  cross join base b
  left join public.decant_precio dp on dp.perfume_id = p_perfume_id and dp.ml = t.ml
  where t.ml = any (public.decants_publicos(p_perfume_id))
    and (b.ml > t.ml or dp.precio is not null);
$$;
revoke execute on function public.precios_decant_publicos(bigint) from public;
grant  execute on function public.precios_decant_publicos(bigint) to anon, authenticated;

-- Los ocultos con frasco abierto, con las mismas columnas que la vista.
create or replace function public.catalogo_solo_decant()
returns table (
  id bigint, marca text, nombre text, tipo text, genero text, categoria text,
  imagen_url text, descripcion text, presentaciones json, notas json,
  actualizado_en timestamptz, decants smallint[], solo_decant boolean, precios_decant json
)
language sql stable security definer
set search_path = ''
as $$
  select
    p.id, m.nombre::text, p.nombre::text, p.tipo::text, g.clave::text, c.clave::text,
    p.imagen_url::text, p.descripcion::text,
    '[]'::json,
    coalesce((
      select json_agg(json_build_object('nota', n.nombre, 'familia', f.nombre) order by n.nombre)
      from public.perfume_nota pn
      join public.nota n on n.id = pn.nota_id
      left join public.familia_olfativa f on f.id = n.familia_id
      where pn.perfume_id = p.id
    ), '[]'::json),
    p.actualizado_en,
    public.decants_publicos(p.id),
    true,
    public.precios_decant_publicos(p.id)
  from public.perfume p
  join public.marca     m on m.id = p.marca_id
  join public.genero    g on g.id = p.genero_id
  join public.categoria c on c.id = p.categoria_id
  where not p.publicado
    and cardinality(public.decants_publicos(p.id)) > 0
    and json_array_length(public.precios_decant_publicos(p.id)) > 0;
$$;
revoke execute on function public.catalogo_solo_decant() from public;
grant  execute on function public.catalogo_solo_decant() to anon, authenticated;

-- Misma vista que la 033 + solo_decant y precios_decant al final,
-- y abajo los ocultos que solo se venden en decant.
create or replace view public.catalogo_publico
with (security_invoker = true) as
select
  p.id,
  m.nombre                 as marca,
  p.nombre,
  p.tipo,
  g.clave                  as genero,
  c.clave                  as categoria,
  p.imagen_url,
  p.descripcion,
  coalesce((
    select json_agg(json_build_object('id', pr.id, 'ml', pr.ml, 'precio', pr.precio_venta,
                                      'piezas', public.piezas_publicas(pr.id)) order by pr.ml)
    from public.presentacion pr
    where pr.perfume_id = p.id
  ), '[]'::json)           as presentaciones,
  coalesce((
    select json_agg(json_build_object('nota', n.nombre, 'familia', f.nombre) order by n.nombre)
    from public.perfume_nota pn
    join public.nota n on n.id = pn.nota_id
    left join public.familia_olfativa f on f.id = n.familia_id
    where pn.perfume_id = p.id
  ), '[]'::json)           as notas,
  p.actualizado_en,
  public.decants_publicos(p.id) as decants,
  false                    as solo_decant,
  null::json               as precios_decant
from public.perfume p
join public.marca     m on m.id = p.marca_id
join public.genero    g on g.id = p.genero_id
join public.categoria c on c.id = p.categoria_id
where p.publicado
union all
select s.id, s.marca, s.nombre, s.tipo, s.genero, s.categoria, s.imagen_url, s.descripcion,
       s.presentaciones, s.notas, s.actualizado_en, s.decants, s.solo_decant, s.precios_decant
from public.catalogo_solo_decant() s;

comment on view public.catalogo_publico is
  'Catálogo que ve el sitio público: perfumes publicados (sin costos, con piezas y decants listos) y ocultos con frasco abierto solo como decant (sin precio de botella).';
revoke all on public.catalogo_publico from anon, authenticated;
grant select on public.catalogo_publico to anon, authenticated;
