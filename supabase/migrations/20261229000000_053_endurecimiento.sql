-- =============================================================
-- 053 · Endurecimiento: solicitudes a la vez, correos temporales, permisos
--
-- 1. solicitar_pedido atiende de una en una las solicitudes de un mismo
--    cliente. El máximo de 5 y el descuento de bienvenida se cuentan bien
--    aunque lleguen varias en el mismo instante. Lo demás queda igual.
-- 2. Más dominios de correo temporal en la lista.
-- 3. Un visitante sin cuenta ya no tiene permiso de escribir en el
--    catálogo. RLS ya lo impedía; ahora son dos candados. Lo que se cree
--    después tampoco nace con ese permiso.
--
-- No toca clientes, pedidos, precios ni perfumes que ya existen.
-- Se puede correr más de una vez.
-- Pruebas: supabase/pruebas/seguridad.sql (532 a 535) y concurrencia.sh (10).
-- =============================================================

-- 1. Solicitudes de una en una
create or replace function public.solicitar_pedido(
  p_presentacion_id bigint,
  p_ciudad_entrega  text default null,
  p_notas           text default null,
  p_direccion       text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_cliente   bigint;
  v_activo    boolean;
  v_precio    numeric;
  v_costo     numeric;
  v_ciudad    text;
  v_final     numeric;
  v_descuento numeric := 0;
  v_id        bigint;
begin
  -- for update: si llegan varias solicitudes a la vez, se atienden una por una
  select id, ciudad, activo into v_cliente, v_ciudad, v_activo
  from public.cliente where auth_user_id = auth.uid()
  for update;
  if v_cliente is null then
    raise exception 'Inicia sesión con tu cuenta para apartar un perfume'
      using errcode = '42501';
  end if;
  if not v_activo then
    raise exception 'Tu cuenta está dada de baja. Escríbenos por WhatsApp si quieres reactivarla.'
      using errcode = 'P0001', hint = 'cuenta_inactiva';
  end if;

  select pr.precio_venta, privado.costo_vigente(pr.id) into v_precio, v_costo
  from public.presentacion pr
  join public.perfume pe on pe.id = pr.perfume_id
  where pr.id = p_presentacion_id and pe.publicado;
  if v_precio is null then
    raise exception 'Ese perfume ya no está disponible' using errcode = 'P0001';
  end if;

  if (select count(*) from public.pedido
      where cliente_id = v_cliente and estado = 'consultado') >= 5 then
    raise exception 'Ya tienes 5 solicitudes pendientes. Espera a que te contactemos por WhatsApp.'
      using errcode = 'P0001', hint = 'demasiadas_solicitudes';
  end if;

  v_final := v_precio;
  if privado.le_toca_bienvenida(v_cliente) then
    v_final := greatest(round(v_precio * (1 - privado.porcentaje_bienvenida()) / 10) * 10,
                        coalesce(v_costo, 0));
    v_descuento := v_precio - v_final;
  end if;

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado,
                             descuento, ciudad_entrega, direccion_envio, notas)
  values (v_cliente, p_presentacion_id, 'consultado', 0, v_final, v_descuento,
          coalesce(nullif(left(trim(p_ciudad_entrega), 60), ''), v_ciudad),
          nullif(left(trim(p_direccion), 300), ''),
          nullif(left(trim(p_notas), 500), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.solicitar_pedido(bigint, text, text, text) from public, anon;
grant  execute on function public.solicitar_pedido(bigint, text, text, text) to authenticated;

-- 2. Correos temporales
insert into privado.dominio_desechable (dominio) values
  ('guerrillamailblock.com'), ('guerrillamail.biz'), ('guerrillamail.de'), ('guerrillamail.info'),
  ('pokemail.net'), ('spam4.me')
on conflict do nothing;

-- 3. Permisos que sobraban
revoke insert, update, delete on
  public.canal_origen, public.categoria, public.familia_olfativa, public.genero, public.marca,
  public.nota, public.perfume, public.perfume_nota, public.presentacion
from anon;
alter default privileges in schema public revoke insert, update, delete on tables from anon;
alter default privileges in schema public revoke execute on functions from anon;
