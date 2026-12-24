-- =============================================================
-- 050 · Seguimiento a clientes
--
-- Necesita la 049 (mensaje, cliente_permiso) y la 040 (tarjeta).
--
-- La base decide a quién conviene escribirle hoy y por qué; el panel
-- pone el texto y tú lo mandas por WhatsApp. No envía nada sola.
--
-- 1. mensaje: tipos nuevos y `clave`, que dice a qué se refiere (tal
--    regalo, tal compra) para no repetir el mismo aviso.
-- 2. seguimiento_pendiente(): un solo motivo por cliente, el más urgente.
--      vence     su decant gratis vence en 10 días o menos
--      regalo    ya se ganó un decant gratis
--      caducan   sus sellos caducan en 15 días o menos
--      poco      le faltan 1 o 2 sellos
--      cuenta    tiene sellos guardados y no abre su cuenta (a lo mucho
--                dos veces, con 7 días o más entre una y otra)
--      compra    recibió su última compra hace 4 a 15 días
--      volver    su última compra fue hace 45 a 120 días
--    No sale quien pidió no recibir promociones, ni a quien ya le
--    escribiste en los últimos 7 días (salvo por un regalo).
-- 3. preparar_seguimiento(): guarda el texto, solo si todavía le toca.
--    Marcarlo como enviado u omitirlo es marcar_mensaje, de la 049.
--
-- No cambia clientes, ventas, sellos ni mensajes que ya existen.
-- Pruebas: supabase/pruebas/seguridad.sql (500 a 511).
--
-- Para deshacerla:
--   drop function public.preparar_seguimiento(bigint, text, text);
--   drop function public.seguimiento_pendiente();
--   drop function privado.seguimiento(bigint);
--   (la columna `clave` y los tipos nuevos no estorban si se quedan)
-- =============================================================

alter table public.mensaje
  drop constraint mensaje_tipo_check,
  add constraint mensaje_tipo_check check (tipo in (
    'confirmacion', 'recordatorio_pago', 'aviso_sorteo', 'ganador', 'seguimiento', 'cuenta',
    'vence', 'regalo', 'caducan', 'poco', 'compra', 'volver')),
  add column clave text check (char_length(clave) between 1 and 60);
comment on column public.mensaje.clave is 'Solo en seguimiento: a qué se refiere (regalo:1, compra:88). null = mensaje de una rifa.';
create index mensaje_seguimiento_idx on public.mensaje (cliente_id, clave) where clave is not null;

create or replace function privado.seguimiento(p_cliente_id bigint default null)
returns table (cliente_id bigint, tipo text, clave text, datos jsonb, orden integer)
language sql stable security definer
set search_path = ''
as $$
  with quien as materialized (
    select c.id, privado.tarjeta(c.id) as t, privado.tarjeta(c.id, true) as abrir,
           (select max(m.enviado_en) from public.mensaje m where m.cliente_id = c.id and m.estado = 'enviado') as ultimo
      from public.cliente c
     where (p_cliente_id is null or c.id = p_cliente_id)
       and privado.puede_tener_tarjeta(c.id)
       and c.telefono ~ '^[0-9]{10}$'
       and coalesce((select x.acepta from public.cliente_permiso x
                      where x.cliente_id = c.id and x.tipo = 'promociones' order by x.id desc limit 1), true)
  ), motivo as (
    -- el regalo que vence primero
    select q.id, case when r.vence <= now() + interval '10 days' then 'vence' else 'regalo' end as tipo,
           case when r.vence <= now() + interval '10 days' then 'vence:' else 'regalo:' end || r.numero as clave,
           jsonb_build_object('valor', r.valor, 'vence_en', r.vence) as datos,
           case when r.vence <= now() + interval '10 days' then 1 else 2 end as orden
      from quien q
      cross join lateral (
        select (x->>'numero')::integer as numero, (x->>'valor')::numeric as valor, (x->>'vence_en')::timestamptz as vence
          from jsonb_array_elements(q.t->'regalos') x where x->>'estado' = 'disponible' order by 3, 1 limit 1) r
    union all
    select q.id, 'caducan', 'caducan:' || to_char((q.t->>'caducan_en')::timestamptz at time zone 'America/Mexico_City', 'YYYY-MM-DD'),
           jsonb_build_object('sellos', (q.t->>'sellos')::integer, 'meta', (q.t->>'meta')::integer, 'caducan_en', q.t->>'caducan_en'), 3
      from quien q
     where (q.t->>'con_cuenta')::boolean and (q.t->>'sellos')::integer >= 2
       and (q.t->>'caducan_en')::timestamptz <= now() + interval '15 days'
    union all
    select q.id, 'poco', 'poco:' || jsonb_array_length(q.t->'regalos') + 1,
           jsonb_build_object('sellos', (q.t->>'sellos')::integer, 'meta', (q.t->>'meta')::integer), 4
      from quien q
     where (q.t->>'con_cuenta')::boolean and (q.t->>'sellos')::integer >= (q.t->>'meta')::integer - 2
    union all
    -- la invitación pudo salir desde una rifa: cuentan todas las enviadas
    select q.id, 'cuenta', 'cuenta:' || e.n + 1,
           jsonb_build_object('sellos', (q.abrir->>'sellos')::integer, 'meta', (q.abrir->>'meta')::integer,
                              'regalos', jsonb_array_length(q.abrir->'regalos'), 'veces', e.n), 5
      from quien q
      cross join lateral (select count(*)::integer as n, max(m.enviado_en) as ultima from public.mensaje m
                           where m.cliente_id = q.id and m.tipo = 'cuenta' and m.estado = 'enviado') e
     where not (q.t->>'con_cuenta')::boolean
       and (e.n = 0 or (e.n = 1 and e.ultima <= now() - interval '7 days'))
       -- el sello por abrir la cuenta no basta: tiene que haber comprado un decant o invitado
       and (jsonb_array_length(q.abrir->'regalos') > 0 or q.abrir->'lista' @? '$[*] ? (@.tipo != "cuenta")')
    union all
    select q.id, v.tipo, v.tipo || ':' || p.id,
           jsonb_build_object('perfume', p.perfume, 'decant_ml', p.decant_ml, 'entregado_en', p.entregado), v.orden
      from quien q
      cross join lateral (
        select pe.id, pf.nombre as perfume, pe.decant_ml,
               coalesce((select max(ev.creado_en) from public.pedido_evento ev where ev.pedido_id = pe.id and ev.estado = 'entregado'), pe.creado_en) as entregado
          from public.pedido pe
          join public.presentacion pr on pr.id = pe.presentacion_id
          join public.perfume pf on pf.id = pr.perfume_id
         where pe.cliente_id = q.id and pe.estado = 'entregado'
         order by 4 desc, 1 desc limit 1) p
      join (values ('compra', 6, interval '4 days', interval '15 days'),
                   ('volver', 7, interval '45 days', interval '120 days')) v(tipo, orden, desde, hasta)
        on p.entregado between now() - v.hasta and now() - v.desde
  )
  select distinct on (m.id) m.id, m.tipo, m.clave, m.datos, m.orden
    from motivo m join quien q on q.id = m.id
   where (m.tipo in ('vence', 'regalo') or q.ultimo is null or q.ultimo <= now() - interval '7 days')
     -- lo que ya enviaste u omitiste no vuelve a salir
     and not exists (select 1 from public.mensaje x
                      where x.cliente_id = m.id and x.clave = m.clave and x.estado in ('enviado', 'descartado'))
   order by m.id, m.orden;
