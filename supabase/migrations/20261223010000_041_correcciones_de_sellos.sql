-- =============================================================
-- 041 · Correcciones de la tarjeta de sellos (Círculo, etapa 0)
--
-- Necesita la 040. Corrige las cuatro fallas graves de la auditoría:
--
--   1. Un amigo invitado que abría su cuenta con el enlace de la
--      tienda (WhatsApp o QR) perdía la invitación. Ahora vale igual
--      por los dos caminos.
--   2. Un cliente podía cambiar su teléfono en «Mis datos» y, con el
--      número que dejó libre, abrir otra cuenta, invitarse a sí mismo
--      y repetir el descuento de bienvenida. Ahora la base recuerda
--      los teléfonos que cada quien dejó (solo si los cambió él: una
--      corrección del panel no cuenta). Además, quien entra con su
--      teléfono no lo cambia desde la página.
--   3. Un cliente viejo contaba como amigo nuevo si entraba con una
--      invitación y después se unía a su expediente anterior. Ahora la
--      invitación se vuelve a revisar al unir, al enlazar, al pasarle
--      una venta y al cambiar de teléfono.
--   4. «Cambiar cliente» movía un regalo entregado a otra persona: uno
--      recuperaba su regalo y el otro perdía el suyo. Ahora se rechaza.
--      Unir expedientes sí lo mueve, porque es la misma persona.
--
-- Funciones que se reemplazan (misma firma):
--   crear_cliente_al_registrarse, asignar_padrino, pasar_padrinos (040),
--   solicitar_pedido (016), mi_descuento_bienvenida (013).
-- No cambia ni borra datos al aplicarse. No puede saber de teléfonos
-- cambiados antes de hoy.
--
-- Pruebas: supabase/pruebas/seguridad.sql (330 en adelante).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Teléfonos que cada cliente dejó de usar
-- -------------------------------------------------------------
create table privado.telefono_anterior (
  cliente_id  bigint not null references public.cliente (id) on delete cascade,
  telefono    text not null,
  cambiado_en timestamptz not null default now(),
  primary key (cliente_id, telefono)
);
create index telefono_anterior_telefono on privado.telefono_anterior (telefono);
comment on table privado.telefono_anterior is
  'Teléfonos que un cliente cambió por su cuenta en «Mis datos». Solo para no contar a la misma persona como cliente nuevo.';
alter table privado.telefono_anterior enable row level security;
revoke all on privado.telefono_anterior from public, anon, authenticated;

-- ¿Uno usa, o usó, un teléfono del otro?
create or replace function privado.comparten_telefono(p_uno bigint, p_otro bigint)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  with t as (
    select id as cliente_id, telefono from public.cliente where id in (p_uno, p_otro) and telefono is not null
    union
    select cliente_id, telefono from privado.telefono_anterior where cliente_id in (p_uno, p_otro)
  )
  select exists (select 1 from t a join t b using (telefono) where a.cliente_id = p_uno and b.cliente_id = p_otro);
$$;
revoke execute on function privado.comparten_telefono(bigint, bigint) from public, anon, authenticated;

-- -------------------------------------------------------------
-- 2. Quién cuenta como amigo nuevo
-- -------------------------------------------------------------
create or replace function privado.asignar_padrino(p_cliente_id bigint, p_padrino_id bigint)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tel  text;
  v_hoy  timestamptz := date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City';
