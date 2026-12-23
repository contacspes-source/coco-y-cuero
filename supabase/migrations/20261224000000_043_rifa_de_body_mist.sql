-- =============================================================
-- 043 · Rifa automática de body mist
--
-- Necesita la 026 (rifas automáticas), la 030 (tipo "Body mist") y la
-- 040 (tarjeta de sellos). No depende de la 041 ni de la 042.
--
-- 1. rifa.automatica acepta 'body_mist': cada body mist vendido da un
--    boleto en esa rifa.
-- 2. boleto_por_venta: con una rifa de body mist abierta, el body mist
--    entra ahí y ya no en la de botellas. Sin ella, sigue contando como
--    botella, igual que antes. Un decant siempre va a la de decants.
-- 3. guardar_rifa deja crear ese tipo (una abierta a la vez).
--
-- No cambia rifas ni boletos que ya existen.
-- Pruebas: supabase/pruebas/seguridad.sql (400 a 406).
-- =============================================================

alter table public.rifa drop constraint if exists rifa_automatica_check;
alter table public.rifa add constraint rifa_automatica_check
  check (automatica in ('decant', 'frasco', 'body_mist'));
comment on column public.rifa.automatica is 'decant/frasco/body_mist: cada venta de ese tipo da un boleto. null = boletos que se venden.';

create or replace function public.guardar_rifa(
  p_id               bigint,
  p_nombre           text,
  p_premio           text,
  p_presentacion_id  bigint,
  p_costo_premio     numeric,
  p_precio_boleto    numeric,
  p_boletos          integer,
  p_fecha_sorteo     date default null,
  p_notas            text default null,
  p_automatica       text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  r       public.rifa;
  v_mayor integer;
  v_id    bigint;
  v_auto  text := nullif(btrim(coalesce(p_automatica, '')), '');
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
  if v_auto is not null and v_auto not in ('decant', 'frasco', 'body_mist') then
    raise exception 'Tipo de rifa automática desconocido' using errcode = 'P0001', hint = 'automatica';
  end if;
  if p_precio_boleto is null or p_precio_boleto < 0 or (p_precio_boleto = 0 and v_auto is null) then
    raise exception 'El boleto debe costar más de $0' using errcode = 'P0001', hint = 'precioBoleto';
  end if;
  if p_boletos is null or p_boletos < 2 or p_boletos > 1000 then
    raise exception 'Puedes tener de 2 a 1000 boletos' using errcode = 'P0001', hint = 'boletos';
  end if;
  if v_auto is not null and exists (
    select 1 from public.rifa x
    where x.automatica = v_auto and x.estado = 'abierta' and x.id is distinct from p_id
  ) then
    raise exception 'Ya hay una rifa automática abierta de %; sortéala antes de abrir otra',
      case v_auto when 'decant' then 'decants' when 'body_mist' then 'body mist' else 'botellas' end
      using errcode = 'P0001', hint = 'automatica';
  end if;

  if p_id is null then
    insert into public.rifa (nombre, premio, presentacion_id, costo_premio, precio_boleto, boletos, fecha_sorteo, notas, automatica)
    values (btrim(p_nombre), btrim(p_premio), p_presentacion_id, coalesce(p_costo_premio, 0), p_precio_boleto,
            p_boletos, p_fecha_sorteo, nullif(btrim(coalesce(p_notas, '')), ''), v_auto)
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
         fecha_sorteo = p_fecha_sorteo, notas = nullif(btrim(coalesce(p_notas, '')), ''), automatica = v_auto
   where id = p_id;
  return p_id;
end;
$$;

create or replace function public.boleto_por_venta(p_pedido_id bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_decant   smallint;
  v_mist     boolean;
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

  select p.decant_ml, p.estado, c.nombre, c.telefono, coalesce(pe.tipo = 'Body mist', false)
    into v_decant, v_estado, v_nombre, v_telefono, v_mist
    from public.pedido p
    join public.cliente c on c.id = p.cliente_id
    left join public.presentacion pr on pr.id = p.presentacion_id
    left join public.perfume pe on pe.id = pr.perfume_id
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

  -- el body mist va a su rifa; si no hay una abierta, cuenta como botella
  v_tipo := case
    when v_decant is not null then 'decant'
    when v_mist and exists (select 1 from public.rifa x where x.automatica = 'body_mist' and x.estado = 'abierta') then 'body_mist'
    else 'frasco'
  end;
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
