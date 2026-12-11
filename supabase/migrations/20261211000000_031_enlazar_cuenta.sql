-- =============================================================
-- 031 · Enlazar un cliente del panel con su cuenta de la página (QR)
--
-- Problema: muchos clientes los da de alta el admin en el panel (al
-- venderles). Si después esa persona crea su cuenta en la página, el
-- registro le crea OTRO expediente y sus compras quedan en el primero.
--
-- Solución: el admin genera, para UN cliente, un enlace de un solo uso
-- que caduca (se muestra como QR en el panel). Quien lo abre y crea su
-- cuenta (o entra con la que ya tiene) queda enlazado a ESE cliente:
-- conserva su número de cliente y ve sus compras en "Mi cuenta".
--
-- Seguridad:
--   · El enlace solo lleva un código aleatorio (122 bits). La base
--     guarda su huella SHA-256, nunca el código: ni leyendo la tabla
--     se puede armar un enlace válido.
--   · Un solo uso, caduca en 7 días y generar uno nuevo anula los
--     anteriores de ese cliente.
--   · Nunca enlaza a un administrador, a un cliente dado de baja ni a
--     un cliente que ya tiene una cuenta confirmada.
--   · Lo único que ve quien abre el enlace antes de entrar es el
--     primer nombre del cliente ("Hola, Ana").
--   · La tabla vive en el esquema privado: la API no la puede leer ni
--     escribir; solo las funciones de abajo.
--
-- Pruebas: supabase/pruebas/seguridad.sql (204 a 222).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Tabla de enlaces
-- -------------------------------------------------------------
create table privado.enlace_cuenta (
  id          bigint generated always as identity primary key,
  cliente_id  bigint not null references public.cliente (id) on delete cascade,
  huella      bytea  not null unique,
  creado_en   timestamptz not null default now(),
  vence_en    timestamptz not null,
  usado_en    timestamptz,
  usado_por   uuid
);
create index enlace_cuenta_cliente on privado.enlace_cuenta (cliente_id);
comment on table privado.enlace_cuenta is
  'Enlaces (QR) de un solo uso para que un cliente del panel cree o enlace su cuenta. Solo la huella SHA-256 del código.';
alter table privado.enlace_cuenta enable row level security;
revoke all on privado.enlace_cuenta from public, anon, authenticated;

-- huella del código (sha256 es parte de Postgres, no necesita extensión)
create or replace function privado.huella_enlace(p_codigo text)
returns bytea
language sql immutable
set search_path = ''
as $$
  select pg_catalog.sha256(convert_to(lower(coalesce(p_codigo, '')), 'UTF8'));
$$;
revoke execute on function privado.huella_enlace(text) from public, anon, authenticated;

-- ¿A qué cliente apunta este código, si todavía sirve? Devuelve el id
-- del enlace y del cliente, o nada. Bloquea la fila del enlace para que
-- dos registros al mismo tiempo no lo usen los dos.
create or replace function privado.enlace_vigente(p_codigo text, out enlace_id bigint, out cliente_id bigint)
language plpgsql security definer
set search_path = ''
as $$
begin
  enlace_id := null;
  cliente_id := null;
  if p_codigo is null or p_codigo !~ '^[0-9a-fA-F]{32}$' then
    return;
  end if;
  select e.id, e.cliente_id into enlace_id, cliente_id
  from privado.enlace_cuenta e
  join public.cliente c on c.id = e.cliente_id
  left join auth.users u on u.id = c.auth_user_id
  where e.huella = privado.huella_enlace(p_codigo)
    and e.usado_en is null
    and e.vence_en > now()
    and c.activo
    and c.rol = 'cliente'
    -- sin cuenta, o con una que nunca confirmó su correo (se equivocó
    -- al escribirlo): esa se puede reemplazar
    and (c.auth_user_id is null or u.email_confirmed_at is null)
  for update of e;
end;
$$;
revoke execute on function privado.enlace_vigente(text) from public, anon, authenticated;

-- -------------------------------------------------------------
-- 2. El admin genera el enlace (el panel lo muestra como QR)
-- -------------------------------------------------------------
create or replace function public.crear_enlace_cuenta(p_cliente_id bigint)
returns table (codigo text, vence_en timestamptz)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_cliente public.cliente%rowtype;
  v_confirmada boolean;
  v_codigo text;
  v_vence timestamptz := now() + interval '7 days';
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador puede generar enlaces' using errcode = '42501';
  end if;
  select * into v_cliente from public.cliente where id = p_cliente_id;
  if not found then
    raise exception 'El cliente % no existe', p_cliente_id using errcode = 'P0002';
  end if;
  if v_cliente.rol <> 'cliente' then
    raise exception 'No se puede enlazar a un administrador' using errcode = 'P0001';
  end if;
  if not v_cliente.activo then
    raise exception 'Este cliente está dado de baja. Reactívalo primero.' using errcode = 'P0001', hint = 'cliente_de_baja';
  end if;
  select u.email_confirmed_at is not null into v_confirmada
  from auth.users u where u.id = v_cliente.auth_user_id;
  if coalesce(v_confirmada, false) then
    raise exception 'Este cliente ya tiene su cuenta en la página' using errcode = 'P0001', hint = 'ya_tiene_cuenta';
  end if;

  -- solo sirve el último enlace de cada cliente
  update privado.enlace_cuenta e set vence_en = now()
   where e.cliente_id = p_cliente_id and e.usado_en is null and e.vence_en > now();

  v_codigo := replace(gen_random_uuid()::text, '-', '');
  insert into privado.enlace_cuenta (cliente_id, huella, vence_en)
  values (p_cliente_id, privado.huella_enlace(v_codigo), v_vence);

  codigo := v_codigo;
  vence_en := v_vence;
  return next;
