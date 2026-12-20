-- =============================================================
-- 036 · Pedidos de decants (apartar ahora, entregar después)
--
-- Hasta hoy un decant solo se podía VENDER en el momento
-- (vender_decant lo deja Entregado y descuenta los ml del frasco).
-- Jorge (2026-12-20) pidió poder levantar pedidos de decants igual
-- que los de botella: el cliente lo encarga, deja o no anticipo, y
-- se le entrega otro día.
--
-- Qué agrega (no cambia ni borra nada de lo que ya existe; no toca
-- tablas, vistas, políticas ni las funciones de antes):
--
-- 1. apartar_decant(...): crea el pedido con decant_ml y SIN tocar
--    el frasco. Queda "Solicitado" si no dejó nada, o "Apartado" si
--    dejó anticipo o pagó completo. No exige frasco abierto: se
--    puede encargar un decant de un perfume que todavía no abres.
--
-- 2. entregar_decant(pedido, fiado): en una sola transacción lo deja
--    Entregado, descuenta los ml del frasco abierto, guarda de qué
--    frasco salió y su costo real de decant (parte del frasco +
--    envase), igual que vender_decant. Exige que esté pagado
--    completo, o que se marque como fiado.
--
-- Por qué funciones y no "cambiar el estado" como en las botellas:
-- al pasar a Comprado, el disparador pedido_fija_costo guarda el
-- costo del FRASCO COMPLETO, y nadie descontaría los ml. Estas
-- funciones dejan el costo y el frasco correctos.
--
-- Dependencias revisadas: pedido (decant_ml, decant_frasco_id de la
-- 021), pedido_pago y su disparador (017), pedido_costo (014),
-- decant_frasco y decant_tamano (021, 023), validar_transicion_pedido
-- (002: el pedido recorre Solicitado → Apartado → Comprado →
-- Entregado dentro de la función), pedido_historial (011).
-- Reportes y Decants → Ventas solo cuentan pedidos ENTREGADOS, así
-- que un decant apartado no aparece como venta hasta entregarlo.
--
-- Sin esta migración el panel sigue igual: solo la opción "Decant"
-- de «+ Pedido» avisa que falta aplicarla.
--
-- Pruebas: supabase/pruebas/seguridad.sql (260 a 268).
-- Cómo deshacerla: al final del archivo.
-- =============================================================

create function public.apartar_decant(
  p_cliente_id      bigint,
  p_presentacion_id bigint,
  p_ml              integer,
  p_precio_lista    numeric,
  p_descuento       numeric default 0,
  p_pago            numeric default 0,
  p_forma           text    default null,
  p_ciudad          text    default null,
  p_notas           text    default null,
  p_nota_interna    text    default null
)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_final numeric := coalesce(p_precio_lista, 0) - coalesce(p_descuento, 0);
  v_pago  numeric := coalesce(p_pago, 0);
  v_id    bigint;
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
    raise exception 'El pago debe estar entre $0 y el precio final ($%)', v_final using errcode = 'P0001', hint = 'anticipo';
  end if;
  if v_pago > 0 and p_forma is null then
    raise exception 'Elige la forma de pago' using errcode = 'P0001', hint = 'forma';
  end if;

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado, descuento, ciudad_entrega, notas, decant_ml)
  values (p_cliente_id, p_presentacion_id,
          case when v_pago > 0 then 'apartado' else 'consultado' end,
          0, v_final, coalesce(p_descuento, 0),
          nullif(left(trim(p_ciudad), 60), ''), nullif(left(trim(p_notas), 500), ''), p_ml)
  returning id into v_id;

  if v_pago > 0 then
    insert into public.pedido_pago (pedido_id, monto, forma) values (v_id, v_pago, p_forma);
  end if;
  if nullif(trim(p_nota_interna), '') is not null then
    insert into public.pedido_nota_interna (pedido_id, nota) values (v_id, left(trim(p_nota_interna), 1000));
  end if;
  return v_id;
