-- =============================================================
-- 047 · Familias de «Encuentra tu aroma»
--
-- Jorge (2026-12-23): ampliar las 5 familias a 11, con familia principal,
-- secundarias y subfamilias, sin duplicar perfumes ni inventar notas.
--
-- Qué cambia (solo agrega; no borra ni renombra nada):
--   1. familia_aroma: las 11 familias y sus subfamilias. La tabla
--      familia_olfativa (5 familias) se queda: el panel la sigue usando.
--   2. nota.familia_aroma: a cuál pertenece cada nota.
--   3. perfume_nota.fuerza y .fuente: el lugar de cada acorde (1 = el que
--      más se siente) y la página de donde salió. Vacíos = sin verificar.
--   4. perfume_familia_manual: para corregir a mano la clasificación de
--      un perfume. Empieza vacía; la clasificación la calcula el sitio.
--   5. guardar_perfume: al editar un perfume en el panel ya no se borra y
--      se vuelve a poner cada nota, para no perder la fuerza y la fuente.
--   6. catalogo_publico: cada nota trae además fuerza, aroma y subaroma, y
--      al final hay una columna nueva, familias_manual. Lo que ya leía el
--      sitio sigue igual.
--
-- Los acordes de cada perfume van aparte (son datos, no estructura).
-- Pruebas: supabase/pruebas/seguridad.sql (470 a 475).
-- =============================================================

create table public.familia_aroma (
  clave  text     primary key check (clave ~ '^[a-z0-9-]{1,40}$'),
  padre  text     references public.familia_aroma (clave) check (padre <> clave),
  nombre text     not null check (length(trim(nombre)) between 1 and 40),
  orden  smallint not null default 0
);
comment on table public.familia_aroma is
  'Familias de «Encuentra tu aroma»; con padre = subfamilia. Los textos y fotos de cada una viven en el sitio.';

insert into public.familia_aroma (clave, padre, nombre, orden) values
  ('floral', null, 'Floral', 10),
  ('floral-blanco', 'floral', 'Floral blanco', 11),
  ('rosa', 'floral', 'Rosa', 12),
  ('flores-amarillas', 'floral', 'Flores amarillas', 13),
  ('gourmand', null, 'Dulce y gourmand', 20),
  ('vainilla', 'gourmand', 'Vainilla', 21),
  ('coco-y-cremoso', 'gourmand', 'Coco y cremoso', 22),
  ('cacao-y-cafe', 'gourmand', 'Cacao y café', 23),
  ('caramelo-y-miel', 'gourmand', 'Caramelo y miel', 24),
  ('almendra-y-nuez', 'gourmand', 'Almendra y nuez', 25),
  ('licor', 'gourmand', 'Licor', 26),
  ('ambar', null, 'Ámbar', 30),
  ('balsamico', 'ambar', 'Balsámico', 31),
  ('amaderado', null, 'Amaderado', 40),
  ('pachuli-y-tierra', 'amaderado', 'Pachulí y tierra', 41),
  ('musgo', 'amaderado', 'Musgo', 42),
  ('especiado', null, 'Especiado', 50),
  ('especia-calida', 'especiado', 'Especia cálida', 51),
  ('especia-fresca', 'especiado', 'Especia fresca', 52),
  ('aromatico', null, 'Aromático', 60),
  ('verde-y-herbal', 'aromatico', 'Verde y herbal', 61),
  ('lavanda', 'aromatico', 'Lavanda', 62),
  ('frutal', null, 'Frutal', 70),
  ('tropical', 'frutal', 'Tropical', 71),
  ('cereza', 'frutal', 'Cereza', 72),
  ('citrico', null, 'Cítrico', 80),
  ('acuatico', null, 'Acuático', 90),
  ('marino-y-salado', 'acuatico', 'Marino y salado', 91),
  ('aire', 'acuatico', 'Aire', 92),
  ('atalcado', null, 'Atalcado y almizclado', 100),
  ('almizclado', 'atalcado', 'Almizclado', 101),
  ('iris-y-violeta', 'atalcado', 'Iris y violeta', 102),
  ('cuero', null, 'Cuero y tabaco', 110),
  ('cuero-y-piel', 'cuero', 'Cuero', 111),
  ('tabaco', 'cuero', 'Tabaco', 112),
  ('ahumado', 'cuero', 'Ahumado', 113);

alter table public.nota add column familia_aroma text references public.familia_aroma (clave);
comment on column public.nota.familia_aroma is
  'Familia o subfamilia de «Encuentra tu aroma». Vacía en las que son cualidades (fresco, metálico).';
