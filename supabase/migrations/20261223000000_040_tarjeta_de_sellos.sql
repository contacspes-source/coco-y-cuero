-- =============================================================
-- 040 · Tarjeta de sellos, invitaciones y entrar con teléfono
--
-- Reglas (Jorge, 2026-12-23):
--   · 8 sellos = 1 decant de regalo. Un sello por cada decant PAGADO,
--     uno por cada amigo nuevo que paga su primer decant y uno por
--     crear su cuenta. Las botellas no dan sello.
--   · El regalo vale el PROMEDIO de lo pagado en esa tarjeta (el sello
--     de la cuenta no entra: nadie pagó por él), hacia arriba a la
--     decena. Si elige uno más caro, paga la diferencia.
--   · Lo comprado del 4 de diciembre a que se aplica esta migración
--     cuenta SOLO si abre su cuenta. Usar el regalo pide tener cuenta.
--   · Los sellos caducan a los 6 meses sin sumar otro; el regalo, a los
--     60 días de ganado (o de abrir la cuenta, si la abrió después).
--
-- Cómo funciona: los sellos NO se guardan en un contador, se calculan
-- de las ventas (privado.tarjeta). Corregir, borrar o cambiar de
-- cliente una venta corrige sola la tarjeta. Solo se guarda lo que no
-- se puede deducir: quién invitó a quién (cliente_padrino) y qué venta
-- fue un regalo (regalo_uso).
--
-- Entrar con teléfono: el cliente abre el enlace que se le manda por
-- WhatsApp (031), pone una contraseña y queda con su teléfono como
-- usuario. La base rechaza cualquier registro con teléfono que no
-- traiga el enlace de ESE cliente, y nadie puede cambiarse el teléfono
-- de acceso: así saber el número de otra persona no sirve para entrar.
-- Hay que activar Phone en Supabase → Authentication → Sign In /
-- Providers, con «Enable phone confirmations» APAGADO (no usa SMS).
--
-- Funciones que se reemplazan (misma firma, se les agregan renglones):
--   enlace_vigente, crear_enlace_cuenta, revisar_enlace_cuenta,
--   crear_cliente_al_registrarse, enlazar_mi_cuenta (031),
--   unir_clientes (037), boleto_por_venta (026).
-- No borra ni cambia datos existentes.
--
-- Pruebas: supabase/pruebas/seguridad.sql (289 en adelante).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Tablas
-- -------------------------------------------------------------
create table privado.lealtad (
  unica         boolean primary key default true check (unica),
  compras_desde timestamptz not null default '2026-12-04 00:00:00-06',
  arranque      timestamptz not null default now()
);
comment on table privado.lealtad is
  'Una sola fila. compras_desde: desde cuándo cuentan compras viejas (solo con cuenta). arranque: desde cuándo cuentan todas.';
insert into privado.lealtad default values;
alter table privado.lealtad enable row level security;
revoke all on privado.lealtad from public, anon, authenticated;

create table public.cliente_padrino (
  cliente_id  bigint primary key references public.cliente (id) on delete cascade,
  padrino_id  bigint not null references public.cliente (id) on delete cascade,
  creado_en   timestamptz not null default now(),
  check (cliente_id <> padrino_id)
);
create index cliente_padrino_padrino on public.cliente_padrino (padrino_id);
comment on table public.cliente_padrino is 'Quién invitó a cada cliente (uno solo). Se escribe con guardar_padrino o al registrarse con una invitación.';

create table public.cliente_invitacion (
  cliente_id  bigint primary key references public.cliente (id) on delete cascade,
  codigo      text not null unique,
  creado_en   timestamptz not null default now()
);
comment on table public.cliente_invitacion is 'Código con el que cada cliente invita a sus amigos.';

create table public.regalo_uso (
  pedido_id  bigint primary key references public.pedido (id) on delete cascade,
  numero     integer not null check (numero > 0),
  valor      numeric(10,2) not null check (valor > 0),
  creado_en  timestamptz not null default now()
);
comment on table public.regalo_uso is
  'Ventas que fueron el regalo de una tarjeta de sellos (numero = qué tarjeta). Si se borra la venta, el regalo vuelve a estar disponible.';