end;
$$;
comment on function public.apartar_decant(bigint, bigint, integer, numeric, numeric, numeric, text, text, text, text) is
  'Pedido de un decant para entregar después: no toca el frasco. Solo admin.';
revoke execute on function public.apartar_decant(bigint, bigint, integer, numeric, numeric, numeric, text, text, text, text) from public, anon;
grant  execute on function public.apartar_decant(bigint, bigint, integer, numeric, numeric, numeric, text, text, text, text) to authenticated;

create function public.entregar_decant(p_pedido_id bigint, p_fiado boolean default false)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  p        public.pedido;
  f        public.decant_frasco;
  v_envase numeric;
  v_costo  numeric;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador entrega pedidos' using errcode = '42501';
  end if;
  select * into p from public.pedido where id = p_pedido_id for update;
  if not found then
    raise exception 'Ese pedido no existe' using errcode = 'P0001', hint = 'pedido';
  end if;
  if p.decant_ml is null then
    raise exception 'Ese pedido no es de un decant' using errcode = 'P0001', hint = 'pedido';
  end if;
  if p.estado not in ('consultado', 'apartado', 'comprado') then
    raise exception 'El pedido ya está %', p.estado using errcode = 'P0001', hint = 'pedido';
  end if;
  if p.anticipo < p.precio_pactado and not coalesce(p_fiado, false) then
    raise exception 'Le faltan $% por pagar. Registra el pago o entrégalo como fiado.', p.precio_pactado - p.anticipo
      using errcode = 'P0001', hint = 'pago';
  end if;

  select * into f from public.decant_frasco
   where presentacion_id = p.presentacion_id and cerrado_en is null
   for update;
  if not found then
    raise exception 'No tienes un frasco abierto de este perfume. Ábrelo primero en Decants → Frascos.' using errcode = 'P0001', hint = 'frasco';
  end if;
  if not f.sin_medir and f.ml_restante < p.decant_ml then
    raise exception 'Al frasco solo le quedan % ml. Corrige los ml del frasco o abre otro.', f.ml_restante using errcode = 'P0001', hint = 'ml';
  end if;

  -- la regla de estados no deja saltar pasos: se recorren aquí mismo
  if p.estado = 'consultado' then
    update public.pedido set estado = 'apartado' where id = p.id;
  end if;
  if p.estado in ('consultado', 'apartado') then
    update public.pedido set estado = 'comprado' where id = p.id;
  end if;
  update public.pedido set estado = 'entregado', decant_frasco_id = f.id where id = p.id;

  -- costo del decant (no el del frasco completo que puso el disparador);
  -- si ya lo corregiste a mano, se respeta
  select costo_envase into v_envase from public.decant_tamano where ml = p.decant_ml;
  v_costo := round(f.costo / f.ml_inicial * p.decant_ml + coalesce(v_envase, 0), 2);
  insert into public.pedido_costo (pedido_id, costo, origen) values (p.id, v_costo, 'catalogo')
  on conflict (pedido_id) do update set costo = excluded.costo
    where public.pedido_costo.origen = 'catalogo';

  update public.decant_frasco
     set ml_vendido  = ml_vendido + p.decant_ml,
         ml_restante = case when sin_medir then ml_restante else ml_restante - p.decant_ml end
   where id = f.id;
end;
$$;
comment on function public.entregar_decant(bigint, boolean) is
  'Entrega un pedido de decant: lo deja Entregado, descuenta los ml del frasco abierto y fija su costo. Solo admin.';
revoke execute on function public.entregar_decant(bigint, boolean) from public, anon;
grant  execute on function public.entregar_decant(bigint, boolean) to authenticated;

-- -------------------------------------------------------------
-- Cómo deshacer esta migración (no se corre sola)
-- -------------------------------------------------------------
-- drop function public.entregar_decant(bigint, boolean);
-- drop function public.apartar_decant(bigint, bigint, integer, numeric, numeric, numeric, text, text, text, text);
-- Los pedidos de decant ya creados se quedan; los que sigan sin
-- entregar habría que cancelarlos desde el panel.
