-- =============================================================
-- 025 · Rifas
--
-- No depende de otras migraciones nuevas (basta con la 004).
--
-- Una rifa tiene un premio (texto libre y, si quieres, el perfume del
-- catálogo), un precio por boleto y cuántos boletos hay (del 1 al N).
--
-- 1. rifa: los datos de la rifa. Se crea y se edita con guardar_rifa
--    para que no puedas dejar boletos vendidos fuera del rango ni
--    editarla después del sorteo.
-- 2. rifa_boleto: un renglón por número apartado: a nombre de quién,
--    su teléfono y si ya pagó. Sin renglón = número libre. Solo se
--    apartan, cobran o liberan mientras la rifa está abierta.
-- 3. sortear_rifa: escoge al azar un boleto PAGADO (o registra el
--    número que salió si sorteaste por fuera, p. ej. Lotería Nacional)
--    y cierra la rifa. Después ya no se mueven los boletos.
--
-- Todo es solo para el admin (RLS + privado.es_admin()).
-- Pruebas: supabase/pruebas/seguridad.sql (168 a 177).
-- =============================================================

create table public.rifa (
  id               bigint generated always as identity primary key,
  nombre           text not null check (char_length(btrim(nombre)) between 2 and 80),
  premio           text not null check (char_length(btrim(premio)) between 2 and 120),
  presentacion_id  bigint references public.presentacion (id) on delete set null,
  costo_premio     numeric(10,2) not null default 0 check (costo_premio >= 0 and costo_premio <= 1000000),
  precio_boleto    numeric(10,2) not null check (precio_boleto > 0 and precio_boleto <= 100000),
  boletos          smallint not null check (boletos between 2 and 1000),
  fecha_sorteo     date,
  notas            text check (char_length(notas) <= 500),
  estado           text not null default 'abierta' check (estado in ('abierta', 'sorteada')),
  ganador          smallint,
  sorteada_en      timestamptz,
  creada_en        timestamptz not null default now(),
  constraint rifa_ganador_si_sorteada check ((estado = 'sorteada') = (ganador is not null)),
  constraint rifa_ganador_en_rango check (ganador is null or ganador between 1 and boletos)
);
comment on table public.rifa is 'Rifas: premio, precio por boleto y cuántos boletos. Solo admin.';

create table public.rifa_boleto (
  rifa_id      bigint not null references public.rifa (id) on delete cascade,
  numero       smallint not null check (numero >= 1),
  nombre       text not null check (char_length(btrim(nombre)) between 1 and 80),
  telefono     text check (char_length(telefono) <= 20),
  pagado       boolean not null default false,
  apartado_en  timestamptz not null default now(),
  pagado_en    timestamptz,
  primary key (rifa_id, numero)
);
comment on table public.rifa_boleto is 'Boletos apartados de cada rifa (sin renglón = libre). Solo admin.';

-- ¿Ese número se puede mover? (rifa abierta y número dentro del rango)
create or replace function privado.boleto_movible(p_rifa_id bigint, p_numero smallint)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rifa r
    where r.id = p_rifa_id and r.estado = 'abierta' and p_numero between 1 and r.boletos
  );
$$;
revoke execute on function privado.boleto_movible(bigint, smallint) from public, anon;
grant  execute on function privado.boleto_movible(bigint, smallint) to authenticated;

-- la hora del pago se pone sola
create or replace function privado.boleto_hora_de_pago()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.pagado and (tg_op = 'INSERT' or not old.pagado) then
    new.pagado_en := now();
  elsif not new.pagado then
    new.pagado_en := null;
  end if;
  return new;
end;
$$;
create trigger rifa_boleto_hora_de_pago before insert or update on public.rifa_boleto
  for each row execute function privado.boleto_hora_de_pago();

-- -------------------------------------------------------------
-- Permisos
-- -------------------------------------------------------------
alter table public.rifa enable row level security;
alter table public.rifa_boleto enable row level security;

create policy rifa_admin_lee on public.rifa
  for select to authenticated using ((select privado.es_admin()));
create policy rifa_admin_borra on public.rifa
  for delete to authenticated using ((select privado.es_admin()));

create policy rifa_boleto_admin_lee on public.rifa_boleto
  for select to authenticated using ((select privado.es_admin()));
create policy rifa_boleto_admin_aparta on public.rifa_boleto
  for insert to authenticated
  with check ((select privado.es_admin()) and privado.boleto_movible(rifa_id, numero));
create policy rifa_boleto_admin_cambia on public.rifa_boleto
  for update to authenticated
  using ((select privado.es_admin()) and privado.boleto_movible(rifa_id, numero))
  with check ((select privado.es_admin()) and privado.boleto_movible(rifa_id, numero));
