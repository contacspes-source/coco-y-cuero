-- =============================================================
-- 051 · Dejar lista la siguiente rifa automática
--
-- Necesita la 050 (va después; no usa nada de ella) y la 045.
--
-- Antes solo podía haber una rifa automática abierta por tipo (decants,
-- botellas o body mist): al llenarse, las ventas se quedaban sin boleto
-- hasta sortearla y abrir otra. Ahora pueden estar abiertas dos: la
-- actual y la siguiente.
--
-- 1. guardar_rifa deja crear la siguiente (máximo dos abiertas por tipo).
-- 2. boleto_por_venta llena primero la más vieja; sin lugar, sigue en la
--    otra. Una venta sigue dando un solo boleto. Si se libera un número de
--    la actual antes de sortearla, la próxima venta toma ese.
-- 3. ventas_sin_boleto cuenta cada venta una sola vez, en la rifa a la
--    que entraría hoy.
--
-- El sorteo no cambia: lo haces tú. No toca rifas, boletos ni ventas que
-- ya existen. Pruebas: supabase/pruebas/seguridad.sql (520 a 527) y
-- concurrencia.sh.
-- =============================================================

drop index public.rifa_una_automatica_abierta;
create index rifa_automatica_abierta_idx on public.rifa (automatica, id) where automatica is not null and estado = 'abierta';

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
  if v_auto is not null then
    -- dos pestañas creando a la vez se esperan
    perform pg_advisory_xact_lock(hashtext('rifa_automatica_' || v_auto));
    if (select count(*) from public.rifa x where x.automatica = v_auto and x.estado = 'abierta' and x.id is distinct from p_id) >= 2 then
      raise exception 'Ya tienes la rifa de % actual y la siguiente; sortea la actual antes de preparar otra',
        case v_auto when 'decant' then 'decants' when 'body_mist' then 'body mist' else 'botellas' end
        using errcode = 'P0001', hint = 'automatica';
    end if;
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
  v_sin_rifa boolean;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador da boletos' using errcode = '42501';
  end if;

  select p.decant_ml, p.estado, c.nombre, c.telefono, coalesce(pe.tipo = 'Body mist', false), p.sin_rifa
    into v_decant, v_estado, v_nombre, v_telefono, v_mist, v_sin_rifa
    from public.pedido p
    join public.cliente c on c.id = p.cliente_id
    left join public.presentacion pr on pr.id = p.presentacion_id
    left join public.perfume pe on pe.id = pr.perfume_id
   where p.id = p_pedido_id
     -- que no se cancele ni cambie mientras se le da su boleto
     for update of p;
  if not found then
    raise exception 'Esa venta no existe' using errcode = 'P0001', hint = 'pedido';
  end if;
  if v_estado = 'cancelado' then
    return jsonb_build_object('motivo', 'cancelada');
  end if;
  -- el cliente no quiso participar
  if v_sin_rifa then
    return jsonb_build_object('motivo', 'no_participa');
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
  v_tipo := privado.tipo_de_rifa(v_decant, v_mist);
  -- la actual y la siguiente, siempre en el mismo orden: dos ventas a la
  -- vez se esperan aquí, y la segunda ya ve el boleto que tomó la primera
  perform 1 from public.rifa where automatica = v_tipo and estado = 'abierta' order by id for update;
  if not found then
    return jsonb_build_object('motivo', 'sin_rifa', 'tipo', v_tipo);
  end if;

  select x.* into r
    from public.rifa x join public.rifa_boleto b on b.rifa_id = x.id
   where x.automatica = v_tipo and x.estado = 'abierta' and b.pedido_id = p_pedido_id;
  if found then
    select numero into v_numero from public.rifa_boleto where rifa_id = r.id and pedido_id = p_pedido_id;
    select count(*) into v_usados from public.rifa_boleto where rifa_id = r.id;
    return jsonb_build_object('motivo', 'ya_tenia', 'rifa_id', r.id, 'rifa', r.nombre, 'premio', r.premio,
                              'numero', v_numero, 'boletos', r.boletos, 'libres', r.boletos - v_usados);
  end if;

  -- esa venta ya dio su boleto en otra rifa (una venta, un boleto); los
  -- de una rifa cancelada no cuentan
  if exists (select 1 from public.rifa_boleto b where b.pedido_id = p_pedido_id and not b.anulado) then
    return jsonb_build_object('motivo', 'ya_participo');
  end if;

  -- la más vieja con lugar: primero se llena la actual, luego la siguiente
  for r in select * from public.rifa where automatica = v_tipo and estado = 'abierta' order by id loop
    select n into v_numero
      from generate_series(1, r.boletos) as n
     where not exists (select 1 from public.rifa_boleto b where b.rifa_id = r.id and b.numero = n)
     order by n
     limit 1;
    exit when v_numero is not null;
  end loop;
  if v_numero is null then
    select * into r from public.rifa where automatica = v_tipo and estado = 'abierta' order by id desc limit 1;
    return jsonb_build_object('motivo', 'llena', 'rifa_id', r.id, 'rifa', r.nombre);
  end if;

  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado, pedido_id)
  values (r.id, v_numero, left(btrim(v_nombre), 80), v_telefono, true, p_pedido_id);

  select count(*) into v_usados from public.rifa_boleto where rifa_id = r.id;
  return jsonb_build_object('motivo', 'boleto', 'rifa_id', r.id, 'rifa', r.nombre, 'premio', r.premio,
                            'numero', v_numero, 'boletos', r.boletos, 'libres', r.boletos - v_usados,
                            'siguiente', (select x.nombre from public.rifa x where x.automatica = v_tipo and x.estado = 'abierta' and x.id > r.id order by x.id limit 1));
end;
$$;

create or replace function public.ventas_sin_boleto()
returns table (rifa_id bigint, ventas integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador ve las ventas' using errcode = '42501';
  end if;
  return query
  with abiertas as (
    select r.id, r.automatica, min(r.creada_en) over (partition by r.automatica) as desde,
           r.boletos > (select count(*) from public.rifa_boleto b where b.rifa_id = r.id) as con_lugar
      from public.rifa r
     where r.estado = 'abierta' and r.automatica is not null
  ), toca as (
    -- a la que entrarían hoy, igual que en boleto_por_venta
    select distinct on (a.automatica) a.id, a.automatica, a.desde
      from abiertas a order by a.automatica, a.con_lugar desc, case when a.con_lugar then a.id else -a.id end
  )
  select r.id, count(*)::integer
    from public.pedido p
    join public.cliente c on c.id = p.cliente_id
    left join public.presentacion pr on pr.id = p.presentacion_id
    left join public.perfume pe on pe.id = pr.perfume_id
    join toca r on r.automatica = privado.tipo_de_rifa(p.decant_ml, coalesce(pe.tipo = 'Body mist', false))
   where p.estado = 'entregado' and not p.sin_rifa
     and lower(btrim(c.nombre)) <> 'venta de mostrador'
     and exists (select 1 from public.pedido_evento e where e.pedido_id = p.id and e.estado = 'entregado' and e.creado_en >= r.desde)
     and not exists (select 1 from public.regalo_uso g where g.pedido_id = p.id)
     and not exists (select 1 from public.rifa_boleto b where b.pedido_id = p.id and not b.anulado)
   group by r.id;
end;
$$;
