-- =============================================================
-- 042 · Libro de movimientos del Círculo, devoluciones y reintentos
--      (Círculo, etapa 1)
--
-- Necesita la 040 y la 041.
--
-- 1. LIBRO. La tarjeta de la 040 se recalcula completa en cada
--    consulta: si cambia una venta vieja, cambia también el pasado. El
--    libro anota cada sello una vez y nunca se edita: una corrección es
--    otro renglón con signo contrario, y un regalo ya ganado o entregado
--    no se mueve.
--    En esta etapa trabaja EN PARALELO: el cliente y el panel siguen
--    usando la tarjeta de la 040. circulo_comparar() dice si los dos
--    dan lo mismo. Cambiar al libro es otra etapa.
-- 2. DEVOLUCIONES. devolver_venta() deshace una venta entregada y deja
--    escrito quién, cuándo y por qué. El pedido queda «cancelado», que
--    ya está fuera de reportes, deudas y sellos.
-- 3. REINTENTOS. registrar_una_vez() guarda la clave de cada cobro: si
--    se va la red y se repite, devuelve la misma venta en vez de crear
--    otra.
--
-- El libro nunca detiene una venta: se actualiza al final de la
-- operación, sin esperar bloqueos, y si algo falla deja al cliente en
-- privado.circulo_pendiente para ponerse al día después.
--
-- Funciones que se reemplazan (misma firma): validar_transicion_pedido
-- (002), pasar_padrinos (041) y usar_regalo (040, solo el bloqueo). No cambia ventas, sellos ni regalos.
--
-- Pruebas: supabase/pruebas/seguridad.sql (343 en adelante).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Tablas
-- -------------------------------------------------------------
create table public.circulo_regla (
  version       integer primary key,
  desde         timestamptz not null default now(),
  sellos_meta   integer not null check (sellos_meta between 2 and 50),
  sellos_meses  integer not null check (sellos_meses > 0),
  regalo_dias   integer not null check (regalo_dias > 0),
  redondeo      integer not null check (redondeo > 0)
);
comment on table public.circulo_regla is 'Reglas del Círculo por versión. Para cambiar una se agrega otra versión; las usadas no se editan.';
insert into public.circulo_regla (version, sellos_meta, sellos_meses, regalo_dias, redondeo) values (1, 8, 6, 60, 10);

create table public.circulo_movimiento (
  id          bigint generated always as identity primary key,
  -- sin llave foránea a propósito: revisarla obligaría a esperar a quien
  -- tenga bloqueado al cliente. Lo cuida circulo_al_borrar_cliente.
  cliente_id  bigint not null,
  motivo      text not null check (motivo in ('compra', 'amigo', 'cuenta', 'correccion', 'devolucion', 'canje', 'canje_anulado', 'caducidad')),
  cantidad    integer not null check (cantidad <> 0),
  -- de dónde sale el sello: compra:<pedido>, amigo:<cliente>, cuenta
  fuente      text,
  monto       numeric(10,2),
  -- los sellos que cierra una caducidad
  cubre       text[],
  fecha       timestamptz not null,
  creado_en   timestamptz not null default now(),
  creado_por  uuid,
  clave       text not null unique
);
create index circulo_movimiento_cliente on public.circulo_movimiento (cliente_id, id);
comment on table public.circulo_movimiento is 'Libro de sellos. Solo se agregan renglones; una corrección es otro renglón. fecha = cuándo pasó, creado_en = cuándo se anotó.';

create table public.circulo_recompensa (
  id          bigint generated always as identity primary key,
  cliente_id  bigint not null,
  estado      text not null default 'disponible' check (estado in ('disponible', 'usada', 'cancelada')),
  sellos      integer not null,
  fuentes     text[] not null,
  valor       numeric(10,2) not null check (valor > 0),
  regla       integer not null references public.circulo_regla (version),
  ganada_en   timestamptz not null,
  vence_en    timestamptz,
  usada_en    timestamptz,
  pedido_id   bigint unique,
  creado_en   timestamptz not null default now(),
  check ((estado = 'usada') = (pedido_id is not null))
);
create index circulo_recompensa_cliente on public.circulo_recompensa (cliente_id, id);
comment on table public.circulo_recompensa is 'Regalos ganados. vence_en vacío = espera a que abra su cuenta.';

create table privado.circulo_pendiente (
  id         bigint generated always as identity primary key,
  cliente_id bigint not null,
  error      text,
  creado_en  timestamptz not null default now()
);
comment on table privado.circulo_pendiente is 'Clientes cuyo libro no se pudo actualizar al momento.';

create table public.pedido_devolucion (
  pedido_id   bigint primary key references public.pedido (id) on delete cascade,
  motivo      text not null check (length(btrim(motivo)) between 3 and 300),
  reembolso   numeric(10,2) not null check (reembolso >= 0),
  reingreso   boolean not null default false,
  creado_en   timestamptz not null default now(),
  creado_por  uuid
);
comment on table public.pedido_devolucion is 'Ventas entregadas que se devolvieron: por qué, cuánto dinero se regresó y si la pieza volvió al inventario.';