create index nota_familia_aroma_idx on public.nota (familia_aroma);

update public.nota n set familia_aroma = v.clave
from (values
  ('nota', 'floral', 'floral'),
  ('nota', 'aldehídico', 'floral'),
  ('nota', 'flor blanca', 'floral-blanco'),
  ('nota', 'tuberosa', 'floral-blanco'),
  ('nota', 'rosa', 'rosa'),
  ('nota', 'flor amarilla', 'flores-amarillas'),
  ('nota', 'dulce', 'gourmand'),
  ('nota', 'vainilla', 'vainilla'),
  ('nota', 'coco', 'coco-y-cremoso'),
  ('nota', 'cremoso', 'coco-y-cremoso'),
  ('nota', 'cacao', 'cacao-y-cafe'),
  ('nota', 'café', 'cacao-y-cafe'),
  ('nota', 'caramelo', 'caramelo-y-miel'),
  ('nota', 'miel', 'caramelo-y-miel'),
  ('nota', 'almendra', 'almendra-y-nuez'),
  ('nota', 'frutos secos', 'almendra-y-nuez'),
  ('nota', 'licor', 'licor'),
  ('nota', 'ámbar', 'ambar'),
  ('nota', 'balsámico', 'balsamico'),
  ('nota', 'amaderado', 'amaderado'),
  ('nota', 'pachulí', 'pachuli-y-tierra'),
  ('nota', 'terroso', 'pachuli-y-tierra'),
  ('nota', 'musgoso', 'musgo'),
  ('nota', 'picante', 'especia-calida'),
  ('nota', 'canela', 'especia-calida'),
  ('nota', 'especiado fresco', 'especia-fresca'),
  ('nota', 'aromático', 'aromatico'),
  ('nota', 'verde', 'verde-y-herbal'),
  ('nota', 'herbal', 'verde-y-herbal'),
  ('nota', 'lavanda', 'lavanda'),
  ('nota', 'frutal', 'frutal'),
  ('nota', 'tropical', 'tropical'),
  ('nota', 'cereza', 'cereza'),
  ('nota', 'cítrico', 'citrico'),
  ('nota', 'acuático', 'acuatico'),
  ('nota', 'mineral', 'acuatico'),
  ('nota', 'marino', 'marino-y-salado'),
  ('nota', 'salado', 'marino-y-salado'),
  ('nota', 'ozónico', 'aire'),
  ('nota', 'atalcado', 'atalcado'),
  ('nota', 'jabonoso', 'atalcado'),
  ('nota', 'almizcle', 'almizclado'),
  ('nota', 'iris', 'iris-y-violeta'),
  ('nota', 'violeta', 'iris-y-violeta'),
  ('nota', 'cuero', 'cuero-y-piel'),
  ('nota', 'animálico', 'cuero-y-piel'),
  ('nota', 'tabaco', 'tabaco'),
  ('nota', 'ahumado', 'ahumado'),
  ('nota', 'madera', 'amaderado'),
  ('nota', 'afrutado', 'frutal'),
  ('nota', 'oriental', 'ambar')
) as v(que, nota, clave)
where n.nombre = v.nota;

alter table public.perfume_nota
  add column fuerza smallint check (fuerza between 1 and 20),
  add column fuente text check (fuente ~ '^https://');
comment on column public.perfume_nota.fuerza is '1 = el acorde que más se siente. Vacío = sin orden verificado.';
comment on column public.perfume_nota.fuente is 'Página de donde salió el acorde.';

create table public.perfume_familia_manual (
  perfume_id bigint not null references public.perfume (id) on delete cascade,
  familia    text   not null references public.familia_aroma (clave),
  papel      text   not null check (papel in ('principal', 'secundaria')),
  creado_en  timestamptz not null default now(),
  primary key (perfume_id, familia)
);
create unique index perfume_familia_manual_una_principal
  on public.perfume_familia_manual (perfume_id) where papel = 'principal';
create index perfume_familia_manual_familia_idx on public.perfume_familia_manual (familia);
create index familia_aroma_padre_idx on public.familia_aroma (padre);
comment on table public.perfume_familia_manual is
  'Correcciones de Jorge: si un perfume tiene aquí su principal, estas familias reemplazan a las calculadas.';

-- Los nombres de las familias los lee cualquiera. Las correcciones, solo las
-- de perfumes que ya se ven en el catálogo. Escribir, solo el admin.
alter table public.familia_aroma enable row level security;
alter table public.perfume_familia_manual enable row level security;

