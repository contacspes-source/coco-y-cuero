-- =============================================================
-- 024 · Reportes de decants aparte y borrar una venta de decant
--
-- Requiere la 021 y la 023 (no depende de la 022).
--
-- 1. reporte_ventas(desde, hasta, tipo): tipo = 'todo' (como antes),
--    'frascos' (solo perfumes completos) o 'decants' (solo decants).
--    Siempre trae también:
--      · por_tipo: resumen de frascos y de decants por separado;
--      · decants: ml vendidos, ventas por tamaño y por día.
--    Llamarla con dos parámetros sigue funcionando igual que antes.
--
-- 2. borrar_venta_decant(pedido): borra una venta de decant (p. ej.
--    una de prueba) con sus pagos y costo, y regresa los ml al frasco.
--
-- Pruebas: supabase/pruebas/seguridad.sql (160 a 167).
-- =============================================================

-- ¿El pedido es del tipo pedido? (decant = trae decant_ml)
create or replace function privado.es_del_tipo(p_decant_ml smallint, p_tipo text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(p_tipo, 'todo') = 'todo' or (p_tipo = 'decants') = (p_decant_ml is not null);
$$;
revoke execute on function privado.es_del_tipo(smallint, text) from public, anon, authenticated;

-- ventas entregadas filtradas por tipo (la de dos parámetros se queda igual)
create or replace function privado.ventas_entregadas(p_desde date, p_hasta date, p_tipo text)
returns table (
  pedido_id bigint, cliente_id bigint, presentacion_id bigint, fecha date,
  precio numeric, descuento numeric, costo numeric, costo_estimado boolean, ciudad text,
  decant_ml smallint
)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.cliente_id, p.presentacion_id, f.fecha,
         p.precio_pactado, p.descuento,
         coalesce(pc.costo, privado.costo_vigente(p.presentacion_id), 0),
         pc.costo is null,
         coalesce(nullif(trim(p.ciudad_entrega), ''), 'Sin ciudad'),
         p.decant_ml
  from public.pedido p
  cross join lateral (
    select (max(e.creado_en) at time zone 'America/Mexico_City')::date as fecha
    from public.pedido_evento e
    where e.pedido_id = p.id and e.estado = 'entregado'
  ) f
  left join public.pedido_costo pc on pc.pedido_id = p.id
  where p.estado = 'entregado'
    and f.fecha between p_desde and p_hasta
    and privado.es_del_tipo(p.decant_ml, p_tipo);
$$;
revoke execute on function privado.ventas_entregadas(date, date, text) from public, anon, authenticated;

create or replace function privado.resumen_ventas(p_desde date, p_hasta date, p_tipo text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'ventas',          count(*),
    'ingresos',        coalesce(sum(v.precio), 0),
    'costo',           coalesce(sum(v.costo), 0),
    'margen',          coalesce(sum(v.precio - v.costo), 0),
    'descuentos',      coalesce(sum(v.descuento), 0),
    'costo_estimado',  count(*) filter (where v.costo_estimado)
  )
  from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v;
$$;
revoke execute on function privado.resumen_ventas(date, date, text) from public, anon, authenticated;

-- -------------------------------------------------------------
-- reporte_ventas con tipo (se reemplaza la de dos parámetros)
-- -------------------------------------------------------------
drop function public.reporte_ventas(date, date);

create function public.reporte_ventas(p_desde date, p_hasta date, p_tipo text default 'todo')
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
  if p_tipo is null or p_tipo not in ('todo', 'frascos', 'decants') then
    raise exception 'Tipo de reporte inválido: todo, frascos o decants' using errcode = '22023';
  end if;
  if p_hasta - p_desde > 3700 then
    raise exception 'El rango no puede pasar de 10 años' using errcode = '22023';
  end if;

  v_dias := p_hasta - p_desde + 1;
  v_mes  := date_trunc('month', p_hasta)::date;

  select jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'tipo', p_tipo,

    -- frascos y decants por separado (para la vista unificada)
    'por_tipo', jsonb_build_object(
      'frascos', privado.resumen_ventas(p_desde, p_hasta, 'frascos'),
      'decants', privado.resumen_ventas(p_desde, p_hasta, 'decants')),

    -- lo propio de los decants: ml, tamaños y días de venta
    'decants', (
      select jsonb_build_object(
        'ml', coalesce(sum(v.decant_ml), 0),
        'por_tamano', coalesce((
          select jsonb_agg(t order by t.ml)
          from (
            select d.decant_ml as ml, count(*) as ventas, sum(d.precio) as ingresos, sum(d.precio - d.costo) as margen
            from privado.ventas_entregadas(p_desde, p_hasta, 'decants') d
            group by d.decant_ml
          ) t), '[]'::jsonb),
        'por_dia', coalesce((
          select jsonb_agg(t order by t.fecha desc)
          from (
            select d.fecha, count(*) as ventas, sum(d.decant_ml) as ml, sum(d.precio) as ingresos, sum(d.precio - d.costo) as margen
            from privado.ventas_entregadas(p_desde, p_hasta, 'decants') d
            group by d.fecha
            order by d.fecha desc
            limit 60
          ) t), '[]'::jsonb))
      from privado.ventas_entregadas(p_desde, p_hasta, 'decants') v
    ),
    'resumen',  privado.resumen_ventas(p_desde, p_hasta, p_tipo),
    'anterior', privado.resumen_ventas(p_desde - v_dias, p_desde - 1, p_tipo),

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
        from privado.ventas_entregadas(m.mes::date, (m.mes + interval '1 month' - interval '1 day')::date, p_tipo) v
      ) x on true
    ),

    'top_perfumes', coalesce((
      select jsonb_agg(t order by t.ingresos desc, t.ventas desc)
      from (
        select pe.id as perfume_id, ma.nombre as marca, pe.nombre as perfume,
               count(*) as ventas, sum(v.precio) as ingresos, sum(v.precio - v.costo) as margen
        from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v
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
        from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v
        join public.presentacion pr on pr.id = v.presentacion_id
        join public.perfume pe on pe.id = pr.perfume_id
        join public.categoria ca on ca.id = pe.categoria_id
        group by ca.nombre
      ) t), '[]'::jsonb),

    'por_genero', coalesce((
      select jsonb_agg(t order by t.ingresos desc)
      from (
        select ge.nombre, count(*) as ventas, sum(v.precio) as ingresos, sum(v.precio - v.costo) as margen
        from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v
        join public.presentacion pr on pr.id = v.presentacion_id
        join public.perfume pe on pe.id = pr.perfume_id
        join public.genero ge on ge.id = pe.genero_id
        group by ge.nombre
      ) t), '[]'::jsonb),

    'por_ciudad', coalesce((
      select jsonb_agg(t order by t.ingresos desc)
      from (
        select v.ciudad as nombre, count(*) as ventas, sum(v.precio) as ingresos
        from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v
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
        left join privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v on v.cliente_id = c.id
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
        'compradores', (select count(distinct v.cliente_id) from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v),
        'recurrentes', (
          select count(*) from (
            select v.cliente_id from privado.ventas_entregadas(p_desde, p_hasta, p_tipo) v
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
        and privado.es_del_tipo(p.decant_ml, p_tipo)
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
      where privado.es_del_tipo(p.decant_ml, p_tipo)
    )
  ) into r;
  return r;
end;
$$;
revoke execute on function public.reporte_ventas(date, date, text) from public, anon;
grant  execute on function public.reporte_ventas(date, date, text) to authenticated;

-- -------------------------------------------------------------
-- borrar_venta_decant: quita la venta y regresa los ml al frasco
-- -------------------------------------------------------------
create or replace function public.borrar_venta_decant(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  p public.pedido;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador borra ventas' using errcode = '42501';
  end if;
  select * into p from public.pedido where id = p_pedido_id for update;
  if not found then
    raise exception 'Esa venta ya no existe' using errcode = 'P0002';
  end if;
  if p.decant_ml is null then
    raise exception 'Solo se pueden borrar ventas de decants. Un pedido normal se cancela.' using errcode = 'P0001', hint = 'pedido';
  end if;

  -- regresa los ml (si el frasco está medido, también a lo que le queda)
  update public.decant_frasco
     set ml_vendido  = greatest(ml_vendido - p.decant_ml, 0),
         ml_restante = case when sin_medir then ml_restante
                            else least(ml_inicial, ml_restante + p.decant_ml) end
   where id = p.decant_frasco_id;

  -- pagos, costo, notas e historial se van en cascada
  delete from public.pedido where id = p.id;
end;
$$;
revoke execute on function public.borrar_venta_decant(bigint) from public, anon;
grant  execute on function public.borrar_venta_decant(bigint) to authenticated;