create table privado.operacion (
  clave      uuid primary key,
  funcion    text not null,
  huella     text not null,
  resultado  jsonb,
  creado_por uuid,
  creado_en  timestamptz not null default now()
);
comment on table privado.operacion is 'Cobros ya registrados, para no repetirlos si se reintenta.';

alter table public.circulo_regla       enable row level security;
alter table public.circulo_movimiento  enable row level security;
alter table public.circulo_recompensa  enable row level security;
alter table public.pedido_devolucion   enable row level security;
alter table privado.circulo_pendiente  enable row level security;
alter table privado.operacion          enable row level security;
create policy "solo admin" on public.circulo_regla      for select to authenticated using ((select privado.es_admin()));
create policy "solo admin" on public.circulo_movimiento for select to authenticated using ((select privado.es_admin()));
create policy "solo admin" on public.circulo_recompensa for select to authenticated using ((select privado.es_admin()));
create policy "solo admin" on public.pedido_devolucion  for select to authenticated using ((select privado.es_admin()));
revoke all on public.circulo_regla, public.circulo_movimiento, public.circulo_recompensa, public.pedido_devolucion from anon, authenticated;
revoke all on privado.circulo_pendiente, privado.operacion from public, anon, authenticated;
-- leer sí (con la RLS de arriba); escribir solo por las funciones
grant select on public.circulo_regla, public.circulo_movimiento, public.circulo_recompensa, public.pedido_devolucion to authenticated;

-- El libro no se edita. Dos excepciones: pasar todo a otro expediente de
-- la misma persona (unir clientes) y borrarlo cuando se borra al cliente.
create or replace function privado.circulo_no_se_edita()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'circulo_movimiento' then
    if tg_op = 'UPDATE' and to_jsonb(new) - 'cliente_id' = to_jsonb(old) - 'cliente_id' then
      return new;
    end if;
    if tg_op = 'DELETE' and not exists (select 1 from public.cliente where id = old.cliente_id) then
      return old;
    end if;
  end if;
  raise exception 'El libro del Círculo no se edita: se agrega otro renglón' using errcode = 'P0001';
end;
$$;
revoke execute on function privado.circulo_no_se_edita() from public, anon, authenticated;
create trigger circulo_no_se_edita before update or delete on public.circulo_movimiento
  for each row execute function privado.circulo_no_se_edita();
create trigger circulo_no_se_edita before update or delete on public.circulo_regla
  for each row execute function privado.circulo_no_se_edita();

-- -------------------------------------------------------------
-- 2. Poner al día el libro de un cliente
-- -------------------------------------------------------------
-- Desde cuándo tiene cuenta (igual que privado.tarjeta)
create or replace function privado.circulo_cuenta_desde(p_cliente_id bigint)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  select greatest(coalesce(u.email_confirmed_at, u.phone_confirmed_at), l.arranque)
    from public.cliente c join auth.users u on u.id = c.auth_user_id cross join privado.lealtad l
   where c.id = p_cliente_id and coalesce(u.email_confirmed_at, u.phone_confirmed_at) is not null;
$$;
revoke execute on function privado.circulo_cuenta_desde(bigint) from public, anon, authenticated;

-- Los sellos que le tocan según sus ventas de hoy. Mismas reglas que
-- privado.tarjeta (040), que se retira cuando el libro la reemplace.
create or replace function privado.circulo_debidos(p_cliente_id bigint)
returns table (fuente text, motivo text, fecha timestamptz, monto numeric, orden integer, origen bigint)
language sql stable security definer
set search_path = ''
as $$
  with c as (select privado.circulo_cuenta_desde(p_cliente_id) as cuenta, l.* from privado.lealtad l)
  select 'compra:' || d.pedido_id, 'compra', case when d.fecha < c.arranque then c.cuenta else d.fecha end, d.monto, 1, d.pedido_id
    from c cross join lateral privado.decants_pagados(p_cliente_id) d
   where d.fecha >= c.arranque or (c.cuenta is not null and d.fecha >= c.compras_desde)
  union all
  select 'amigo:' || cp.cliente_id, 'amigo', greatest(d.fecha, cp.creado_en), d.monto, 2, cp.cliente_id
    from public.cliente_padrino cp
    cross join lateral (select * from privado.decants_pagados(cp.cliente_id) x order by x.fecha, x.pedido_id limit 1) d
   where cp.padrino_id = p_cliente_id
  union all
  select 'cuenta', 'cuenta', c.cuenta, null, 0, 0 from c where c.cuenta is not null;
$$;
revoke execute on function privado.circulo_debidos(bigint) from public, anon, authenticated;

create or replace function privado.circulo_saldo(p_cliente_id bigint)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(cantidad), 0)::integer from public.circulo_movimiento where cliente_id = p_cliente_id;
$$;
revoke execute on function privado.circulo_saldo(bigint) from public, anon, authenticated;