$$;
revoke execute on function privado.seguimiento(bigint) from public, anon, authenticated;

create or replace function public.seguimiento_pendiente()
returns table (cliente_id bigint, tipo text, clave text, datos jsonb)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  return query select s.cliente_id, s.tipo, s.clave, s.datos from privado.seguimiento() s order by s.orden, s.cliente_id;
end;
$$;
comment on function public.seguimiento_pendiente() is 'A quién conviene escribirle hoy y por qué, un motivo por cliente. Solo admin.';
revoke execute on function public.seguimiento_pendiente() from public, anon;
grant  execute on function public.seguimiento_pendiente() to authenticated;

create or replace function public.preparar_seguimiento(p_cliente_id bigint, p_clave text, p_texto text)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tipo text;
  v_id   bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador prepara mensajes' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) not between 1 and 2000 then
    raise exception 'Escribe el mensaje' using errcode = 'P0001', hint = 'texto';
  end if;
  select s.tipo into v_tipo from privado.seguimiento(p_cliente_id) s where s.clave = p_clave;
  if v_tipo is null then
    raise exception 'Ese mensaje ya no le toca. Recarga la página.' using errcode = 'P0001', hint = 'tipo';
  end if;
  -- volver a preparar el mismo aviso no deja dos pendientes; la fila del
  -- cliente hace que dos a la vez se esperen
  perform 1 from public.cliente c where c.id = p_cliente_id for no key update;
  -- el código del enlace abre la cuenta: nunca se guarda en el historial
  p_texto := regexp_replace(btrim(p_texto), '(#enlazar=)[0-9a-f]+', '\1…', 'gi');
  select max(m.id) into v_id from public.mensaje m where m.cliente_id = p_cliente_id and m.clave = p_clave and m.estado = 'preparado';
  if v_id is not null then
    update public.mensaje set texto = p_texto, telefono = (select c.telefono from public.cliente c where c.id = p_cliente_id),
           preparado_en = now(), hecho_por = auth.uid()
     where id = v_id;
  else
    insert into public.mensaje (cliente_id, tipo, clave, telefono, texto)
    select c.id, v_tipo, p_clave, c.telefono, p_texto from public.cliente c where c.id = p_cliente_id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;
comment on function public.preparar_seguimiento(bigint, text, text) is 'Guarda el mensaje de seguimiento que se va a abrir en WhatsApp. No lo envía. Solo admin.';
revoke execute on function public.preparar_seguimiento(bigint, text, text) from public, anon;
grant  execute on function public.preparar_seguimiento(bigint, text, text) to authenticated;