alter table public.cliente_padrino    enable row level security;
alter table public.cliente_invitacion enable row level security;
alter table public.regalo_uso         enable row level security;
create policy "solo admin" on public.cliente_padrino    for select to authenticated using ((select privado.es_admin()));
create policy "solo admin" on public.cliente_invitacion for select to authenticated using ((select privado.es_admin()));
create policy "solo admin" on public.regalo_uso         for select to authenticated using ((select privado.es_admin()));
revoke all on public.cliente_padrino, public.cliente_invitacion, public.regalo_uso from anon, authenticated;
-- leer sí (con la RLS de arriba); escribir solo por las funciones
grant select on public.cliente_padrino, public.cliente_invitacion, public.regalo_uso to authenticated;

-- -------------------------------------------------------------
-- 2. La tarjeta, calculada de las ventas
-- -------------------------------------------------------------
-- Decants que dan sello: entregados, pagados completos y que no fueron
-- regalo. La fecha es cuando se cumplieron las dos cosas.
create or replace function privado.decants_pagados(p_cliente_id bigint)
returns table (pedido_id bigint, fecha timestamptz, monto numeric)
language sql stable security definer
set search_path = ''
as $$
  select p.id,
         greatest(
           coalesce((select max(e.creado_en) from public.pedido_evento e where e.pedido_id = p.id and e.estado = 'entregado'), p.creado_en),
           coalesce((select max(x.creado_en) from public.pedido_pago x where x.pedido_id = p.id), p.creado_en)),
         p.precio_pactado
  from public.pedido p
  where p.cliente_id = p_cliente_id
    and p.decant_ml is not null
    and p.estado = 'entregado'
    and p.precio_pactado > 0
    and p.anticipo >= p.precio_pactado
    and not exists (select 1 from public.regalo_uso g where g.pedido_id = p.id);
$$;
revoke execute on function privado.decants_pagados(bigint) from public, anon, authenticated;

-- "Andrea López" → "Andrea L."
create or replace function privado.nombre_corto(p_nombre text)
returns text
language sql immutable
set search_path = ''
as $$
  select split_part(btrim(p_nombre), ' ', 1)
      || case when split_part(btrim(p_nombre), ' ', 2) <> '' then ' ' || left(split_part(btrim(p_nombre), ' ', 2), 1) || '.' else '' end;
$$;
revoke execute on function privado.nombre_corto(text) from public, anon, authenticated;

-- ¿Quién puede tener tarjeta? Clientes activos de verdad.
create or replace function privado.puede_tener_tarjeta(p_cliente_id bigint)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.cliente c
                  where c.id = p_cliente_id and c.activo and c.rol = 'cliente'
                    and lower(btrim(c.nombre)) <> 'venta de mostrador');
$$;
revoke execute on function privado.puede_tener_tarjeta(bigint) from public, anon, authenticated;

-- p_simular_cuenta: cómo quedaría si abriera su cuenta hoy (para el
-- enlace: "ya llevas 5 sellos").
create or replace function privado.tarjeta(p_cliente_id bigint, p_simular_cuenta boolean default false)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c_sellos  constant integer := 8;
  c_caducan constant interval := interval '6 months';
  c_regalo  constant interval := interval '60 days';
  l         privado.lealtad;
  s         record;
  v_cuenta  timestamptz;
  v_n       integer := 0;
  v_suma    numeric := 0;
  v_k       integer := 0;
  v_ult     timestamptz;
  v_lista   jsonb := '[]';
  v_regalos jsonb := '[]';
  v_num     integer := 0;
  v_uso     public.regalo_uso;
  v_valor   numeric;
  v_vence   timestamptz;
