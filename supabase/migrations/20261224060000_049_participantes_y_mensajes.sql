-- =============================================================
-- 049 · Rifas: participantes y mensajes
--
-- Necesita la 048.
--
-- 1. rifa_boleto.cliente_id: de qué cliente es un boleto apartado a
--    mano. Los que vienen de una venta ya lo saben por la venta, así que
--    ahí se queda vacío (nunca hay dos respuestas distintas). Lo liga el
--    administrador: la base no une a nadie por parecerse.
-- 2. cliente_permiso: si el cliente quiere avisos de sus rifas y
--    promociones. Cada respuesta es un renglón nuevo; vale la última.
-- 3. mensaje: lo que preparaste para WhatsApp y lo que tú dijiste que sí
--    enviaste. Abrir WhatsApp solo lo deja «preparado».
-- 4. unir_clientes pasa también boletos ligados, mensajes y permisos, y
--    boleto_guarda deja ligar un boleto de una rifa ya cerrada.
--
-- No cambia boletos, rifas ni clientes que ya existen.
-- Pruebas: supabase/pruebas/seguridad.sql (480 a 488).
-- =============================================================

-- -------------------------------------------------------------
-- 1. El boleto a mano y su cliente
-- -------------------------------------------------------------
alter table public.rifa_boleto
  add column cliente_id bigint references public.cliente (id) on delete set null,
  add constraint rifa_boleto_un_solo_dueno check (cliente_id is null or pedido_id is null);
comment on column public.rifa_boleto.cliente_id is 'Solo en los apartados a mano. Si el boleto viene de una venta, su cliente es el de la venta.';
create index rifa_boleto_cliente_idx on public.rifa_boleto (cliente_id) where cliente_id is not null;

create or replace function privado.boleto_guarda()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  b public.rifa_boleto := case when tg_op = 'DELETE' then old else new end;
  r public.rifa;
begin
  -- se borró la venta de una rifa ya cerrada: el boleto queda, sin su enlace
  if tg_op = 'UPDATE' and new.pedido_id is null
     and to_jsonb(new) - 'pedido_id' = to_jsonb(old) - 'pedido_id' then
    return new;
  end if;
  -- decir de qué cliente es no cambia el boleto: se puede aunque la rifa ya cerró
  if tg_op = 'UPDATE' and to_jsonb(new) - 'cliente_id' = to_jsonb(old) - 'cliente_id' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.rifa_id, new.numero) is distinct from (old.rifa_id, old.numero) then
    raise exception 'Un boleto no cambia de número' using errcode = '42501';
  end if;
  -- espera a que termine un sorteo en curso y lee cómo quedó
  select * into r from public.rifa where id = b.rifa_id for update;
  if not found then
    return b; -- se está borrando la rifa completa (rifa_guarda ya revisó)
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se cerró; sus boletos no se mueven' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and b.numero > r.boletos then
    raise exception 'Esa rifa solo tiene % boletos', r.boletos using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and old.pagado and old.pedido_id is null and r.automatica is null then
    raise exception 'El boleto % está pagado: primero quita el pago', old.numero using errcode = 'P0001', hint = 'numeros';
  end if;
  return b;
end;
$$;

create or replace function public.ligar_boletos(p_rifa_id bigint, p_numeros integer[], p_cliente_id bigint)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador maneja rifas' using errcode = '42501';
  end if;
  -- null = quitar la liga
  if p_cliente_id is not null and not exists (
    select 1 from public.cliente c where c.id = p_cliente_id and c.rol <> 'admin' and lower(btrim(c.nombre)) <> 'venta de mostrador'
  ) then
    raise exception 'Elige un cliente de tu lista' using errcode = 'P0001', hint = 'cliente';
  end if;
  update public.rifa_boleto set cliente_id = p_cliente_id
   where rifa_id = p_rifa_id and numero = any (p_numeros) and pedido_id is null;
  get diagnostics v_total = row_count;
  if v_total = 0 or v_total <> (select count(distinct n) from unnest(p_numeros) n) then
    raise exception 'Alguno de esos boletos viene de una venta o ya no está apartado. Recarga la rifa.' using errcode = 'P0001', hint = 'numeros';
  end if;
  return v_total;
