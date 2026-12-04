-- =============================================================
-- 027 · Varios decants en una sola venta
--
-- Necesita la 021 y la 023 (vender_decant).
--
-- Cuando un cliente se lleva 5 decants, antes había que registrar 5
-- ventas una por una (perfume, cliente y pago cada vez).
-- vender_decants recibe la lista completa y el cobro total, y crea
-- todas las ventas en UNA transacción: o se guardan todas o ninguna
-- (si al tercer frasco no le alcanza, no queda nada a medias).
--
-- Cada decant sigue siendo su propia venta (pedido), igual que
-- antes, para que Ventas, Frascos, Reportes y "borrar venta" sigan
-- funcionando sin cambios.
--
-- El pago se reparte en orden:
--   · Pagó: cada decant queda pagado completo.
--   · Fiado: lo que dejó a cuenta cubre los primeros decants; los
--     que no alcanza a cubrir quedan fiados (con lo que les tocó).
-- La nota interna va solo en el primero.
--
-- Pruebas: supabase/pruebas/seguridad.sql (185 a 190).
-- =============================================================

create or replace function public.vender_decants(
  p_cliente_id   bigint,
  p_lineas       jsonb,            -- [{presentacion_id, ml, precio_lista, descuento, recordar_precio}]
  p_pago         numeric default 0, -- lo que se cobra ahora (todo si pagó; el abono si es fiado)
  p_forma        text    default null,
  p_fiado        boolean default false,
  p_nota_interna text    default null
) returns bigint[]
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fiado  boolean := coalesce(p_fiado, false);
  v_resta  numeric := coalesce(p_pago, 0);
  v_total  numeric := 0;
  v_ids    bigint[] := '{}';
  l        jsonb;
  v_final  numeric;
  v_pago   numeric;
  v_n      integer := 0;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra ventas' using errcode = '42501';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'Agrega al menos un decant' using errcode = 'P0001', hint = 'lineas';
  end if;
  if jsonb_array_length(p_lineas) > 50 then
    raise exception 'Son demasiados decants para una sola venta (máximo 50)' using errcode = 'P0001', hint = 'lineas';
  end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    v_total := v_total + coalesce((l->>'precio_lista')::numeric, 0) - coalesce((l->>'descuento')::numeric, 0);
  end loop;
  if v_resta < 0 or v_resta > v_total then
    raise exception 'El pago debe estar entre $0 y el total ($%)', v_total using errcode = 'P0001', hint = 'pago';
  end if;
  if not v_fiado and v_resta <> v_total then
    raise exception 'Los decants se entregan en el momento: deben quedar pagados completos (o marcarse como fiado)' using errcode = 'P0001', hint = 'pago';
  end if;
  if v_fiado and v_resta >= v_total then
    raise exception 'Si ya pagó todo no es fiado: regístralo como venta pagada' using errcode = 'P0001', hint = 'pago';
  end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    v_n := v_n + 1;
    v_final := coalesce((l->>'precio_lista')::numeric, 0) - coalesce((l->>'descuento')::numeric, 0);
    v_pago := case when v_fiado then least(v_resta, greatest(v_final, 0)) else v_final end;
    v_resta := v_resta - v_pago;
    -- vender_decant revisa cliente, frasco, ml, precio y pago de cada uno
    v_ids := v_ids || public.vender_decant(
      p_cliente_id,
      (l->>'presentacion_id')::bigint,
      (l->>'ml')::integer,
      (l->>'precio_lista')::numeric,
      coalesce((l->>'descuento')::numeric, 0),
      v_pago,
      case when v_pago > 0 then p_forma else null end,
      v_fiado and v_pago < v_final,
      null,
      case when v_n = 1 then p_nota_interna else null end,
      coalesce((l->>'recordar_precio')::boolean, false)
    );
  end loop;
  return v_ids;
end;
$$;
revoke execute on function public.vender_decants(bigint, jsonb, numeric, text, boolean, text) from public, anon;
grant  execute on function public.vender_decants(bigint, jsonb, numeric, text, boolean, text) to authenticated;