begin
  if not privado.puede_tener_tarjeta(p_cliente_id) then
    return null;
  end if;
  select * into l from privado.lealtad;
  select greatest(coalesce(u.email_confirmed_at, u.phone_confirmed_at), l.arranque) into v_cuenta
    from public.cliente c join auth.users u on u.id = c.auth_user_id
   where c.id = p_cliente_id and coalesce(u.email_confirmed_at, u.phone_confirmed_at) is not null;
  if v_cuenta is null and p_simular_cuenta then
    v_cuenta := now();
  end if;

  for s in
    -- lo de antes del arranque se activa con la cuenta
    select case when d.fecha < l.arranque then v_cuenta else d.fecha end as fecha,
           'compra'::text as tipo, d.monto, null::text as nombre, 1 as orden, d.pedido_id as id
      from privado.decants_pagados(p_cliente_id) d
     where d.fecha >= l.arranque or (v_cuenta is not null and d.fecha >= l.compras_desde)
    union all
    select greatest(d.fecha, cp.creado_en), 'amigo', d.monto, privado.nombre_corto(a.nombre), 2, a.id
      from public.cliente_padrino cp
      join public.cliente a on a.id = cp.cliente_id
      cross join lateral (select * from privado.decants_pagados(a.id) x order by x.fecha, x.pedido_id limit 1) d
     where cp.padrino_id = p_cliente_id
    union all
    select v_cuenta, 'cuenta', null, null, 0, 0 where v_cuenta is not null
    order by 1, 5, 6
  loop
    if v_n > 0 and s.fecha > v_ult + c_caducan then
      v_n := 0; v_suma := 0; v_k := 0; v_lista := '[]';
    end if;
    v_n := v_n + 1;
    v_ult := s.fecha;
    if s.monto is not null then
      v_suma := v_suma + s.monto;
      v_k := v_k + 1;
    end if;
    v_lista := v_lista || jsonb_build_object('tipo', s.tipo, 'fecha', s.fecha, 'monto', s.monto, 'nombre', s.nombre);

    if v_n = c_sellos then
      v_num := v_num + 1;
      v_valor := ceil(v_suma / v_k / 10) * 10;
      v_vence := case when v_cuenta is null then null else greatest(s.fecha, v_cuenta) + c_regalo end;
      v_uso := null;
      select g.* into v_uso from public.regalo_uso g join public.pedido p on p.id = g.pedido_id
       where p.cliente_id = p_cliente_id and g.numero = v_num order by g.creado_en limit 1;
      v_regalos := v_regalos || jsonb_build_object(
        'numero', v_num,
        'valor', coalesce(v_uso.valor, v_valor),
        'ganado_en', s.fecha,
        'vence_en', v_vence,
        'pedido_id', v_uso.pedido_id,
        'estado', case when v_uso.pedido_id is not null then 'usado'
                       when v_cuenta is null then 'sin_cuenta'
                       when v_vence < now() then 'vencido'
                       else 'disponible' end);
      v_n := 0; v_suma := 0; v_k := 0; v_lista := '[]';
    end if;
  end loop;
  if v_n > 0 and now() > v_ult + c_caducan then
    v_n := 0; v_suma := 0; v_k := 0; v_lista := '[]';
  end if;

  return jsonb_build_object(
    'sellos', v_n,
    'meta', c_sellos,
    'lista', v_lista,
    'valor', case when v_k > 0 then ceil(v_suma / v_k / 10) * 10 end,
    'caducan_en', case when v_n > 0 then v_ult + c_caducan end,
    'con_cuenta', v_cuenta is not null and not p_simular_cuenta,
    'regalos', v_regalos);
end;
$$;
revoke execute on function privado.tarjeta(bigint, boolean) from public, anon, authenticated;

-- -------------------------------------------------------------
-- 3. Quién invitó a quién
-- -------------------------------------------------------------
-- Devuelve null si quedó, o la razón por la que no se puede.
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
  if exists (select 1 from public.cliente_padrino where cliente_id = p_padrino_id and padrino_id = p_cliente_id) then
    return 'Ya está anotado al revés: este cliente invitó al otro';
  end if;
  -- nuevo = sin compras entregadas antes de hoy, ni con otro expediente del mismo teléfono
  if exists (select 1 from public.pedido p join public.cliente c on c.id = p.cliente_id
              where (c.id = p_cliente_id or c.telefono = v_tel) and p.estado = 'entregado' and p.creado_en < v_hoy) then
    return 'Ya había comprado antes: solo cuentan amigos nuevos';
  end if;
  insert into public.cliente_padrino (cliente_id, padrino_id) values (p_cliente_id, p_padrino_id)
  on conflict (cliente_id) do update set padrino_id = excluded.padrino_id, creado_en = now();
  return null;
