-- =============================================================
-- 026 · Rifas automáticas: cada venta da un boleto
--
-- Necesita la 025 (rifas) y la 021 (decants).
--
-- 1. rifa.automatica: 'decant' o 'frasco' (botella). Con eso, cada
--    venta de ese tipo le da un boleto al cliente, ya pagado (no se
--    vende: viene con la compra). Por eso el boleto puede costar $0.
--    Solo una rifa automática abierta de cada tipo a la vez.
-- 2. rifa_boleto.pedido_id: la venta que dio ese boleto (una venta,
--    un boleto; no se repite si se vuelve a pedir).
-- 3. boleto_por_venta(pedido): da el siguiente número libre de la
--    rifa automática abierta del tipo de esa venta, a nombre del
--    cliente. Las ventas de mostrador (sin datos) no entran.
--    Devuelve qué pasó (jsonb) para mostrarlo en la pantalla.
-- 4. guardar_rifa ahora recibe p_automatica (por omisión null, así
--    que la pantalla vieja sigue funcionando igual).
--
-- Pruebas: supabase/pruebas/seguridad.sql (178 a 184).
-- =============================================================

alter table public.rifa
  add column automatica text check (automatica in ('decant', 'frasco'));
comment on column public.rifa.automatica is 'decant/frasco: cada venta de ese tipo da un boleto. null = boletos que se venden.';

-- un boleto regalado cuesta $0; los que se venden, más de $0
alter table public.rifa drop constraint rifa_precio_boleto_check;
alter table public.rifa add constraint rifa_precio_boleto_check
  check (precio_boleto >= 0 and precio_boleto <= 100000 and (precio_boleto > 0 or automatica is not null));

create unique index rifa_una_automatica_abierta on public.rifa (automatica)
  where estado = 'abierta' and automatica is not null;

alter table public.rifa_boleto
  add column pedido_id bigint references public.pedido (id) on delete set null;
create unique index rifa_boleto_un_boleto_por_venta on public.rifa_boleto (pedido_id) where pedido_id is not null;

-- -------------------------------------------------------------
-- guardar_rifa con p_automatica
-- -------------------------------------------------------------
drop function public.guardar_rifa(bigint, text, text, bigint, numeric, numeric, integer, date, text);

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
  if v_auto is not null and v_auto not in ('decant', 'frasco') then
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
      case v_auto when 'decant' then 'decants' else 'botellas' end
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
revoke execute on function public.guardar_rifa(bigint, text, text, bigint, numeric, numeric, integer, date, text, text) from public, anon;
grant  execute on function public.guardar_rifa(bigint, text, text, bigint, numeric, numeric, integer, date, text, text) to authenticated;

-- -------------------------------------------------------------
-- boleto_por_venta: el cliente de esa venta entra a la rifa
--
-- Devuelve uno de:
--   {"motivo":"boleto", "rifa_id", "rifa", "premio", "numero", "boletos", "libres"}
--   {"motivo":"ya_tenia", ...lo mismo}      (esa venta ya tenía boleto)
--   {"motivo":"llena", "rifa_id", "rifa"}   (ya no hay números: sortéala)
--   {"motivo":"sin_rifa", "tipo"}           (no hay rifa automática abierta)
--   {"motivo":"mostrador"}                  (venta sin datos del cliente)
--   {"motivo":"cancelada"}
-- -------------------------------------------------------------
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
revoke execute on function public.boleto_por_venta(bigint) from public, anon;
grant  execute on function public.boleto_por_venta(bigint) to authenticated;
