-- =============================================================
-- 037 · Unir dos clientes que son la misma persona
--
-- Pasa seguido: la misma persona quedó dada de alta dos veces (una en
-- el panel y otra al registrarse, o con el nombre escrito distinto).
-- Hasta hoy solo se podía dar de baja a uno, y sus compras quedaban
-- repartidas en dos expedientes.
--
-- unir_clientes(p_sobra, p_queda) deja UNO solo:
--   · los pedidos del que sobra pasan al que queda. Con ellos se van
--     sus abonos (pedido_pago), su historial (pedido_evento), su costo
--     y los boletos de rifa que dio cada venta: todo eso cuelga del
--     pedido, no del cliente, así que no se toca.
--   · sus cotizaciones pasan también (con sus productos y abonos).
--   · en las rifas ABIERTAS, los boletos de esas ventas quedan a nombre
--     y teléfono del que queda, para que se vea como una sola persona.
--     Las rifas ya sorteadas no se tocan: son historia.
--   · al que queda se le completan los datos que le falten (teléfono,
--     dirección, ciudad, cómo nos conoció). Lo que ya tenía NO se pisa.
--   · la nota interna (035) se junta, si esa tabla existe.
--   · si el que sobra tenía cuenta en la página y el que queda no, la
--     cuenta pasa al que queda: la persona entra igual y ve todo.
--   · el expediente que sobra se borra. Su número de cliente no se
--     vuelve a usar.
--
-- Lo que NO hace (a propósito):
--   · no une si LOS DOS tienen cuenta en la página: habría que borrar
--     un acceso (correo y contraseña) y eso lo decide la persona.
--   · no toca administradores ni al cliente «Venta de mostrador».
--   · no cambia boletos apartados a mano en una rifa (no están ligados
--     a ningún cliente, solo llevan un nombre escrito).
--
-- Dependencias revisadas (todo lo que apunta a public.cliente):
--   pedido.cliente_id (restrict)        -> se mueve
--   cotizacion.cliente_id (cascade)     -> se mueve ANTES de borrar
--   cliente_nota.cliente_id (cascade)   -> se junta, si existe (035)
--   privado.enlace_cuenta (cascade)     -> los QR pendientes del que
--                                          sobra se van con él
--   cliente.auth_user_id (único)        -> pasa al que queda
--
-- Consecuencias: NO se puede deshacer (los pedidos ya no «recuerdan»
-- de cuál expediente venían). No cambia tablas, columnas ni políticas:
-- solo agrega una función. Para quitarla:
--   drop function public.unir_clientes(bigint, bigint);
--
-- Pruebas: supabase/pruebas/seguridad.sql (269 a 282).
-- =============================================================