begin
  if p_cliente_id is null or p_padrino_id is null then
    return 'Elige quién lo invitó';
  end if;
  if p_cliente_id = p_padrino_id then
    return 'Nadie se puede invitar a sí mismo';
  end if;
  if not privado.puede_tener_tarjeta(p_cliente_id) or not privado.puede_tener_tarjeta(p_padrino_id) then
    return 'Los dos deben ser clientes activos, con nombre';
  end if;
  select telefono into v_tel from public.cliente where id = p_cliente_id;
  if v_tel is null then
    return 'Falta el WhatsApp del cliente nuevo: con él se comprueba que sea su primera compra';
  end if;
  if exists (select 1 from public.cliente where id = p_padrino_id and telefono = v_tel) then
    return 'Los dos tienen el mismo teléfono';
  end if;
  if privado.comparten_telefono(p_cliente_id, p_padrino_id) then
    return 'Los dos han usado el mismo teléfono';
  end if;
  if exists (select 1 from public.cliente_padrino where cliente_id = p_padrino_id and padrino_id = p_cliente_id) then
    return 'Ya está anotado al revés: este cliente invitó al otro';
  end if;
  -- nuevo = sin compras entregadas antes de hoy, ni con otro expediente del mismo teléfono
  if exists (select 1 from public.pedido p join public.cliente c on c.id = p.cliente_id
              where (c.id = p_cliente_id or c.telefono = v_tel
                     or exists (select 1 from privado.telefono_anterior t where t.cliente_id = c.id and t.telefono = v_tel))
                and p.estado = 'entregado' and p.creado_en < v_hoy) then
    return 'Ya había comprado antes: solo cuentan amigos nuevos';
  end if;
  insert into public.cliente_padrino (cliente_id, padrino_id) values (p_cliente_id, p_padrino_id)
  on conflict (cliente_id) do update set padrino_id = excluded.padrino_id, creado_en = now();
  return null;
end;
$$;
revoke execute on function privado.asignar_padrino(bigint, bigint) from public, anon, authenticated;