-- Sellos vigentes: anotados, sin gastar en un regalo y sin caducar.
create or replace function privado.circulo_abiertos(p_cliente_id bigint)
returns table (fuente text, fecha timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select m.fuente, max(m.fecha) filter (where m.cantidad > 0)
    from public.circulo_movimiento m
   where m.cliente_id = p_cliente_id and m.fuente is not null
     and not exists (select 1 from public.circulo_recompensa r
                      where r.cliente_id = p_cliente_id and r.estado <> 'cancelada' and m.fuente = any (r.fuentes))
     and not exists (select 1 from public.circulo_movimiento k
                      where k.cliente_id = p_cliente_id and k.motivo = 'caducidad' and m.fuente = any (k.cubre))
   group by m.fuente having sum(m.cantidad) > 0;
$$;
revoke execute on function privado.circulo_abiertos(bigint) from public, anon, authenticated;

create or replace function privado.circulo_anotar(p_cliente_id bigint, p_motivo text, p_cantidad integer, p_fecha timestamptz,
                                                  p_fuente text default null, p_monto numeric default null, p_cubre text[] default null)
returns void
language sql security definer
set search_path = ''
as $$
  -- la clave lleva el número de renglón del cliente: dos anotaciones a la
  -- vez chocan en vez de duplicarse
  insert into public.circulo_movimiento (cliente_id, motivo, cantidad, fecha, fuente, monto, cubre, creado_por, clave)
  select p_cliente_id, p_motivo, p_cantidad, p_fecha, p_fuente, p_monto, p_cubre, auth.uid(),
         p_cliente_id || ':' || (coalesce(max(m.id), 0)) || ':' || p_motivo || ':' || coalesce(p_fuente, '')
    from public.circulo_movimiento m where m.cliente_id = p_cliente_id;
$$;
revoke execute on function privado.circulo_anotar(bigint, text, integer, timestamptz, text, numeric, text[]) from public, anon, authenticated;

-- Caducan todos los vigentes si pasó el plazo desde el último.
create or replace function privado.circulo_caducar(p_cliente_id bigint, p_hasta timestamptz, p_meses integer)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_saldo  integer := privado.circulo_saldo(p_cliente_id);
  v_ultimo timestamptz;
  v_cubre  text[];
begin
  if v_saldo <= 0 then return; end if;
  select max(fecha), array_agg(fuente) into v_ultimo, v_cubre from privado.circulo_abiertos(p_cliente_id);
  if v_ultimo is null or p_hasta <= v_ultimo + make_interval(months => p_meses) then return; end if;
  perform privado.circulo_anotar(p_cliente_id, 'caducidad', -v_saldo, v_ultimo + make_interval(months => p_meses), null, null, v_cubre);
end;
$$;
revoke execute on function privado.circulo_caducar(bigint, timestamptz, integer) from public, anon, authenticated;

-- Compara lo que le toca con lo anotado y agrega solo la diferencia.
-- Llamarla dos veces no cambia nada. Quien la llama ya tiene el turno
-- del cliente (circulo_avisar o circulo_al_dia).
create or replace function privado.circulo_sincronizar(p_cliente_id bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  g        public.circulo_regla;
  v_cuenta timestamptz;
  s        record;
  v_rec    public.circulo_recompensa;
  v_valor  numeric;
  v_fs     text[];
begin
  if not privado.puede_tener_tarjeta(p_cliente_id) then return; end if;
  select * into g from public.circulo_regla where desde <= now() order by version desc limit 1;
  v_cuenta := privado.circulo_cuenta_desde(p_cliente_id);

  -- a) lo anotado que ya no le toca
  for s in
    with d as materialized (select x.fuente from privado.circulo_debidos(p_cliente_id) x)
    select m.fuente, sum(m.cantidad)::integer - (d.fuente is not null)::integer as sobra,
           exists (select 1 from public.pedido_devolucion v where m.fuente = 'compra:' || v.pedido_id) as devuelta,
           exists (select 1 from public.circulo_movimiento k where k.cliente_id = p_cliente_id and k.motivo = 'caducidad' and m.fuente = any (k.cubre)) as caduco
      from public.circulo_movimiento m
      left join d on d.fuente = m.fuente
     where m.cliente_id = p_cliente_id and m.fuente is not null
     group by m.fuente, d.fuente
    having sum(m.cantidad)::integer > (d.fuente is not null)::integer
     order by m.fuente
  loop
    perform privado.circulo_anotar(p_cliente_id, case when s.devuelta then 'devolucion' else 'correccion' end, -s.sobra, now(), s.fuente);
    -- si ese sello ya había caducado, no se le cobra otra vez
    if s.caduco then
      perform privado.circulo_anotar(p_cliente_id, 'caducidad', s.sobra, now());
    end if;
  end loop;

  -- b) si quedó debiendo y tiene un regalo sin usar, el regalo vuelve a
  --    ser sellos. Uno ya entregado no se toca: queda la deuda.
  while privado.circulo_saldo(p_cliente_id) < 0 loop
    v_rec := null;
    select * into v_rec from public.circulo_recompensa
     where cliente_id = p_cliente_id and estado = 'disponible' and (vence_en is null or vence_en >= now())
     order by id desc limit 1;
    exit when v_rec.id is null;
    update public.circulo_recompensa set estado = 'cancelada' where id = v_rec.id;
    perform privado.circulo_anotar(p_cliente_id, 'canje_anulado', v_rec.sellos, now());
  end loop;

  -- c) lo que le toca y no está anotado, en orden de fecha
  for s in
    select d.* from privado.circulo_debidos(p_cliente_id) d
     where coalesce((select sum(m.cantidad) from public.circulo_movimiento m where m.cliente_id = p_cliente_id and m.fuente = d.fuente), 0) <= 0
     order by d.fecha, d.orden, d.origen
  loop
    perform privado.circulo_caducar(p_cliente_id, s.fecha, g.sellos_meses);
    perform privado.circulo_anotar(p_cliente_id, s.motivo, 1, s.fecha, s.fuente, s.monto);
    if exists (select 1 from public.circulo_movimiento k where k.cliente_id = p_cliente_id and k.motivo = 'caducidad' and s.fuente = any (k.cubre)) then
      perform privado.circulo_anotar(p_cliente_id, 'caducidad', -1, s.fecha);
    end if;
    if privado.circulo_saldo(p_cliente_id) >= g.sellos_meta then
      select ceil(avg(d.monto) / g.redondeo) * g.redondeo, array_agg(a.fuente) into v_valor, v_fs
        from privado.circulo_abiertos(p_cliente_id) a left join privado.circulo_debidos(p_cliente_id) d on d.fuente = a.fuente;
      insert into public.circulo_recompensa (cliente_id, sellos, fuentes, valor, regla, ganada_en)
      values (p_cliente_id, g.sellos_meta, v_fs, v_valor, g.version, s.fecha);
      perform privado.circulo_anotar(p_cliente_id, 'canje', -g.sellos_meta, s.fecha);
    end if;
  end loop;
  perform privado.circulo_caducar(p_cliente_id, now(), g.sellos_meses);

  -- d) el plazo del regalo empieza cuando hay cuenta
  if v_cuenta is not null then
    update public.circulo_recompensa set vence_en = greatest(ganada_en, v_cuenta) + make_interval(days => g.regalo_dias)
     where cliente_id = p_cliente_id and estado = 'disponible' and vence_en is null;
  end if;

  -- e) entregas: la que se deshizo libera su regalo (mínimo 7 días para
  --    usarlo) y la nueva toma el que vence primero
  update public.circulo_recompensa r set estado = 'disponible', pedido_id = null, usada_en = null, vence_en = greatest(r.vence_en, now() + interval '7 days')
   where r.cliente_id = p_cliente_id and r.estado = 'usada'
     and not exists (select 1 from public.regalo_uso u join public.pedido p on p.id = u.pedido_id where u.pedido_id = r.pedido_id and p.cliente_id = p_cliente_id);
  for s in
    select u.pedido_id, u.creado_en from public.regalo_uso u join public.pedido p on p.id = u.pedido_id
     where p.cliente_id = p_cliente_id and not exists (select 1 from public.circulo_recompensa r where r.pedido_id = u.pedido_id)
     order by u.creado_en, u.pedido_id
  loop
    update public.circulo_recompensa set estado = 'usada', pedido_id = s.pedido_id, usada_en = s.creado_en
     where id = (select r.id from public.circulo_recompensa r
                  where r.cliente_id = p_cliente_id and r.estado = 'disponible' and r.vence_en >= s.creado_en
                  order by r.vence_en, r.id limit 1);
  end loop;