revoke all on public.familia_aroma, public.perfume_familia_manual from anon, authenticated;
grant select on public.familia_aroma, public.perfume_familia_manual to anon, authenticated;
grant insert, update, delete on public.familia_aroma, public.perfume_familia_manual to authenticated;

create policy "lectura publica" on public.familia_aroma
  for select to anon, authenticated using (true);

do $$
declare t text;
begin
  foreach t in array array['familia_aroma', 'perfume_familia_manual'] loop
    execute format('create policy "admin inserta" on public.%I for insert to authenticated with check ((select privado.es_admin()))', t);
    execute format('create policy "admin cambia" on public.%I for update to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()))', t);
    execute format('create policy "admin borra" on public.%I for delete to authenticated using ((select privado.es_admin()))', t);
  end loop;
end $$;

-- Igual que en la 011, salvo cómo se guardan las notas.
create or replace function public.guardar_perfume(p_datos jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id         bigint := nullif(p_datos->>'id', '')::bigint;
  v_marca      text   := trim(coalesce(p_datos->>'marca', ''));
  v_nombre     text   := trim(coalesce(p_datos->>'nombre', ''));
  v_desc       text   := nullif(trim(coalesce(p_datos->>'descripcion', '')), '');
  v_marca_id   bigint;
  v_proveedor  bigint;
  v_pres       jsonb;
  v_pres_id    bigint;
  v_conservar  bigint[] := '{}';
  v_costo      numeric;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador puede modificar el catálogo'
      using errcode = '42501';
  end if;

  if length(v_marca) < 2 then
    raise exception 'Falta la marca' using errcode = 'P0001', hint = 'marca';
  end if;
  if length(v_nombre) < 2 then
    raise exception 'Falta el nombre del perfume' using errcode = 'P0001', hint = 'nombre';
  end if;
  if jsonb_typeof(p_datos->'presentaciones') is distinct from 'array'
     or jsonb_array_length(p_datos->'presentaciones') = 0 then
    raise exception 'El perfume necesita al menos una presentación'
      using errcode = 'P0001', hint = 'presentaciones';
  end if;

  select id into v_marca_id from public.marca where lower(nombre) = lower(v_marca);
  if v_marca_id is null then
    insert into public.marca (nombre) values (v_marca) returning id into v_marca_id;
  end if;

  if v_id is null then
    insert into public.perfume (marca_id, genero_id, categoria_id, nombre, tipo, imagen_url, publicado, descripcion)
    values (v_marca_id,
            (p_datos->>'genero_id')::smallint,
            (p_datos->>'categoria_id')::smallint,
            v_nombre,
            p_datos->>'tipo',
            nullif(p_datos->>'imagen_url', ''),
            coalesce((p_datos->>'publicado')::boolean, true),
            v_desc)
    returning id into v_id;
  else
    update public.perfume set
      marca_id     = v_marca_id,
      genero_id    = (p_datos->>'genero_id')::smallint,
      categoria_id = (p_datos->>'categoria_id')::smallint,
      nombre       = v_nombre,
      tipo         = p_datos->>'tipo',
      imagen_url   = nullif(p_datos->>'imagen_url', ''),
      publicado    = coalesce((p_datos->>'publicado')::boolean, publicado),
      descripcion  = v_desc
    where id = v_id;
    if not found then
      raise exception 'El perfume % no existe', v_id using errcode = 'P0002';
    end if;
  end if;

  v_proveedor := coalesce(nullif(p_datos->>'proveedor_id', '')::bigint,
                          (select min(id) from public.proveedor));

  for v_pres in select * from jsonb_array_elements(p_datos->'presentaciones') loop
    v_pres_id := nullif(v_pres->>'id', '')::bigint;

    if v_pres_id is null then
      insert into public.presentacion (perfume_id, ml, precio_venta)
      values (v_id, (v_pres->>'ml')::smallint, (v_pres->>'precio_venta')::numeric)
      returning id into v_pres_id;
    else
      update public.presentacion
         set ml = (v_pres->>'ml')::smallint,
             precio_venta = (v_pres->>'precio_venta')::numeric
       where id = v_pres_id and perfume_id = v_id;
      if not found then
        raise exception 'La presentación % no pertenece a este perfume', v_pres_id
          using errcode = 'P0002';
      end if;
    end if;
    v_conservar := v_conservar || v_pres_id;

    v_costo := nullif(v_pres->>'costo', '')::numeric;
    if v_costo is not null
       and v_costo is distinct from privado.costo_vigente(v_pres_id) then
      if v_proveedor is null then
        raise exception 'No hay proveedores registrados' using errcode = 'P0001';
      end if;
      insert into public.costo_proveedor (presentacion_id, proveedor_id, costo)
      values (v_pres_id, v_proveedor, v_costo)
      on conflict (presentacion_id, proveedor_id, vigente_desde)
      do update set costo = excluded.costo;
    end if;
  end loop;

  begin
    delete from public.presentacion
     where perfume_id = v_id and not (id = any (v_conservar));
  exception when foreign_key_violation then
    raise exception 'No se puede quitar una presentación que ya tiene pedidos. Da de baja el perfume en su lugar.'
      using errcode = 'P0001', hint = 'presentacion_con_pedidos';
  end;

  if jsonb_typeof(p_datos->'notas') = 'array' then
    -- antes se borraban todas y se volvían a poner: se perdería la fuerza
    -- y la fuente. Ahora solo salen las que se quitaron.
    delete from public.perfume_nota pn
     where pn.perfume_id = v_id
       and not exists (select 1 from jsonb_array_elements(p_datos->'notas') n
                       where (n #>> '{}')::bigint = pn.nota_id);
    insert into public.perfume_nota (perfume_id, nota_id)
    select v_id, (n #>> '{}')::bigint
    from jsonb_array_elements(p_datos->'notas') n
    on conflict do nothing;
  end if;

  set constraints public.presentacion_precio_valido, public.costo_no_supera_precio immediate;
  set constraints public.presentacion_precio_valido, public.costo_no_supera_precio deferred;

  return v_id;
end;
$$;

-- Igual que en la 034 + fuerza, aroma y subaroma en cada nota.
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
      select json_agg(json_build_object('nota', n.nombre, 'familia', f.nombre, 'fuerza', pn.fuerza,
                                        'aroma', coalesce(fa.padre, fa.clave),
                                        'subaroma', case when fa.padre is not null then fa.clave end) order by n.nombre)
      from public.perfume_nota pn
      join public.nota n on n.id = pn.nota_id
      left join public.familia_olfativa f on f.id = n.familia_id
      left join public.familia_aroma fa on fa.clave = n.familia_aroma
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

create policy "anon lee del catalogo" on public.perfume_familia_manual
  for select to anon
  using (exists (select 1 from public.perfume p where p.id = perfume_familia_manual.perfume_id and p.publicado)
         or perfume_id in (select id from public.catalogo_solo_decant()));
create policy "autenticado lee del catalogo" on public.perfume_familia_manual
  for select to authenticated
  using ((select privado.es_admin())
         or exists (select 1 from public.perfume p where p.id = perfume_familia_manual.perfume_id and p.publicado)
         or perfume_id in (select id from public.catalogo_solo_decant()));

-- Igual que en la 034 + lo mismo en cada nota y familias_manual al final.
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
    select json_agg(json_build_object('nota', n.nombre, 'familia', f.nombre, 'fuerza', pn.fuerza,
                                        'aroma', coalesce(fa.padre, fa.clave),
                                        'subaroma', case when fa.padre is not null then fa.clave end) order by n.nombre)
    from public.perfume_nota pn
    join public.nota n on n.id = pn.nota_id
    left join public.familia_olfativa f on f.id = n.familia_id
    left join public.familia_aroma fa on fa.clave = n.familia_aroma
    where pn.perfume_id = p.id
  ), '[]'::json)           as notas,
  p.actualizado_en,
  public.decants_publicos(p.id) as decants,
  false                    as solo_decant,
  null::json               as precios_decant,
  (select json_agg(json_build_object('clave', fm.familia, 'papel', fm.papel) order by fm.papel, fm.familia)
   from public.perfume_familia_manual fm where fm.perfume_id = p.id) as familias_manual
from public.perfume p
join public.marca     m on m.id = p.marca_id
join public.genero    g on g.id = p.genero_id
join public.categoria c on c.id = p.categoria_id
where p.publicado
union all
select s.id, s.marca, s.nombre, s.tipo, s.genero, s.categoria, s.imagen_url, s.descripcion,
       s.presentaciones, s.notas, s.actualizado_en, s.decants, s.solo_decant, s.precios_decant,
  (select json_agg(json_build_object('clave', fm.familia, 'papel', fm.papel) order by fm.papel, fm.familia)
   from public.perfume_familia_manual fm where fm.perfume_id = s.id)
from public.catalogo_solo_decant() s;
