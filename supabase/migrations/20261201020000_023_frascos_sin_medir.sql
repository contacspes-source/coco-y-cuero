-- =============================================================
-- 023 · Frascos de decant "sin medir"
--
-- Requiere la 021. (La 022 es de mercancía y gastos; esta no depende
-- de ella y se puede aplicar antes o después.)
--
-- Jorge usa frascos de su colección para decants y no sabe cuántos ml
-- les quedan. Un frasco sin medir:
--   · no frena la venta por falta de ml;
--   · cuenta los ml vendidos hasta que lo marcas "se acabó" (cerrar);
--   · su costo por ml es el del catálogo (costo del frasco ÷ sus ml),
--     así cada decant carga su parte aunque no sepas cuánto quedaba.
--
-- Además, todos los frascos llevan ml_vendido (lo que ya salió).
--
-- Pruebas: supabase/pruebas/seguridad.sql (156 a 159).
-- =============================================================

alter table public.decant_frasco
  add column sin_medir  boolean not null default false,
  add column ml_vendido numeric(7,1) not null default 0 check (ml_vendido >= 0);
comment on column public.decant_frasco.sin_medir is 'No se sabe cuántos ml tiene: se vende sin tope hasta cerrarlo.';
comment on column public.decant_frasco.ml_vendido is 'ml que ya salieron en decants de este frasco.';

-- lo vendido antes de esta migración
update public.decant_frasco f
   set ml_vendido = coalesce((select sum(p.decant_ml) from public.pedido p where p.decant_frasco_id = f.id), 0);

-- -------------------------------------------------------------
-- abrir_frasco_decant: nuevo parámetro p_sin_medir
-- -------------------------------------------------------------
drop function public.abrir_frasco_decant(bigint, numeric, numeric, boolean);

create function public.abrir_frasco_decant(
  p_presentacion_id bigint,
  p_ml              numeric default null,
  p_costo           numeric default null,
  p_descontar       boolean default true,
  p_sin_medir       boolean default false
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ml_pres numeric;
  v_ml      numeric;
  v_costo   numeric;
  v_id      bigint;
  v_queda   integer;
  v_sin     boolean := coalesce(p_sin_medir, false);
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador abre frascos' using errcode = '42501';
  end if;
  select pr.ml into v_ml_pres from public.presentacion pr where pr.id = p_presentacion_id;
  if not found then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if exists (select 1 from public.decant_frasco where presentacion_id = p_presentacion_id and cerrado_en is null) then
    raise exception 'Ya tienes un frasco abierto de este perfume. Ciérralo antes de abrir otro.' using errcode = 'P0001', hint = 'frasco';
  end if;

  -- sin medir: se toma el tamaño del frasco y el costo del catálogo, solo para el costo por ml
  v_ml := case when v_sin then v_ml_pres else coalesce(p_ml, v_ml_pres) end;
  if v_ml <= 0 or v_ml > 5000 then
    raise exception 'Los ml del frasco deben estar entre 1 y 5000' using errcode = 'P0001', hint = 'ml';
  end if;
  v_costo := case when v_sin then coalesce(privado.costo_vigente(p_presentacion_id), p_costo, 0)
                  else coalesce(p_costo, privado.costo_vigente(p_presentacion_id), 0) end;
  if v_costo < 0 then
    raise exception 'El costo no puede ser negativo' using errcode = 'P0001', hint = 'costo';
  end if;

  insert into public.decant_frasco (presentacion_id, ml_inicial, ml_restante, costo, sin_medir)
  values (p_presentacion_id, v_ml, v_ml, v_costo, v_sin)
  returning id into v_id;

  if coalesce(p_descontar, true) then
    update public.existencia
       set piezas = piezas - 1, actualizado_en = now()
     where presentacion_id = p_presentacion_id and piezas > 0
    returning piezas into v_queda;
    if found then
      insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo)
      values (p_presentacion_id, -1, v_queda, 'decant');
    end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.abrir_frasco_decant(bigint, numeric, numeric, boolean, boolean) from public, anon;
