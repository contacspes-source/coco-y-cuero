do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop;
  foreach r in array array['supabase_auth_admin', 'authenticator'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I login noinherit', r); end if;
    execute format('alter role %I login password %L', r, 'local');
  end loop;
end $$;
grant anon, authenticated, service_role to authenticator;
alter role supabase_auth_admin set search_path = 'auth';
