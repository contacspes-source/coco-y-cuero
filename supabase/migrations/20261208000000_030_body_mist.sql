-- =============================================================
-- 030 · Body mist
--
-- Agrega "Body mist" a los tipos que puede tener un producto del
-- catálogo (antes solo EDT, EDP, Parfum, Extrait y Colonia).
-- Con esto se da de alta un body mist en el panel igual que un
-- perfume: marca, nombre, tipo "Body mist", ml, precio y foto.
--
-- No cambia ningún dato ni permiso: solo amplía la regla (check)
-- de la columna perfume.tipo.
-- Pruebas: supabase/pruebas/seguridad.sql (204 y 205).
-- =============================================================

alter table public.perfume drop constraint if exists perfume_tipo_check;
alter table public.perfume
  add constraint perfume_tipo_check
  check (tipo in ('EDT','EDP','Parfum','Extrait','Colonia','Body mist'));