create policy rifa_boleto_admin_libera on public.rifa_boleto
  for delete to authenticated
  using ((select privado.es_admin()) and privado.boleto_movible(rifa_id, numero));

revoke all on public.rifa, public.rifa_boleto from anon, authenticated;
grant select, delete on public.rifa to authenticated;
grant select, insert, update, delete on public.rifa_boleto to authenticated;

-- -------------------------------------------------------------
-- 1. Crear o editar una rifa (p_id null = nueva). Devuelve su id.
-- -------------------------------------------------------------
create or replace function public.guardar_rifa(
  p_id               bigint,
  p_nombre           text,
  p_premio           text,
  p_presentacion_id  bigint,
  p_costo_premio     numeric,
  p_precio_boleto    numeric,
  p_boletos          integer,
  p_fecha_sorteo     date default null,
  p_notas            text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  r       public.rifa;
  v_mayor integer;
  v_id    bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador maneja rifas' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Ponle nombre a la rifa' using errcode = 'P0001', hint = 'nombre';
  end if;
  if char_length(btrim(coalesce(p_premio, ''))) < 2 then
    raise exception 'Escribe cuál es el premio' using errcode = 'P0001', hint = 'premio';
  end if;
  if p_precio_boleto is null or p_precio_boleto <= 0 then
    raise exception 'El boleto debe costar más de $0' using errcode = 'P0001', hint = 'precioBoleto';
  end if;
  if p_boletos is null or p_boletos < 2 or p_boletos > 1000 then
    raise exception 'Puedes tener de 2 a 1000 boletos' using errcode = 'P0001', hint = 'boletos';
  end if;

  if p_id is null then
    insert into public.rifa (nombre, premio, presentacion_id, costo_premio, precio_boleto, boletos, fecha_sorteo, notas)
    values (btrim(p_nombre), btrim(p_premio), p_presentacion_id, coalesce(p_costo_premio, 0), p_precio_boleto,
            p_boletos, p_fecha_sorteo, nullif(btrim(coalesce(p_notas, '')), ''))
    returning id into v_id;
    return v_id;
  end if;

  select * into r from public.rifa where id = p_id for update;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se sorteó; ya no se puede cambiar' using errcode = 'P0001', hint = 'rifa';
  end if;
  select coalesce(max(numero), 0) into v_mayor from public.rifa_boleto where rifa_id = p_id;
  if p_boletos < v_mayor then
    raise exception 'Ya apartaste el boleto %; no puedes dejar menos boletos', v_mayor using errcode = 'P0001', hint = 'boletos';
  end if;

  update public.rifa
     set nombre = btrim(p_nombre), premio = btrim(p_premio), presentacion_id = p_presentacion_id,
         costo_premio = coalesce(p_costo_premio, 0), precio_boleto = p_precio_boleto, boletos = p_boletos,
         fecha_sorteo = p_fecha_sorteo, notas = nullif(btrim(coalesce(p_notas, '')), '')
   where id = p_id;
  return p_id;
end;
$$;
revoke execute on function public.guardar_rifa(bigint, text, text, bigint, numeric, numeric, integer, date, text) from public, anon;
grant  execute on function public.guardar_rifa(bigint, text, text, bigint, numeric, numeric, integer, date, text) to authenticated;

-- -------------------------------------------------------------
-- 3. Sortear. p_numero null = al azar entre los boletos pagados;
--    con número = el que salió en tu sorteo (debe estar pagado).
--    Devuelve el número ganador.
-- -------------------------------------------------------------
create or replace function public.sortear_rifa(p_rifa_id bigint, p_numero integer default null)
returns smallint
language plpgsql security definer
set search_path = ''
as $$
declare
  r        public.rifa;
  v_numero smallint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador sortea' using errcode = '42501';
  end if;
  select * into r from public.rifa where id = p_rifa_id for update;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se sorteó' using errcode = 'P0001', hint = 'rifa';
  end if;

  if p_numero is null then
    select b.numero into v_numero from public.rifa_boleto b
     where b.rifa_id = p_rifa_id and b.pagado
     order by random() limit 1;
    if v_numero is null then
      raise exception 'No hay boletos pagados para sortear' using errcode = 'P0001', hint = 'boletos';
    end if;
  else
    select b.numero into v_numero from public.rifa_boleto b
     where b.rifa_id = p_rifa_id and b.numero = p_numero and b.pagado;
    if v_numero is null then
      raise exception 'El boleto % no está vendido y pagado', p_numero using errcode = 'P0001', hint = 'numero';
    end if;
  end if;

  update public.rifa set estado = 'sorteada', ganador = v_numero, sorteada_en = now() where id = p_rifa_id;
  return v_numero;
end;
$$;
revoke execute on function public.sortear_rifa(bigint, integer) from public, anon;
grant  execute on function public.sortear_rifa(bigint, integer) to authenticated;