end;
$$;
revoke execute on function privado.circulo_sincronizar(bigint) from public, anon, authenticated;

-- Desde una venta: si otro movimiento del mismo cliente está en curso, o
-- algo falla, no espera ni detiene nada; lo deja pendiente.
create or replace function privado.circulo_avisar(p_cliente_id bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_error text;
begin
  if p_cliente_id is null then return; end if;
  if not pg_try_advisory_xact_lock(4200, p_cliente_id::integer) then
    insert into privado.circulo_pendiente (cliente_id) values (p_cliente_id);
    return;
  end if;
  begin
    perform privado.circulo_sincronizar(p_cliente_id);
  exception when others then
    get stacked diagnostics v_error = message_text;
    insert into privado.circulo_pendiente (cliente_id, error) values (p_cliente_id, left(v_error, 500));
  end;
end;
$$;
revoke execute on function privado.circulo_avisar(bigint) from public, anon, authenticated;

create or replace function privado.circulo_al_dia()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  for v_id in select id from public.cliente c where privado.puede_tener_tarjeta(c.id) order by id loop
    perform pg_advisory_xact_lock(4200, v_id::integer);
    delete from privado.circulo_pendiente where cliente_id = v_id;
    perform privado.circulo_sincronizar(v_id);
  end loop;
end;
$$;
revoke execute on function privado.circulo_al_dia() from public, anon, authenticated;

-- -------------------------------------------------------------
-- 3. Qué lo actualiza (al terminar cada operación)
-- -------------------------------------------------------------
create or replace function privado.circulo_al_cambiar()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_id  bigint;
begin
  if tg_table_name = 'pedido' then
    if tg_op = 'UPDATE' and (old.cliente_id, old.estado, old.anticipo, old.precio_pactado, old.decant_ml)
       is not distinct from (new.cliente_id, new.estado, new.anticipo, new.precio_pactado, new.decant_ml) then
      return null;
    end if;
    if coalesce(new.decant_ml, old.decant_ml) is null then return null; end if;
    v_ids := array[old.cliente_id, new.cliente_id];
    -- la primera compra de un amigo es un sello para quien lo invitó
    v_ids := v_ids || array(select padrino_id from public.cliente_padrino where cliente_id = any (v_ids));
  elsif tg_table_name = 'regalo_uso' then
    v_ids := array(select cliente_id from public.pedido where id = coalesce(new.pedido_id, old.pedido_id));
  elsif tg_table_name = 'cliente_padrino' then
    v_ids := array[old.padrino_id, new.padrino_id];
  elsif tg_table_name = 'cliente' then
    v_ids := array[new.id];
  else -- auth.users
    v_ids := array(select id from public.cliente where auth_user_id = new.id);
  end if;
  for v_id in select distinct x from unnest(v_ids) x where x is not null order by x loop
    perform privado.circulo_avisar(v_id);
  end loop;
  return null;
end;
$$;
revoke execute on function privado.circulo_al_cambiar() from public, anon, authenticated;

create constraint trigger circulo_al_cambiar after insert or update or delete on public.pedido
  deferrable initially deferred for each row execute function privado.circulo_al_cambiar();
create constraint trigger circulo_al_cambiar after insert or delete on public.regalo_uso
  deferrable initially deferred for each row execute function privado.circulo_al_cambiar();
create constraint trigger circulo_al_cambiar after insert or update or delete on public.cliente_padrino
  deferrable initially deferred for each row execute function privado.circulo_al_cambiar();
create constraint trigger circulo_al_cambiar after insert or update of auth_user_id, activo, nombre on public.cliente
  deferrable initially deferred for each row execute function privado.circulo_al_cambiar();
create constraint trigger circulo_al_confirmar after update of email_confirmed_at, phone_confirmed_at on auth.users
  deferrable initially deferred for each row execute function privado.circulo_al_cambiar();

create or replace function privado.circulo_al_borrar_cliente()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  delete from public.circulo_movimiento where cliente_id = old.id;
  delete from public.circulo_recompensa where cliente_id = old.id;
  delete from privado.circulo_pendiente where cliente_id = old.id;
  return null;
end;
$$;
revoke execute on function privado.circulo_al_borrar_cliente() from public, anon, authenticated;
create trigger circulo_al_borrar_cliente after delete on public.cliente
  for each row execute function privado.circulo_al_borrar_cliente();

-- Unir expedientes: el libro del que sobra pasa al que queda
create or replace function privado.pasar_padrinos(p_sobra bigint, p_queda bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_amigo bigint;
begin
  insert into privado.telefono_anterior (cliente_id, telefono, cambiado_en)
  select p_queda, telefono, cambiado_en from privado.telefono_anterior where cliente_id = p_sobra
  on conflict do nothing;
  update public.circulo_movimiento set cliente_id = p_queda where cliente_id = p_sobra;
  update public.circulo_recompensa set cliente_id = p_queda where cliente_id = p_sobra;
  delete from public.cliente_padrino
   where (cliente_id = p_sobra and padrino_id = p_queda) or (cliente_id = p_queda and padrino_id = p_sobra);
  update public.cliente_padrino set padrino_id = p_queda where padrino_id = p_sobra;
  update public.cliente_padrino set cliente_id = p_queda
   where cliente_id = p_sobra
     and not exists (select 1 from public.cliente_padrino x where x.cliente_id = p_queda);
  -- el código que ya repartió sigue sirviendo si el que queda no tenía
  update public.cliente_invitacion set cliente_id = p_queda
   where cliente_id = p_sobra
     and not exists (select 1 from public.cliente_invitacion x where x.cliente_id = p_queda);
  -- los dos llaman aquí cuando las ventas ya se movieron: si alguien
  -- resulta ser un cliente de antes, deja de contar como amigo nuevo
  for v_amigo in select cliente_id from public.cliente_padrino where cliente_id = p_queda or padrino_id = p_queda loop
    perform privado.revisar_padrino(v_amigo);
  end loop;
end;
$$;
revoke execute on function privado.pasar_padrinos(bigint, bigint) from public, anon, authenticated;

-- -------------------------------------------------------------
-- 4. ¿El libro da lo mismo que la tarjeta?
-- -------------------------------------------------------------
create or replace function public.circulo_comparar()
returns table (cliente_id bigint, sellos_tarjeta integer, sellos_libro integer, regalos_tarjeta text, regalos_libro text, coincide boolean)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not privado.es_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  perform privado.circulo_al_dia();
  return query
  with x as (
    select c.id, (t.j->>'sellos')::integer as st, privado.circulo_saldo(c.id) as sl,
           coalesce((select string_agg(e || case when e = 'usado' then '' else ' $' || v end, ', ' order by e, v)
                       from (select r->>'estado' as e, (r->>'valor')::numeric::integer as v from jsonb_array_elements(t.j->'regalos') r) a), '') as rt,
           coalesce((select string_agg(e || case when e = 'usado' then '' else ' $' || v end, ', ' order by e, v)
                       from (select case when r.estado = 'usada' then 'usado' when r.vence_en is null then 'sin_cuenta'
                                         when r.vence_en < now() then 'vencido' else 'disponible' end as e, r.valor::integer as v
                               from public.circulo_recompensa r where r.cliente_id = c.id and r.estado <> 'cancelada') b), '') as rl
      from public.cliente c cross join lateral (select privado.tarjeta(c.id) as j) t
     where t.j is not null)
  select x.id, x.st, x.sl, x.rt, x.rl, x.st = x.sl and x.rt = x.rl from x order by 6, 1;
end;
$$;
comment on function public.circulo_comparar() is 'Pone el libro al día y lo compara con la tarjeta de sellos, cliente por cliente. Solo admin.';
revoke execute on function public.circulo_comparar() from public, anon;
grant  execute on function public.circulo_comparar() to authenticated;

-- -------------------------------------------------------------
-- 5. Devoluciones
-- -------------------------------------------------------------
create or replace function public.validar_transicion_pedido()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if old.estado = new.estado then
    return new;
  end if;

  -- una venta entregada solo se cancela por devolver_venta. Se compara
  -- current_user para que nadie lo haga escribiendo directo en la tabla.
  if old.estado = 'entregado' and new.estado = 'cancelado' and current_user <> 'authenticated'
     and exists (select 1 from public.pedido_devolucion d where d.pedido_id = old.id) then
    return new;
  end if;

  if old.estado in ('entregado','cancelado') then
    raise exception 'El pedido % ya está % y no puede cambiar de estado', old.id, old.estado;
  end if;

  if not (
       (old.estado = 'consultado' and new.estado in ('apartado','cancelado'))
    or (old.estado = 'apartado'   and new.estado in ('comprado','cancelado'))
    or (old.estado = 'comprado'   and new.estado in ('entregado','cancelado'))
  ) then
    raise exception 'Transición no permitida: % -> %', old.estado, new.estado;
  end if;

  return new;
end;
$$;

-- p_reingreso: la botella vuelve al inventario. Un decant no regresa al
-- frasco: ya salió de la tienda.
create or replace function public.devolver_venta(p_pedido_id bigint, p_motivo text, p_reingreso boolean default false)
returns numeric
language plpgsql security definer
set search_path = ''
as $$
declare
  p        public.pedido;
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 300);
  v_piezas integer;
  v_hecha  numeric;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra devoluciones' using errcode = '42501';
  end if;
  if length(v_motivo) < 3 then
    raise exception 'Escribe por qué lo devolvió' using errcode = 'P0001', hint = 'motivo';
  end if;
  select * into p from public.pedido where id = p_pedido_id for update;
  if not found then
    raise exception 'Esa venta ya no existe' using errcode = 'P0002';
  end if;
  -- repetir la misma devolución no hace nada nuevo
  select reembolso into v_hecha from public.pedido_devolucion where pedido_id = p.id;
  if found then
    return v_hecha;
  end if;
  if p.estado <> 'entregado' then
    raise exception 'Solo se devuelve una venta entregada. Un pedido en curso se cancela.' using errcode = 'P0001', hint = 'estado';
  end if;
  if p_reingreso and p.decant_ml is not null then
    raise exception 'Un decant no vuelve al frasco' using errcode = 'P0001', hint = 'reingreso';
  end if;

  insert into public.pedido_devolucion (pedido_id, motivo, reembolso, reingreso, creado_por)
  values (p.id, v_motivo, p.anticipo, coalesce(p_reingreso, false), auth.uid());
  -- si era un regalo, vuelve a estar disponible
  delete from public.regalo_uso where pedido_id = p.id;
  -- su boleto sale de la rifa si todavía no se sortea
  delete from public.rifa_boleto b using public.rifa r where b.pedido_id = p.id and r.id = b.rifa_id and r.estado = 'abierta';
  update public.pedido set estado = 'cancelado' where id = p.id;

  if p_reingreso then
    -- sin inventario de ese perfume (sobre pedido) no hay qué sumar
    update public.existencia set piezas = piezas + 1, actualizado_en = now() where presentacion_id = p.presentacion_id returning piezas into v_piezas;
    if v_piezas is not null then
      insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, razon, nota)
      values (p.presentacion_id, 1, v_piezas, 'alta', 'devolucion', 'Devolución del pedido #' || p.id);
    end if;
  end if;
  return p.anticipo;