-- Quita la invitación si resulta que no era un cliente nuevo: ya había
-- comprado antes del día en que se anotó, o es la misma persona.
create or replace function privado.revisar_padrino(p_cliente_id bigint)
returns void
language sql security definer
set search_path = ''
as $$
  delete from public.cliente_padrino cp
   where cp.cliente_id = p_cliente_id
     and (privado.comparten_telefono(cp.cliente_id, cp.padrino_id)
          or exists (select 1 from public.pedido p
                      where p.cliente_id = cp.cliente_id and p.estado = 'entregado'
                        and p.creado_en < date_trunc('day', cp.creado_en at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'));
$$;
revoke execute on function privado.revisar_padrino(bigint) from public, anon, authenticated;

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

create or replace function public.crear_cliente_al_registrarse()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_nombre   text := left(trim(coalesce(new.raw_user_meta_data->>'nombre', '')), 120);
  v_digitos  text := regexp_replace(coalesce(new.raw_user_meta_data->>'telefono', ''), '[^0-9]', '', 'g');
  v_tel      text;
  v_dir      text := nullif(left(trim(new.raw_user_meta_data->>'direccion'), 300), '');
  v_ciudad   text := nullif(left(trim(new.raw_user_meta_data->>'ciudad'), 60), '');
  v_canal    smallint;
  v_detalle  text := nullif(left(trim(new.raw_user_meta_data->>'canal_detalle'), 80), '');
  v_enlace   record;
  v_cliente  bigint;
  v_padrino  bigint;
begin
  if privado.correo_desechable(new.email) then
    raise exception 'No aceptamos correos temporales o desechables'
      using errcode = 'P0001', hint = 'correo_desechable';
  end if;

  v_tel := case when length(v_digitos) >= 10 and length(v_digitos) <= 15 then right(v_digitos, 10) end;
  select co.id into v_canal from public.canal_origen co
   where co.nombre = left(new.raw_user_meta_data->>'canal', 60);

  -- ¿viene de un QR del panel?
  select * into v_enlace from privado.enlace_vigente(new.raw_user_meta_data->>'enlace');

  -- cuenta con TELÉFONO (sin correo): solo con el enlace que se le mandó
  -- a ese cliente, y solo con el teléfono que ya tiene en la tienda
  if nullif(new.phone, '') is not null then
    if v_enlace.cliente_id is null or not exists (
      select 1 from public.cliente c
       where c.id = v_enlace.cliente_id
         and c.telefono = right(regexp_replace(new.phone, '[^0-9]', '', 'g'), 10)
    ) then
      raise exception 'Para entrar con tu teléfono necesitas el enlace que te manda la tienda'
        using errcode = 'P0001', hint = 'telefono_sin_enlace';
    end if;
  end if;

  -- ¿lo invitó un amigo?
  select i.cliente_id into v_padrino from public.cliente_invitacion i
   where i.codigo = upper(left(new.raw_user_meta_data->>'invita', 12));

  if v_enlace.cliente_id is not null then
    update public.cliente set
      auth_user_id  = new.id,
      telefono      = coalesce(telefono, v_tel),
      direccion     = coalesce(direccion, v_dir),
      ciudad        = coalesce(ciudad, v_ciudad),
      canal_id      = coalesce(canal_id, v_canal),
      canal_detalle = coalesce(canal_detalle, v_detalle)
    where id = v_enlace.cliente_id;
    update privado.enlace_cuenta set usado_en = now(), usado_por = new.id
     where id = v_enlace.enlace_id;
    -- la invitación también vale con el enlace de la tienda; si el panel
    -- ya había anotado quién lo invitó, se respeta
    if v_padrino is not null and not exists (select 1 from public.cliente_padrino where cliente_id = v_enlace.cliente_id) then
      perform privado.asignar_padrino(v_enlace.cliente_id, v_padrino);
    end if;
    return new;
  end if;

  -- registro normal (enlace vencido, usado o sin enlace)
  insert into public.cliente (auth_user_id, nombre, telefono, direccion, ciudad, canal_id, canal_detalle)
  values (
    new.id,
    case when length(v_nombre) > 1 then v_nombre else 'Cliente nuevo' end,
    v_tel, v_dir, v_ciudad, v_canal, v_detalle
  ) returning id into v_cliente;

  -- si no cumple las reglas, la cuenta se crea igual
  perform privado.asignar_padrino(v_cliente, v_padrino);
  return new;
end;
$$;

-- -------------------------------------------------------------
-- 3. Cambios de teléfono
-- -------------------------------------------------------------
create or replace function privado.al_cambiar_telefono()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_amigo bigint;
begin
  -- lo cambió el propio cliente desde la página
  if old.telefono is not null and old.auth_user_id = auth.uid() and not privado.es_admin() then
    if exists (select 1 from auth.users u where u.id = old.auth_user_id
                and right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 10) = old.telefono) then
      raise exception 'Entras con este WhatsApp. Si cambiaste de número, escríbenos.' using errcode = 'P0001', hint = 'telefono';
    end if;
    insert into privado.telefono_anterior (cliente_id, telefono) values (old.id, old.telefono) on conflict do nothing;
  end if;
  for v_amigo in select cliente_id from public.cliente_padrino where cliente_id = new.id or padrino_id = new.id loop
    perform privado.revisar_padrino(v_amigo);
  end loop;
  return null;
end;
$$;
revoke execute on function privado.al_cambiar_telefono() from public, anon, authenticated;
create trigger al_cambiar_telefono
  after update of telefono on public.cliente
  for each row when (old.telefono is distinct from new.telefono)
  execute function privado.al_cambiar_telefono();

-- -------------------------------------------------------------
-- 4. Bienvenida: una vez por persona
-- -------------------------------------------------------------
create or replace function privado.le_toca_bienvenida(p_cliente_id bigint)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.pedido p
     where p.estado <> 'cancelado'
       and (p.cliente_id = p_cliente_id
            -- quien dejó libre este teléfono ya había comprado
            or p.cliente_id in (select t.cliente_id from privado.telefono_anterior t
                                  join public.cliente c on c.telefono = t.telefono
                                 where c.id = p_cliente_id)));
$$;
revoke execute on function privado.le_toca_bienvenida(bigint) from public, anon, authenticated;

create or replace function public.mi_descuento_bienvenida()
returns numeric
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select case when privado.le_toca_bienvenida(c.id) then privado.porcentaje_bienvenida() else 0 end
                     from public.cliente c where c.auth_user_id = auth.uid()), 0);
$$;
revoke execute on function public.mi_descuento_bienvenida() from public, anon;
grant  execute on function public.mi_descuento_bienvenida() to authenticated;