create or replace function public.unir_clientes(p_sobra bigint, p_queda bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sobra        public.cliente%rowtype;
  v_queda        public.cliente%rowtype;
  v_pedidos      integer := 0;
  v_cotizaciones integer := 0;
  v_boletos      integer := 0;
  v_paso_cuenta  boolean := false;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador puede unir clientes' using errcode = '42501';
  end if;
  if p_sobra is null or p_queda is null or p_sobra = p_queda then
    raise exception 'Elige dos clientes distintos' using errcode = 'P0001', hint = 'mismo_cliente';
  end if;

  -- se bloquean siempre en el mismo orden (por id) para que dos
  -- uniones a la vez no se queden esperándose una a la otra
  perform 1 from public.cliente where id in (p_sobra, p_queda) order by id for update;
  select * into v_sobra from public.cliente where id = p_sobra;
  if not found then
    raise exception 'El cliente % no existe', p_sobra using errcode = 'P0002';
  end if;
  select * into v_queda from public.cliente where id = p_queda;
  if not found then
    raise exception 'El cliente % no existe', p_queda using errcode = 'P0002';
  end if;

  if v_sobra.rol = 'admin' or v_queda.rol = 'admin' then
    raise exception 'No se puede unir a un administrador' using errcode = 'P0001', hint = 'es_admin';
  end if;
  if lower(btrim(v_sobra.nombre)) = 'venta de mostrador' or lower(btrim(v_queda.nombre)) = 'venta de mostrador' then
    raise exception '«Venta de mostrador» junta las ventas sin datos: no se une con nadie'
      using errcode = 'P0001', hint = 'es_mostrador';
  end if;
  if v_sobra.auth_user_id is not null and v_queda.auth_user_id is not null then
    raise exception 'Los dos tienen cuenta en la página: no se unen para no borrarle su acceso a nadie'
      using errcode = 'P0001', hint = 'dos_cuentas';
  end if;

  -- 1. pedidos (con ellos van abonos, historial, costo y boletos)
  update public.pedido set cliente_id = p_queda where cliente_id = p_sobra;
  get diagnostics v_pedidos = row_count;

  -- 2. cotizaciones (se mueven antes de borrar: su FK es «cascade»)
  update public.cotizacion set cliente_id = p_queda where cliente_id = p_sobra;
  get diagnostics v_cotizaciones = row_count;

  -- 3. la cuenta de la página, si solo la tenía el que sobra
  if v_sobra.auth_user_id is not null then
    update public.cliente set auth_user_id = null where id = p_sobra;
    v_paso_cuenta := true;
  end if;

  -- 4. datos que le falten al que queda (lo que ya tiene no se pisa)
  update public.cliente set
    auth_user_id  = coalesce(auth_user_id, v_sobra.auth_user_id),
    telefono      = coalesce(telefono, v_sobra.telefono),
    direccion     = coalesce(nullif(btrim(direccion), ''), v_sobra.direccion),
    ciudad        = coalesce(nullif(btrim(ciudad), ''), v_sobra.ciudad),
    canal_id      = coalesce(canal_id, v_sobra.canal_id),
    canal_detalle = case when canal_id is null then v_sobra.canal_detalle else canal_detalle end
  where id = p_queda
  returning * into v_queda;

  -- 5. boletos de rifas abiertas: a nombre del que queda
  update public.rifa_boleto b
     set nombre = left(btrim(v_queda.nombre), 80), telefono = v_queda.telefono
    from public.pedido p, public.rifa r
   where b.pedido_id = p.id and p.cliente_id = p_queda
     and r.id = b.rifa_id and r.estado = 'abierta'
     and (b.nombre is distinct from left(btrim(v_queda.nombre), 80) or b.telefono is distinct from v_queda.telefono);
  get diagnostics v_boletos = row_count;

  -- 6. nota interna (solo si la 035 está aplicada)
  if to_regclass('public.cliente_nota') is not null then
    execute $q$
      insert into public.cliente_nota (cliente_id, nota)
      select $2, nota from public.cliente_nota where cliente_id = $1
      on conflict (cliente_id) do update
        set nota = left(public.cliente_nota.nota || E'\n' || excluded.nota, 1000),
            actualizado_en = now()
    $q$ using p_sobra, p_queda;
  end if;

  -- 7. el expediente que sobra (su nota y sus QR pendientes se van con él)
  delete from public.cliente where id = p_sobra;

  return jsonb_build_object(
    'pedidos', v_pedidos,
    'cotizaciones', v_cotizaciones,
    'boletos', v_boletos,
    'paso_cuenta', v_paso_cuenta,
    'numero_cliente', v_queda.numero_cliente
  );
end;
$$;

comment on function public.unir_clientes(bigint, bigint) is
  'Une dos expedientes de la misma persona: pasa pedidos y cotizaciones de p_sobra a p_queda y borra p_sobra. Solo admin. No se puede deshacer.';

revoke execute on function public.unir_clientes(bigint, bigint) from public, anon;
grant  execute on function public.unir_clientes(bigint, bigint) to authenticated;