grant  execute on function public.abrir_frasco_decant(bigint, numeric, numeric, boolean, boolean) to authenticated;

-- -------------------------------------------------------------
-- vender_decant: sin tope si el frasco no está medido; suma ml_vendido
-- (misma firma que la 021)
-- -------------------------------------------------------------
create or replace function public.vender_decant(
  p_cliente_id      bigint,
  p_presentacion_id bigint,
  p_ml              integer,
  p_precio_lista    numeric,
  p_descuento       numeric default 0,
  p_pago            numeric default 0,
  p_forma           text    default null,
  p_fiado           boolean default false,
  p_notas           text    default null,
  p_nota_interna    text    default null,
  p_recordar_precio boolean default false
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_final   numeric := coalesce(p_precio_lista, 0) - coalesce(p_descuento, 0);
  v_pago    numeric := coalesce(p_pago, 0);
  v_fiado   boolean := coalesce(p_fiado, false);
  f         public.decant_frasco;
  v_envase  numeric;
  v_costo   numeric;
  v_id      bigint;
  v_perfume bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra ventas' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cliente where id = p_cliente_id and activo) then
    raise exception 'Ese cliente no existe o está dado de baja' using errcode = 'P0001', hint = 'cliente';
  end if;
  select perfume_id into v_perfume from public.presentacion where id = p_presentacion_id;
  if not found then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if p_ml is null or p_ml <= 0 or p_ml > 100 then
    raise exception 'El decant debe ser de 1 a 100 ml' using errcode = 'P0001', hint = 'ml';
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
  if not v_fiado and v_pago <> v_final then
    raise exception 'Un decant se entrega en el momento: debe quedar pagado completo (o marcarse como fiado)' using errcode = 'P0001', hint = 'pago';
  end if;

  select * into f from public.decant_frasco
   where presentacion_id = p_presentacion_id and cerrado_en is null
   for update;
  if not found then
    raise exception 'No tienes un frasco abierto de este perfume. Ábrelo primero.' using errcode = 'P0001', hint = 'frasco';
  end if;
  if not f.sin_medir and f.ml_restante < p_ml then
    raise exception 'Al frasco solo le quedan % ml. Corrige los ml del frasco o abre otro.', f.ml_restante using errcode = 'P0001', hint = 'ml';
  end if;

  select costo_envase into v_envase from public.decant_tamano where ml = p_ml;
  v_costo := round(f.costo / f.ml_inicial * p_ml + coalesce(v_envase, 0), 2);

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado, descuento, notas, decant_ml, decant_frasco_id)
  values (p_cliente_id, p_presentacion_id, 'entregado', 0, v_final, coalesce(p_descuento, 0),
          nullif(left(trim(p_notas), 500), ''), p_ml, f.id)
  returning id into v_id;

  if v_pago > 0 then
    insert into public.pedido_pago (pedido_id, monto, forma) values (v_id, v_pago, p_forma);
  end if;

  insert into public.pedido_costo (pedido_id, costo, origen) values (v_id, v_costo, 'catalogo')
  on conflict (pedido_id) do update set costo = excluded.costo, origen = 'catalogo';

  update public.decant_frasco
     set ml_vendido  = ml_vendido + p_ml,
         ml_restante = case when sin_medir then ml_restante else ml_restante - p_ml end
   where id = f.id;

  if coalesce(p_recordar_precio, false) then
    insert into public.decant_precio (perfume_id, ml, precio) values (v_perfume, p_ml, p_precio_lista)
    on conflict (perfume_id, ml) do update set precio = excluded.precio, actualizado_en = now();
  end if;

  if nullif(trim(p_nota_interna), '') is not null then
    insert into public.pedido_nota_interna (pedido_id, nota) values (v_id, left(trim(p_nota_interna), 1000));
  end if;
  return v_id;
end;
$$;