create or replace function public.solicitar_pedido(
  p_presentacion_id bigint,
  p_ciudad_entrega  text default null,
  p_notas           text default null,
  p_direccion       text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_cliente   bigint;
  v_activo    boolean;
  v_precio    numeric;
  v_costo     numeric;
  v_ciudad    text;
  v_final     numeric;
  v_descuento numeric := 0;
  v_id        bigint;
begin
  select id, ciudad, activo into v_cliente, v_ciudad, v_activo
  from public.cliente where auth_user_id = auth.uid();
  if v_cliente is null then
    raise exception 'Inicia sesión con tu cuenta para apartar un perfume'
      using errcode = '42501';
  end if;
  if not v_activo then
    raise exception 'Tu cuenta está dada de baja. Escríbenos por WhatsApp si quieres reactivarla.'
      using errcode = 'P0001', hint = 'cuenta_inactiva';
  end if;

  select pr.precio_venta, privado.costo_vigente(pr.id) into v_precio, v_costo
  from public.presentacion pr
  join public.perfume pe on pe.id = pr.perfume_id
  where pr.id = p_presentacion_id and pe.publicado;
  if v_precio is null then
    raise exception 'Ese perfume ya no está disponible' using errcode = 'P0001';
  end if;

  if (select count(*) from public.pedido
      where cliente_id = v_cliente and estado = 'consultado') >= 5 then
    raise exception 'Ya tienes 5 solicitudes pendientes. Espera a que te contactemos por WhatsApp.'
      using errcode = 'P0001', hint = 'demasiadas_solicitudes';
  end if;

  v_final := v_precio;
  if privado.le_toca_bienvenida(v_cliente) then
    v_final := greatest(round(v_precio * (1 - privado.porcentaje_bienvenida()) / 10) * 10,
                        coalesce(v_costo, 0));
    v_descuento := v_precio - v_final;
  end if;

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado,
                             descuento, ciudad_entrega, direccion_envio, notas)
  values (v_cliente, p_presentacion_id, 'consultado', 0, v_final, v_descuento,
          coalesce(nullif(left(trim(p_ciudad_entrega), 60), ''), v_ciudad),
          nullif(left(trim(p_direccion), 300), ''),
          nullif(left(trim(p_notas), 500), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.solicitar_pedido(bigint, text, text, text) from public, anon;
grant  execute on function public.solicitar_pedido(bigint, text, text, text) to authenticated;

-- -------------------------------------------------------------
-- 5. Pasar una venta a otro cliente
-- -------------------------------------------------------------
-- Corre con los permisos de quien hace el cambio: «Cambiar cliente»
-- escribe directo en la tabla (authenticated); unir_clientes y
-- enlazar_mi_cuenta son funciones de la base y sí pueden mover todo.
create or replace function privado.proteger_regalo_entregado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and exists (select 1 from public.regalo_uso g where g.pedido_id = old.id) then
    raise exception 'Este decant fue el regalo de su tarjeta de sellos: no se puede pasar a otro cliente. Si te equivocaste, borra la entrega y regístrala con quien es.'
      using errcode = 'P0001', hint = 'regalo';
  end if;
  return new;
end;
$$;
revoke execute on function privado.proteger_regalo_entregado() from public, anon, authenticated;
create trigger proteger_regalo_entregado
  before update of cliente_id on public.pedido
  for each row when (old.cliente_id is distinct from new.cliente_id)
  execute function privado.proteger_regalo_entregado();

create or replace function privado.al_cambiar_de_cliente()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform privado.revisar_padrino(new.cliente_id);
  return null;
end;
$$;
revoke execute on function privado.al_cambiar_de_cliente() from public, anon, authenticated;
create trigger al_cambiar_de_cliente
  after update of cliente_id on public.pedido
  for each row when (old.cliente_id is distinct from new.cliente_id)
  execute function privado.al_cambiar_de_cliente();

-- -------------------------------------------------------------
-- Cómo deshacer esta migración (no se corre sola)
-- -------------------------------------------------------------
-- Vuelve a correr las funciones reemplazadas desde 013, 016 y 040, y luego:
-- drop trigger al_cambiar_telefono on public.cliente;
-- drop trigger proteger_regalo_entregado on public.pedido;
-- drop trigger al_cambiar_de_cliente on public.pedido;
-- drop function privado.al_cambiar_telefono(), privado.proteger_regalo_entregado(), privado.al_cambiar_de_cliente(),
--   privado.revisar_padrino(bigint), privado.le_toca_bienvenida(bigint), privado.comparten_telefono(bigint, bigint);
-- drop table privado.telefono_anterior;
