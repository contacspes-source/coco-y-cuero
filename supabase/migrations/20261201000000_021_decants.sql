-- =============================================================
-- 021 · Decants
--
-- Requiere la 019 y la 020: aplícalas primero.
--
-- Un decant es una parte de un frasco (2, 5, 10 ml…) que pasas a un
-- atomizador y vendes aparte. Para llevar la cuenta:
--
-- 1. decant_tamano: los tamaños que vendes, el % extra de cada uno y
--    lo que te cuesta cada atomizador vacío (se suma al costo).
--    Precio sugerido = precio del frasco ÷ sus ml × ml del decant,
--    más el % extra (5 ml +25 %, 10 ml +20 %), redondeado a decenas.
-- 2. decant_precio: precio fijo de un perfume en un tamaño, solo si
--    quieres uno distinto al sugerido.
-- 3. decant_frasco: el frasco que tienes abierto para decants y
--    cuántos ml le quedan. Uno abierto por presentación a la vez.
--    abrir_frasco_decant descuenta una pieza del inventario (si lo
--    llevas) y ajustar_frasco_decant corrige los ml o lo cierra.
-- 4. vender_decant: registra la venta como un pedido ENTREGADO (pagado
--    o fiado), con decant_ml, y en la misma transacción descuenta los
--    ml del frasco y guarda su costo: (costo del frasco ÷ ml del
--    frasco × ml vendidos) + atomizador. Así los fiados, los pagos y
--    los reportes funcionan igual que con un perfume completo.
-- 5. pedido_detalle: la columna ml muestra los ml del decant (5 ml en
--    lugar de 100 ml) y se agrega decant_ml para saber que es decant.
--
-- Todo es solo para el admin (RLS + privado.es_admin()).
-- Pruebas: supabase/pruebas/seguridad.sql (124 a 134).
-- =============================================================

-- -------------------------------------------------------------
-- 1 a 3. Tablas
-- -------------------------------------------------------------
create table public.decant_tamano (
  ml            smallint primary key check (ml > 0 and ml <= 100),
  recargo       numeric(5,2) not null default 0 check (recargo >= 0 and recargo <= 500),
  costo_envase  numeric(10,2) not null default 0 check (costo_envase >= 0 and costo_envase <= 10000),
  activo        boolean not null default true
);
comment on table public.decant_tamano is 'Tamaños de decant: % extra sobre el precio por ml del frasco y costo del atomizador vacío. Solo admin.';

-- tamaños de arranque; los cambias en el panel (Decants)
insert into public.decant_tamano (ml, recargo, costo_envase) values (5, 25, 0), (10, 20, 0);

create table public.decant_precio (
  perfume_id      bigint not null references public.perfume (id) on delete cascade,
  ml              smallint not null check (ml > 0 and ml <= 100),
  precio          numeric(10,2) not null check (precio > 0 and precio <= 100000),
  actualizado_en  timestamptz not null default now(),
  primary key (perfume_id, ml)
);
comment on table public.decant_precio is 'Precio de decant por perfume y tamaño. Sin renglón = el panel sugiere uno. Solo admin.';

create table public.decant_frasco (
  id               bigint generated always as identity primary key,
  presentacion_id  bigint not null references public.presentacion (id) on delete cascade,
  ml_inicial       numeric(6,1) not null check (ml_inicial > 0 and ml_inicial <= 5000),
  ml_restante      numeric(6,1) not null check (ml_restante >= 0),
  costo            numeric(10,2) not null check (costo >= 0),
  abierto_en       timestamptz not null default now(),
  cerrado_en       timestamptz,
  constraint decant_frasco_restante_max check (ml_restante <= ml_inicial)
);
comment on table public.decant_frasco is 'Frascos abiertos para decants y ml que les quedan. costo = lo que costó el frasco completo. Solo admin.';
create unique index decant_frasco_uno_abierto on public.decant_frasco (presentacion_id) where cerrado_en is null;

alter table public.pedido
  add column decant_ml        smallint check (decant_ml > 0 and decant_ml <= 100),
  add column decant_frasco_id bigint references public.decant_frasco (id) on delete set null;
comment on column public.pedido.decant_ml is 'ml del decant. null = perfume completo.';
create index pedido_decant_frasco_idx on public.pedido (decant_frasco_id) where decant_frasco_id is not null;

-- el inventario anota también la pieza que se abre para decants.
-- 'compra' es de la 022 (mercancía): va aquí también para que el orden
-- en que apliques la 021 y la 022 no importe.
alter table public.existencia_movimiento drop constraint if exists existencia_movimiento_motivo_check;
alter table public.existencia_movimiento add constraint existencia_movimiento_motivo_check
  check (motivo in ('ajuste', 'venta', 'decant', 'compra'));

-- -------------------------------------------------------------
-- Permisos: tamaños y precios los edita el admin directo;
-- los frascos solo cambian con las funciones de abajo.
-- -------------------------------------------------------------
alter table public.decant_tamano enable row level security;
alter table public.decant_precio enable row level security;
alter table public.decant_frasco enable row level security;

create policy decant_tamano_solo_admin on public.decant_tamano
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));
create policy decant_precio_solo_admin on public.decant_precio
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));
create policy decant_frasco_solo_admin on public.decant_frasco
  for select to authenticated using ((select privado.es_admin()));

revoke all on public.decant_tamano, public.decant_precio, public.decant_frasco from anon, authenticated;
grant select, insert, update, delete on public.decant_tamano, public.decant_precio to authenticated;
grant select on public.decant_frasco to authenticated;