end;
$$;
revoke execute on function privado.asignar_padrino(bigint, bigint) from public, anon, authenticated;

create or replace function public.guardar_padrino(p_cliente_id bigint, p_padrino_id bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_razon text;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador anota quién invitó' using errcode = '42501';
  end if;
  if p_padrino_id is null then
    delete from public.cliente_padrino where cliente_id = p_cliente_id;
    return;
  end if;
  v_razon := privado.asignar_padrino(p_cliente_id, p_padrino_id);
  if v_razon is not null then
    raise exception '%', v_razon using errcode = 'P0001', hint = 'padrino';
  end if;
end;
$$;
comment on function public.guardar_padrino(bigint, bigint) is 'Anota (o quita, con null) quién invitó a un cliente. Solo admin.';
revoke execute on function public.guardar_padrino(bigint, bigint) from public, anon;
grant  execute on function public.guardar_padrino(bigint, bigint) to authenticated;

-- Al juntar dos expedientes: los invitados y el padrino del que sobra
-- pasan al que queda (si el que queda ya tenía padrino, se respeta).
create or replace function privado.pasar_padrinos(p_sobra bigint, p_queda bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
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
end;
$$;
revoke execute on function privado.pasar_padrinos(bigint, bigint) from public, anon, authenticated;

-- -------------------------------------------------------------
-- 4. Panel: ver tarjetas y entregar el regalo
-- -------------------------------------------------------------
create or replace function public.tarjetas_admin(p_cliente_id bigint default null)
returns table (cliente_id bigint, tarjeta jsonb, al_abrir jsonb, padrino_id bigint, padrino text, invitados bigint)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  return query
  select c.id, privado.tarjeta(c.id),
         -- cómo quedaría si abriera su cuenta hoy: para animarlo a abrirla
         privado.tarjeta(c.id, true),
         cp.padrino_id, pa.nombre,
         (select count(*) from public.cliente_padrino i where i.padrino_id = c.id)
    from public.cliente c
    left join public.cliente_padrino cp on cp.cliente_id = c.id
    left join public.cliente pa on pa.id = cp.padrino_id
   where (p_cliente_id is null or c.id = p_cliente_id)
     and privado.puede_tener_tarjeta(c.id)
   order by c.id;
end;
$$;
comment on function public.tarjetas_admin(bigint) is 'Tarjeta de sellos de un cliente (o de todos). Solo admin.';
revoke execute on function public.tarjetas_admin(bigint) from public, anon;
grant  execute on function public.tarjetas_admin(bigint) to authenticated;

-- Entrega el regalo que vence primero. Queda como una venta de decant
-- con descuento: $0, o la diferencia si eligió uno más caro.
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
  perform 1 from public.cliente where id = p_cliente_id for update;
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
comment on function public.usar_regalo(bigint, bigint, integer, numeric, text) is 'Entrega el decant de regalo de una tarjeta completa. Solo admin.';
revoke execute on function public.usar_regalo(bigint, bigint, integer, numeric, text) from public, anon;
grant  execute on function public.usar_regalo(bigint, bigint, integer, numeric, text) to authenticated;

-- -------------------------------------------------------------
-- 5. Página: mi tarjeta y mi invitación
-- -------------------------------------------------------------
create or replace function public.mi_tarjeta()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id     bigint;
  v_codigo text;
  t        jsonb;
begin
  select id into v_id from public.cliente where auth_user_id = auth.uid();
  t := privado.tarjeta(v_id);
  if t is null then
    return null;
  end if;
  select codigo into v_codigo from public.cliente_invitacion where cliente_id = v_id;
  if v_codigo is null then
    insert into public.cliente_invitacion (cliente_id, codigo)
    values (v_id, upper(left(replace(gen_random_uuid()::text, '-', ''), 8)))
    on conflict (cliente_id) do nothing;
    select codigo into v_codigo from public.cliente_invitacion where cliente_id = v_id;
  end if;
  return t || jsonb_build_object(
    'codigo', v_codigo,
    -- lo que pagó cada amigo no se le enseña a quien lo invitó
    'lista', (select coalesce(jsonb_agg(case when x->>'tipo' = 'amigo' then x - 'monto' else x end order by n), '[]')
                from jsonb_array_elements(t->'lista') with ordinality as e(x, n)),
    'amigos', (select coalesce(jsonb_agg(jsonb_build_object(
                        'nombre', privado.nombre_corto(a.nombre),
                        'compro', exists (select 1 from privado.decants_pagados(a.id))) order by cp.creado_en desc), '[]')
                 from public.cliente_padrino cp join public.cliente a on a.id = cp.cliente_id
                where cp.padrino_id = v_id));
end;
$$;
comment on function public.mi_tarjeta() is 'La tarjeta de sellos de quien tiene la sesión abierta, con su código para invitar.';
revoke execute on function public.mi_tarjeta() from public, anon;
grant  execute on function public.mi_tarjeta() to authenticated;

-- Quien abre una invitación solo ve el primer nombre de quien invita.
create or replace function public.revisar_invitacion(p_codigo text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select left(split_part(btrim(c.nombre), ' ', 1), 40)
    from public.cliente_invitacion i join public.cliente c on c.id = i.cliente_id
   where i.codigo = upper(p_codigo) and c.activo;
$$;
revoke execute on function public.revisar_invitacion(text) from public;
grant  execute on function public.revisar_invitacion(text) to anon, authenticated;

-- -------------------------------------------------------------
-- 6. Entrar con teléfono
-- -------------------------------------------------------------
-- 'cuenta' = crear la cuenta (031); 'contrasena' = poner una nueva
alter table privado.enlace_cuenta
  add column tipo text not null default 'cuenta' check (tipo in ('cuenta', 'contrasena'));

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
    and e.tipo = 'cuenta'
    and c.activo
    and c.rol = 'cliente'
    -- sin cuenta, o con una que nunca confirmó su correo (se equivocó
    -- al escribirlo): esa se puede reemplazar
    and (c.auth_user_id is null or (u.email_confirmed_at is null and u.phone_confirmed_at is null))
  for update of e;
end;
$$;
revoke execute on function privado.enlace_vigente(text) from public, anon, authenticated;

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
  select u.email_confirmed_at is not null or u.phone_confirmed_at is not null into v_confirmada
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
  ) returning id into v_cliente;

  -- ¿lo invitó un amigo? Si no cumple las reglas, la cuenta se crea igual
  perform privado.asignar_padrino(v_cliente, (
    select i.cliente_id from public.cliente_invitacion i
     where i.codigo = upper(left(new.raw_user_meta_data->>'invita', 12))));
  return new;
end;
$$;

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
    perform privado.pasar_padrinos(v_mio.id, v_destino.id);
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

create or replace function public.boleto_por_venta(p_pedido_id bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_decant   smallint;
  v_estado   text;
  v_nombre   text;
  v_telefono text;
  v_tipo     text;
  r          public.rifa;
  v_numero   integer;
  v_usados   integer;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador da boletos' using errcode = '42501';
  end if;

  select p.decant_ml, p.estado, c.nombre, c.telefono
    into v_decant, v_estado, v_nombre, v_telefono
    from public.pedido p join public.cliente c on c.id = p.cliente_id
   where p.id = p_pedido_id;
  if not found then
    raise exception 'Esa venta no existe' using errcode = 'P0001', hint = 'pedido';
  end if;
  if v_estado = 'cancelado' then
    return jsonb_build_object('motivo', 'cancelada');
  end if;
  -- un decant de regalo (tarjeta de sellos) no da boleto
  if exists (select 1 from public.regalo_uso g where g.pedido_id = p_pedido_id) then
    return jsonb_build_object('motivo', 'regalo');
  end if;
  -- el cliente genérico de mostrador (busqueda.ts: NOMBRE_MOSTRADOR)
  if lower(btrim(v_nombre)) = 'venta de mostrador' then
    return jsonb_build_object('motivo', 'mostrador');
  end if;

  v_tipo := case when v_decant is null then 'frasco' else 'decant' end;
  select * into r from public.rifa
   where automatica = v_tipo and estado = 'abierta'
   for update;
  if not found then
    return jsonb_build_object('motivo', 'sin_rifa', 'tipo', v_tipo);
  end if;

  select numero into v_numero from public.rifa_boleto where rifa_id = r.id and pedido_id = p_pedido_id;
  if v_numero is not null then
    select count(*) into v_usados from public.rifa_boleto where rifa_id = r.id;
    return jsonb_build_object('motivo', 'ya_tenia', 'rifa_id', r.id, 'rifa', r.nombre, 'premio', r.premio,
                              'numero', v_numero, 'boletos', r.boletos, 'libres', r.boletos - v_usados);
  end if;

  select n into v_numero
    from generate_series(1, r.boletos) as n
   where not exists (select 1 from public.rifa_boleto b where b.rifa_id = r.id and b.numero = n)
   order by n
   limit 1;
  if v_numero is null then
    return jsonb_build_object('motivo', 'llena', 'rifa_id', r.id, 'rifa', r.nombre);
  end if;

  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado, pedido_id)
  values (r.id, v_numero, left(btrim(v_nombre), 80), v_telefono, true, p_pedido_id);

  select count(*) into v_usados from public.rifa_boleto where rifa_id = r.id;
  return jsonb_build_object('motivo', 'boleto', 'rifa_id', r.id, 'rifa', r.nombre, 'premio', r.premio,
                            'numero', v_numero, 'boletos', r.boletos, 'libres', r.boletos - v_usados);
end;
$$;

-- El teléfono de acceso no se cambia desde la página: sin comprobar el
-- número, cualquiera podría ponerse el de otra persona.
create or replace function privado.proteger_telefono_de_acceso()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if nullif(new.phone, '') is not null and new.phone is distinct from old.phone then
    raise exception 'El teléfono de acceso solo se pone con el enlace de la tienda' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function privado.proteger_telefono_de_acceso() from public, anon, authenticated;
create trigger proteger_telefono_de_acceso
  before update of phone on auth.users
  for each row execute function privado.proteger_telefono_de_acceso();

-- Olvidó su contraseña y entra con teléfono (no hay correo a dónde
-- mandarle nada): se le manda por WhatsApp un enlace para poner otra.
create or replace function public.crear_enlace_contrasena(p_cliente_id bigint)
returns table (codigo text, vence_en timestamptz)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_codigo text := replace(gen_random_uuid()::text, '-', '');
  v_vence  timestamptz := now() + interval '1 day';
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador puede generar enlaces' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cliente c join auth.users u on u.id = c.auth_user_id
                  where c.id = p_cliente_id and c.activo and c.rol = 'cliente'
                    and nullif(u.phone, '') is not null and nullif(u.email, '') is null) then
    raise exception 'Este cliente no entra con teléfono: puede recuperar su contraseña con su correo'
      using errcode = 'P0001', hint = 'sin_telefono';
  end if;
  update privado.enlace_cuenta e set vence_en = now()
   where e.cliente_id = p_cliente_id and e.usado_en is null and e.vence_en > now();
  insert into privado.enlace_cuenta (cliente_id, huella, vence_en, tipo)
  values (p_cliente_id, privado.huella_enlace(v_codigo), v_vence, 'contrasena');
  codigo := v_codigo;
  vence_en := v_vence;
  return next;
end;
$$;
revoke execute on function public.crear_enlace_contrasena(bigint) from public, anon;
grant  execute on function public.crear_enlace_contrasena(bigint) to authenticated;

-- Quien tiene el enlace puede poner la contraseña; por eso también se le
-- dice el teléfono (es el suyo) y cuántos sellos lleva.
create or replace function public.revisar_enlace_cuenta(p_codigo text)
returns jsonb
language plpgsql security definer stable
set search_path = ''
as $$
declare
  e record;
  t jsonb;
begin
  if p_codigo is null or p_codigo !~ '^[0-9a-fA-F]{32}$' then
    return jsonb_build_object('valido', false);
  end if;
  select x.tipo, c.id, c.nombre, c.telefono into e
  from privado.enlace_cuenta x
  join public.cliente c on c.id = x.cliente_id
  left join auth.users u on u.id = c.auth_user_id
  where x.huella = privado.huella_enlace(p_codigo)
    and x.usado_en is null
    and x.vence_en > now()
    and c.activo
    and c.rol = 'cliente'
    and (x.tipo = 'contrasena' or c.auth_user_id is null or (u.email_confirmed_at is null and u.phone_confirmed_at is null));
  if e.id is null then
    return jsonb_build_object('valido', false);
  end if;
  if e.tipo = 'cuenta' then
    t := privado.tarjeta(e.id, true);
  end if;
  return jsonb_build_object(
    'valido', true, 'tipo', e.tipo,
    'nombre', left(split_part(btrim(e.nombre), ' ', 1), 40),
    'telefono', e.telefono,
    'sellos', t->'sellos', 'regalos', jsonb_array_length(coalesce(t->'regalos', '[]')));
end;
$$;
revoke execute on function public.revisar_enlace_cuenta(text) from public;
grant  execute on function public.revisar_enlace_cuenta(text) to anon, authenticated;

create or replace function public.cambiar_contrasena_con_enlace(p_codigo text, p_nueva text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_enlace bigint;
  v_uid    uuid;
  v_tel    text;
begin
  if p_nueva is null or length(p_nueva) < 8 or octet_length(p_nueva) > 72 or p_nueva !~ '[[:alpha:]]' or p_nueva !~ '[0-9]' then
    raise exception 'Usa al menos 8 caracteres, con letras y números' using errcode = 'P0001', hint = 'contrasena';
  end if;
  select e.id, u.id, u.phone into v_enlace, v_uid, v_tel
    from privado.enlace_cuenta e
    join public.cliente c on c.id = e.cliente_id
    join auth.users u on u.id = c.auth_user_id
   where e.huella = privado.huella_enlace(p_codigo)
     and e.tipo = 'contrasena' and e.usado_en is null and e.vence_en > now()
     and c.activo and c.rol = 'cliente'
     and nullif(u.phone, '') is not null and nullif(u.email, '') is null
   for update of e;
  if v_enlace is null then
    raise exception 'Este enlace ya se usó o venció. Pide uno nuevo por WhatsApp.' using errcode = 'P0001', hint = 'enlace_vencido';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_nueva, extensions.gen_salt('bf', 10)), updated_at = now()
   where id = v_uid;
  -- cierra lo que estuviera abierto con la contraseña anterior
  delete from auth.sessions where user_id = v_uid;
  update privado.enlace_cuenta set usado_en = now(), usado_por = v_uid where id = v_enlace;
  return v_tel;
end;
$$;
revoke execute on function public.cambiar_contrasena_con_enlace(text, text) from public;
grant  execute on function public.cambiar_contrasena_con_enlace(text, text) to anon, authenticated;

-- -------------------------------------------------------------
-- Cómo deshacer esta migración (no se corre sola)
-- -------------------------------------------------------------
-- Vuelve a correr las funciones reemplazadas desde 026, 031 y 037, y luego:
-- drop trigger proteger_telefono_de_acceso on auth.users;
-- drop function privado.proteger_telefono_de_acceso(), public.mi_tarjeta(), public.revisar_invitacion(text),
--   public.usar_regalo(bigint, bigint, integer, numeric, text), public.tarjetas_admin(bigint),
--   public.guardar_padrino(bigint, bigint), public.crear_enlace_contrasena(bigint),
--   public.cambiar_contrasena_con_enlace(text, text), privado.asignar_padrino(bigint, bigint),
--   privado.pasar_padrinos(bigint, bigint), privado.tarjeta(bigint, boolean), privado.decants_pagados(bigint),
--   privado.nombre_corto(text), privado.puede_tener_tarjeta(bigint);
-- drop table public.regalo_uso, public.cliente_invitacion, public.cliente_padrino, privado.lealtad;
