-- =============================================================
-- 019 · Fiados
--
-- Un fiado es una venta ENTREGADA que todavía tiene saldo: el cliente
-- ya se llevó el perfume y te paga después, en abonos. La base ya lo
-- permitía al avanzar un pedido; faltaba:
--
-- 1. crear_pedido_admin(…, p_fiado): registrar en un paso una venta
--    entregada con saldo pendiente (con o sin abono inicial). Antes una
--    venta entregada en el momento tenía que quedar pagada completa.
-- 2. reporte_ventas: "Hoy" suma lo fiado y cuántos deudores hay.
--
-- Los abonos se registran con registrar_pago (017), que ya funciona
-- con pedidos entregados. Todo sigue siendo solo para el admin: las
-- funciones revisan privado.es_admin() y pedido_pago tiene RLS de admin.
-- La ganancia del fiado cuenta el día de la entrega (como cualquier
-- venta entregada); el saldo aparece aparte como "te deben".
--
-- Pruebas: supabase/pruebas/seguridad.sql (109 a 114).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Alta con fiado (cambia la firma: se borra la anterior)
-- -------------------------------------------------------------
drop function public.crear_pedido_admin(bigint, bigint, numeric, numeric, numeric, text, boolean, text, text, text);

create function public.crear_pedido_admin(
  p_cliente_id      bigint,
  p_presentacion_id bigint,
  p_precio_lista    numeric,
  p_descuento       numeric default 0,
  p_pago            numeric default 0,
  p_forma           text    default null,
  p_entregado       boolean default false,
  p_ciudad          text    default null,
  p_notas           text    default null,
  p_nota_interna    text    default null,
  p_fiado           boolean default false
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_final  numeric := coalesce(p_precio_lista, 0) - coalesce(p_descuento, 0);
  v_pago   numeric := coalesce(p_pago, 0);
  v_fiado  boolean := coalesce(p_fiado, false);
  v_estado text;
  v_id     bigint;
  v_costo  numeric;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra pedidos' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cliente where id = p_cliente_id and activo) then
    raise exception 'Ese cliente no existe o está dado de baja' using errcode = 'P0001', hint = 'cliente';
  end if;
  if not exists (select 1 from public.presentacion where id = p_presentacion_id) then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if coalesce(p_descuento, 0) < 0 then
    raise exception 'El descuento no puede ser negativo' using errcode = 'P0001', hint = 'descuento';
  end if;
  if v_final <= 0 then
    raise exception 'El precio final debe ser mayor que cero' using errcode = 'P0001', hint = 'precio';
  end if;
  if v_pago < 0 or v_pago > v_final then
    raise exception 'El pago debe estar entre $0 y el precio final ($%)', v_final using errcode = 'P0001', hint = 'pago';
  end if;
  if v_pago > 0 and p_forma is null then
    raise exception 'Elige la forma de pago' using errcode = 'P0001', hint = 'forma';
  end if;
  if v_fiado and v_pago >= v_final then
    raise exception 'Si ya pagó todo no es fiado: regístralo como venta pagada' using errcode = 'P0001', hint = 'pago';
  end if;
  if coalesce(p_entregado, false) and not v_fiado and v_pago <> v_final then
    raise exception 'Una venta entregada en el momento debe quedar pagada completa (o marcarse como fiado)' using errcode = 'P0001', hint = 'pago';
  end if;

  v_estado := case
    when coalesce(p_entregado, false) or v_fiado then 'entregado'
    when v_pago > 0 then 'apartado'
    else 'consultado'
  end;

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado, descuento, ciudad_entrega, notas)
  values (p_cliente_id, p_presentacion_id, v_estado, 0, v_final, coalesce(p_descuento, 0),
          nullif(left(trim(p_ciudad), 60), ''), nullif(left(trim(p_notas), 500), ''))
  returning id into v_id;

  if v_pago > 0 then
    insert into public.pedido_pago (pedido_id, monto, forma) values (v_id, v_pago, p_forma);
  end if;

  -- la venta directa (pagada o fiada) no pasa por "comprado": se fija aquí su costo
  if v_estado = 'entregado' then
    v_costo := privado.costo_vigente(p_presentacion_id);
    if v_costo is not null then
      insert into public.pedido_costo (pedido_id, costo, origen) values (v_id, v_costo, 'catalogo')
      on conflict (pedido_id) do nothing;
    end if;
  end if;

  if nullif(trim(p_nota_interna), '') is not null then
    insert into public.pedido_nota_interna (pedido_id, nota) values (v_id, left(trim(p_nota_interna), 1000));
  end if;
  return v_id;