-- -------------------------------------------------------------
-- 3a. Abrir un frasco para decants
-- -------------------------------------------------------------
create or replace function public.abrir_frasco_decant(
  p_presentacion_id bigint,
  p_ml              numeric default null,
  p_costo           numeric default null,
  p_descontar       boolean default true
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ml     numeric;
  v_costo  numeric;
  v_id     bigint;
  v_queda  integer;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador abre frascos' using errcode = '42501';
  end if;
  select pr.ml into v_ml from public.presentacion pr where pr.id = p_presentacion_id;
  if not found then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if exists (select 1 from public.decant_frasco where presentacion_id = p_presentacion_id and cerrado_en is null) then
    raise exception 'Ya tienes un frasco abierto de este perfume. Ciérralo antes de abrir otro.' using errcode = 'P0001', hint = 'frasco';
  end if;

  v_ml := coalesce(p_ml, v_ml);
  if v_ml <= 0 or v_ml > 5000 then
    raise exception 'Los ml del frasco deben estar entre 1 y 5000' using errcode = 'P0001', hint = 'ml';
  end if;
  v_costo := coalesce(p_costo, privado.costo_vigente(p_presentacion_id), 0);
  if v_costo < 0 then
    raise exception 'El costo no puede ser negativo' using errcode = 'P0001', hint = 'costo';
  end if;

  insert into public.decant_frasco (presentacion_id, ml_inicial, ml_restante, costo)
  values (p_presentacion_id, v_ml, v_ml, v_costo)
  returning id into v_id;

  -- la pieza sale del inventario (si lo llevas y hay)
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
revoke execute on function public.abrir_frasco_decant(bigint, numeric, numeric, boolean) from public, anon;
grant  execute on function public.abrir_frasco_decant(bigint, numeric, numeric, boolean) to authenticated;

-- -------------------------------------------------------------
-- 3b. Corregir los ml que le quedan o cerrarlo
-- -------------------------------------------------------------
create or replace function public.ajustar_frasco_decant(
  p_frasco_id    bigint,
  p_ml_restante  numeric default null,
  p_cerrar       boolean default false
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare f public.decant_frasco;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador ajusta frascos' using errcode = '42501';
  end if;
  select * into f from public.decant_frasco where id = p_frasco_id for update;
  if not found or f.cerrado_en is not null then
    raise exception 'Ese frasco no existe o ya está cerrado' using errcode = 'P0001', hint = 'frasco';
  end if;
  if p_ml_restante is not null then
    if p_ml_restante < 0 or p_ml_restante > f.ml_inicial then
      raise exception 'Le pueden quedar entre 0 y % ml', f.ml_inicial using errcode = 'P0001', hint = 'ml';
    end if;
    update public.decant_frasco set ml_restante = p_ml_restante where id = p_frasco_id;
  end if;
  if coalesce(p_cerrar, false) then
    update public.decant_frasco set cerrado_en = now() where id = p_frasco_id;
  end if;
end;
$$;
revoke execute on function public.ajustar_frasco_decant(bigint, numeric, boolean) from public, anon;
grant  execute on function public.ajustar_frasco_decant(bigint, numeric, boolean) to authenticated;

-- -------------------------------------------------------------
-- 4. Vender un decant (pagado o fiado, se lo lleva en el momento)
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
  if f.ml_restante < p_ml then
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

  update public.decant_frasco set ml_restante = ml_restante - p_ml where id = f.id;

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
revoke execute on function public.vender_decant(bigint, bigint, integer, numeric, numeric, numeric, text, boolean, text, text, boolean) from public, anon;
grant  execute on function public.vender_decant(bigint, bigint, integer, numeric, numeric, numeric, text, boolean, text, text, boolean) to authenticated;

-- -------------------------------------------------------------
-- 5. pedido_detalle: ml del decant y columna decant_ml
--    (misma vista que la 017; ml cambia y decant_ml va al final)
-- -------------------------------------------------------------
create or replace view public.pedido_detalle
with (security_invoker = true) as
select
  pd.id,
  pd.estado,
  pd.precio_pactado,
  pd.anticipo,
  pd.precio_pactado - pd.anticipo   as saldo,
  pd.ciudad_entrega,
  pd.notas,
  ni.nota                           as nota_interna,
  pd.creado_en,
  pd.actualizado_en,
  pd.cliente_id,
  cl.numero_cliente,
  cl.nombre                         as cliente_nombre,
  cl.telefono                       as cliente_telefono,
  pd.presentacion_id,
  coalesce(pd.decant_ml, pr.ml)     as ml,
  pe.id                             as perfume_id,
  pe.nombre                         as perfume,
  ma.nombre                         as marca,
  pe.imagen_url,
  coalesce((
    select json_agg(json_build_object('estado', ev.estado, 'fecha', ev.creado_en) order by ev.creado_en, ev.id)
    from public.pedido_evento ev
    where ev.pedido_id = pd.id
  ), '[]'::json)                    as historial,
  pd.descuento,
  pd.direccion_envio,
  pc.costo                          as costo_real,
  pc.origen                         as costo_origen,
  coalesce((
    select json_agg(json_build_object('id', pp.id, 'monto', pp.monto, 'forma', pp.forma,
                                      'nota', pp.nota, 'fecha', pp.pagado_en) order by pp.pagado_en, pp.id)
    from public.pedido_pago pp
    where pp.pedido_id = pd.id
  ), '[]'::json)                    as pagos,
  pd.decant_ml
from public.pedido pd
left join public.pedido_nota_interna ni on ni.pedido_id = pd.id
left join public.pedido_costo pc on pc.pedido_id = pd.id
left join public.cliente      cl on cl.id = pd.cliente_id
left join public.presentacion pr on pr.id = pd.presentacion_id
left join public.perfume      pe on pe.id = pr.perfume_id
left join public.marca        ma on ma.id = pe.marca_id;