end;
$$;
revoke execute on function public.crear_enlace_cuenta(bigint) from public, anon;
grant  execute on function public.crear_enlace_cuenta(bigint) to authenticated;

-- -------------------------------------------------------------
-- 3. La página revisa el enlace antes de pedir datos
--    Solo responde si sirve y el PRIMER nombre del cliente.
-- -------------------------------------------------------------
create or replace function public.revisar_enlace_cuenta(p_codigo text)
returns jsonb
language plpgsql security definer stable
set search_path = ''
as $$
declare
  v_nombre text;
begin
  if p_codigo is null or p_codigo !~ '^[0-9a-fA-F]{32}$' then
    return jsonb_build_object('valido', false);
  end if;
  select split_part(trim(c.nombre), ' ', 1) into v_nombre
  from privado.enlace_cuenta e
  join public.cliente c on c.id = e.cliente_id
  left join auth.users u on u.id = c.auth_user_id
  where e.huella = privado.huella_enlace(p_codigo)
    and e.usado_en is null
    and e.vence_en > now()
    and c.activo
    and c.rol = 'cliente'
    and (c.auth_user_id is null or u.email_confirmed_at is null);
  if v_nombre is null then
    return jsonb_build_object('valido', false);
  end if;
  return jsonb_build_object('valido', true, 'nombre', left(v_nombre, 40));
end;
$$;
revoke execute on function public.revisar_enlace_cuenta(text) from public;
grant  execute on function public.revisar_enlace_cuenta(text) to anon, authenticated;

-- -------------------------------------------------------------
-- 4. Crear cuenta con el enlace: el trigger de registro, en vez de
--    crear un expediente nuevo, le pone la cuenta al cliente del
--    enlace. Sus datos (los que puso el admin) se respetan; solo se
--    llenan los que estaban vacíos.
-- -------------------------------------------------------------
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
    return new;
  end if;

  -- registro normal (enlace vencido, usado o sin enlace)
  insert into public.cliente (auth_user_id, nombre, telefono, direccion, ciudad, canal_id, canal_detalle)
  values (
    new.id,
    case when length(v_nombre) > 1 then v_nombre else 'Cliente nuevo' end,
    v_tel, v_dir, v_ciudad, v_canal, v_detalle
  );
  return new;
end;
$$;

-- -------------------------------------------------------------
-- 5. Ya tiene cuenta: entra y la enlaza. Si su cuenta tenía su propio
--    expediente (se registró antes por su cuenta), sus pedidos y
--    cotizaciones pasan al cliente del panel y el expediente sobrante
--    se borra. Solo mueve lo SUYO: nunca toca otra cuenta.
-- -------------------------------------------------------------
create or replace function public.enlazar_mi_cuenta(p_codigo text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_enlace  record;
  v_mio     public.cliente%rowtype;
  v_destino public.cliente%rowtype;
begin
  if v_uid is null then
    raise exception 'Inicia sesión para enlazar tu cuenta' using errcode = '42501';
  end if;

  select * into v_mio from public.cliente where auth_user_id = v_uid for update;
  if found and v_mio.rol <> 'cliente' then
    raise exception 'Esta es una cuenta de administrador: no se enlaza a un cliente'
      using errcode = 'P0001', hint = 'cuenta_admin';
  end if;

  select * into v_enlace from privado.enlace_vigente(p_codigo);
  if v_enlace.cliente_id is null then
    raise exception 'Este código ya se usó o venció. Pide uno nuevo en la tienda.'
      using errcode = 'P0001', hint = 'enlace_vencido';
  end if;
  select * into v_destino from public.cliente where id = v_enlace.cliente_id for update;

  if v_mio.id is not null and v_mio.id <> v_destino.id then
    -- lo suyo pasa al expediente del panel
    update public.pedido     set cliente_id = v_destino.id where cliente_id = v_mio.id;
    update public.cotizacion set cliente_id = v_destino.id where cliente_id = v_mio.id;
    update public.cliente set auth_user_id = null where id = v_mio.id;
  end if;

  update public.cliente set
    auth_user_id  = v_uid,
    telefono      = coalesce(telefono, v_mio.telefono),
    direccion     = coalesce(direccion, v_mio.direccion),
    ciudad        = coalesce(ciudad, v_mio.ciudad),
    canal_id      = coalesce(canal_id, v_mio.canal_id),
    canal_detalle = coalesce(canal_detalle, v_mio.canal_detalle)
  where id = v_destino.id;

  if v_mio.id is not null and v_mio.id <> v_destino.id then
    delete from public.cliente where id = v_mio.id;
  end if;

  update privado.enlace_cuenta set usado_en = now(), usado_por = v_uid
   where id = v_enlace.enlace_id;

  return jsonb_build_object('numero_cliente', v_destino.numero_cliente,
                            'nombre', split_part(trim(v_destino.nombre), ' ', 1));
end;
$$;
revoke execute on function public.enlazar_mi_cuenta(text) from public, anon;
grant  execute on function public.enlazar_mi_cuenta(text) to authenticated;