end;
$$;
comment on function public.ligar_boletos(bigint, integer[], bigint) is 'Dice de qué cliente son esos boletos apartados a mano (null = de nadie). Solo admin.';
revoke execute on function public.ligar_boletos(bigint, integer[], bigint) from public, anon;
grant  execute on function public.ligar_boletos(bigint, integer[], bigint) to authenticated;

-- -------------------------------------------------------------
-- 2. Permisos
-- -------------------------------------------------------------
create table public.cliente_permiso (
  id         bigint generated always as identity primary key,
  cliente_id bigint not null references public.cliente (id) on delete cascade,
  tipo       text not null check (tipo in ('avisos', 'promociones')),
  acepta     boolean not null,
  como       text not null check (char_length(btrim(como)) between 3 and 200),
  hecho_por  uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
comment on table public.cliente_permiso is 'Qué mensajes aceptó o rechazó cada cliente y cómo lo dijo. Vale el último renglón. Solo admin.';
create index cliente_permiso_ultimo_idx on public.cliente_permiso (cliente_id, tipo, id desc);
alter table public.cliente_permiso enable row level security;
create policy "solo admin" on public.cliente_permiso
  for select to authenticated using ((select privado.es_admin()));
revoke all on public.cliente_permiso from public, anon, authenticated;
grant select on public.cliente_permiso to authenticated;

create or replace function public.anotar_permiso(p_cliente_id bigint, p_tipo text, p_acepta boolean, p_como text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador anota permisos' using errcode = '42501';
  end if;
  if p_acepta is null or coalesce(p_tipo, '') not in ('avisos', 'promociones') then
    raise exception 'Falta decir qué aceptó' using errcode = 'P0001', hint = 'permiso';
  end if;
  if char_length(btrim(coalesce(p_como, ''))) < 3 then
    raise exception 'Escribe cómo te lo dijo' using errcode = 'P0001', hint = 'motivo';
  end if;
  if not exists (select 1 from public.cliente where id = p_cliente_id) then
    raise exception 'Ese cliente ya no existe' using errcode = 'P0001', hint = 'cliente';
  end if;
  insert into public.cliente_permiso (cliente_id, tipo, acepta, como)
  values (p_cliente_id, p_tipo, p_acepta, left(btrim(p_como), 200));
end;
$$;
revoke execute on function public.anotar_permiso(bigint, text, boolean, text) from public, anon;
grant  execute on function public.anotar_permiso(bigint, text, boolean, text) to authenticated;

-- -------------------------------------------------------------
-- 3. Mensajes
-- -------------------------------------------------------------
create table public.mensaje (
  id           bigint generated always as identity primary key,
  -- null = participante que todavía no está ligado a un cliente
  cliente_id   bigint references public.cliente (id) on delete cascade,
  rifa_id      bigint references public.rifa (id) on delete set null,
  tipo         text not null check (tipo in ('confirmacion', 'recordatorio_pago', 'aviso_sorteo', 'ganador', 'seguimiento', 'cuenta')),
  telefono     text not null check (telefono ~ '^[0-9]{10}$'),
  texto        text not null check (char_length(btrim(texto)) between 1 and 2000),
  estado       text not null default 'preparado' check (estado in ('preparado', 'enviado', 'descartado')),
  preparado_en timestamptz not null default now(),
  enviado_en   timestamptz,
  hecho_por    uuid default auth.uid(),
  constraint mensaje_enviado_con_hora check ((estado = 'enviado') = (enviado_en is not null))
);
comment on table public.mensaje is 'Mensajes de WhatsApp preparados en el panel. «enviado» lo dice el administrador, no la aplicación. Solo admin.';
create index mensaje_cliente_idx on public.mensaje (cliente_id, id desc);
create index mensaje_rifa_idx on public.mensaje (rifa_id);
-- volver a preparar el mismo mensaje no deja dos pendientes
create unique index mensaje_uno_preparado on public.mensaje (rifa_id, tipo, telefono) where estado = 'preparado';
alter table public.mensaje enable row level security;
create policy "solo admin" on public.mensaje
  for select to authenticated using ((select privado.es_admin()));
revoke all on public.mensaje from public, anon, authenticated;
grant select on public.mensaje to authenticated;

create or replace function public.preparar_mensaje(p_rifa_id bigint, p_tipo text, p_telefono text, p_texto text)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  r         public.rifa;
  v_clientes bigint[];
  v_numeros integer[];
  v_permiso text;
  v_id      bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador prepara mensajes' using errcode = '42501';
  end if;
  select * into r from public.rifa where id = p_rifa_id;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if coalesce(p_tipo, '') not in ('confirmacion', 'recordatorio_pago', 'aviso_sorteo', 'ganador', 'seguimiento', 'cuenta') then
    raise exception 'Tipo de mensaje desconocido' using errcode = 'P0001', hint = 'tipo';
  end if;
  -- la invitación a crear su cuenta va con cualquier rifa que no se haya cancelado
  if (p_tipo = 'cuenta' and r.estado = 'cancelada')
     or (p_tipo <> 'cuenta' and r.estado <> (case when p_tipo in ('ganador', 'seguimiento') then 'sorteada' else 'abierta' end)) then
    raise exception 'Ese mensaje no va con esta rifa: ya cambió. Recarga la página.' using errcode = 'P0001', hint = 'tipo';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) not between 1 and 2000 then
    raise exception 'Escribe el mensaje' using errcode = 'P0001', hint = 'texto';
  end if;

  -- el destinatario tiene que tener un boleto en esa rifa
  select array_agg(b.numero), array_agg(distinct c.id) filter (where c.id is not null) into v_numeros, v_clientes
    from public.rifa_boleto b
    left join public.pedido p on p.id = b.pedido_id
    left join public.cliente c on c.id = coalesce(p.cliente_id, b.cliente_id)
   where b.rifa_id = r.id and coalesce(c.telefono, b.telefono) = p_telefono;
  if v_numeros is null then
    raise exception 'Ese WhatsApp no tiene boletos en esta rifa' using errcode = 'P0001', hint = 'telefono';
  end if;
  if p_tipo = 'cuenta' and v_clientes is null then
    raise exception 'Primero liga sus boletos a un cliente' using errcode = 'P0001', hint = 'cliente';
  end if;
  if p_tipo = 'ganador' and not r.ganador = any (v_numeros) then
    raise exception 'Ese participante no ganó esta rifa' using errcode = 'P0001', hint = 'tipo';
  end if;

  -- quien pidió no recibir mensajes no recibe; al ganador siempre se le avisa
  v_permiso := case p_tipo when 'ganador' then null when 'seguimiento' then 'promociones' when 'cuenta' then 'promociones' else 'avisos' end;
  if v_permiso is not null and exists (
    select 1 from unnest(v_clientes) c(id)
     where not coalesce((select x.acepta from public.cliente_permiso x where x.cliente_id = c.id and x.tipo = v_permiso order by x.id desc limit 1), true)
  ) then
    raise exception 'Pidió no recibir %', case v_permiso when 'avisos' then 'avisos de rifas' else v_permiso end using errcode = 'P0001', hint = 'permiso';
  end if;

  insert into public.mensaje (cliente_id, rifa_id, tipo, telefono, texto)
  -- el código del enlace abre la cuenta: nunca se guarda en el historial
  values (v_clientes[1], r.id, p_tipo, p_telefono, regexp_replace(btrim(p_texto), '(#enlazar=)[0-9a-f]+', '\1…', 'gi'))
  on conflict (rifa_id, tipo, telefono) where estado = 'preparado'
  do update set texto = excluded.texto, cliente_id = excluded.cliente_id, preparado_en = now(), hecho_por = excluded.hecho_por
  returning id into v_id;
  return v_id;
end;
$$;
comment on function public.preparar_mensaje(bigint, text, text, text) is 'Guarda el mensaje que se va a abrir en WhatsApp. No lo envía. Solo admin.';
revoke execute on function public.preparar_mensaje(bigint, text, text, text) from public, anon;
grant  execute on function public.preparar_mensaje(bigint, text, text, text) to authenticated;

create or replace function public.marcar_mensaje(p_mensaje_id bigint, p_estado text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  m public.mensaje;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador marca mensajes' using errcode = '42501';
  end if;
  select * into m from public.mensaje where id = p_mensaje_id for update;
  if not found then
    raise exception 'Ese mensaje ya no existe' using errcode = 'P0001', hint = 'mensaje';
  end if;
  if coalesce(p_estado, '') not in ('preparado', 'enviado', 'descartado') then
    raise exception 'Estado desconocido' using errcode = 'P0001', hint = 'estado';
  end if;
  if m.estado = p_estado then
    return; -- dos veces lo mismo conserva la primera hora
  end if;
  if p_estado = 'descartado' and m.estado = 'enviado' then
    raise exception 'Ese mensaje ya lo enviaste' using errcode = 'P0001', hint = 'estado';
  end if;
  if p_estado = 'preparado' and exists (
    select 1 from public.mensaje x where x.rifa_id = m.rifa_id and x.tipo = m.tipo and x.telefono = m.telefono and x.estado = 'preparado'
  ) then
    raise exception 'Ya hay otro igual sin confirmar' using errcode = 'P0001', hint = 'estado';
  end if;
  update public.mensaje set estado = p_estado, enviado_en = case when p_estado = 'enviado' then now() end where id = m.id;
  -- si era el aviso al ganador, la rifa también queda como avisada
  if p_estado = 'enviado' and m.tipo = 'ganador' and exists (select 1 from public.rifa r where r.id = m.rifa_id and r.estado = 'sorteada') then
    perform public.marcar_ganador(m.rifa_id, 'avisado');
  end if;
end;
$$;
comment on function public.marcar_mensaje(bigint, text) is 'El administrador confirma que lo envió, lo regresa a preparado o lo descarta. Solo admin.';
revoke execute on function public.marcar_mensaje(bigint, text) from public, anon;
grant  execute on function public.marcar_mensaje(bigint, text) to authenticated;

-- -------------------------------------------------------------
-- 4. Unir clientes: la versión de la 040 más el paso 5b
-- -------------------------------------------------------------
create or replace function public.unir_clientes(p_sobra bigint, p_queda bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sobra        public.cliente%rowtype;
  v_queda        public.cliente%rowtype;
  v_pedidos      integer := 0;
  v_cotizaciones integer := 0;
  v_boletos      integer := 0;
  v_paso_cuenta  boolean := false;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador puede unir clientes' using errcode = '42501';
  end if;
  if p_sobra is null or p_queda is null or p_sobra = p_queda then
    raise exception 'Elige dos clientes distintos' using errcode = 'P0001', hint = 'mismo_cliente';
  end if;

  -- se bloquean siempre en el mismo orden (por id) para que dos
  -- uniones a la vez no se queden esperándose una a la otra
  perform 1 from public.cliente where id in (p_sobra, p_queda) order by id for update;
  select * into v_sobra from public.cliente where id = p_sobra;
  if not found then
    raise exception 'El cliente % no existe', p_sobra using errcode = 'P0002';
  end if;
  select * into v_queda from public.cliente where id = p_queda;
  if not found then
    raise exception 'El cliente % no existe', p_queda using errcode = 'P0002';
  end if;

  if v_sobra.rol = 'admin' or v_queda.rol = 'admin' then
    raise exception 'No se puede unir a un administrador' using errcode = 'P0001', hint = 'es_admin';
  end if;
  if lower(btrim(v_sobra.nombre)) = 'venta de mostrador' or lower(btrim(v_queda.nombre)) = 'venta de mostrador' then
    raise exception '«Venta de mostrador» junta las ventas sin datos: no se une con nadie'
      using errcode = 'P0001', hint = 'es_mostrador';
  end if;
  if v_sobra.auth_user_id is not null and v_queda.auth_user_id is not null then
    raise exception 'Los dos tienen cuenta en la página: no se unen para no borrarle su acceso a nadie'
      using errcode = 'P0001', hint = 'dos_cuentas';
  end if;

  -- 1. pedidos (con ellos van abonos, historial, costo y boletos)
  update public.pedido set cliente_id = p_queda where cliente_id = p_sobra;
  get diagnostics v_pedidos = row_count;

  -- 2. cotizaciones (se mueven antes de borrar: su FK es «cascade»)
  update public.cotizacion set cliente_id = p_queda where cliente_id = p_sobra;
  get diagnostics v_cotizaciones = row_count;

  -- 2b. quién lo invitó y a quiénes invitó (tarjeta de sellos)
  perform privado.pasar_padrinos(p_sobra, p_queda);

  -- 3. la cuenta de la página, si solo la tenía el que sobra
  if v_sobra.auth_user_id is not null then
    update public.cliente set auth_user_id = null where id = p_sobra;
    v_paso_cuenta := true;
  end if;

  -- 4. datos que le falten al que queda (lo que ya tiene no se pisa)
  update public.cliente set
    auth_user_id  = coalesce(auth_user_id, v_sobra.auth_user_id),
    telefono      = coalesce(telefono, v_sobra.telefono),
    direccion     = coalesce(nullif(btrim(direccion), ''), v_sobra.direccion),
    ciudad        = coalesce(nullif(btrim(ciudad), ''), v_sobra.ciudad),
    canal_id      = coalesce(canal_id, v_sobra.canal_id),
    canal_detalle = case when canal_id is null then v_sobra.canal_detalle else canal_detalle end
  where id = p_queda
  returning * into v_queda;

  -- 5. boletos de rifas abiertas: a nombre del que queda
  update public.rifa_boleto b
     set nombre = left(btrim(v_queda.nombre), 80), telefono = v_queda.telefono
    from public.pedido p, public.rifa r
   where b.pedido_id = p.id and p.cliente_id = p_queda
     and r.id = b.rifa_id and r.estado = 'abierta'
     and (b.nombre is distinct from left(btrim(v_queda.nombre), 80) or b.telefono is distinct from v_queda.telefono);
  get diagnostics v_boletos = row_count;

  -- 5b. boletos apartados a mano, mensajes y permisos
  update public.rifa_boleto set cliente_id = p_queda where cliente_id = p_sobra;
  update public.mensaje set cliente_id = p_queda where cliente_id = p_sobra;
  update public.cliente_permiso set cliente_id = p_queda where cliente_id = p_sobra;

  -- 6. nota interna (solo si la 035 está aplicada)
  if to_regclass('public.cliente_nota') is not null then
    execute $q$
      insert into public.cliente_nota (cliente_id, nota)
      select $2, nota from public.cliente_nota where cliente_id = $1
      on conflict (cliente_id) do update
        set nota = left(public.cliente_nota.nota || E'\n' || excluded.nota, 1000),
            actualizado_en = now()
    $q$ using p_sobra, p_queda;
  end if;

  -- 7. el expediente que sobra (su nota y sus QR pendientes se van con él)
  delete from public.cliente where id = p_sobra;

  return jsonb_build_object(
    'pedidos', v_pedidos,
    'cotizaciones', v_cotizaciones,
    'boletos', v_boletos,
    'paso_cuenta', v_paso_cuenta,
    'numero_cliente', v_queda.numero_cliente
  );
end;
$$;
