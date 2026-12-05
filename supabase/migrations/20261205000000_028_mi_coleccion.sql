-- =============================================================
-- 028 · Mi colección (Decants → Mi colección)
--
-- Requiere la 021 (decants) y la 023 (frascos sin medir).
--
-- perfume_panel guarda datos de un perfume que solo ve el admin:
--   * de_coleccion: es un perfume tuyo (personal), no mercancía. Sale
--     en la pestaña "Mi colección" de Decants. No cambia si se ve o no
--     en la página (eso sigue siendo perfume.publicado).
--   * nombre_etiqueta: el nombre que sale impreso en la etiqueta del
--     decant si quieres uno distinto al del catálogo. Antes vivía en
--     cada aparato (localStorage); aquí lo comparten el iPad y la
--     computadora de la tienda.
--
-- Al aplicarla se marcan como "de tu colección" los perfumes ocultos
-- en la página que tienen o tuvieron un frasco para decants (así
-- quedaron los que diste de alta desde Decants → Vender).
--
-- Solo para el admin (RLS + privado.es_admin()). Si se borra el
-- perfume, se borra su renglón.
-- Pruebas: supabase/pruebas/seguridad.sql (191 a 195).
-- =============================================================

create table public.perfume_panel (
  perfume_id       bigint primary key references public.perfume (id) on delete cascade,
  de_coleccion     boolean not null default false,
  nombre_etiqueta  text check (nombre_etiqueta is null or char_length(btrim(nombre_etiqueta)) between 1 and 40),
  actualizado_en   timestamptz not null default now()
);
comment on table public.perfume_panel is 'Datos del perfume que solo ve el admin: si es de su colección personal y el nombre que sale en la etiqueta del decant.';

alter table public.perfume_panel enable row level security;
create policy perfume_panel_solo_admin on public.perfume_panel
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));

revoke all on public.perfume_panel from anon, authenticated;
grant select, insert, update, delete on public.perfume_panel to authenticated;

-- los perfumes ocultos con frasco de decants ya eran "de tu colección"
insert into public.perfume_panel (perfume_id, de_coleccion)
select distinct pr.perfume_id, true
from public.decant_frasco f
join public.presentacion pr on pr.id = f.presentacion_id
join public.perfume pe on pe.id = pr.perfume_id
where not pe.publicado
on conflict (perfume_id) do nothing;
