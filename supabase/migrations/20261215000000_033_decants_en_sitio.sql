-- =============================================================
-- 033 · Decants disponibles en el sitio público
--
-- Requiere la 021, 022 y 023.
--
-- Jorge pidió un filtro de existencia para decants: que el cliente
-- vea qué perfumes tienen decant listo (frasco abierto en el panel →
-- Decants). Los frascos siguen siendo privados (solo admin): esta
-- función solo dice QUÉ TAMAÑOS (5, 10 ml…) se pueden servir hoy de
-- un perfume PUBLICADO. No enseña ml restantes, costos ni ganancias.
--
-- Un tamaño se puede servir si hay un frasco abierto de ese perfume
-- y le quedan al menos esos ml (o es un frasco "sin medir").
-- Arreglo vacío = no hay frasco abierto (sobre pedido).
--
-- Pruebas: supabase/pruebas/seguridad.sql (239 a 244).
-- =============================================================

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
      join public.perfume pe on pe.id = pr.perfume_id
      where pr.perfume_id = p_perfume_id
        and pe.publicado
        and f.cerrado_en is null
        and (f.sin_medir or f.ml_restante >= t.ml)
    );
$$;
comment on function public.decants_publicos(bigint) is
  'Tamaños de decant (ml) que hay listos de un perfume publicado. Sin ml restantes ni costos.';
revoke execute on function public.decants_publicos(bigint) from public;
grant  execute on function public.decants_publicos(bigint) to anon, authenticated;

-- Misma vista que la 022, con "decants" al final (create or replace
-- solo permite agregar columnas al final).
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
  public.decants_publicos(p.id) as decants
from public.perfume p
join public.marca     m on m.id = p.marca_id
join public.genero    g on g.id = p.genero_id
join public.categoria c on c.id = p.categoria_id
where p.publicado;

comment on view public.catalogo_publico is
  'Catálogo que ve el sitio público: solo perfumes publicados, sin costos. Incluye piezas en existencia y tamaños de decant listos.';
revoke all on public.catalogo_publico from anon, authenticated;
grant select on public.catalogo_publico to anon, authenticated;