end;
$$;
comment on function public.devolver_venta(bigint, text, boolean) is 'Deshace una venta entregada y deja escrito por qué. Devuelve cuánto dinero hay que regresar. Solo admin.';
revoke execute on function public.devolver_venta(bigint, text, boolean) from public, anon;
grant  execute on function public.devolver_venta(bigint, text, boolean) to authenticated;

-- -------------------------------------------------------------
-- 6. Un cobro se registra una sola vez
-- -------------------------------------------------------------
-- El panel manda la misma clave al reintentar. Si la primera vez falló,
-- no quedó guardada y se intenta de nuevo; si sí quedó, devuelve aquel
-- resultado.
create or replace function public.registrar_una_vez(p_clave uuid, p_funcion text, p_datos jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  o        privado.operacion;
  v_huella text := md5(p_funcion || coalesce(p_datos, '{}')::text);
  d        jsonb := coalesce(p_datos, '{}');
  v_r      jsonb;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra ventas' using errcode = '42501';
  end if;
  if p_clave is null then
    raise exception 'Falta la clave' using errcode = 'P0001';
  end if;
  -- si la otra llamada sigue en curso, aquí espera a que termine
  insert into privado.operacion (clave, funcion, huella, creado_por) values (p_clave, p_funcion, v_huella, auth.uid())
  on conflict (clave) do nothing;
  if not found then
    select * into o from privado.operacion where clave = p_clave;
    if o.huella <> v_huella then
      raise exception 'Esa venta ya se registró con otros datos. Revísala en Ventas antes de repetirla.' using errcode = 'P0001', hint = 'clave';
    end if;
    return o.resultado;
  end if;

  case p_funcion
    when 'vender_decant' then
      v_r := to_jsonb(public.vender_decant(
        (d->>'p_cliente_id')::bigint, (d->>'p_presentacion_id')::bigint, (d->>'p_ml')::integer, (d->>'p_precio_lista')::numeric,
        coalesce((d->>'p_descuento')::numeric, 0), coalesce((d->>'p_pago')::numeric, 0), d->>'p_forma', coalesce((d->>'p_fiado')::boolean, false),
        d->>'p_notas', d->>'p_nota_interna', coalesce((d->>'p_recordar_precio')::boolean, false)));
    when 'vender_decants' then
      v_r := to_jsonb(public.vender_decants(
        (d->>'p_cliente_id')::bigint, d->'p_lineas', coalesce((d->>'p_pago')::numeric, 0), d->>'p_forma',
        coalesce((d->>'p_fiado')::boolean, false), d->>'p_nota_interna'));
    when 'crear_pedido_admin' then
      v_r := to_jsonb(public.crear_pedido_admin(
        (d->>'p_cliente_id')::bigint, (d->>'p_presentacion_id')::bigint, (d->>'p_precio_lista')::numeric,
        coalesce((d->>'p_descuento')::numeric, 0), coalesce((d->>'p_pago')::numeric, 0), d->>'p_forma', coalesce((d->>'p_entregado')::boolean, false),
        d->>'p_ciudad', d->>'p_notas', d->>'p_nota_interna', coalesce((d->>'p_fiado')::boolean, false)));
    when 'usar_regalo' then
      v_r := to_jsonb(public.usar_regalo(
        (d->>'p_cliente_id')::bigint, (d->>'p_presentacion_id')::bigint, (d->>'p_ml')::integer, (d->>'p_precio_lista')::numeric, d->>'p_forma'));
    when 'registrar_pago' then
      v_r := to_jsonb(public.registrar_pago((d->>'p_pedido_id')::bigint, (d->>'p_monto')::numeric, d->>'p_forma', d->>'p_nota'));
    else
      raise exception 'Operación desconocida' using errcode = 'P0001';
  end case;
  update privado.operacion set resultado = v_r where clave = p_clave;
  return v_r;
end;
$$;
comment on function public.registrar_una_vez(uuid, text, jsonb) is 'Registra un cobro con una clave: repetirla devuelve el mismo resultado. Solo admin.';
revoke execute on function public.registrar_una_vez(uuid, text, jsonb) from public, anon;
grant  execute on function public.registrar_una_vez(uuid, text, jsonb) to authenticated;

-- -------------------------------------------------------------
-- 7. Entregar un regalo mientras se registra otra venta del cliente
-- -------------------------------------------------------------
-- Igual que en la 040; solo cambia el tipo de bloqueo. Con el de antes,
-- las dos operaciones podían esperarse una a la otra y una fallaba.
create or replace function public.usar_regalo(
  p_cliente_id      bigint,
  p_presentacion_id bigint,
  p_ml              integer,
  p_precio_lista    numeric,
  p_forma           text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  t        jsonb;
  r        jsonb;
  f        public.decant_frasco;
  v_envase numeric;
  v_paga   numeric;
  v_id     bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador entrega regalos' using errcode = '42501';
  end if;
  -- dos toques seguidos no entregan dos veces el mismo regalo
  -- («no key»: una venta del mismo cliente al mismo tiempo no se traba con esto)
  perform 1 from public.cliente where id = p_cliente_id for no key update;
  t := privado.tarjeta(p_cliente_id);
  if t is null then
    raise exception 'Ese cliente no existe o está dado de baja' using errcode = 'P0001', hint = 'cliente';
  end if;
  select x into r from jsonb_array_elements(t->'regalos') x
   where x->>'estado' = 'disponible' order by x->>'vence_en', (x->>'numero')::int limit 1;
  if r is null then
    if exists (select 1 from jsonb_array_elements(t->'regalos') x where x->>'estado' = 'sin_cuenta') then
      raise exception 'Para usar su regalo primero debe crear su cuenta en la página' using errcode = 'P0001', hint = 'sin_cuenta';
    end if;
    raise exception 'Este cliente no tiene un regalo disponible' using errcode = 'P0001', hint = 'sin_regalo';
  end if;

  if not exists (select 1 from public.presentacion where id = p_presentacion_id) then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if p_ml is null or p_ml <= 0 or p_ml > 100 then
    raise exception 'El decant debe ser de 1 a 100 ml' using errcode = 'P0001', hint = 'ml';
  end if;
  if p_precio_lista is null or p_precio_lista <= 0 or p_precio_lista > 100000 then
    raise exception 'El precio del decant debe ser mayor que cero' using errcode = 'P0001', hint = 'precio';
  end if;
  v_paga := greatest(p_precio_lista - (r->>'valor')::numeric, 0);
  if v_paga > 0 and p_forma is null then
    raise exception 'Elige cómo pagó la diferencia' using errcode = 'P0001', hint = 'forma';
  end if;

  select * into f from public.decant_frasco
   where presentacion_id = p_presentacion_id and cerrado_en is null for update;
  if not found then
    raise exception 'No tienes un frasco abierto de este perfume. Ábrelo primero.' using errcode = 'P0001', hint = 'frasco';
  end if;
  if not f.sin_medir and f.ml_restante < p_ml then
    raise exception 'Al frasco solo le quedan % ml. Corrige los ml del frasco o abre otro.', f.ml_restante using errcode = 'P0001', hint = 'ml';
  end if;

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado, descuento, decant_ml, decant_frasco_id)
  values (p_cliente_id, p_presentacion_id, 'entregado', 0, v_paga, p_precio_lista - v_paga, p_ml, f.id)
  returning id into v_id;
  insert into public.regalo_uso (pedido_id, numero, valor) values (v_id, (r->>'numero')::int, (r->>'valor')::numeric);
  if v_paga > 0 then
    insert into public.pedido_pago (pedido_id, monto, forma, nota) values (v_id, v_paga, p_forma, 'Diferencia de su decant de regalo');
  end if;
  select costo_envase into v_envase from public.decant_tamano where ml = p_ml;
  insert into public.pedido_costo (pedido_id, costo, origen)
  values (v_id, round(f.costo / f.ml_inicial * p_ml + coalesce(v_envase, 0), 2), 'catalogo')
  on conflict (pedido_id) do update set costo = excluded.costo, origen = 'catalogo';
  update public.decant_frasco
     set ml_vendido  = ml_vendido + p_ml,
         ml_restante = case when sin_medir then ml_restante else ml_restante - p_ml end
   where id = f.id;
  insert into public.pedido_nota_interna (pedido_id, nota)
  values (v_id, 'Regalo de su tarjeta de sellos (vale $' || (r->>'valor')::numeric::int || ')');
  return v_id;
end;
$$;

-- -------------------------------------------------------------
-- 8. Lo que ya existe entra al libro con su fecha original
-- -------------------------------------------------------------
select privado.circulo_al_dia();

-- -------------------------------------------------------------
-- Cómo deshacer esta migración (no se corre sola)
-- -------------------------------------------------------------
-- Para apagar solo el libro, sin perder lo anotado:
--   drop trigger circulo_al_cambiar on public.pedido;           drop trigger circulo_al_cambiar on public.regalo_uso;
--   drop trigger circulo_al_cambiar on public.cliente_padrino;  drop trigger circulo_al_cambiar on public.cliente;
--   drop trigger circulo_al_confirmar on auth.users;
-- La tarjeta de sellos sigue igual, porque no usa el libro.
