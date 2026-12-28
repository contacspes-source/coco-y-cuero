-- Lo de Supabase que no trae GoTrue, para la base local de las pruebas E2E.
-- El esquema auth lo crea GoTrue de verdad (ver levantar.sh); aquí van
-- storage, extensiones y permisos por omisión. Nunca se aplica al proyecto real.
create schema storage; create schema extensions;
grant usage on schema auth, public, storage to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid);
create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
create extension if not exists pgcrypto schema extensions;
create extension if not exists unaccent schema extensions;
create publication supabase_realtime;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