end;
$$;
revoke execute on function public.crear_pedido_admin(bigint, bigint, numeric, numeric, numeric, text, boolean, text, text, text, boolean) from public, anon;
grant  execute on function public.crear_pedido_admin(bigint, bigint, numeric, numeric, numeric, text, boolean, text, text, text, boolean) to authenticated;

-- -------------------------------------------------------------
-- 2. Reporte: lo fiado en "Hoy" (misma función que la 014 + 2 cifras)
-- -------------------------------------------------------------
create or replace function public.reporte_ventas(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_dias   int;
  v_mes    date;
  r        jsonb;
begin
  if not privado.es_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'Rango de fechas inválido' using errcode = '22023';
  end if;
  if p_hasta - p_desde > 3700 then
    raise exception 'El rango no puede pasar de 10 años' using errcode = '22023';
  end if;

  v_dias := p_hasta - p_desde + 1;
  v_mes  := date_trunc('month', p_hasta)::date;

  select jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'resumen',  privado.resumen_ventas(p_desde, p_hasta),
    'anterior', privado.resumen_ventas(p_desde - v_dias, p_desde - 1),

    -- últimos 12 meses que terminan en el mes de "hasta"
    'por_mes', (
      select jsonb_agg(jsonb_build_object(
               'mes', to_char(m.mes, 'YYYY-MM'),
               'ventas', coalesce(x.ventas, 0),
               'ingresos', coalesce(x.ingresos, 0),
               'margen', coalesce(x.margen, 0)) order by m.mes)
      from generate_series(v_mes - interval '11 months', v_mes, interval '1 month') as m(mes)
      left join lateral (
        select count(*) ventas, sum(v.precio) ingresos, sum(v.precio - v.costo) margen
        from privado.ventas_entregadas(m.mes::date, (m.mes + interval '1 month' - interval '1 day')::date) v
      ) x on true
    ),

    'top_perfumes', coalesce((
      select jsonb_agg(t order by t.ingresos desc, t.ventas desc)
      from (
        select pe.id as perfume_id, ma.nombre as marca, pe.nombre as perfume,
               count(*) as ventas, sum(v.precio) as ingresos, sum(v.precio - v.costo) as margen
        from privado.ventas_entregadas(p_desde, p_hasta) v
        join public.presentacion pr on pr.id = v.presentacion_id
        join public.perfume pe on pe.id = pr.perfume_id
        join public.marca ma on ma.id = pe.marca_id
        group by pe.id, ma.nombre, pe.nombre
        order by sum(v.precio) desc, count(*) desc
        limit 10
      ) t), '[]'::jsonb),

    'por_categoria', coalesce((
      select jsonb_agg(t order by t.ingresos desc)
      from (
        select ca.nombre, count(*) as ventas, sum(v.precio) as ingresos, sum(v.precio - v.costo) as margen
        from privado.ventas_entregadas(p_desde, p_hasta) v
        join public.presentacion pr on pr.id = v.presentacion_id
        join public.perfume pe on pe.id = pr.perfume_id
        join public.categoria ca on ca.id = pe.categoria_id
        group by ca.nombre
      ) t), '[]'::jsonb),

    'por_genero', coalesce((
      select jsonb_agg(t order by t.ingresos desc)
      from (
        select ge.nombre, count(*) as ventas, sum(v.precio) as ingresos, sum(v.precio - v.costo) as margen
        from privado.ventas_entregadas(p_desde, p_hasta) v
        join public.presentacion pr on pr.id = v.presentacion_id
        join public.perfume pe on pe.id = pr.perfume_id
        join public.genero ge on ge.id = pe.genero_id
        group by ge.nombre
      ) t), '[]'::jsonb),

    'por_ciudad', coalesce((
      select jsonb_agg(t order by t.ingresos desc)
      from (
        select v.ciudad as nombre, count(*) as ventas, sum(v.precio) as ingresos
        from privado.ventas_entregadas(p_desde, p_hasta) v
        group by v.ciudad
      ) t), '[]'::jsonb),

    -- de dónde vienen: clientes nuevos del periodo y lo que compraron
    'por_canal', coalesce((
      select jsonb_agg(t order by t.ingresos desc, t.clientes_nuevos desc)
      from (
        select coalesce(co.nombre, 'Sin dato') as nombre,
               count(distinct c.id) filter (
                 where (c.creado_en at time zone 'America/Mexico_City')::date between p_desde and p_hasta
               ) as clientes_nuevos,
               count(v.pedido_id) as ventas,
               coalesce(sum(v.precio), 0) as ingresos
        from public.cliente c
        left join public.canal_origen co on co.id = c.canal_id
        left join privado.ventas_entregadas(p_desde, p_hasta) v on v.cliente_id = c.id
        where c.rol = 'cliente'
        group by coalesce(co.nombre, 'Sin dato')
        having count(v.pedido_id) > 0
            or count(distinct c.id) filter (
                 where (c.creado_en at time zone 'America/Mexico_City')::date between p_desde and p_hasta) > 0
      ) t), '[]'::jsonb),

    'clientes', (
      select jsonb_build_object(
        'nuevos', (select count(*) from public.cliente c
                    where c.rol = 'cliente'
                      and (c.creado_en at time zone 'America/Mexico_City')::date between p_desde and p_hasta),
        'compradores', (select count(distinct v.cliente_id) from privado.ventas_entregadas(p_desde, p_hasta) v),
        'recurrentes', (
          select count(*) from (
            select v.cliente_id from privado.ventas_entregadas(p_desde, p_hasta) v
            group by v.cliente_id
            having (select count(*) from public.pedido p2
                     where p2.cliente_id = v.cliente_id and p2.estado = 'entregado') > 1
          ) x)
      )
    ),

    -- pedidos que ENTRARON en el periodo y en qué quedaron
    'embudo', (
      select jsonb_build_object(
        'creados',    count(*),
        'consultado', count(*) filter (where p.estado = 'consultado'),
        'apartado',   count(*) filter (where p.estado = 'apartado'),
        'comprado',   count(*) filter (where p.estado = 'comprado'),
        'entregado',  count(*) filter (where p.estado = 'entregado'),
        'cancelado',  count(*) filter (where p.estado = 'cancelado'))
      from public.pedido p
      where (p.creado_en at time zone 'America/Mexico_City')::date between p_desde and p_hasta
    ),

    -- foto de hoy, sin importar el periodo
    'pendiente', (
      select jsonb_build_object(
        'en_curso',   count(*) filter (where p.estado in ('consultado','apartado','comprado')),
        'por_cobrar', coalesce(sum(p.precio_pactado - p.anticipo) filter (where p.estado in ('apartado','comprado')), 0),
        'anticipos',  coalesce(sum(p.anticipo) filter (where p.estado in ('apartado','comprado')), 0),
        'invertido',  coalesce(sum(pc.costo) filter (where p.estado = 'comprado'), 0),
        -- fiado: ya se lo llevaron y falta que paguen
        'fiado',      coalesce(sum(p.precio_pactado - p.anticipo) filter (where p.estado = 'entregado' and p.anticipo < p.precio_pactado), 0),
        'deudores',   count(distinct p.cliente_id) filter (where p.estado = 'entregado' and p.anticipo < p.precio_pactado))
      from public.pedido p
      left join public.pedido_costo pc on pc.pedido_id = p.id
    )
  ) into r;
  return r;
end;
$$;
revoke execute on function public.reporte_ventas(date, date) from public, anon;
grant  execute on function public.reporte_ventas(date, date) to authenticated;

