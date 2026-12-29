-- =============================================================
-- Pruebas de seguridad · Coco & Cuero
--
-- Cómo correrlas: pega todo este archivo en el editor SQL de
-- Supabase y ejecútalo. Todo corre dentro de una transacción que
-- termina en ROLLBACK, así que NO deja datos de prueba.
--
-- Resultado esperado: todas las filas con estado = 'OK' (la numeración salta del 8 al 11).
-- Si alguna dice 'FALLA', no publiques el cambio que hiciste.
--
-- Córrelas cada vez que toques una política RLS, un GRANT o una
-- función de seguridad. Un cambio de seguridad sin re-probar es
-- justo como se cuelan los errores.
-- =============================================================

begin;
create temp table _p (n int, prueba text, esperado text, obtenido text) on commit drop;

-- Tres cuentas de prueba. Ana intenta colarse como admin en sus metadatos.
insert into auth.users (id, email, raw_user_meta_data) values
 ('aaaaaaaa-0000-0000-0000-000000000001','ana@prueba.mx',
  '{"nombre":"Ana Prueba","telefono":"+52 33 1234 5678","canal":"Instagram","rol":"admin"}'),
 ('bbbbbbbb-0000-0000-0000-000000000002','beto@prueba.mx','{"nombre":"Beto Prueba"}'),
 ('cccccccc-0000-0000-0000-000000000003','jorge@prueba.mx','{"nombre":"Jorge Admin"}');

-- Promover al admin se hace desde el editor SQL, como manda el diseño.
update public.cliente set rol = 'admin' where auth_user_id = 'cccccccc-0000-0000-0000-000000000003';

-- Un pedido de Beto.
insert into public.pedido (cliente_id, presentacion_id, precio_pactado)
select c.id, (select id from public.presentacion limit 1), 2000
from public.cliente c where c.auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';

insert into _p select 7,'registro ignora rol=admin','cliente',rol from public.cliente where auth_user_id='aaaaaaaa-0000-0000-0000-000000000001';
insert into _p select 8,'telefono normalizado','3312345678',telefono from public.cliente where auth_user_id='aaaaaaaa-0000-0000-0000-000000000001';

do $$
declare v bigint; r text; total bigint; datos jsonb; costo0 numeric; pres bigint; mio bigint; i int;
begin
  -- lo que el visitante debe ver: solo lo publicado (en producción
  -- puede haber perfumes dados de baja, así que no se asume que todos lo estén)
  select count(*) into total from public.perfume where publicado;
  select count(*) into i from public.presentacion pr
    join public.perfume pe on pe.id = pr.perfume_id where pe.publicado;

  -- ===== VISITANTE SIN CUENTA =====
  set local role anon;
  select count(*) into v from public.perfume;
  reset role; insert into _p values (1,'anon ve catalogo', total::text, v::text); set local role anon;
  select count(*) into v from public.presentacion;
  reset role; insert into _p values (2,'anon ve precios', i::text, v::text); set local role anon;
  begin select count(*) into v from public.costo_proveedor; r := v::text;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (3,'anon lee costos','bloqueado',r); set local role anon;
  begin select count(*) into v from public.cliente; r := v::text;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (4,'anon lee clientes','bloqueado',r); set local role anon;
  begin perform privado.es_admin(); r := 'EJECUTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (5,'anon llama es_admin','bloqueado',r); set local role anon;
  begin update public.presentacion set precio_venta = 1 where true; get diagnostics v = row_count; r := 'cambió ' || v;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (6,'anon cambia precios','bloqueado',r);

  -- ===== ANA, CLIENTE =====
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into v from public.cliente;
  reset role; insert into _p values (11,'Ana ve expedientes','1',v::text); set local role authenticated;
  begin update public.cliente set rol='admin' where auth_user_id = auth.uid(); r := 'SE HIZO ADMIN';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (12,'Ana intenta hacerse admin','bloqueado',r); set local role authenticated;
  update public.cliente set nombre = 'Hackeado' where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  get diagnostics v = row_count;
  reset role; insert into _p values (13,'Ana edita expediente ajeno','0',v::text); set local role authenticated;
  select count(*) into v from public.pedido;
  reset role; insert into _p values (14,'Ana ve pedidos ajenos','0',v::text); set local role authenticated;
  select count(*) into v from public.costo_proveedor;
  reset role; insert into _p values (15,'Ana ve costos','0',v::text); set local role authenticated;
  select count(*) into v from public.margen_actual where costo is not null;
  reset role; insert into _p values (16,'Ana ve costos via vista','0',v::text); set local role authenticated;
  begin insert into public.marca (nombre) values ('Marca pirata'); r := 'INSERTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (17,'Ana crea una marca','bloqueado',r);

  -- ===== BETO, CLIENTE CON UN PEDIDO =====
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into v from public.pedido;
  reset role; insert into _p values (18,'Beto ve su pedido','1',v::text);

  -- ===== JORGE, ADMINISTRADOR =====
  -- el admin ve TODO, publicado o no
  select count(*) into total from public.perfume;
  select count(*) into i from public.presentacion;
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into v from public.costo_proveedor where costo is not null;
  reset role; insert into _p values (19,'Admin ve costos', (select count(*) from public.costo_proveedor)::text, v::text); set local role authenticated;
  select count(*) into v from public.margen_actual where costo is not null;
  reset role; insert into _p values (20,'Admin ve margen con costo', (select count(*) from public.margen_actual where costo is not null)::text, v::text); set local role authenticated;
  begin update public.pedido set estado='entregado'; r := 'PASO DIRECTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (21,'Pedido consultado a entregado','bloqueado',r); set local role authenticated;
  -- la regla se revisa al confirmar; aquí se fuerza a revisarla ya
  begin update public.presentacion set precio_venta = 1
        where id = (select presentacion_id from public.margen_actual order by costo desc limit 1);
        set constraints all immediate;
        set constraints all deferred;
        r := 'VENDIO CON PERDIDA';
  exception when raise_exception then r := 'bloqueado'; set constraints all deferred; end;
  reset role; insert into _p values (22,'Precio bajo el costo','bloqueado',r); set local role authenticated;
  select count(*) into i from public.perfume where publicado;
  update public.perfume set publicado = false
   where id = (select min(id) from public.perfume where publicado);
  get diagnostics v = row_count;
  reset role; insert into _p values (23,'Admin da de baja un perfume','1',v::text); set local role authenticated;
  select count(*) into v from public.perfume;
  reset role; insert into _p values (24,'Admin sigue viendo el dado de baja', total::text, v::text);

  -- ===== VISITANTE, TRAS LA BAJA =====
  set local role anon;
  select count(*) into v from public.perfume;
  reset role; insert into _p values (25,'anon ya no ve el dado de baja', (i - 1)::text, v::text);

  -- =============================================================
  -- Incremento 2 · funciones del panel y fotos
  -- =============================================================

  -- Un perfume de muestra (el primero) armado como lo manda el panel
  select jsonb_build_object(
           'id', pe.id, 'marca', m.nombre, 'genero_id', pe.genero_id,
           'categoria_id', pe.categoria_id, 'nombre', pe.nombre, 'tipo', pe.tipo,
           'imagen_url', pe.imagen_url, 'publicado', true,
           'presentaciones', jsonb_build_array(jsonb_build_object(
              'id', pr.id, 'ml', pr.ml, 'precio_venta', pr.precio_venta,
              'costo', privado.costo_vigente(pr.id))),
           'notas', '[]'::jsonb),
         privado.costo_vigente(pr.id)
    into datos, costo0
  from public.perfume pe
  join public.marca m on m.id = pe.marca_id
  join public.presentacion pr on pr.perfume_id = pe.id
  order by pe.id limit 1;

  -- ===== VISITANTE Y CLIENTE NO PUEDEN USARLAS =====
  set local role anon;
  begin perform public.guardar_perfume(datos); r := 'GUARDO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (26,'anon guarda un perfume','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.guardar_perfume(datos); r := 'GUARDO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (27,'Ana guarda un perfume','bloqueado',r); set local role authenticated;
  begin perform public.actualizar_precios('[{"presentacion_id":1,"precio_venta":5}]'); r := 'CAMBIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (28,'Ana cambia precios masivo','bloqueado',r); set local role authenticated;
  begin insert into storage.objects (bucket_id, name) values ('perfumes', 'pirata.jpg'); r := 'SUBIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (29,'Ana sube una foto','bloqueado',r);

  -- ===== ADMINISTRADOR =====
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;

  -- alta con marca nueva: crea la marca, el perfume, su precio y su costo
  begin
    v := public.guardar_perfume(jsonb_build_object(
      'marca','Marca de Prueba','genero_id',3,'categoria_id',2,
      'nombre','Perfume de Prueba','tipo','EDP',
      'presentaciones', jsonb_build_array(jsonb_build_object('ml',100,'precio_venta',2000,'costo',1000)),
      'notas', jsonb_build_array((select min(id) from public.nota))));
    select count(*)::text into r from public.margen_actual
     where perfume_id = v and costo = 1000 and precio_venta = 2000;
  exception when others then r := 'ERROR: ' || sqlerrm; end;
  reset role; insert into _p values (30,'Admin da de alta con costo','1',r); set local role authenticated;

  -- bajar costo y precio A LA VEZ: el precio nuevo queda debajo del
  -- costo viejo pero arriba del nuevo. Antes de la 008 era imposible.
  begin
    perform public.guardar_perfume(jsonb_set(jsonb_set(datos,
      '{presentaciones,0,costo}',        to_jsonb(round(costo0 * 0.5))),
      '{presentaciones,0,precio_venta}', to_jsonb(round(costo0 * 0.8))));
    r := 'guardado';
  exception when others then r := 'ERROR: ' || sqlerrm; end;
  reset role; insert into _p values (31,'Bajar costo y precio juntos','guardado',r); set local role authenticated;

  -- el costo vigente ya es el nuevo
  select (privado.costo_vigente((datos #>> '{presentaciones,0,id}')::bigint) = round(costo0 * 0.5))::text
    into r;
  reset role; insert into _p values (32,'Costo vigente actualizado','true',r); set local role authenticated;

  -- subir el costo por encima del precio: rechazado
  begin
    perform public.guardar_perfume(jsonb_set(datos,
      '{presentaciones,0,costo}', to_jsonb((datos #>> '{presentaciones,0,precio_venta}')::numeric + 1)));
    r := 'COSTO MAYOR QUE PRECIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (33,'Costo por encima del precio','bloqueado',r); set local role authenticated;

  -- lo mismo, directo a la tabla sin pasar por la función
  begin
    insert into public.costo_proveedor (presentacion_id, proveedor_id, costo, vigente_desde)
    values ((datos #>> '{presentaciones,0,id}')::bigint, (select min(id) from public.proveedor),
            999999, current_date + 1);
    set constraints all immediate;
    set constraints all deferred;
    r := 'COSTO MAYOR QUE PRECIO';
  exception when raise_exception then r := 'bloqueado'; set constraints all deferred; end;
  reset role; insert into _p values (34,'Costo alto directo a la tabla','bloqueado',r); set local role authenticated;

  -- ajuste masivo de precios
  begin
    v := public.actualizar_precios((
      select jsonb_agg(jsonb_build_object('presentacion_id', presentacion_id,
                                          'precio_venta', precio_venta + 10))
      from (select presentacion_id, precio_venta from public.margen_actual
            order by presentacion_id limit 5) x));
    r := v::text;
  exception when others then r := 'ERROR: ' || sqlerrm; end;
  reset role; insert into _p values (35,'Admin sube 5 precios a la vez','5',r); set local role authenticated;

  -- ajuste masivo que dejaría uno bajo costo: no se aplica NINGUNO
  begin
    perform public.actualizar_precios((
      select jsonb_agg(jsonb_build_object('presentacion_id', presentacion_id, 'precio_venta',
               case when rn = 1 then 1 else precio_venta + 50 end))
      from (select presentacion_id, precio_venta, row_number() over (order by presentacion_id) rn
            from public.margen_actual where costo is not null order by presentacion_id limit 3) x));
    r := 'APLICO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (36,'Masivo con uno bajo costo','bloqueado',r);

  -- =============================================================
  -- Incremento 3 · vista pública del catálogo
  -- =============================================================
  select count(*) into total from public.perfume where publicado;
  set local role anon;
  select count(*) into v from public.catalogo_publico;
  reset role; insert into _p values (37,'anon lee el catálogo público', total::text, v::text);
  select string_agg(column_name, ',') into r from information_schema.columns
   where table_schema = 'public' and table_name = 'catalogo_publico';
  insert into _p values (38,'la vista pública no tiene costos','false',(r ilike '%costo%')::text);
  update public.perfume set publicado = false
   where id = (select min(id) from public.perfume where publicado);
  set local role anon;
  select count(*) into v from public.catalogo_publico;
  reset role; insert into _p values (39,'un perfume de baja sale de la vista', (total - 1)::text, v::text);

  -- =============================================================
  -- Incremento 4 · clientes y pedidos
  -- =============================================================
  select pr.id into pres from public.presentacion pr
    join public.perfume pe on pe.id = pr.perfume_id where pe.publicado order by pr.id limit 1;

  set local role anon;
  begin perform public.solicitar_pedido(pres); r := 'PIDIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (40,'anon solicita un pedido','bloqueado',r);

  -- Beto (cliente) aparta un perfume: el precio lo pone la base
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  mio := public.solicitar_pedido(pres, 'Zamora', 'Lo quiero para regalo');
  select (precio_pactado = (select precio_venta from public.presentacion where id = pres)
          and estado = 'consultado' and anticipo = 0)::text into r
    from public.pedido_detalle where id = mio;
  reset role; insert into _p values (41,'cliente solicita con precio real','true',r); set local role authenticated;

  begin insert into public.pedido (cliente_id, presentacion_id, precio_pactado)
        select id, pres, 1 from public.cliente where auth_user_id = auth.uid();
        r := 'INSERTO DIRECTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (42,'cliente inserta pedido sin la funcion','bloqueado',r); set local role authenticated;

  select count(*) into v from public.pedido_detalle;
  reset role; insert into _p values (43,'cliente ve solo sus pedidos','2',v::text);

  -- límite de solicitudes abiertas
  begin
    for i in 1..5 loop perform public.solicitar_pedido(pres); end loop;
    r := 'SIN LIMITE';
  exception when raise_exception then r := 'bloqueado'; end;
  set local role authenticated;
  reset role; insert into _p values (44,'maximo 5 solicitudes abiertas','bloqueado',r);

  -- nota interna del admin
  insert into public.pedido_nota_interna (pedido_id, nota) values (mio, 'Cliente frecuente, dar prioridad');
  set local role authenticated;
  select coalesce(nota_interna, 'oculta') into r from public.pedido_detalle where id = mio;
  reset role; insert into _p values (45,'cliente no ve la nota interna','oculta',r); set local role authenticated;
  select count(*) into v from public.pedido_nota_interna;
  reset role; insert into _p values (46,'cliente lee tabla de notas internas','0',v::text);

  -- Ana no puede cancelar el pedido de Beto
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.cancelar_mi_pedido(mio); r := 'CANCELO AJENO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (47,'cancelar pedido ajeno','bloqueado',r); set local role authenticated;
  begin perform public.clientes_admin(); r := 'VIO CLIENTES';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (48,'cliente pide lista de clientes','bloqueado',r);

  -- Beto cancela su propia solicitud; queda en el historial
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  perform public.cancelar_mi_pedido(mio);
  select (estado || ':' || json_array_length(historial))::text into r from public.pedido_detalle where id = mio;
  reset role; insert into _p values (49,'cancela lo suyo y queda historial','cancelado:2',r);

  -- un pedido ya apartado ya no lo cancela el cliente
  update public.pedido set estado = 'apartado'
   where id = (select min(id) from public.pedido where estado = 'consultado'
                and cliente_id = (select id from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002'));
  set local role authenticated;
  begin perform public.cancelar_mi_pedido((select min(id) from public.pedido where estado = 'apartado')); r := 'CANCELO APARTADO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (50,'cliente cancela un apartado','bloqueado',r);

  -- el admin ve la lista de clientes con correo
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select correo into r from public.clientes_admin() where nombre = 'Beto Prueba';
  reset role; insert into _p values (51,'admin ve clientes con correo','beto@prueba.mx',r);
  -- =============================================================
  -- 10 % de bienvenida (migración 013)
  -- =============================================================
  set local role anon;
  begin perform public.mi_descuento_bienvenida(); r := 'EJECUTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (52,'anon pregunta por descuento','bloqueado',r);

  -- Ana no tiene pedidos: le toca el 10 %
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  r := public.mi_descuento_bienvenida()::text;
  reset role; insert into _p values (53,'cuenta nueva tiene 10 %','0.10',r); set local role authenticated;

  mio := public.solicitar_pedido(pres, 'Puebla', null, 'Calle 5 de Mayo 10 · C.P. 72000 · Puebla, Puebla');
  select (precio_pactado = round((precio_pactado + descuento) * 0.9 / 10) * 10
          and descuento > 0
          and precio_pactado + descuento = (select precio_venta from public.presentacion where id = pres))::text
    into r from public.pedido_detalle where id = mio;
  reset role; insert into _p values (54,'primera compra con 10 % redondeado','true',r); set local role authenticated;

  select coalesce(direccion_envio, 'vacía') into r from public.pedido_detalle where id = mio;
  reset role; insert into _p values (55,'guarda dirección de envío','Calle 5 de Mayo 10 · C.P. 72000 · Puebla, Puebla',r); set local role authenticated;

  r := public.mi_descuento_bienvenida()::text;
  reset role; insert into _p values (56,'después de la primera ya no hay 10 %','0',r); set local role authenticated;

  v := public.solicitar_pedido(pres);
  select descuento::text into r from public.pedido_detalle where id = v;
  reset role; insert into _p values (57,'segunda compra sin descuento','0',r); set local role authenticated;

  -- si cancela todo, recupera su bienvenida
  perform public.cancelar_mi_pedido(mio);
  perform public.cancelar_mi_pedido(v);
  r := public.mi_descuento_bienvenida()::text;
  reset role; insert into _p values (58,'cancelar todo devuelve el 10 %','0.10',r);
  -- ===== incremento 5 · reportes =====
  -- Beto: un pedido que llega hasta entregado
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  v := public.solicitar_pedido(pres, 'Guadalajara');
  reset role;
  update public.pedido set estado = 'apartado', anticipo = 100 where id = v;
  update public.pedido set estado = 'comprado' where id = v;
  select (pc.costo = privado.costo_vigente(pres) and pc.origen = 'catalogo')::text into r
    from public.pedido_costo pc where pc.pedido_id = v;
  insert into _p values (59,'al comprar se guarda el costo', 'true', coalesce(r,'sin costo'));
  update public.pedido_costo set costo = costo - 10, origen = 'manual' where pedido_id = v;
  update public.pedido set estado = 'entregado' where id = v;
  select (pc.origen)::text into r from public.pedido_costo pc where pc.pedido_id = v;
  insert into _p values (60,'entregar no pisa el costo corregido', 'manual', r);

  set local role authenticated;
  select coalesce(costo_real::text, 'oculto') into r from public.pedido_detalle where id = v;
  reset role; insert into _p values (61,'cliente no ve su costo en la vista','oculto',r); set local role authenticated;
  select count(*) into i from public.pedido_costo;
  reset role; insert into _p values (62,'cliente lee tabla de costos','0',i::text); set local role authenticated;
  begin perform public.reporte_ventas(current_date - 30, current_date); r := 'VIO REPORTE';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (63,'cliente pide el reporte','bloqueado',r);

  set local role anon;
  begin perform public.reporte_ventas(current_date - 30, current_date); r := 'VIO REPORTE';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (64,'anon pide el reporte','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select public.reporte_ventas(current_date - 6, current_date) into datos;
  reset role;
  select ((datos #>> '{resumen,ventas}')::int >= 1
      and (datos #>> '{resumen,margen}')::numeric = (datos #>> '{resumen,ingresos}')::numeric - (datos #>> '{resumen,costo}')::numeric
      and jsonb_array_length(datos -> 'por_mes') = 12
      and (datos #>> '{embudo,creados}')::int >= (datos #>> '{embudo,entregado}')::int)::text into r;
  insert into _p values (65,'admin ve un reporte cuadrado','true',r);
  select exists (
    select 1 from jsonb_array_elements(datos -> 'top_perfumes') t
    where (t ->> 'perfume_id')::bigint = (select perfume_id from public.presentacion where id = pres))::text into r;
  insert into _p values (66,'lo vendido aparece en más vendidos','true',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.reporte_ventas(current_date, current_date - 1); r := 'ACEPTO';
  exception when invalid_parameter_value then r := 'rechazado'; end;
  reset role; insert into _p values (67,'rango al revés','rechazado',r);

  select (has_table_privilege('anon','public.perfume','TRUNCATE')
       or has_table_privilege('authenticated','public.pedido','TRUNCATE'))::text into r;
  insert into _p values (68,'nadie de fuera puede vaciar tablas','false',r);

  -- ===== 015: REGISTRO ENDURECIDO =====
  -- un bot se registra con correo desechable: el trigger lo rechaza
  begin
    insert into auth.users (id, email, raw_user_meta_data)
    values ('dddddddd-0000-0000-0000-000000000004', 'bot@mailinator.com', '{}');
    r := 'SE REGISTRO';
  exception when others then r := 'rechazado';
  end;
  insert into _p values (69,'registro con correo desechable','rechazado',r);

  -- el hook de Supabase Auth responde con error solo a los desechables
  select (public.hook_antes_de_crear_usuario('{"user":{"email":"x@sub.yopmail.com"}}') ? 'error')::text into r;
  insert into _p values (70,'hook rechaza correo desechable','true',r);
  select (public.hook_antes_de_crear_usuario('{"user":{"email":"x@gmail.com"}}') = '{}'::jsonb)::text into r;
  insert into _p values (71,'hook deja pasar correo normal','true',r);

  -- metadatos gigantes al registrarse: se recortan, no tumban el registro
  insert into auth.users (id, email, raw_user_meta_data)
  values ('eeeeeeee-0000-0000-0000-000000000005', 'largo@prueba.mx',
          jsonb_build_object('nombre', repeat('x', 5000), 'direccion', repeat('y', 5000), 'ciudad', repeat('z', 500)));
  select (length(nombre) = 120 and length(direccion) = 300 and length(ciudad) = 60)::text into r
  from public.cliente where auth_user_id = 'eeeeeeee-0000-0000-0000-000000000005';
  insert into _p values (72,'metadatos gigantes se recortan al registrarse','true',r);

  -- una cuenta no puede guardar textos sin tope
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin update public.cliente set nombre = repeat('x', 121) where auth_user_id = auth.uid(); r := 'ACEPTO';
  exception when check_violation then r := 'rechazado'; end;
  reset role; insert into _p values (73,'cliente guarda nombre de 121 caracteres','rechazado',r);
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin update public.cliente set direccion = repeat('x', 301) where auth_user_id = auth.uid(); r := 'ACEPTO';
  exception when check_violation then r := 'rechazado'; end;
  reset role; insert into _p values (74,'cliente guarda direccion de 301 caracteres','rechazado',r);

  -- la lista de desechables y el hook no son parte de la API
  set local role anon;
  begin perform * from privado.dominio_desechable; r := 'LEYO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (75,'anon lee la lista de desechables','bloqueado',r);
  set local role authenticated;
  begin perform public.hook_antes_de_crear_usuario('{}'); r := 'EJECUTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (76,'cliente llama al hook de registro','bloqueado',r);

  -- ===== 016: BAJA DE CLIENTES, DETALLE DE CANAL, BORRAR PERFUMES =====
  insert into auth.users (id, email, raw_user_meta_data)
  values ('ffffffff-0000-0000-0000-000000000006', 'otro@prueba.mx',
          '{"nombre":"Otro Canal","canal":"Otro","canal_detalle":"  una amiga del gym "}');
  select canal_detalle into r from public.cliente where auth_user_id = 'ffffffff-0000-0000-0000-000000000006';
  insert into _p values (77,'canal Otro guarda el detalle','una amiga del gym',r);

  -- Ana (cliente) no puede dar de baja a nadie, ni a sí misma
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.dar_de_baja_cliente((select id from public.cliente where auth_user_id = auth.uid())); r := 'SE DIO DE BAJA';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (78,'cliente se da de baja solo','bloqueado',r);

  -- el admin da de baja a Ana: sus solicitudes se cancelan y ya no puede apartar
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.dar_de_baja_cliente((select id from public.cliente where auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001'));
  reset role;
  select (not activo and baja_en is not null)::text into r from public.cliente where auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  insert into _p values (79,'admin da de baja a un cliente','true',r);
  select count(*)::text into r from public.pedido p join public.cliente c on c.id = p.cliente_id
   where c.auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and p.estado = 'consultado';
  insert into _p values (80,'la baja cancela sus solicitudes','0',r);
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.solicitar_pedido(pres); r := 'PIDIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (81,'cliente dado de baja no aparta','bloqueado',r);

  -- reactivar
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.reactivar_cliente((select id from public.cliente where auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001'));
  reset role;
  select activo::text into r from public.cliente where auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  insert into _p values (82,'admin reactiva al cliente','true',r);

  -- no se da de baja a quien tiene pedidos apartados/comprados (Beto tiene uno entregado y uno apartado)
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.dar_de_baja_cliente((select id from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002')); r := 'SE DIO DE BAJA';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (83,'baja con pedidos en curso','bloqueado',r);

  -- borrar perfumes: el de prueba (sin pedidos) sí; el que tiene pedidos no
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.eliminar_perfume((select id from public.perfume where nombre = 'Perfume de Prueba'));
    r := (not exists (select 1 from public.perfume where nombre = 'Perfume de Prueba'))::text;
  exception when others then r := 'ERROR: ' || sqlerrm; end;
  reset role; insert into _p values (84,'admin borra un perfume sin pedidos','true',r);
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.eliminar_perfume((select perfume_id from public.presentacion where id = pres)); r := 'BORRO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (85,'borrar perfume con pedidos','bloqueado',r);
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.eliminar_perfume((select min(id) from public.perfume)); r := 'BORRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (86,'cliente borra un perfume','bloqueado',r);
end $$;

-- ===== 017 · pagos, descuentos y venta directa =====
do $$
declare v bigint; pago bigint; r text; pres bigint; beto bigint; i bigint;
begin
  select pr.id into pres from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';

  -- el admin registra un pedido con 10 % y anticipo
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  v := public.crear_pedido_admin(beto, pres, 1000, 100, 300, 'transferencia');
  reset role;
  select (estado || ' ' || precio_pactado::int || ' ' || descuento::int || ' ' || anticipo::int) into r from public.pedido where id = v;
  insert into _p values (87,'alta en panel con descuento y anticipo','apartado 900 100 300',r);

  -- un segundo pago suma; el saldo baja
  set local role authenticated;
  pago := public.registrar_pago(v, 200, 'efectivo', 'en la entrega');
  reset role;
  select (anticipo::int || ' ' || saldo::int || ' ' || json_array_length(pagos)) into r from public.pedido_detalle where id = v;
  insert into _p values (88,'abono suma al pagado','500 400 2',r);

  -- no se puede pagar más que el saldo
  set local role authenticated;
  begin perform public.registrar_pago(v, 401, 'efectivo'); r := 'ACEPTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (89,'pago mayor que el saldo','bloqueado',r);

  -- forma de pago inválida
  set local role authenticated;
  begin perform public.registrar_pago(v, 10, 'bitcoin'); r := 'ACEPTO';
  exception when check_violation then r := 'bloqueado'; end;
  reset role; insert into _p values (90,'forma de pago inventada','bloqueado',r);

  -- borrar un pago lo descuenta
  set local role authenticated;
  perform public.eliminar_pago(pago);
  reset role;
  select anticipo::int::text into r from public.pedido where id = v;
  insert into _p values (91,'borrar pago lo descuenta','300',r);

  -- desde la API el anticipo ya no se escribe a mano
  set local role authenticated;
  begin update public.pedido set anticipo = 900 where id = v; r := 'LO CAMBIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (92,'admin escribe anticipo directo','bloqueado',r);

  -- primer pago de una solicitud la aparta
  set local role authenticated;
  i := public.crear_pedido_admin(beto, pres, 800);
  perform public.registrar_pago(i, 100, 'efectivo');
  reset role;
  select estado into r from public.pedido where id = i;
  insert into _p values (93,'primer pago aparta la solicitud','apartado',r);

  -- venta directa: nace entregada, pagada y con costo
  set local role authenticated;
  i := public.crear_pedido_admin(beto, pres, 1200, 0, 1200, 'efectivo', true);
  reset role;
  select (p.estado || ' ' || (p.precio_pactado - p.anticipo)::int || ' ' || (pc.pedido_id is not null or privado.costo_vigente(pres) is null)::text
          || ' ' || (select count(*) from public.pedido_evento e where e.pedido_id = p.id and e.estado = 'entregado'))
    into r from public.pedido p left join public.pedido_costo pc on pc.pedido_id = p.id where p.id = i;
  insert into _p values (94,'venta directa entregada y pagada','entregado 0 true 1',r);

  -- venta directa sin pagar completo: no
  set local role authenticated;
  begin perform public.crear_pedido_admin(beto, pres, 1200, 0, 500, 'efectivo', true); r := 'ACEPTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (95,'venta directa a medio pagar','bloqueado',r);

  -- el cliente no ve, no registra ni borra pagos
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into i from public.pedido_pago;
  reset role; insert into _p values (96,'cliente lee pagos','0',i::text); set local role authenticated;
  select coalesce(json_array_length(pagos), 0)::text into r from public.pedido_detalle where id = v;
  reset role; insert into _p values (97,'cliente ve pagos en la vista','0',r); set local role authenticated;
  begin perform public.registrar_pago(v, 10, 'efectivo'); r := 'REGISTRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (98,'cliente registra un pago','bloqueado',r); set local role authenticated;
  begin insert into public.pedido_pago (pedido_id, monto, forma) values (v, 10, 'efectivo'); r := 'INSERTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (99,'cliente inserta pago directo','bloqueado',r); set local role authenticated;
  begin perform public.crear_pedido_admin(beto, pres, 1); r := 'CREO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (100,'cliente usa el alta del panel','bloqueado',r);

  set local role anon;
  begin perform public.registrar_pago(v, 10, 'efectivo'); r := 'REGISTRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (101,'anon registra un pago','bloqueado',r);
end $$;

-- ===== 018 · BORRAR CLIENTES PARA SIEMPRE =====
insert into auth.users (id, email, raw_user_meta_data) values
 ('d0d0d0d0-0000-0000-0000-000000000018','dani@prueba.mx','{"nombre":"Dani Prueba","telefono":"3399990000"}');

do $$
declare r text; dani bigint; beto bigint; jorge bigint;
begin
  select id into dani  from public.cliente where auth_user_id = 'd0d0d0d0-0000-0000-0000-000000000018';
  select id into beto  from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select id into jorge from public.cliente where auth_user_id = 'cccccccc-0000-0000-0000-000000000003';

  -- un cliente intenta borrar a otro
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.borrar_cliente(dani); r := 'BORRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (102,'cliente borra a otro cliente','bloqueado',r);

  set local role anon;
  begin perform public.borrar_cliente(dani); r := 'BORRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (103,'anon borra un cliente','bloqueado',r);

  -- admin
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.borrar_cliente(dani); r := 'BORRO';
  exception when others then r := 'rechazado'; end;
  reset role; insert into _p values (104,'borrar cliente activo (falta la baja)','rechazado',r);

  set local role authenticated;
  begin perform public.borrar_cliente(jorge); r := 'BORRO';
  exception when others then r := 'rechazado'; end;
  reset role; insert into _p values (105,'borrar a un administrador','rechazado',r);

  -- Beto tiene pedidos: aunque esté de baja, no se borra
  update public.cliente set activo = false where id = beto;
  set local role authenticated;
  begin perform public.borrar_cliente(beto); r := 'BORRO';
  exception when others then r := 'rechazado'; end;
  reset role; insert into _p values (106,'borrar cliente de baja con pedidos','rechazado',r);
  update public.cliente set activo = true where id = beto;  -- lo siguen usando las pruebas de abajo

  -- Dani de baja y sin pedidos: se borra con su cuenta y el correo queda libre
  update public.cliente set activo = false where id = dani;
  set local role authenticated;
  perform public.borrar_cliente(dani);
  reset role;
  insert into _p select 107,'cliente y cuenta se borran','0 0',
    (select count(*) from public.cliente where id = dani)::text || ' ' ||
    (select count(*) from auth.users where id = 'd0d0d0d0-0000-0000-0000-000000000018')::text;
  insert into auth.users (id, email, raw_user_meta_data) values
   ('e0e0e0e0-0000-0000-0000-000000000018','dani@prueba.mx','{"nombre":"Dani Otra Vez","telefono":"3399990000"}');
  insert into _p select 108,'el mismo correo se registra de nuevo','1',
    count(*)::text from public.cliente where auth_user_id = 'e0e0e0e0-0000-0000-0000-000000000018';
end $$;

-- ===== 019 · FIADOS =====
do $$
declare v bigint; r text; pres bigint; beto bigint; i bigint;
begin
  select pr.id into pres from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

  -- se lo llevó sin pagar nada
  set local role authenticated;
  v := public.crear_pedido_admin(beto, pres, 1200, 0, 0, null, true, null, null, null, true);
  reset role;
  select (estado || ' ' || saldo::int) into r from public.pedido_detalle where id = v;
  insert into _p values (109,'fiado sin abono queda entregado con saldo','entregado 1200',r);

  -- con abono inicial
  set local role authenticated;
  i := public.crear_pedido_admin(beto, pres, 1200, 0, 300, 'efectivo', true, null, null, null, true);
  reset role;
  select (estado || ' ' || saldo::int || ' ' || json_array_length(pagos)) into r from public.pedido_detalle where id = i;
  insert into _p values (110,'fiado con abono inicial','entregado 900 1',r);

  -- abonos después de entregado
  set local role authenticated;
  perform public.registrar_pago(i, 400, 'transferencia');
  reset role;
  select saldo::int::text into r from public.pedido_detalle where id = i;
  insert into _p values (111,'abono a un fiado baja el saldo','500',r);

  -- "fiado" pagado completo no es fiado
  set local role authenticated;
  begin perform public.crear_pedido_admin(beto, pres, 1200, 0, 1200, 'efectivo', true, null, null, null, true); r := 'ACEPTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (112,'fiado ya pagado completo','bloqueado',r);

  -- el reporte suma lo fiado
  set local role authenticated;
  select (public.reporte_ventas(current_date, current_date) -> 'pendiente' ->> 'fiado') into r;
  reset role;
  insert into _p select 113,'reporte suma lo fiado', coalesce(sum(precio_pactado - anticipo), 0)::numeric::text, r
    from public.pedido where estado = 'entregado' and anticipo < precio_pactado;

  -- un cliente no puede registrar fiados
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.crear_pedido_admin(beto, pres, 1200, 0, 0, null, true, null, null, null, true); r := 'CREO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (114,'cliente registra un fiado','bloqueado',r);
end $$;

-- ===== 020 · INVENTARIO =====
do $$
declare r text; pres bigint; beto bigint; i bigint;
begin
  select pr.id into pres from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

  -- el admin fija 2 piezas; una venta en el momento descuenta una
  set local role authenticated;
  perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 2)));
  i := public.crear_pedido_admin(beto, pres, 1200, 0, 1200, 'efectivo', true);
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (116,'venta en el momento descuenta una pieza','1',r);
  select (cambio || ' ' || motivo || ' ' || (pedido_id = i)) into r from public.existencia_movimiento where presentacion_id = pres order by id desc limit 1;
  insert into _p values (117,'la salida queda en el historial','-1 venta true',r);

  -- un fiado también descuenta; con 0 piezas la venta se guarda y no baja de 0
  set local role authenticated;
  perform public.crear_pedido_admin(beto, pres, 1200, 0, 0, null, true, null, null, null, true);
  perform public.crear_pedido_admin(beto, pres, 1200, 0, 1200, 'efectivo', true);
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (118,'nunca baja de cero','0',r);

  -- un pedido normal (sin entregar) no toca el inventario
  set local role authenticated;
  perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 5)));
  perform public.crear_pedido_admin(beto, pres, 1200, 0, 300, 'efectivo');
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (119,'apartado no descuenta','5',r);

  -- piezas negativas: no
  set local role authenticated;
  begin perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', -1))); r := 'ACEPTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (120,'piezas negativas','bloqueado',r);

  -- el cliente no ve ni cambia el inventario
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*)::text into r from public.existencia;
  reset role; insert into _p values (121,'cliente lee el inventario','0',r);
  set local role authenticated;
  begin perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 9))); r := 'CAMBIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (122,'cliente ajusta el inventario','bloqueado',r);

  set local role anon;
  begin select count(*)::text into r from public.existencia; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (123,'anon lee el inventario','bloqueado',r);
end $$;

-- ===== 021 · DECANTS =====
do $$
declare r text; pres bigint; beto bigint; f bigint; v bigint; ml0 int;
begin
  select pr.id, pr.ml into pres, ml0 from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

  -- abrir un frasco nuevo saca una pieza del inventario
  set local role authenticated;
  perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 3)));
  update public.decant_tamano set costo_envase = 12 where ml = 5;
  f := public.abrir_frasco_decant(pres, null, 1000);
  reset role;
  select (piezas || ' ' || (select motivo from public.existencia_movimiento where presentacion_id = pres order by id desc limit 1))
    into r from public.existencia where presentacion_id = pres;
  insert into _p values (124,'abrir frasco descuenta una pieza','2 decant',r);

  -- dos abiertos del mismo perfume: no
  set local role authenticated;
  begin perform public.abrir_frasco_decant(pres); r := 'ABRIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (125,'segundo frasco abierto','bloqueado',r);

  -- vender 5 ml: pedido entregado, ml del frasco y costo proporcional + atomizador
  set local role authenticated;
  v := public.vender_decant(beto, pres, 5, 150, 0, 150, 'efectivo', false, null, null, true);
  reset role;
  select (estado || ' ' || ml || ' ' || decant_ml || ' ' || saldo::int) into r from public.pedido_detalle where id = v;
  insert into _p values (126,'decant queda entregado y pagado','entregado 5 5 0',r);
  select (ml_restante::numeric(6,1))::text into r from public.decant_frasco where id = f;
  insert into _p values (127,'se descuentan los ml del frasco',(ml0 - 5)::numeric(6,1)::text,r);
  select costo::text into r from public.pedido_costo where pedido_id = v;
  insert into _p values (128,'costo = frasco/ml × ml + atomizador',round(1000.0 / ml0 * 5 + 12, 2)::numeric(10,2)::text,r);
  select precio::int::text into r from public.decant_precio dp join public.presentacion pr on pr.perfume_id = dp.perfume_id where pr.id = pres and dp.ml = 5;
  insert into _p values (129,'recordar precio lo guarda','150',r);

  -- fiado de decant y más ml de los que quedan
  set local role authenticated;
  v := public.vender_decant(beto, pres, 5, 150, 0, 0, null, true);
  reset role;
  select (estado || ' ' || saldo::int) into r from public.pedido_detalle where id = v;
  insert into _p values (130,'decant fiado','entregado 150',r);
  set local role authenticated;
  perform public.ajustar_frasco_decant(f, 3);
  begin perform public.vender_decant(beto, pres, 5, 150, 0, 150, 'efectivo'); r := 'VENDIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (131,'vender más ml de los que quedan','bloqueado',r);

  -- el cliente no ve frascos ni vende decants; anon tampoco
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select (select count(*) from public.decant_frasco) || ' ' || (select count(*) from public.decant_tamano) into r;
  reset role; insert into _p values (132,'cliente lee frascos y tamaños','0 0',r);
  set local role authenticated;
  begin perform public.vender_decant(beto, pres, 3, 100, 0, 100, 'efectivo'); r := 'VENDIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (133,'cliente vende un decant','bloqueado',r);
  set local role anon;
  begin select count(*)::text into r from public.decant_precio; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (134,'anon lee precios de decant','bloqueado',r);
end $$;

-- ===== 022 · COMPRAS DE MERCANCÍA, GASTOS Y EXISTENCIA PÚBLICA =====
do $$
declare r text; pres bigint; pres2 bigint; precio numeric; v_compra bigint; antes int;
begin
  select pr.id, pr.precio_venta into pres, precio from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc limit 1;
  select pr.id into pres2 from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado and pr.id <> pres order by pr.id desc limit 1;
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 2),
                                                       jsonb_build_object('presentacion_id', pres2, 'piezas', null)));
  -- compra: 3 piezas de uno (ya tenía 2) y 4 de otro sin inventario; proveedor nuevo
  v_compra := public.registrar_compra(jsonb_build_array(
              jsonb_build_object('presentacion_id', pres,  'piezas', 3, 'costo', round(precio * 0.5)),
              jsonb_build_object('presentacion_id', pres2, 'piezas', 4, 'costo', 100)),
            'Proveedor Prueba 022', null, 'primera compra');
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (135,'la compra suma piezas','5',r);
  select piezas::text into r from public.existencia where presentacion_id = pres2;
  insert into _p values (136,'la compra empieza inventario','4',r);
  select (cambio || ' ' || motivo || ' ' || (compra_id = v_compra)) into r from public.existencia_movimiento where presentacion_id = pres order by id desc limit 1;
  insert into _p values (137,'la entrada queda en el historial','3 compra true',r);
  select (piezas || ' ' || total::numeric(12,2)) into r from public.compra where id = v_compra;
  insert into _p values (138,'total de la compra', '7 ' || (round(precio * 0.5) * 3 + 400)::numeric(12,2), r);
  select privado.costo_vigente(pres)::numeric(10,2)::text into r;
  insert into _p values (139,'el costo de la compra queda en el catálogo', round(precio * 0.5)::numeric(10,2)::text, r);
  select count(*)::text into r from public.proveedor where nombre = 'Proveedor Prueba 022';
  insert into _p values (140,'proveedor nuevo se da de alta','1',r);

  -- sin perfumes o con piezas en 0: no
  set local role authenticated;
  begin perform public.registrar_compra('[]'::jsonb); r := 'ACEPTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (141,'compra vacía','bloqueado',r);
  set local role authenticated;
  begin perform public.registrar_compra(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 0, 'costo', 10))); r := 'ACEPTO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (142,'compra con 0 piezas','bloqueado',r);

  -- borrar la compra regresa el inventario (sin bajar de 0)
  set local role authenticated;
  perform public.ajustar_existencias(jsonb_build_array(jsonb_build_object('presentacion_id', pres2, 'piezas', 1)));
  perform public.borrar_compra(v_compra);
  reset role;
  select (select piezas from public.existencia where presentacion_id = pres) || ' ' || (select piezas from public.existencia where presentacion_id = pres2) into r;
  insert into _p values (143,'borrar compra resta sus piezas','2 0',r);
  select count(*)::text into r from public.compra_renglon where compra_id = v_compra;
  insert into _p values (144,'borrar compra borra sus renglones','0',r);

  -- gastos
  set local role authenticated;
  insert into public.gasto (categoria, concepto, monto, forma) values ('transporte', 'Uber al proveedor', 120, 'efectivo');
  insert into public.gasto (categoria, concepto, monto) values ('decants', 'Jeringas y atomizadores', 300);
  select (public.resumen_gastos(current_date - 1, current_date + 1) ->> 'total') into r;
  reset role; insert into _p values (145,'resumen suma los gastos','420.00',r);
  set local role authenticated;
  begin insert into public.gasto (categoria, concepto, monto) values ('otro', 'negativo', -5); r := 'ACEPTO';
  exception when check_violation then r := 'bloqueado'; end;
  reset role; insert into _p values (146,'gasto negativo','bloqueado',r);

  -- el sitio ve las piezas de lo publicado, pero no costos, compras ni gastos
  set local role anon;
  select (x ->> 'piezas') into r from public.catalogo_publico c, json_array_elements(c.presentaciones) x where (x ->> 'id')::bigint = pres;
  reset role; insert into _p values (147,'anon ve piezas en el catálogo','2',r);
  set local role anon;
  begin select count(*)::text into r from public.gasto; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (148,'anon lee gastos','bloqueado',r);
  set local role anon;
  begin select count(*)::text into r from public.compra_renglon; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (149,'anon lee compras','bloqueado',r);
  set local role anon;
  begin perform public.registrar_compra(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 1, 'costo', 1))); r := 'COMPRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (150,'anon registra compra','bloqueado',r);

  -- un perfume despublicado no enseña sus piezas
  update public.perfume set publicado = false where id = (select perfume_id from public.presentacion where id = pres);
  set local role anon;
  select coalesce(public.piezas_publicas(pres)::text, 'null') into r;
  reset role; insert into _p values (151,'piezas de un despublicado','null',r);
  update public.perfume set publicado = true where id = (select perfume_id from public.presentacion where id = pres);

  -- un cliente no ve ni registra gastos o compras
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*)::text into r from public.gasto;
  reset role; insert into _p values (152,'cliente lee gastos','0',r);
  set local role authenticated;
  begin insert into public.gasto (categoria, concepto, monto) values ('otro', 'colado', 5); r := 'INSERTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (153,'cliente agrega un gasto','bloqueado',r);
  set local role authenticated;
  begin perform public.registrar_compra(jsonb_build_array(jsonb_build_object('presentacion_id', pres, 'piezas', 1, 'costo', 1))); r := 'COMPRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (154,'cliente registra compra','bloqueado',r);
  set local role authenticated;
  begin perform public.resumen_gastos(current_date, current_date); r := 'VIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (155,'cliente ve el resumen de gastos','bloqueado',r);
end $$;

-- ===== 023 · FRASCOS SIN MEDIR =====
do $$
declare r text; pres bigint; beto bigint; f bigint; v bigint; ml0 int; costo0 numeric;
begin
  select pr.id, pr.ml into pres, ml0 from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc offset 1 limit 1;
  costo0 := privado.costo_vigente(pres);
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

  set local role authenticated;
  f := public.abrir_frasco_decant(pres, null, null, false, true);
  reset role;
  select (sin_medir || ' ' || ml_inicial::int || ' ' || (costo = costo0)) into r from public.decant_frasco where id = f;
  insert into _p values (156,'frasco sin medir toma ml y costo del catálogo','true ' || ml0 || ' true',r);

  -- vende más ml de los que dice el frasco: sin medir no frena
  set local role authenticated;
  for i in 1..(ml0 / 10 + 1) loop
    perform public.vender_decant(beto, pres, 10, 150, 0, 150, 'efectivo');
  end loop;
  reset role;
  select (ml_vendido::int)::text into r from public.decant_frasco where id = f;
  insert into _p values (157,'sin medir no frena y cuenta lo vendido',((ml0 / 10 + 1) * 10)::text,r);

  select costo::text into r from public.pedido_costo pc join public.pedido p on p.id = pc.pedido_id
   where p.decant_frasco_id = f order by p.id desc limit 1;
  insert into _p values (158,'costo por ml del catálogo',
    round(costo0 / ml0 * 10 + coalesce((select costo_envase from public.decant_tamano where ml = 10), 0), 2)::numeric(10,2)::text, r);

  -- "se acabó": cerrar
  set local role authenticated;
  perform public.ajustar_frasco_decant(f, null, true);
  reset role;
  select (cerrado_en is not null)::text into r from public.decant_frasco where id = f;
  insert into _p values (159,'se acabó cierra el frasco','true',r);
end $$;

-- ===== 024 · REPORTES DE DECANTS Y BORRAR VENTA =====
do $$
declare pres bigint; beto bigint; f bigint; v bigint; r text; rep jsonb; antes numeric; ml0 numeric;
begin
  select pr.id into pres from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc offset 2 limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  f := public.abrir_frasco_decant(pres, 50, 500, false);
  v := public.vender_decant(beto, pres, 10, 150, 0, 150, 'transferencia');
  rep := public.reporte_ventas(current_date - 1, current_date + 1, 'decants');
  reset role;

  insert into _p values (160,'reporte de decants cuenta solo decants',
    (select count(*) from public.pedido p join public.pedido_evento e on e.pedido_id = p.id and e.estado = 'entregado'
      where p.estado = 'entregado' and p.decant_ml is not null
        and (e.creado_en at time zone 'America/Mexico_City')::date between current_date - 1 and current_date + 1)::text,
    rep->'resumen'->>'ventas');
  insert into _p values (161,'reporte de decants trae ml y tamaños','true',
    ((rep->'decants'->>'ml')::numeric >= 10 and jsonb_array_length(rep->'decants'->'por_tamano') >= 1)::text);

  set local role authenticated;
  rep := public.reporte_ventas(current_date - 1, current_date + 1);
  reset role;
  insert into _p values (162,'todo = frascos + decants','true',
    ((rep->'resumen'->>'ventas')::int = (rep->'por_tipo'->'frascos'->>'ventas')::int + (rep->'por_tipo'->'decants'->>'ventas')::int)::text);

  set local role authenticated;
  begin perform public.reporte_ventas(current_date, current_date, 'otro'); r := 'paso';
  exception when invalid_parameter_value then r := 'bloqueado'; end;
  reset role;
  insert into _p values (163,'tipo de reporte inválido','bloqueado',r);

  -- un cliente no borra ventas
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.borrar_venta_decant(v); r := 'BORRO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  insert into _p values (164,'cliente borra una venta de decant','bloqueado',r);

  -- el admin la borra y los ml regresan al frasco
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.borrar_venta_decant(v);
  reset role;
  insert into _p values (165,'borrar quita la venta y sus pagos','0 0',
    (select count(*) from public.pedido where id = v) || ' ' || (select count(*) from public.pedido_pago where pedido_id = v));
  select ml_restante::int || ' ' || ml_vendido::int into r from public.decant_frasco where id = f;
  insert into _p values (166,'los ml regresan al frasco','50 0',r);

  -- un pedido normal no se borra con esto
  set local role authenticated;
  begin perform public.borrar_venta_decant((select min(id) from public.pedido where decant_ml is null)); r := 'BORRO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (167,'no borra pedidos que no son decants','bloqueado',r);
end $$;

-- ------------------------------------------------------------- 025 rifas
do $$
declare rf bigint; r text; n int; g smallint; r173 text; r174 text; r175 text;
begin
  -- un cliente no crea rifas
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.guardar_rifa(null, 'Rifa falsa', 'Perfume', null, 0, 50, 10); r := 'CREO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  insert into _p values (168,'cliente crea una rifa','bloqueado',r);

  -- el admin crea una de 10 boletos y aparta dos (uno pagado)
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  rf := public.guardar_rifa(null, 'Rifa de prueba', 'Khamrah', null, 600, 50, 10, current_date + 7);
  perform public.apartar_boletos(rf, array[3], 'Ana', '3312345678', true);
  perform public.apartar_boletos(rf, array[7], 'Luis');
  reset role;
  insert into _p values (169,'admin crea rifa y aparta boletos','2 1',
    (select count(*) || ' ' || count(*) filter (where pagado and pagado_en is not null) from public.rifa_boleto where rifa_id = rf));

  -- un cliente no las ve ni aparta
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.rifa_boleto;
  r := n::text;
  select count(*) into n from public.rifa;
  r := r || ' ' || n;
  reset role;
  insert into _p values (170,'cliente ve rifas o boletos','0 0',r);

  set local role authenticated;
  begin insert into public.rifa_boleto (rifa_id, numero, nombre) values (rf, 1, 'Beto'); r := 'APARTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  insert into _p values (171,'cliente aparta un boleto','bloqueado',r);

  set local role anon;
  begin select count(*) into n from public.rifa; r := 'LEYO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  insert into _p values (172,'anónimo lee rifas','bloqueado',r);

  -- reglas del admin
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin insert into public.rifa_boleto (rifa_id, numero, nombre) values (rf, 11, 'Fuera'); r := 'APARTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  r173 := r;

  begin perform public.guardar_rifa(rf, 'Rifa de prueba', 'Khamrah', null, 600, 50, 5); r := 'CAMBIO';
  exception when raise_exception then r := 'bloqueado'; end;
  r174 := r;

  begin perform public.sortear_rifa(rf, 7); r := 'SORTEO';
  exception when raise_exception then r := 'bloqueado'; end;
  r175 := r;

  g := public.sortear_rifa(rf);

  begin perform public.cobrar_boletos(rf, array[7]); n := 1;
  exception when raise_exception then n := 0; end;
  begin perform public.guardar_rifa(rf, 'Otra', 'Khamrah', null, 600, 50, 10); r := 'CAMBIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (173,'boleto fuera del rango','bloqueado',r173);
  insert into _p values (174,'dejar menos boletos que los apartados','bloqueado',r174);
  insert into _p values (175,'ganar con un boleto sin pagar','bloqueado',r175);
  insert into _p values (176,'el sorteo al azar escoge un pagado','3',g::text);
  insert into _p values (177,'tras el sorteo no se mueven boletos ni la rifa','0 bloqueado', n || ' ' || r);
end $$;

-- ------------------------------------------------------------- 026 rifas automáticas
do $$
declare pres bigint; beto bigint; most bigint; rf bigint; vd1 bigint; vd2 bigint; vd3 bigint; vf bigint; vm bigint;
        r text; j jsonb; r178 text; r179 text; r180 text; r181 text; r182 text; r183 text; r184 text;
begin
  select pr.id into pres from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  insert into public.cliente (nombre) values ('Venta de mostrador') returning id into most;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (beto, pres, 'entregado', 60, 5) returning id into vd1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (beto, pres, 'entregado', 60, 5) returning id into vd2;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (beto, pres, 'entregado', 60, 5) returning id into vd3;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pres, 'entregado', 1000) returning id into vf;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (most, pres, 'entregado', 60, 5) returning id into vm;

  -- un cliente no se da boletos
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.boleto_por_venta(vd1); r := 'DIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  r178 := r;

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  -- rifa de decants de 2 boletos, gratis con la compra; se puede la siguiente, no una tercera
  rf := public.guardar_rifa(null, 'Rifa decants', 'Decant 10 ml', null, 0, 0, 2, null, null, 'decant');
  perform public.guardar_rifa(null, 'Decants siguiente', 'Decant', null, 0, 0, 50, null, null, 'decant');
  begin perform public.guardar_rifa(null, 'Otra decants', 'Decant', null, 0, 0, 50, null, null, 'decant'); r := 'CREO';
  exception when raise_exception then r := 'bloqueado'; end;
  r179 := r;
  delete from public.rifa where nombre = 'Decants siguiente';
  -- una rifa normal sigue sin poder costar $0
  begin perform public.guardar_rifa(null, 'Rifa normal', 'Perfume', null, 0, 0, 10); r := 'CREO';
  exception when raise_exception then r := 'bloqueado'; end;
  r180 := r;

  -- la venta de decant da el 1, ya pagado; pedirlo otra vez no da otro
  j := public.boleto_por_venta(vd1);
  r181 := (j->>'motivo') || ' ' || (j->>'numero') || ' ' || (j->>'libres');
  j := public.boleto_por_venta(vd1);
  r181 := r181 || ' ' || (j->>'motivo') || ' ' || (j->>'numero');
  -- botella sin rifa de botellas; mostrador no entra
  r182 := (public.boleto_por_venta(vf))->>'motivo';
  r183 := (public.boleto_por_venta(vm))->>'motivo';
  -- llena
  j := public.boleto_por_venta(vd2);
  r184 := (j->>'numero') || ' ' || ((public.boleto_por_venta(vd3))->>'motivo');
  reset role;

  insert into _p values (178,'cliente pide boleto por venta','bloqueado',r178);
  insert into _p values (179,'tres rifas automáticas de decants abiertas','bloqueado',r179);
  insert into _p values (180,'rifa normal con boleto de $0','bloqueado',r180);
  insert into _p values (181,'venta de decant da un boleto pagado, una vez','boleto 1 1 ya_tenia 1',
    r181 || (select case when count(*) = 1 and bool_and(pagado) and bool_and(nombre = (select nombre from public.cliente where id = beto)) then '' else ' MAL' end
               from public.rifa_boleto where pedido_id = vd1));
  insert into _p values (182,'botella sin rifa de botellas','sin_rifa',r182);
  insert into _p values (183,'venta de mostrador no entra','mostrador',r183);
  insert into _p values (184,'rifa llena ya no da boletos','2 llena',r184);
end $$;

-- ===== 027 · VARIOS DECANTS EN UNA VENTA =====
do $$
declare pa bigint; pb bigint; beto bigint; fa bigint; fb bigint; ids bigint[]; r text; antes int;
        lineas jsonb;
begin
  select pr.id into pa from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc offset 6 limit 1;
  select pr.id into pb from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc offset 7 limit 1;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  lineas := jsonb_build_array(
    jsonb_build_object('presentacion_id', pa, 'ml', 10, 'precio_lista', 100, 'descuento', 0),
    jsonb_build_object('presentacion_id', pa, 'ml', 10, 'precio_lista', 100, 'descuento', 0),
    jsonb_build_object('presentacion_id', pb, 'ml', 5,  'precio_lista', 110, 'descuento', 10));

  -- un cliente no registra ventas
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.vender_decants(beto, lineas, 300, 'efectivo'); r := 'VENDIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (185,'cliente vende varios decants','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  fa := public.abrir_frasco_decant(pa, 30, 300, false);
  fb := public.abrir_frasco_decant(pb, 30, 300, false);
  -- 3 decants pagados en una sola llamada
  ids := public.vender_decants(beto, lineas, 300, 'efectivo', false, 'para regalo');
  reset role;
  select array_length(ids, 1) || ' ' || sum(saldo)::int || ' '
         || (select ml_restante::int from public.decant_frasco where id = fa) || ' '
         || (select ml_restante::int from public.decant_frasco where id = fb)
    into r from public.pedido_detalle where id = any(ids);
  insert into _p values (186,'tres decants pagados de una vez','3 0 10 25',r);
  select count(*)::text into r from public.pedido_nota_interna where pedido_id = any(ids);
  insert into _p values (187,'la nota interna va solo en el primero','1',r);

  -- fiado: lo que dejó cubre los primeros, el resto queda debiendo
  set local role authenticated;
  perform public.ajustar_frasco_decant(fa, 30);
  ids := public.vender_decants(beto, lineas, 150, 'transferencia', true);
  reset role;
  select string_agg(d.saldo::int::text, ' ' order by d.id) into r from public.pedido_detalle d where d.id = any(ids);
  insert into _p values (188,'fiado reparte el abono en orden','0 50 100',r);

  -- todo o nada: si al frasco no le alcanza para el segundo, no se guarda ninguno
  select count(*) into antes from public.pedido;
  set local role authenticated;
  perform public.ajustar_frasco_decant(fa, 15);
  begin perform public.vender_decants(beto, lineas, 300, 'efectivo'); r := 'VENDIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (189,'si uno falla no se guarda ninguno','bloqueado 0',
    r || ' ' || ((select count(*) from public.pedido) - antes)::text);

  -- pagó, pero con un monto distinto al total
  set local role authenticated;
  perform public.ajustar_frasco_decant(fa, 30);
  begin perform public.vender_decants(beto, lineas, 250, 'efectivo'); r := 'VENDIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (190,'pagado con monto distinto al total','bloqueado',r);
end $$;

-- ===== 028 · MI COLECCIÓN =====
do $$
declare r text; pid bigint; pid2 bigint;
begin
  select id into pid from public.perfume order by id limit 1;
  select id into pid2 from public.perfume order by id desc limit 1;
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.perfume_panel (perfume_id, de_coleccion, nombre_etiqueta) values (pid, true, 'Mi Khamrah')
    on conflict (perfume_id) do update set de_coleccion = true, nombre_etiqueta = excluded.nombre_etiqueta;
  select de_coleccion || ' ' || nombre_etiqueta into r from public.perfume_panel where perfume_id = pid;
  reset role; insert into _p values (191,'admin marca un perfume de su colección','true Mi Khamrah',r);

  set local role authenticated;
  begin update public.perfume_panel set nombre_etiqueta = '   ' where perfume_id = pid; r := 'GUARDO';
  exception when check_violation then r := 'bloqueado'; end;
  reset role; insert into _p values (192,'nombre de etiqueta vacío','bloqueado',r);

  -- el cliente no ve ni escribe; anon tampoco
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*)::text into r from public.perfume_panel;
  reset role; insert into _p values (193,'cliente lee mi colección','0',r);
  set local role authenticated;
  begin insert into public.perfume_panel (perfume_id, de_coleccion) values (pid2, true); r := 'GUARDO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (194,'cliente marca un perfume de colección','bloqueado',r);
  set local role anon;
  begin select count(*)::text into r from public.perfume_panel; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (195,'anon lee mi colección','bloqueado',r);
end $$;

-- ===== 029 · COTIZACIONES Y PREVENTA =====
do $$
declare r text; cid bigint; beto bigint; pres bigint; prods jsonb; v bigint;
begin
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select id into pres from public.presentacion order by id limit 1;
  prods := jsonb_build_array(
    jsonb_build_object('presentacion_id', pres, 'descripcion', 'Perfume 100 ml', 'precio_lista', 2000, 'costo', 1200, 'precio', 1800, 'cantidad', 2),
    jsonb_build_object('presentacion_id', pres, 'descripcion', 'Perfume 100 ml', 'precio_lista', 2000, 'costo', 1200, 'precio', 1700, 'cantidad', 1));
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  cid := public.guardar_cotizacion(null, jsonb_build_object('cliente_id', beto, 'descuento_pct', 10, 'anticipo_pct', 50), prods);
  select count(*)::text || ' ' || (select estado from public.cotizacion where id = cid)
    into r from public.cotizacion_producto where cotizacion_id = cid;
  reset role; insert into _p values (196,'admin crea cotización con perfumes','2 cotizada',r);

  -- el cambio de estado queda en el historial solo
  set local role authenticated;
  update public.cotizacion set estado = 'aceptada' where id = cid;
  select string_agg(estado, ' ' order by id) into r from public.cotizacion_evento where cotizacion_id = cid;
  reset role; insert into _p values (197,'historial de estados automático','cotizada aceptada',r);

  -- ya con anticipo no se cambian los precios
  set local role authenticated;
  insert into public.cotizacion_pago (cotizacion_id, monto, forma) values (cid, 2650, 'efectivo');
  update public.cotizacion set estado = 'anticipo' where id = cid;
  begin perform public.guardar_cotizacion(cid, jsonb_build_object('cliente_id', beto), prods); r := 'EDITO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (198,'no se editan precios con anticipo','bloqueado',r);

  set local role authenticated;
  begin perform public.guardar_cotizacion(null, jsonb_build_object('cliente_id', beto), '[]'); r := 'GUARDO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (199,'cotización sin perfumes','bloqueado',r);

  -- el cliente no ve ni escribe (ni sus propias cotizaciones); anon tampoco
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select (select count(*) from public.cotizacion) + (select count(*) from public.cotizacion_producto) + (select count(*) from public.cotizacion_pago) into r;
  reset role; insert into _p values (200,'cliente lee cotizaciones, productos o pagos','0',r);
  set local role authenticated;
  begin perform public.guardar_cotizacion(null, jsonb_build_object('cliente_id', beto), prods); r := 'GUARDO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (201,'cliente crea cotización','bloqueado',r);
  set local role authenticated;
  begin insert into public.cotizacion_pago (cotizacion_id, monto, forma) values (cid, 1, 'efectivo'); r := 'GUARDO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (202,'cliente registra un pago','bloqueado',r);
  set local role anon;
  begin select count(*)::text into r from public.cotizacion; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (203,'anon lee cotizaciones','bloqueado',r);

  -- ===== 030 · BODY MIST =====
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin
    v := public.guardar_perfume(jsonb_build_object(
      'marca','Marca de Prueba','genero_id',2,'categoria_id',3,
      'nombre','Mist de Prueba','tipo','Body mist',
      'presentaciones', jsonb_build_array(jsonb_build_object('ml',250,'precio_venta',450,'costo',300)),
      'notas', '[]'::jsonb));
    select tipo into r from public.perfume where id = v;
  exception when others then r := 'ERROR: ' || sqlerrm; end;
  reset role; insert into _p values (204,'Admin da de alta un body mist','Body mist',r);
  set local role authenticated;
  begin
    perform public.guardar_perfume(jsonb_build_object(
      'marca','Marca de Prueba','genero_id',2,'categoria_id',3,
      'nombre','Tipo Inventado','tipo','Crema',
      'presentaciones', jsonb_build_array(jsonb_build_object('ml',100,'precio_venta',450)),
      'notas', '[]'::jsonb));
    r := 'GUARDO';
  exception when check_violation then r := 'bloqueado'; end;
  reset role; insert into _p values (205,'tipo que no existe','bloqueado',r);
end $$;

-- ===== 031 · ENLAZAR CLIENTE CON SU CUENTA (QR) =====
do $$
declare
  r text; j jsonb; cod text; cod2 text; viejo text; marta bigint; luis bigint; rosa bigint; beto bigint;
  num int; antes bigint; jefe constant text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
begin
  -- clientes que dio de alta el admin en el panel (sin cuenta)
  insert into public.cliente (nombre, telefono) values ('Marta López', '3311112222') returning id, numero_cliente into marta, num;
  insert into public.cliente (nombre) values ('Luis Pérez') returning id into luis;
  insert into public.cliente (nombre) values ('Rosa Baja') returning id into rosa;
  update public.cliente set activo = false where id = rosa;
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  -- Ana confirma su correo: su cuenta ya es definitiva
  update auth.users set email_confirmed_at = now() where id = 'aaaaaaaa-0000-0000-0000-000000000001';

  -- quién puede generar enlaces
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.crear_enlace_cuenta(marta); r := 'CREO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (204,'anon genera enlace','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.crear_enlace_cuenta(marta); r := 'CREO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (205,'cliente genera enlace','bloqueado',r);

  perform set_config('request.jwt.claims', jefe, true);
  set local role authenticated;
  select codigo into cod from public.crear_enlace_cuenta(marta);
  reset role; insert into _p values (206,'admin genera enlace (32 hex)','true',(cod ~ '^[0-9a-f]{32}$')::text);
  insert into _p select 207,'la base guarda la huella, no el código','0',count(*)::text
    from privado.enlace_cuenta where encode(huella,'hex') = cod or encode(huella,'escape') = cod;

  -- nadie de la API toca la tabla
  set local role authenticated;
  begin select count(*)::text into r from privado.enlace_cuenta; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (208,'admin lee la tabla de enlaces por la API','bloqueado',r);

  -- lo que ve quien abre el enlace: solo si sirve y el primer nombre
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  j := public.revisar_enlace_cuenta(cod);
  r := concat_ws(' ', j->>'tipo', j->>'nombre', j->>'telefono', j->>'valido');
  reset role; insert into _p values (209,'anon revisa enlace válido','cuenta Marta 3311112222 true',r);
  set local role anon;
  r := public.revisar_enlace_cuenta(replace(gen_random_uuid()::text,'-',''))::text;
  reset role; insert into _p values (210,'código inventado no sirve','{"valido": false}',r);

  -- enlace nuevo anula el anterior
  perform set_config('request.jwt.claims', jefe, true);
  set local role authenticated;
  viejo := cod;
  select codigo into cod from public.crear_enlace_cuenta(marta);
  reset role;
  insert into _p values (211,'el enlace anterior deja de servir','{"valido": false}',public.revisar_enlace_cuenta(viejo)::text);

  -- crear cuenta con el enlace: se queda con el expediente de Marta
  select count(*) into antes from public.cliente;
  insert into auth.users (id, email, raw_user_meta_data) values
   ('d0d0d0d0-0000-0000-0000-000000000031','marta@prueba.mx',
    jsonb_build_object('nombre','Marta Otra','telefono','3399998888','ciudad','Zamora','enlace',cod));
  select (select count(*) from public.cliente) - antes || ' ' || numero_cliente || ' ' || nombre || ' ' || telefono || ' ' || ciudad
    into r from public.cliente where auth_user_id = 'd0d0d0d0-0000-0000-0000-000000000031';
  insert into _p values (212,'registro con QR usa el cliente del panel',
    '0 ' || num || ' Marta López 3311112222 Zamora', r);
  insert into _p values (213,'el enlace ya usado no sirve','{"valido": false}',public.revisar_enlace_cuenta(cod)::text);

  -- otra persona con el mismo código (ya usado) obtiene SU expediente, no el de Marta
  insert into auth.users (id, email, raw_user_meta_data) values
   ('e0e0e0e0-0000-0000-0000-000000000031','colado@prueba.mx', jsonb_build_object('nombre','Colado','enlace',cod));
  select (c.id <> marta)::text into r from public.cliente c where auth_user_id = 'e0e0e0e0-0000-0000-0000-000000000031';
  insert into _p values (214,'código usado no roba el cliente','true',r);

  -- reglas al generar
  update auth.users set email_confirmed_at = now() where id = 'd0d0d0d0-0000-0000-0000-000000000031';
  perform set_config('request.jwt.claims', jefe, true);
  set local role authenticated;
  begin perform public.crear_enlace_cuenta(marta); r := 'CREO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (215,'enlace para cliente con cuenta confirmada','bloqueado',r);
  set local role authenticated;
  begin perform public.crear_enlace_cuenta((select id from public.cliente where auth_user_id = 'cccccccc-0000-0000-0000-000000000003')); r := 'CREO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (216,'enlace para un admin','bloqueado',r);
  set local role authenticated;
  begin perform public.crear_enlace_cuenta(rosa); r := 'CREO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (217,'enlace para cliente de baja','bloqueado',r);

  -- vencido
  set local role authenticated;
  select codigo into cod2 from public.crear_enlace_cuenta(luis);
  reset role;
  update privado.enlace_cuenta set vence_en = now() - interval '1 minute' where huella = privado.huella_enlace(cod2);
  insert into _p values (218,'enlace vencido no sirve','{"valido": false}',public.revisar_enlace_cuenta(cod2)::text);

  -- ya tiene cuenta (Beto, con un pedido): entra y enlaza; su pedido pasa a Luis
  perform set_config('request.jwt.claims', jefe, true);
  set local role authenticated;
  select codigo into cod2 from public.crear_enlace_cuenta(luis);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.enlazar_mi_cuenta(cod2); r := 'ENLAZO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (219,'anon enlaza','bloqueado',r);

  perform set_config('request.jwt.claims', jefe, true);
  set local role authenticated;
  begin perform public.enlazar_mi_cuenta(cod2); r := 'ENLAZO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (220,'admin enlaza su cuenta a un cliente','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.enlazar_mi_cuenta(replace(gen_random_uuid()::text,'-','')); r := 'ENLAZO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (221,'enlazar con código inventado','bloqueado',r);

  select count(*) into antes from public.pedido where cliente_id = beto;
  set local role authenticated;
  perform public.enlazar_mi_cuenta(cod2);
  select count(*)::text into r from public.pedido;  -- RLS: solo los suyos
  reset role;
  insert into _p select 222,'Beto enlazado: su pedido pasa a Luis y su expediente viejo se borra',
    antes || ' ' || antes || ' 0', r || ' ' || (select count(*) from public.pedido where cliente_id = luis)
               || ' ' || (select count(*) from public.cliente where id = beto);
  insert into _p select 223,'Luis queda con la cuenta de Beto','bbbbbbbb-0000-0000-0000-000000000002', auth_user_id::text
    from public.cliente where id = luis;

  -- Ana (otra cuenta) no ve nada de Luis ni de Marta
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  select count(*)::text into r from public.cliente where id in (luis, marta);
  reset role; insert into _p values (224,'otra cuenta ve clientes enlazados','0',r);
end $$;

-- ===== 032 · ALTA, BAJA, CAMBIO Y CORRECCIÓN DEL INVENTARIO =====
do $$
declare r text; pres bigint; a bigint; b bigint; c bigint;
begin
  select pr.id into pres from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado order by pr.id desc limit 1;
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

  -- alta en un perfume sobre pedido: empieza a llevar inventario
  set local role authenticated;
  perform public.mover_existencia(pres, 'ajuste', null);
  a := public.mover_existencia(pres, 'alta', 5, 'llego', '  caja nueva ');
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (225,'alta suma piezas (y empieza a llevar inventario)','5',r);
  select cambio || ' ' || queda || ' ' || motivo || ' ' || razon || ' ' || nota into r from public.existencia_movimiento where id = a;
  insert into _p values (226,'la alta queda en el historial con motivo y nota','5 5 alta llego caja nueva',r);

  -- baja con motivo; no más de lo que hay
  set local role authenticated;
  b := public.mover_existencia(pres, 'baja', 2, 'danado');
  reset role;
  select (select piezas from public.existencia where presentacion_id = pres) || ' ' || cambio || ' ' || razon into r
    from public.existencia_movimiento where id = b;
  insert into _p values (227,'baja resta piezas y guarda el motivo','3 -2 danado',r);
  set local role authenticated;
  begin perform public.mover_existencia(pres, 'baja', 4, 'danado'); r := 'BAJO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (228,'baja de más piezas de las que hay','bloqueado',r);
  set local role authenticated;
  begin perform public.mover_existencia(pres, 'baja', 1, 'llego'); r := 'BAJO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (229,'baja con un motivo de alta','bloqueado',r);

  -- corregir: la alta de 5 en realidad fue de 4 → quedan 2; el original no se borra
  set local role authenticated;
  c := public.corregir_movimiento(a, 4, 'eran 4');
  reset role;
  select (select piezas from public.existencia where presentacion_id = pres) || ' ' || cambio || ' ' || motivo || ' ' || (corrige_id = a)
    || ' ' || (select cambio from public.existencia_movimiento where id = a) into r
    from public.existencia_movimiento where id = c;
  insert into _p values (230,'corregir una alta deja un movimiento de diferencia','2 -1 correccion true 5',r);
  -- otra vez: ahora cuenta lo ya corregido (de 4 a 3)
  set local role authenticated;
  perform public.corregir_movimiento(a, 3);
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (231,'segunda corrección cuenta la primera','1',r);
  -- deshacer la baja (debió ser 0) → regresan 2
  set local role authenticated;
  perform public.corregir_movimiento(b, 0);
  reset role;
  select piezas::text into r from public.existencia where presentacion_id = pres;
  insert into _p values (232,'corregir una baja a 0 regresa las piezas','3',r);
  -- una venta no se corrige aquí
  set local role authenticated;
  begin perform public.corregir_movimiento((select id from public.existencia_movimiento where motivo = 'venta' limit 1), 0); r := 'CORRIGIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (233,'corregir una venta desde inventario','bloqueado',r);

  -- ajuste: número exacto; null = sobre pedido, y queda en el historial
  set local role authenticated;
  perform public.mover_existencia(pres, 'ajuste', 7, null, 'conteo del domingo');
  reset role;
  select (select piezas from public.existencia where presentacion_id = pres) || ' ' || cambio || ' ' || razon into r
    from public.existencia_movimiento where presentacion_id = pres order by id desc limit 1;
  insert into _p values (234,'ajuste fija el número exacto','7 4 conteo',r);
  set local role authenticated;
  perform public.mover_existencia(pres, 'ajuste', null);
  reset role;
  select (select count(*) from public.existencia where presentacion_id = pres) || ' ' || cambio || ' ' || razon into r
    from public.existencia_movimiento where presentacion_id = pres order by id desc limit 1;
  insert into _p values (235,'pasar a sobre pedido queda en el historial','0 -7 sobre_pedido',r);

  -- un cliente y un visitante no mueven ni corrigen nada
  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.mover_existencia(pres, 'alta', 1, 'llego'); r := 'MOVIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (236,'cliente da de alta inventario','bloqueado',r);
  set local role authenticated;
  begin perform public.corregir_movimiento(a, 0); r := 'CORRIGIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (237,'cliente corrige un movimiento','bloqueado',r);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.mover_existencia(pres, 'alta', 1, 'llego'); r := 'MOVIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (238,'anon da de alta inventario','bloqueado',r);
end $$;

-- ===== 033 · DECANTS DISPONIBLES EN EL SITIO =====
do $$
declare r text; pres bigint; perf bigint; f bigint;
begin
  -- un perfume publicado sin frascos abiertos de ninguno de sus tamaños
  select pr.id, pr.perfume_id into pres, perf from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado
     and not exists (select 1 from public.decant_frasco f join public.presentacion x on x.id = f.presentacion_id
                      where x.perfume_id = pe.id and f.cerrado_en is null)
   order by pr.id limit 1;
  set local role anon;
  select decants::text into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (239,'sin frasco abierto no hay decants','{}',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  f := public.abrir_frasco_decant(pres, 50, 500, false);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select decants::text into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (240,'anon ve los tamaños con frasco abierto','{5,10}',r);

  -- quedan 7 ml: solo alcanza para 5 ml
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.ajustar_frasco_decant(f, 7);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select public.decants_publicos(perf)::text into r;
  reset role; insert into _p values (241,'con 7 ml solo sale el de 5','{5}',r);

  -- el sitio no recibe ml restantes ni costos del frasco
  select string_agg(column_name, ',' order by column_name) into r from information_schema.columns
   where table_schema = 'public' and table_name = 'catalogo_publico' and column_name ~ '(costo|restante|frasco)';
  insert into _p values (242,'catálogo sin ml restantes ni costos','null',coalesce(r, 'null'));

  -- oculto con frasco abierto: desde la 034 sale como "solo decant"
  update public.perfume set publicado = false where id = perf;
  set local role anon;
  select public.decants_publicos(perf)::text into r;
  reset role; insert into _p values (243,'oculto con frasco sigue dando sus tamaños (034)','{5}',r);
  update public.perfume set publicado = true where id = perf;

  -- frasco cerrado ("se acabó"): ya no hay
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.ajustar_frasco_decant(f, null, true);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select decants::text into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (244,'frasco cerrado ya no sale','{}',r);
end $$;

-- ===== 034 · OCULTOS CON FRASCO ABIERTO: SOLO DECANT =====
do $$
declare r text; pres bigint; perf bigint; f bigint; ml0 numeric; precio0 numeric;
begin
  -- un perfume sin frascos abiertos, que se oculta (como los de Mi colección)
  select pr.id, pr.perfume_id, pr.ml, pr.precio_venta into pres, perf, ml0, precio0
    from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado and pr.ml > 10
     and not exists (select 1 from public.presentacion x where x.perfume_id = pe.id and x.id <> pr.id)
     and not exists (select 1 from public.decant_frasco f join public.presentacion x on x.id = f.presentacion_id
                      where x.perfume_id = pe.id and f.cerrado_en is null)
   order by pr.id desc limit 1;
  update public.perfume set publicado = false where id = perf;

  set local role anon;
  select count(*)::text into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (245,'oculto sin frasco no sale en la página','0',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  f := public.abrir_frasco_decant(pres, null, null, false, true);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select solo_decant || ' ' || presentaciones::text || ' ' || decants::text into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (246,'oculto con frasco sale solo como decant, sin botella','true [] {5,10}',r);

  set local role anon;
  select (precios_decant -> 1 ->> 'precio') into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (247,'precio sugerido del decant de 10 ml',
    (round((precio0 / ml0 * 10 + 10) / 10) * 10)::numeric::text, (r::numeric)::text);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.decant_precio (perfume_id, ml, precio) values (perf, 5, 77);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select (precios_decant -> 0 ->> 'precio') into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (248,'precio fijo del panel manda','77',(r::numeric)::int::text);

  set local role anon;
  select count(*)::text into r from public.perfume where id = perf;
  reset role; insert into _p values (249,'anon sigue sin leer el perfume oculto directo','0',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.ajustar_frasco_decant(f, null, true);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select count(*)::text into r from public.catalogo_publico where id = perf;
  reset role; insert into _p values (250,'al cerrar el frasco ya no sale','0',r);
  update public.perfume set publicado = true where id = perf;
end $$;

-- =============================================================
-- Panel: cifras por cliente y nota interna (migración 035)
-- =============================================================
do $$
declare r text; cli bigint; otro bigint; pres bigint; p1 bigint; p2 bigint; p3 bigint;
begin
  select id into pres from public.presentacion order by id limit 1;
  insert into public.cliente (nombre) values ('Carla Cifras') returning id into cli;
  insert into public.cliente (nombre) values ('Nadie Compra') returning id into otro;
  -- dos entregados (uno fiado con saldo) y una solicitud que no cuenta como deuda
  insert into public.pedido (cliente_id, presentacion_id, precio_pactado) values (cli, pres, 1000) returning id into p1;
  insert into public.pedido (cliente_id, presentacion_id, precio_pactado) values (cli, pres, 600) returning id into p2;
  insert into public.pedido (cliente_id, presentacion_id, precio_pactado) values (cli, pres, 400) returning id into p3;
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  perform public.registrar_pago(p1, 1000, 'efectivo', null);
  perform public.registrar_pago(p2, 200, 'efectivo', null);
  reset role;
  update public.pedido set estado = 'apartado' where id in (p1, p2);
  update public.pedido set estado = 'comprado' where id in (p1, p2);
  update public.pedido set estado = 'entregado' where id = p1;

  set local role authenticated;
  select format('%s %s %s %s %s %s', pedidos, pedidos_activos, total_entregado::int, entregados, saldo::int, ultima_compra is not null)
    into r from public.clientes_admin() where id = cli;
  reset role; insert into _p values (251,'cifras del cliente: pedidos, en curso, comprado, entregas, saldo','3 2 1000 1 400 t',r);

  set local role authenticated;
  select format('%s %s %s %s', pedidos, entregados, saldo::int, ultima_compra is null) into r from public.clientes_admin() where id = otro;
  reset role; insert into _p values (252,'cliente sin pedidos sale en ceros y sin última compra','0 0 0 t',r);

  -- nota interna: el admin la escribe y la lee
  set local role authenticated;
  insert into public.cliente_nota (cliente_id, nota) values (cli, 'Le gustan los dulces');
  select nota into r from public.cliente_nota where cliente_id = cli;
  reset role; insert into _p values (253,'admin guarda y lee la nota interna','Le gustan los dulces',r);

  set local role authenticated;
  begin insert into public.cliente_nota (cliente_id, nota) values (otro, '   '); r := 'GUARDO VACIA';
  exception when check_violation then r := 'bloqueado'; end;
  reset role; insert into _p values (254,'nota vacía no se guarda','bloqueado',r);

  -- un cliente con cuenta no la lee ni la escribe (ni la suya)
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  select count(*)::text into r from public.cliente_nota;
  reset role; insert into _p values (255,'cliente no lee notas internas','0',r);
  set local role authenticated;
  begin
    insert into public.cliente_nota (cliente_id, nota)
    select id, 'me la escribo yo' from public.cliente where auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
    r := 'ESCRIBIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (256,'cliente no escribe notas internas','bloqueado',r);
  set local role authenticated;
  update public.cliente_nota set nota = 'hackeada' where cliente_id = cli;
  reset role; select nota into r from public.cliente_nota where cliente_id = cli;
  insert into _p values (257,'cliente no cambia la nota de otro','Le gustan los dulces',r);

  -- visitante sin sesión: nada
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin select count(*)::text into r from public.cliente_nota; r := 'LEYO ' || r;
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (258,'anon no lee notas internas','bloqueado',r);

  -- al borrar el cliente se va su nota
  insert into public.cliente_nota (cliente_id, nota) values (otro, 'temporal');
  delete from public.cliente where id = otro;
  select count(*)::text into r from public.cliente_nota where cliente_id = otro;
  insert into _p values (259,'la nota se borra con el cliente','0',r);
end $$;

-- =============================================================
-- Pedidos de decants: apartar y entregar después (migración 036)
-- =============================================================
do $$
declare r text; cli bigint; pres bigint; f bigint; a bigint; b bigint; c bigint; ml0 numeric;
begin
  select pr.id into pres from public.presentacion pr
   where not exists (select 1 from public.decant_frasco d where d.presentacion_id = pr.id and d.cerrado_en is null)
   order by pr.id limit 1;
  insert into public.cliente (nombre) values ('Dora Decant') returning id into cli;

  -- un cliente no puede levantar ni entregar pedidos de decant
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.apartar_decant(cli, pres, 5, 100); r := 'APARTO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (260,'cliente no aparta decants','bloqueado',r);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.entregar_decant(1); r := 'ENTREGO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (261,'anon no entrega decants','bloqueado',r);

  -- el admin aparta: sin pago queda solicitado; con anticipo, apartado. No toca frascos.
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  a := public.apartar_decant(cli, pres, 5, 120);
  b := public.apartar_decant(cli, pres, 10, 250, 50, 80, 'efectivo');
  c := public.apartar_decant(cli, pres, 5, 120, 0, 120, 'transferencia');
  reset role;
  select string_agg(estado || ':' || decant_ml || ':' || precio_pactado::int || ':' || anticipo::int || ':' || coalesce(decant_frasco_id::text, '-'), ' ' order by id)
    into r from public.pedido where id in (a, b, c);
  insert into _p values (262,'apartar decant: estado, ml, precio y anticipo; sin frasco','consultado:5:120:0:- apartado:10:200:80:- apartado:5:120:120:-',r);

  -- sin frasco abierto no se puede entregar
  set local role authenticated;
  begin perform public.entregar_decant(c); r := 'ENTREGO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (263,'sin frasco abierto no se entrega','bloqueado',r);

  insert into public.decant_frasco (presentacion_id, ml_inicial, ml_restante, costo) values (pres, 100, 100, 1000) returning id into f;

  -- con saldo pendiente solo sale como fiado
  set local role authenticated;
  begin perform public.entregar_decant(b); r := 'ENTREGO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (264,'con saldo no se entrega si no es fiado','bloqueado',r);

  set local role authenticated;
  perform public.entregar_decant(c);
  perform public.entregar_decant(b, true);
  reset role;
  -- costo = parte del frasco ($1000 / 100 ml × ml) + envase de ese tamaño
  select string_agg(p.estado || ':' || (p.decant_frasco_id = f)::text || ':' ||
           (pc.costo = round(10.0 * p.decant_ml + coalesce((select t.costo_envase from public.decant_tamano t where t.ml = p.decant_ml), 0), 2))::text,
           ' ' order by p.id)
    into r from public.pedido p join public.pedido_costo pc on pc.pedido_id = p.id where p.id in (b, c);
  insert into _p values (265,'entregar: queda entregado, con su frasco y costo de decant (no del frasco entero)','entregado:true:true entregado:true:true',r);
  select (ml_restante::int || ' ' || ml_vendido::int) into r from public.decant_frasco where id = f;
  insert into _p values (266,'entregar descuenta los ml del frasco','85 15',r);
  select count(*)::text into r from public.pedido_evento where pedido_id = c and estado = 'entregado';
  insert into _p values (267,'la entrega queda en el historial','1',r);

  -- no se entrega dos veces ni se descuenta doble
  set local role authenticated;
  begin perform public.entregar_decant(c); r := 'ENTREGO OTRA VEZ';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  select r || ' ' || ml_restante::int into r from public.decant_frasco where id = f;
  insert into _p values (268,'un decant entregado no se entrega dos veces','bloqueado 85',r);
end $$;

-- =============================================================
-- 037 · Unir dos clientes que son la misma persona
-- =============================================================
do $$
declare r text; j jsonb; pres bigint; sobra bigint; queda bigint; x bigint; y bigint; most bigint; adm bigint;
        p1 bigint; p2 bigint; cot bigint; rf bigint; nsobra integer;
begin
  select pr.id into pres from public.presentacion pr order by pr.id limit 1;
  insert into public.cliente (nombre, telefono, ciudad) values ('david garcia villa', '3311112222', 'Zamora') returning id, numero_cliente into sobra, nsobra;
  insert into public.cliente (nombre) values ('David García Primo') returning id into queda;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (sobra, pres, 'entregado', 900) returning id into p1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (queda, pres, 'entregado', 500) returning id into p2;
  insert into public.pedido_pago (pedido_id, monto, forma) values (p1, 300, 'efectivo');
  insert into public.cotizacion (cliente_id) values (sobra) returning id into cot;
  insert into public.rifa (nombre, premio, precio_boleto, boletos) values ('Rifa de unir', 'Un perfume', 50, 20) returning id into rf;
  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado, pedido_id) values (rf, 4, 'david garcia villa', '3311112222', true, p1);
  insert into public.rifa_boleto (rifa_id, numero, nombre, pagado) values (rf, 9, 'david garcia villa', false);
  if to_regclass('public.cliente_nota') is not null then
    insert into public.cliente_nota (cliente_id, nota) values (sobra, 'Le gustan los dulces'), (queda, 'Paga por transferencia');
  end if;

  -- un cliente y un visitante no pueden unir a nadie
  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.unir_clientes(sobra, queda); r := 'UNIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (269,'cliente no une clientes','bloqueado',r);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.unir_clientes(sobra, queda); r := 'UNIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (270,'anon no une clientes','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);

  -- el mismo cliente consigo mismo, un admin o «Venta de mostrador»: no
  set local role authenticated;
  begin perform public.unir_clientes(sobra, sobra); r := 'UNIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (271,'no se une un cliente consigo mismo','bloqueado',r);
  select id into adm from public.cliente where auth_user_id = 'cccccccc-0000-0000-0000-000000000003';
  select id into most from public.cliente where lower(btrim(nombre)) = 'venta de mostrador' limit 1;
  if most is null then insert into public.cliente (nombre) values ('Venta de mostrador') returning id into most; end if;
  set local role authenticated;
  begin perform public.unir_clientes(adm, queda); r := 'UNIO';
  exception when raise_exception then r := 'bloqueado'; end;
  begin perform public.unir_clientes(sobra, most); r := r || ' UNIO';
  exception when raise_exception then r := r || ' bloqueado'; end;
  reset role; insert into _p values (272,'no se une a un admin ni a «Venta de mostrador»','bloqueado bloqueado',r);

  -- dos cuentas de la página: no se unen (no se le borra el acceso a nadie)
  select id into x from public.cliente where auth_user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  select id into y from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  set local role authenticated;
  begin perform public.unir_clientes(x, y); r := 'UNIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  select r || ' ' || count(*) into r from public.cliente where id in (x, y);
  insert into _p values (273,'dos clientes con cuenta no se unen y siguen los dos','bloqueado 2',r);

  -- la unión de verdad
  set local role authenticated;
  j := public.unir_clientes(sobra, queda);
  reset role;
  insert into _p values (274,'unir avisa cuántos pedidos, cotizaciones y boletos pasó','1 1 1',
    (j->>'pedidos') || ' ' || (j->>'cotizaciones') || ' ' || (j->>'boletos'));
  select count(*)::text into r from public.cliente where id = sobra;
  insert into _p values (275,'el expediente que sobra se borra','0',r);
  select count(*) || ' ' || sum(precio_pactado)::int into r from public.pedido where cliente_id = queda;
  insert into _p values (276,'los pedidos de los dos quedan en uno','2 1400',r);
  select (select anticipo::int from public.pedido where id = p1) || ' ' || (select count(*) from public.pedido_pago where pedido_id = p1)
    into r;
  insert into _p values (277,'los abonos siguen con su pedido','300 1',r);
  select count(*)::text into r from public.cotizacion where id = cot and cliente_id = queda;
  insert into _p values (278,'la cotización pasa al que queda (no se borra en cascada)','1',r);
  select coalesce(telefono, '-') || ' ' || coalesce(ciudad, '-') || ' ' || nombre into r from public.cliente where id = queda;
  insert into _p values (279,'al que queda se le completan teléfono y ciudad; su nombre no cambia','3311112222 Zamora David García Primo',r);
  select string_agg(numero || ':' || nombre, ' ' order by numero) into r from public.rifa_boleto where rifa_id = rf;
  insert into _p values (280,'el boleto de la venta queda a su nombre; el apartado a mano no se toca','4:David García Primo 9:david garcia villa',r);
  if to_regclass('public.cliente_nota') is not null then
    select nota into r from public.cliente_nota where cliente_id = queda;
    insert into _p values (281,'las notas internas se juntan', E'Paga por transferencia\nLe gustan los dulces', r);
  end if;
end $$;

-- la cuenta de la página pasa al que queda cuando solo la tenía el que sobra
do $$
declare r text; j jsonb; con bigint; sin bigint;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values ('dddddddd-0000-0000-0000-000000000037', 'unir@prueba.mx', jsonb_build_object('nombre', 'Uma Unida'));
  select id into con from public.cliente where auth_user_id = 'dddddddd-0000-0000-0000-000000000037';
  insert into public.cliente (nombre) values ('Uma del panel') returning id into sin;
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  j := public.unir_clientes(con, sin);
  reset role;
  select (j->>'paso_cuenta') || ' ' || (auth_user_id = 'dddddddd-0000-0000-0000-000000000037')::text || ' ' ||
         (select count(*) from auth.users where id = 'dddddddd-0000-0000-0000-000000000037')
    into r from public.cliente where id = sin;
  insert into _p values (282,'la cuenta de la página pasa al que queda y no se borra','true true 1',r);
end $$;

-- =============================================================
-- 038 · Corregir lo que costó un frasco de decants
-- =============================================================
do $$
declare r text; n integer; pres bigint; cli bigint; f bigint; v1 bigint; v2 bigint; v3 bigint; env numeric;
begin
  select pr.id into pres from public.presentacion pr
   where not exists (select 1 from public.decant_frasco d where d.presentacion_id = pr.id and d.cerrado_en is null)
   order by pr.id limit 1;
  insert into public.cliente (nombre) values ('Carla Costo') returning id into cli;
  insert into public.decant_frasco (presentacion_id, ml_inicial, ml_restante, costo, ml_vendido) values (pres, 100, 80, 1000, 20) returning id into f;
  select coalesce((select costo_envase from public.decant_tamano where ml = 10), 0) into env;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml, decant_frasco_id) values (cli, pres, 'entregado', 200, 10, f) returning id into v1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml, decant_frasco_id) values (cli, pres, 'entregado', 200, 10, f) returning id into v2;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (cli, pres, 'entregado', 900) returning id into v3;
  insert into public.pedido_costo (pedido_id, costo, origen) values (v1, 100 + env, 'catalogo'), (v2, 55, 'manual')
    on conflict (pedido_id) do update set costo = excluded.costo, origen = excluded.origen;
  insert into public.pedido_costo (pedido_id, costo, origen) values (v3, 700, 'catalogo')
    on conflict (pedido_id) do update set costo = excluded.costo, origen = excluded.origen;

  perform set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.corregir_costo_frasco(f, 1); r := 'CORRIGIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (283,'cliente no corrige el costo de un frasco','bloqueado',r);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.corregir_costo_frasco(f, 1); r := 'CORRIGIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (284,'anon no corrige el costo de un frasco','bloqueado',r);

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.corregir_costo_frasco(f, -5); r := 'CORRIGIO';
  exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (285,'no acepta un costo negativo','bloqueado',r);

  set local role authenticated;
  n := public.corregir_costo_frasco(f, 600);
  reset role;
  select n || ' ' || costo::int into r from public.decant_frasco where id = f;
  insert into _p values (286,'corrige el costo del frasco y avisa cuántas ventas recalculó','1 600',r);
  select (costo = round(600.0 / 100 * 10 + env, 2))::text into r from public.pedido_costo where pedido_id = v1;
  insert into _p values (287,'la venta ya hecha queda con el costo nuevo (parte del frasco + envase)','true',r);
  select (select costo::int from public.pedido_costo where pedido_id = v2) || ' ' || (select costo::int from public.pedido_costo where pedido_id = v3) into r;
  insert into _p values (288,'no toca el costo corregido a mano ni el de un frasco completo','55 700',r);
end $$;

-- =============================================================
-- 040 · Tarjeta de sellos, invitaciones y entrar con teléfono
-- ------------------------------------------------------------- 043 rifa de body mist
do $$
declare beto bigint; pf bigint; pm bigint; peb bigint; rm bigint; rf bigint;
        vm1 bigint; vm2 bigint; vm3 bigint; vf bigint; vd bigint; r text; j jsonb;
begin
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select pr.id into pf from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado and pe.tipo <> 'Body mist' order by pr.id limit 1;
  insert into public.perfume (marca_id, genero_id, categoria_id, nombre, tipo, publicado)
  select marca_id, genero_id, categoria_id, 'Mist de prueba 043', 'Body mist', false from public.perfume order by id limit 1
  returning id into peb;
  insert into public.presentacion (perfume_id, ml, precio_venta) values (peb, 250, 300) returning id into pm;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pm, 'entregado', 300) returning id into vm1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pm, 'entregado', 300) returning id into vm2;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pm, 'entregado', 300) returning id into vm3;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'entregado', 1000) returning id into vf;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (beto, pf, 'entregado', 60, 5) returning id into vd;

  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  -- sin rifa de body mist, cuenta como botella (como antes)
  rf := public.guardar_rifa(null, 'Rifa botellas', 'Perfume', null, 0, 0, 50, null, null, 'frasco');
  j := public.boleto_por_venta(vm1);
  reset role;
  insert into _p values (400,'sin rifa de body mist, el body mist entra a la de botellas','true', ((j->>'rifa_id')::bigint = rf)::text);

  set local role authenticated;
  rm := public.guardar_rifa(null, 'Rifa mist', 'Body mist', null, 0, 0, 2, null, null, 'body_mist');
  perform public.guardar_rifa(null, 'Mist siguiente', 'Body mist', null, 0, 0, 50, null, null, 'body_mist');
  begin perform public.guardar_rifa(null, 'Otra mist', 'Body mist', null, 0, 0, 50, null, null, 'body_mist'); r := 'CREO';
  exception when raise_exception then r := 'bloqueado'; end;
  delete from public.rifa where nombre = 'Mist siguiente';
  reset role;
  insert into _p values (401,'tres rifas de body mist abiertas','bloqueado',r);

  set local role authenticated;
  j := public.boleto_por_venta(vm2);
  reset role;
  insert into _p values (402,'con su rifa abierta, el body mist entra ahí','true boleto 1',
    ((j->>'rifa_id')::bigint = rm)::text || ' ' || (j->>'motivo') || ' ' || (j->>'numero'));
  set local role authenticated;
  j := public.boleto_por_venta(vf);
  reset role;
  insert into _p values (403,'un perfume no entra a la de body mist','true', ((j->>'rifa_id')::bigint = rf)::text);
  set local role authenticated;
  j := public.boleto_por_venta(vd);
  reset role;
  insert into _p values (404,'un decant no entra a la de body mist ni a la de botellas','true', (coalesce((j->>'rifa_id')::bigint, 0) not in (rm, rf))::text);
  -- llena: no se pasa a la de botellas
  perform public.apartar_boletos(rm, array[2], 'A mano');
  set local role authenticated;
  j := public.boleto_por_venta(vm3);
  reset role;
  insert into _p values (405,'la de body mist llena avisa y no usa la de botellas','llena true', (j->>'motivo') || ' ' || ((j->>'rifa_id')::bigint = rm)::text);

  perform set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.boleto_por_venta(vm3); r := 'DIO';
  exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  insert into _p values (406,'un cliente no se da boletos de body mist','bloqueado',r);
  update public.rifa set estado = 'cancelada', cancelacion_motivo = 'prueba' where id in (rm, rf) and estado = 'abierta'; -- las de esta prueba: no estorban a las que siguen
end $$;

-- =============================================================
do $$
declare
  r text; j jsonb; i int; v bigint; cod text; inv text; pres bigint; fr bigint; ml0 numeric; ini timestamptz;
  ana bigint; ami bigint; vie bigint; mos bigint; dup bigint; otra bigint;
  c_admin constant text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
  c_ana   constant text := '{"sub":"a0400000-0000-0000-0000-000000000001","role":"authenticated"}';
begin
  -- el programa "arrancó" hace 30 días, para poder fechar ventas antes y después
  ini := now() - interval '30 days';
  update privado.lealtad set arranque = ini, compras_desde = ini - interval '20 days';
  select pr.id into pres from public.presentacion pr
   where not exists (select 1 from public.decant_frasco d where d.presentacion_id = pr.id and d.cerrado_en is null)
   order by pr.id limit 1;
  insert into public.decant_frasco (presentacion_id, ml_inicial, ml_restante, costo) values (pres, 100, 100, 1000) returning id into fr;
  insert into public.cliente (nombre, telefono) values ('Ana Sellos', '3310400001') returning id into ana;
  insert into public.cliente (nombre, telefono) values ('Pepe Amigo Nuevo', '3310400002') returning id into ami;
  insert into public.cliente (nombre, telefono) values ('Vieja Clienta', '3310400003') returning id into vie;

  -- 3 decants de $50 antes del arranque, 1 más viejo que el programa, 1 botella y 1 fiado
  for i in 1..3 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
    values (ana, pres, 'entregado', 50, 50, 5, fr, ini - interval '5 days');
  end loop;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
  values (ana, pres, 'entregado', 50, 50, 5, fr, ini - interval '40 days');
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo) values (ana, pres, 'entregado', 900, 900);
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id)
  values (ana, pres, 'entregado', 80, 30, 5, fr) returning id into v;
  update public.pedido_evento e set creado_en = p.creado_en from public.pedido p where p.id = e.pedido_id and p.cliente_id = ana;

  insert into _p values (289,'sin cuenta no cuentan compras viejas, botellas ni fiados','0 false',
    (privado.tarjeta(ana)->>'sellos') || ' ' || (privado.tarjeta(ana)->>'con_cuenta'));
  insert into _p values (290,'el enlace anuncia los sellos que tendría al abrir su cuenta','4', privado.tarjeta(ana, true)->>'sellos');
  update public.pedido set anticipo = 80 where id = v;
  insert into _p values (291,'el fiado da sello al liquidarse','1', privado.tarjeta(ana)->>'sellos');

  -- cuenta con teléfono: solo con su enlace y su número
  begin
    insert into auth.users (id, phone, raw_user_meta_data) values ('a0400000-0000-0000-0000-000000000009','523310400001','{"nombre":"Intruso"}'); r := 'ENTRO';
  exception when raise_exception then r := 'bloqueado'; end;
  insert into _p values (292,'registro con teléfono sin enlace','bloqueado',r);
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  select codigo into cod from public.crear_enlace_cuenta(ana);
  reset role;
  begin
    insert into auth.users (id, phone, raw_user_meta_data) values ('a0400000-0000-0000-0000-000000000009','523310400002', jsonb_build_object('enlace', cod)); r := 'ENTRO';
  exception when raise_exception then r := 'bloqueado'; end;
  insert into _p values (293,'el enlace de una clienta con el teléfono de otra persona','bloqueado',r);
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
  values ('a0400000-0000-0000-0000-000000000001','523310400001', now(), jsonb_build_object('enlace', cod));
  select (auth_user_id = 'a0400000-0000-0000-0000-000000000001')::text into r from public.cliente where id = ana;
  insert into _p values (294,'con su enlace y su número queda en su mismo expediente','true',r);
  insert into _p values (295,'al abrir la cuenta entran las compras viejas y el sello de la cuenta (3+1+1)','5 true',
    (privado.tarjeta(ana)->>'sellos') || ' ' || (privado.tarjeta(ana)->>'con_cuenta'));
  set local role authenticated;
  begin perform public.crear_enlace_cuenta(ana); r := 'CREO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (296,'enlace de cuenta para quien ya entra con teléfono','bloqueado',r);
  begin update auth.users set phone = '523310400003' where id = 'a0400000-0000-0000-0000-000000000001'; r := 'CAMBIO';
  exception when raise_exception then r := 'bloqueado'; end;
  insert into _p values (297,'nadie se cambia el teléfono de acceso','bloqueado',r);

  -- invitados
  perform set_config('request.jwt.claims', c_ana, true);
  set local role authenticated;
  inv := public.mi_tarjeta()->>'codigo';
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  r := public.revisar_invitacion(lower(inv));
  reset role;
  insert into _p values (298,'la invitación solo dice el primer nombre','Ana',r);

  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
  values (vie, pres, 'entregado', 50, 50, 5, fr, now() - interval '3 days');
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  begin perform public.guardar_padrino(vie, ana); r := 'GUARDO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (299,'invitar a quien ya compraba','bloqueado',r);
  insert into public.cliente (nombre) values ('Sin Telefono') returning id into otra;
  set local role authenticated;
  begin perform public.guardar_padrino(otra, ana); r := 'GUARDO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (300,'invitado sin teléfono','bloqueado',r);
  set local role authenticated;
  begin perform public.guardar_padrino(ana, ana); r := 'GUARDO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (301,'invitarse a sí misma','bloqueado',r);
  set local role authenticated;
  perform public.guardar_padrino(ami, ana);
  reset role;
  insert into _p values (302,'el amigo no suma hasta que compra','5', privado.tarjeta(ana)->>'sellos');
  for i in 1..2 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id)
    values (ami, pres, 'entregado', 100, 100, 10, fr);
  end loop;
  insert into _p values (303,'cada amigo suma un solo sello aunque compre dos','6', privado.tarjeta(ana)->>'sellos');
  perform set_config('request.jwt.claims', c_ana, true);
  set local role authenticated;
  j := public.mi_tarjeta();
  reset role;
  insert into _p values (304,'la clienta ve a su amigo sin apellido ni lo que pagó','Pepe A. true f',
    concat_ws(' ', j->'amigos'->0->>'nombre', j->'amigos'->0->>'compro',
      (select bool_or(x ? 'monto') from jsonb_array_elements(j->'lista') x where x->>'tipo' = 'amigo')));

  -- se llena: (50*3 + 80 + 100 + 60 + 60) / 7 = 64.28 → 70; la cuenta no entra al promedio
  for i in 1..3 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
    values (ana, pres, 'entregado', 60, 60, 5, fr, now() + i * interval '1 second');
  end loop;
  update public.pedido_evento e set creado_en = p.creado_en from public.pedido p where p.id = e.pedido_id and p.cliente_id = ana and p.creado_en > now();
  j := privado.tarjeta(ana);
  insert into _p values (305,'8 sellos dan un regalo del promedio y el noveno abre otra tarjeta','70 disponible 1',
    concat_ws(' ', j->'regalos'->0->>'valor', j->'regalos'->0->>'estado', j->>'sellos'));

  -- usarlo
  perform set_config('request.jwt.claims', c_ana, true);
  set local role authenticated;
  begin perform public.usar_regalo(ana, pres, 5, 50); r := 'USO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (306,'la clienta no se entrega su regalo sola','bloqueado',r);
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  begin perform public.usar_regalo(ana, pres, 10, 120); r := 'USO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (307,'más caro sin decir cómo pagó la diferencia','bloqueado',r);
  select ml_restante into ml0 from public.decant_frasco where id = fr;
  set local role authenticated;
  v := public.usar_regalo(ana, pres, 10, 120, 'efectivo');
  reset role;
  select concat_ws(' ', p.precio_pactado::int, p.descuento::int, p.anticipo::int, (ml0 - f.ml_restante)::int, (k.costo > 0)) into r
    from public.pedido p join public.decant_frasco f on f.id = p.decant_frasco_id join public.pedido_costo k on k.pedido_id = p.id where p.id = v;
  insert into _p values (308,'paga la diferencia, baja los ml y guarda el costo','50 70 50 10 t',r);
  insert into _p values (309,'el regalo queda usado y no da sello','usado 1',
    concat_ws(' ', privado.tarjeta(ana)->'regalos'->0->>'estado', privado.tarjeta(ana)->>'sellos'));
  set local role authenticated;
  begin perform public.usar_regalo(ana, pres, 5, 50); r := 'USO'; exception when raise_exception then r := 'bloqueado'; end;
  j := public.boleto_por_venta(v);
  reset role;
  insert into _p values (310,'no se usa dos veces','bloqueado',r);
  insert into _p values (311,'el regalo no da boleto de rifa','regalo', j->>'motivo');
  delete from public.pedido where id = v;
  insert into _p values (312,'si se borra la entrega, el regalo vuelve','disponible', privado.tarjeta(ana)->'regalos'->0->>'estado');

  -- unir duplicados conserva a los invitados
  insert into public.cliente (nombre, telefono) values ('Pepe Repetido', '3310400005') returning id into dup;
  set local role authenticated;
  perform public.unir_clientes(ami, dup);
  reset role;
  select (padrino_id = ana)::text into r from public.cliente_padrino where cliente_id = dup;
  insert into _p values (313,'al unir clientes el invitado sigue siendo invitado','true',r);

  -- caducidad
  update auth.users set phone_confirmed_at = ini where id = 'a0400000-0000-0000-0000-000000000001';
  update privado.lealtad set arranque = now() - interval '2 years', compras_desde = now() - interval '2 years';
  insert into public.cliente (nombre, telefono) values ('Olga Olvido', '3310400006') returning id into otra;
  for i in 1..2 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
    values (otra, pres, 'entregado', 50, 50, 5, fr, now() - interval '7 months');
  end loop;
  update public.pedido_evento e set creado_en = p.creado_en from public.pedido p where p.id = e.pedido_id and p.cliente_id = otra;
  insert into _p values (314,'los sellos caducan a los 6 meses sin comprar','0', privado.tarjeta(otra)->>'sellos');
  for i in 1..8 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
    values (otra, pres, 'entregado', 50, 50, 5, fr, now() - interval '61 days');
  end loop;
  update public.pedido_evento e set creado_en = p.creado_en from public.pedido p where p.id = e.pedido_id and p.cliente_id = otra;
  insert into _p values (315,'el regalo de quien no tiene cuenta espera a que la abra','50 sin_cuenta',
    concat_ws(' ', privado.tarjeta(otra)->'regalos'->0->>'valor', privado.tarjeta(otra)->'regalos'->0->>'estado'));
  set local role authenticated;
  begin perform public.usar_regalo(otra, pres, 5, 50); r := 'USO'; exception when raise_exception then get stacked diagnostics r = pg_exception_hint; end;
  reset role; insert into _p values (316,'sin cuenta no usa el regalo','sin_cuenta',r);
  insert into auth.users (id, email, email_confirmed_at) values ('a0400000-0000-0000-0000-000000000002','olga@prueba.mx', now() - interval '1 year');
  delete from public.cliente where auth_user_id = 'a0400000-0000-0000-0000-000000000002';
  update public.cliente set auth_user_id = 'a0400000-0000-0000-0000-000000000002' where id = otra;
  insert into _p values (317,'el regalo vence a los 60 días','vencido',
    (select x->>'estado' from jsonb_array_elements(privado.tarjeta(otra)->'regalos') x order by (x->>'numero')::int desc limit 1));
  select id into mos from public.cliente where lower(btrim(nombre)) = 'venta de mostrador' limit 1;
  insert into _p values (318,'Venta de mostrador no tiene tarjeta','true', (mos is null or privado.tarjeta(mos) is null)::text);

  -- contraseña nueva con enlace
  insert into auth.sessions (id, user_id) values ('a0400000-0000-0000-0000-0000000000aa','a0400000-0000-0000-0000-000000000001');
  set local role authenticated;
  begin perform public.crear_enlace_contrasena(otra); r := 'CREO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (319,'enlace de contraseña para quien entra con correo','bloqueado',r);
  perform set_config('request.jwt.claims', c_ana, true);
  set local role authenticated;
  begin perform public.crear_enlace_contrasena(ana); r := 'CREO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (320,'una clienta no genera enlaces de contraseña','bloqueado',r);
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  select codigo into cod from public.crear_enlace_contrasena(ana);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin perform public.cambiar_contrasena_con_enlace(cod, 'corta1'); r := 'CAMBIO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (321,'contraseña débil','bloqueado',r);
  set local role anon;
  r := public.cambiar_contrasena_con_enlace(cod, 'Perfume2026');
  reset role;
  select r || ' ' || (encrypted_password = extensions.crypt('Perfume2026', encrypted_password)) || ' ' ||
         (select count(*) from auth.sessions where user_id = u.id) into r from auth.users u where id = 'a0400000-0000-0000-0000-000000000001';
  insert into _p values (322,'cambia la contraseña y cierra las sesiones','523310400001 true 0',r);
  set local role anon;
  begin perform public.cambiar_contrasena_con_enlace(cod, 'Perfume2027'); r := 'CAMBIO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role; insert into _p values (323,'el enlace de contraseña sirve una vez','bloqueado',r);

  -- nadie más lee ni escribe
  set local role anon;
  begin perform public.mi_tarjeta(); r := 'LEYO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (324,'anon no pide tarjetas','bloqueado',r);
  perform set_config('request.jwt.claims', c_ana, true);
  set local role authenticated;
  begin perform public.tarjetas_admin(); r := 'LEYO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (325,'una clienta no ve las tarjetas de todos','bloqueado',r);
  set local role authenticated;
  begin insert into public.cliente_padrino (cliente_id, padrino_id) values (vie, ana); r := 'ESCRIBIO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role; insert into _p values (326,'una clienta no se anota invitados por la API','bloqueado',r);
  set local role authenticated;
  select count(*)::text into r from public.cliente_padrino;
  reset role; insert into _p values (327,'una clienta no lee quién invitó a quién','0',r);

  -- registro con invitación
  insert into auth.users (id, email, raw_user_meta_data) values ('a0400000-0000-0000-0000-000000000003','nueva@prueba.mx',
    jsonb_build_object('nombre','Nueva Invitada','telefono','3310400007','invita',inv));
  select (cp.padrino_id = ana)::text into r from public.cliente_padrino cp join public.cliente c on c.id = cp.cliente_id where c.auth_user_id = 'a0400000-0000-0000-0000-000000000003';
  insert into _p values (328,'quien se registra con la invitación queda como invitado','true',r);
  set local role authenticated;
  perform set_config('request.jwt.claims', c_admin, true);
  select count(*)::text into r from public.tarjetas_admin(ana) t where t.invitados = 2;
  reset role; insert into _p values (329,'el panel ve la tarjeta y cuántos invitó','1',r);
end $$;

-- 041 · correcciones de la tarjeta (fallas de la auditoría)
do $$
declare
  c_admin text := (select jsonb_build_object('sub', auth_user_id, 'role', 'authenticated')::text from public.cliente where rol = 'admin' and auth_user_id is not null order by id limit 1);
  pres bigint; fr bigint; pad bigint; pad2 bigint; ami bigint; vie bigint; dup bigint; v bigint; v2 bigint; r text; cod text;
  u constant text := 'a0410000-0000-0000-0000-00000000000';
begin
  select presentacion_id, id into pres, fr from public.decant_frasco where cerrado_en is null order by id desc limit 1;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ((u||'1')::uuid, 'pad41@prueba.mx', now(), '{"nombre":"Paola Padrina","telefono":"3310410001"}');
  select id into pad from public.cliente where auth_user_id = (u||'1')::uuid;
  insert into public.cliente_invitacion (cliente_id, codigo) values (pad, 'PADRI041');

  -- 1. la invitación también vale con el enlace de la tienda
  insert into public.cliente (nombre, telefono) values ('Amigo Tienda', '3310410002') returning id into ami;
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  select codigo into cod from public.crear_enlace_cuenta(ami);
  reset role;
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
  values ((u||'2')::uuid, '523310410002', now(), jsonb_build_object('enlace', cod, 'invita', 'padri041'));
  select (padrino_id = pad)::text into r from public.cliente_padrino where cliente_id = ami;
  insert into _p values (330,'la invitación vale aunque abra su cuenta con el enlace de la tienda','true',r);

  insert into public.cliente (nombre, telefono) values ('Otra Padrina', '3310410003') returning id into pad2;
  insert into public.cliente (nombre, telefono) values ('Amigo Anotado', '3310410004') returning id into dup;
  set local role authenticated;
  perform public.guardar_padrino(dup, pad2);
  select codigo into cod from public.crear_enlace_cuenta(dup);
  reset role;
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
  values ((u||'3')::uuid, '523310410004', now(), jsonb_build_object('enlace', cod, 'invita', 'PADRI041'));
  select (padrino_id = pad2)::text into r from public.cliente_padrino where cliente_id = dup;
  insert into _p values (331,'si el panel ya anotó quién lo invitó, se respeta','true',r);

  -- 2. cambiar de teléfono no sirve para invitarse ni para otra bienvenida
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo) values (pad, pres, 'consultado', 500, 0);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u||'1', 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.cliente set telefono = '3310410009' where auth_user_id = (u||'1')::uuid;
  reset role;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ((u||'4')::uuid, 'pad41b@prueba.mx', now(), '{"nombre":"Paola Otra","telefono":"3310410001","invita":"PADRI041"}');
  select count(*)::text into r from public.cliente_padrino cp join public.cliente c on c.id = cp.cliente_id where c.auth_user_id = (u||'4')::uuid;
  insert into _p values (332,'nadie se invita solo con el teléfono que acaba de dejar','0',r);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u||'4', 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.mi_descuento_bienvenida()::text;
  reset role;
  insert into _p values (333,'ni repite el descuento de bienvenida','0',r);
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ((u||'5')::uuid, 'nuevo41@prueba.mx', now(), '{"nombre":"Nueva Clienta","telefono":"3310410005","invita":"PADRI041"}');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u||'5', 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.mi_descuento_bienvenida()::text;
  reset role;
  insert into _p values (334,'una clienta nueva sí tiene su bienvenida','0.10',r);
  set local role authenticated;
  update public.cliente set telefono = '3310410001' where auth_user_id = (u||'5')::uuid;
  reset role;
  select count(*)::text into r from public.cliente_padrino cp join public.cliente c on c.id = cp.cliente_id where c.auth_user_id = (u||'5')::uuid;
  insert into _p values (335,'la invitación se revisa también si cambia el teléfono después','0',r);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u||'2', 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin update public.cliente set telefono = '3310410008' where auth_user_id = (u||'2')::uuid; r := 'CAMBIO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (336,'quien entra con su teléfono no lo cambia desde la página','bloqueado',r);
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  update public.cliente set telefono = '3310410010' where id = pad2;
  reset role;
  select count(*)::text into r from privado.telefono_anterior where cliente_id = pad2;
  insert into _p values (337,'una corrección del panel no guarda el teléfono equivocado','0',r);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u||'1', 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform count(*) from privado.telefono_anterior; r := 'LEYO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  reset role;
  insert into _p values (338,'nadie lee los teléfonos anteriores','bloqueado',r);

  -- 3. un cliente viejo no cuenta como amigo nuevo al unir expedientes
  insert into public.cliente (nombre, telefono) values ('Vera Vieja', '3310410006') returning id into vie;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
  values (vie, pres, 'entregado', 50, 50, 5, fr, now() - interval '5 days');
  insert into public.cliente (nombre, telefono) values ('Vera Nueva', '3310410007') returning id into dup;
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  perform public.guardar_padrino(dup, pad);
  perform public.unir_clientes(dup, vie);
  reset role;
  select count(*)::text into r from public.cliente_padrino where cliente_id = vie;
  insert into _p values (339,'al unirse con su expediente viejo deja de ser amigo nuevo','0',r);

  -- 4. un regalo entregado no se pasa a otra persona
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id)
  values (pad, pres, 'entregado', 0, 0, 5, fr) returning id into v;
  insert into public.regalo_uso (pedido_id, numero, valor) values (v, 1, 50);
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id)
  values (pad2, pres, 'entregado', 50, 50, 5, fr) returning id into v2;
  set local role authenticated;
  begin update public.pedido set cliente_id = pad2 where id = v; r := 'MOVIO'; exception when raise_exception then r := 'bloqueado'; end;
  update public.pedido set cliente_id = vie where id = v2;
  reset role;
  insert into _p values (340,'un regalo entregado no se pasa a otro cliente','bloqueado',r);
  select (cliente_id = vie)::text into r from public.pedido where id = v2;
  insert into _p values (341,'una venta normal sí se pasa a otro cliente','true',r);
  insert into public.cliente (nombre, telefono) values ('Paola Repetida', '3310410011') returning id into dup;
  set local role authenticated;
  perform public.unir_clientes(pad, dup);
  reset role;
  select (cliente_id = dup)::text into r from public.pedido where id = v;
  insert into _p values (342,'unir expedientes sí se lleva el regalo','true',r);
end $$;

-- 042 · libro del Círculo, devoluciones y reintentos
do $$
declare
  c_admin text := (select jsonb_build_object('sub', auth_user_id, 'role', 'authenticated')::text from public.cliente where rol = 'admin' and auth_user_id is not null order by id limit 1);
  u constant text := 'a0420000-0000-0000-0000-00000000000';
  k constant uuid := 'b0420000-0000-0000-0000-000000000001';
  c_ana text := jsonb_build_object('sub', u||'1', 'role', 'authenticated')::text;
  pres bigint; fr bigint; ana bigint; ven bigint; dup bigint; pad bigint; v bigint; v2 bigint; i int; n0 int; n1 int; r text; j jsonb; j2 jsonb; x record;
begin
  set constraints all immediate;
  update privado.lealtad set arranque = now() - interval '2 years', compras_desde = now() - interval '2 years';
  select presentacion_id into pres from public.decant_frasco where cerrado_en is null order by id desc limit 1;
  update public.decant_frasco set cerrado_en = now() where presentacion_id = pres and cerrado_en is null;
  insert into public.decant_frasco (presentacion_id, ml_inicial, ml_restante, costo) values (pres, 200, 200, 1000) returning id into fr;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ((u||'1')::uuid, 'ana42@prueba.mx', now() - interval '90 days', '{"nombre":"Ana Libro","telefono":"3310420001"}'),
    ((u||'2')::uuid, 'ven42@prueba.mx', now() - interval '150 days', '{"nombre":"Vencida Libro","telefono":"3310420002"}');
  select id into ana from public.cliente where auth_user_id = (u||'1')::uuid;
  select id into ven from public.cliente where auth_user_id = (u||'2')::uuid;
  perform set_config('request.jwt.claims', c_admin, true);

  for i in 1..8 loop
    set local role authenticated;
    v := public.vender_decant(ana, pres, 5, 50, 0, 50, 'efectivo');
    reset role;
    if i = 1 then v2 := v; end if;
  end loop;
  insert into _p values (343,'cada venta se anota sola y el regalo queda ganado','1 disponible 50',
    concat_ws(' ', privado.circulo_saldo(ana), (select estado || ' ' || valor::int from public.circulo_recompensa where cliente_id = ana)));
  set local role authenticated;
  select * into x from public.circulo_comparar() where cliente_id = ana;
  reset role;
  insert into _p values (344,'el libro y la tarjeta coinciden','t 1 1 disponible $50 disponible $50', concat_ws(' ', x.coincide, x.sellos_tarjeta, x.sellos_libro, x.regalos_tarjeta, x.regalos_libro));
  select count(*) into n0 from public.circulo_movimiento;
  set local role authenticated;
  perform public.circulo_comparar();
  reset role;
  select count(*) into n1 from public.circulo_movimiento;
  insert into _p values (345,'ponerlo al día otra vez no anota nada','0', (n1 - n0)::text);

  -- devolver antes de usar el regalo: el regalo vuelve a ser sellos
  set local role authenticated;
  r := public.devolver_venta(v2, 'No le gustó')::int::text;
  r := r || ' ' || public.devolver_venta(v2, 'No le gustó')::int;
  reset role;
  insert into _p values (346,'devolver dos veces la misma venta la devuelve una vez','50 50 1 cancelado',
    concat_ws(' ', r, (select count(*) from public.pedido_devolucion where pedido_id = v2), (select estado from public.pedido where id = v2)));
  insert into _p values (347,'la devolución usa primero el sello que sobraba','0 disponible devolucion',
    concat_ws(' ', privado.circulo_saldo(ana), (select string_agg(estado, ',' order by id) from public.circulo_recompensa where cliente_id = ana),
      (select motivo from public.circulo_movimiento where cliente_id = ana and fuente = 'compra:' || v2 and cantidad < 0)));

  select max(id) into v from public.pedido where cliente_id = ana and estado = 'entregado';
  set local role authenticated;
  perform public.devolver_venta(v, 'Se equivocó de aroma');
  reset role;
  insert into _p values (360,'si ya no alcanza, el regalo sin usar vuelve a ser sellos','7 cancelada',
    concat_ws(' ', privado.circulo_saldo(ana), (select string_agg(estado, ',' order by id) from public.circulo_recompensa where cliente_id = ana)));

  -- con el regalo entregado, borrar una compra no lo mueve
  set local role authenticated;
  v := public.vender_decant(ana, pres, 5, 50, 0, 50, 'efectivo');
  v := public.usar_regalo(ana, pres, 5, 50);
  perform public.devolver_venta(v, 'Se derramó');
  reset role;
  insert into _p values (349,'si se devuelve el regalo, vuelve a estar disponible','disponible',
    (select estado from public.circulo_recompensa where cliente_id = ana and estado <> 'cancelada'));
  set local role authenticated;
  v := public.usar_regalo(ana, pres, 5, 50);
  reset role;
  select min(id) into v2 from public.pedido where cliente_id = ana and estado = 'entregado' and precio_pactado > 0;
  select privado.circulo_saldo(ana) into n0;
  set local role authenticated;
  perform public.borrar_venta_decant(v2);
  reset role;
  insert into _p values (348,'borrar una compra después del canje deja la deuda y no toca el regalo','-1 usada t',
    concat_ws(' ', privado.circulo_saldo(ana) - n0, (select r2.estado || ' ' || case when r2.pedido_id = v then 't' else 'f' end from public.circulo_recompensa r2 where r2.cliente_id = ana and r2.estado <> 'cancelada')));
  set local role authenticated;
  perform public.devolver_venta(v, 'No le gustó');
  reset role;
  insert into _p values (361,'devolver el regalo cuando ya faltaba un sello lo convierte en sellos','7 0',
    concat_ws(' ', privado.circulo_saldo(ana), (select count(*) from public.circulo_recompensa where cliente_id = ana and estado <> 'cancelada')));

  -- un regalo vencido no revive rehaciendo una venta
  for i in 1..7 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, decant_frasco_id, creado_en)
    values (ven, pres, 'comprado', 50, 50, 5, fr, now() - interval '100 days') returning id into v;
    alter table public.pedido disable trigger circulo_al_cambiar;
    update public.pedido set estado = 'entregado' where id = v;
    alter table public.pedido enable trigger circulo_al_cambiar;
    update public.pedido_evento set creado_en = now() - interval '100 days' where pedido_id = v;
    perform privado.circulo_avisar(ven);
  end loop;
  set local role authenticated;
  perform public.borrar_venta_decant(v);
  perform public.vender_decant(ven, pres, 5, 50, 0, 50, 'efectivo');
  reset role;
  insert into _p values (350,'un regalo vencido no revive al rehacer una venta','0 1 t',
    concat_ws(' ', privado.circulo_saldo(ven), (select count(*) || ' ' || bool_and(vence_en < now())::text::char(1) from public.circulo_recompensa where cliente_id = ven)));

  -- unir expedientes se lleva el libro
  insert into public.cliente (nombre, telefono) values ('Ana Repetida', '3310420003') returning id into dup;
  select privado.circulo_saldo(ana) into n0;
  -- como en la vida real: el libro se actualiza al terminar la operación
  set constraints all deferred;
  set local role authenticated;
  perform public.unir_clientes(ana, dup);
  reset role;
  set constraints all immediate;
  insert into _p values (351,'al unir expedientes el libro pasa completo', n0 || ' 0',
    concat_ws(' ', privado.circulo_saldo(dup), (select count(*) from public.circulo_movimiento where cliente_id = ana)));

  -- primera compra de un amigo
  insert into public.cliente (nombre, telefono) values ('Amiga Libro', '3310420004') returning id into pad;
  set local role authenticated;
  perform public.guardar_padrino(pad, dup);
  perform public.vender_decant(pad, pres, 5, 50, 0, 50, 'efectivo');
  perform public.vender_decant(pad, pres, 5, 50, 0, 50, 'efectivo');
  reset role;
  insert into _p values (352,'la primera compra de una amiga anota un sello a quien la invitó','1', (select sum(cantidad)::text from public.circulo_movimiento where cliente_id = dup and motivo = 'amigo'));

  -- nadie edita el libro ni escribe en él por la API
  begin update public.circulo_movimiento set cantidad = 5 where cliente_id = dup; r := 'EDITO'; exception when raise_exception then r := 'bloqueado'; end;
  begin delete from public.circulo_movimiento where cliente_id = dup; r := r || ' BORRO'; exception when raise_exception then r := r || ' bloqueado'; end;
  insert into _p values (353,'el libro no se edita ni se borra','bloqueado bloqueado',r);
  r := '';
  set local role authenticated;
  begin insert into public.circulo_movimiento (cliente_id, motivo, cantidad, fecha, clave) values (dup, 'compra', 5, now(), 'x'); r := 'ANOTO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  begin insert into public.pedido_devolucion (pedido_id, motivo, reembolso) values (v, 'nada', 0); r := r || ' ANOTO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (354,'ni un administrador escribe directo','bloqueado bloqueado',r);
  perform set_config('request.jwt.claims', c_ana, true);
  set local role authenticated;
  select concat_ws(' ', (select count(*) from public.circulo_movimiento), (select count(*) from public.circulo_recompensa), (select count(*) from public.pedido_devolucion)) into r;
  begin perform public.circulo_comparar(); r := r || ' LEYO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  begin perform public.devolver_venta(v, 'quiero'); r := r || ' DEVOLVIO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  begin perform public.registrar_una_vez(k, 'registrar_pago', '{}'); r := r || ' COBRO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (355,'una clienta no lee el libro ni devuelve ni cobra','0 0 0 bloqueado bloqueado bloqueado',r);
  perform set_config('request.jwt.claims', c_admin, true);

  -- reintentos
  j := jsonb_build_object('p_cliente_id', dup, 'p_presentacion_id', pres, 'p_ml', 5, 'p_precio_lista', 50, 'p_pago', 40, 'p_forma', 'efectivo');
  set local role authenticated;
  begin perform public.registrar_una_vez(k, 'vender_decant', j); r := 'VENDIO'; exception when raise_exception then r := 'bloqueado'; end;
  j := j || '{"p_pago": 50}';
  j2 := public.registrar_una_vez(k, 'vender_decant', j);
  r := r || ' ' || (j2 = public.registrar_una_vez(k, 'vender_decant', j));
  begin perform public.registrar_una_vez(k, 'vender_decant', j || '{"p_ml": 10}'); r := r || ' VENDIO'; exception when raise_exception then r := r || ' bloqueado'; end;
  begin perform public.registrar_una_vez(gen_random_uuid(), 'borrar_cliente', '{}'); r := r || ' CORRIO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (356,'un cobro repetido devuelve la misma venta y uno fallido se puede reintentar','bloqueado true bloqueado bloqueado',r);

  -- transición y botella
  set local role authenticated;
  begin update public.pedido set estado = 'cancelado' where id = (j2#>>'{}')::bigint; r := 'CANCELO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (357,'una venta entregada no se cancela escribiendo en la tabla','bloqueado',r);
  insert into public.existencia (presentacion_id, piezas) values (pres, 5) on conflict (presentacion_id) do update set piezas = 5;
  set local role authenticated;
  v := public.crear_pedido_admin(dup, pres, 5000, 0, 5000, 'efectivo', true);
  perform public.devolver_venta(v, 'Se arrepintió', true);
  reset role;
  insert into _p values (358,'la botella devuelta regresa al inventario','5 cancelado',
    concat_ws(' ', (select piezas from public.existencia where presentacion_id = pres), (select estado from public.pedido where id = v)));
  select count(*)::text into r from privado.circulo_pendiente where error is not null;
  insert into _p values (359,'ninguna venta dejó errores en el libro','0',r);
end $$;

-- ------------------------------------------------------------- 044 boletos correctos
do $$
declare beto bigint; pf bigint; rf bigint; r2 bigint; rp bigint; v1 bigint; v2 bigint; v3 bigint; v4 bigint; d1 bigint; r text; j jsonb; n int; i int;
        c_admin text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
        c_beto  text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
begin
  -- las rifas que dejaron abiertas las pruebas anteriores (todo termina en rollback)
  update public.rifa set estado = 'cancelada', cancelacion_motivo = 'prueba' where automatica is not null and estado = 'abierta';
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select pr.id into pf from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado and pe.tipo <> 'Body mist' order by pr.id limit 1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'consultado', 1000) returning id into v1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'comprado', 1000) returning id into v2;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'entregado', 1000) returning id into v3;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'entregado', 1000) returning id into v4;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (beto, pf, 'entregado', 60, 5) returning id into d1;

  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  rf := public.guardar_rifa(null, 'Rifa 044', 'Perfume', null, 0, 0, 20, null, null, 'frasco');
  perform public.boleto_por_venta(v1);
  perform public.boleto_por_venta(v2);
  update public.pedido set estado = 'cancelado' where id = v1;
  reset role;
  insert into _p values (410,'cancelar el pedido quita su boleto y deja escrito por qué','0 Se canceló el pedido #' || v1,
    (select count(*) from public.rifa_boleto where pedido_id = v1) || ' ' ||
    (select motivo from public.rifa_evento where rifa_id = rf and tipo = 'liberado'));

  -- solo queda el de una compra sin entregar: nadie participa todavía
  set local role authenticated;
  begin perform public.sortear_rifa(rf); r := 'SORTEO'; exception when raise_exception then r := 'bloqueado'; end;
  begin perform public.sortear_rifa(rf, 2); r := r || ' SORTEO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (411,'una compra sin entregar no gana, ni al azar ni a mano','bloqueado bloqueado',r);

  -- el cliente no quiso
  set local role authenticated;
  n := public.marcar_sin_rifa(array[v4]);
  r := n || ' ' || (public.boleto_por_venta(v4)->>'motivo');
  perform public.marcar_sin_rifa(array[v4], false);
  r := r || ' ' || (public.boleto_por_venta(v4)->>'motivo');
  perform public.marcar_sin_rifa(array[v4]);
  reset role;
  r := r || ' ' || (select count(*) from public.rifa_boleto where pedido_id = v4);
  insert into _p values (412,'quien no quiso participar no recibe boleto, y si lo tenía se libera','1 no_participa boleto 0',r);

  -- gana la entregada aunque se deba (precio 1000, anticipo 0)
  set local role authenticated;
  perform public.boleto_por_venta(v3);
  n := public.sortear_rifa(rf);
  reset role;
  insert into _p values (413,'la entregada participa aunque se deba','true',
    (select (pedido_id = v3)::text from public.rifa_boleto where rifa_id = rf and numero = n));

  -- ya sorteada: cancelar no mueve sus boletos
  set local role authenticated;
  update public.pedido set estado = 'cancelado' where id = v2;
  reset role;
  insert into _p values (414,'en una rifa sorteada, cancelar no quita boletos','1',(select count(*)::text from public.rifa_boleto where pedido_id = v2));

  -- una venta que ya dio boleto en otra rifa
  set local role authenticated;
  r2 := public.guardar_rifa(null, 'Rifa 044 b', 'Perfume', null, 0, 0, 20, null, null, 'frasco');
  j := public.boleto_por_venta(v3);
  perform public.devolver_venta(v3, 'No le gustó');
  reset role;
  insert into _p values (415,'una venta no da dos boletos en dos rifas','ya_participo',j->>'motivo');
  insert into _p values (416,'devolver una venta tampoco mueve una rifa sorteada','1',(select count(*)::text from public.rifa_boleto where pedido_id = v3));

  -- deshacer un decant
  set local role authenticated;
  rp := public.guardar_rifa(null, 'Rifa 044 decants', 'Decant', null, 0, 0, 20, null, null, 'decant');
  perform public.boleto_por_venta(d1);
  perform public.borrar_venta_decant(d1);
  reset role;
  insert into _p values (417,'deshacer un decant quita su boleto','0 Se borró la venta #' || d1,
    (select count(*) from public.rifa_boleto where rifa_id = rp) || ' ' || (select motivo from public.rifa_evento where rifa_id = rp and tipo = 'liberado'));

  -- la bitácora de una rifa de boletos vendidos
  set local role authenticated;
  delete from public.rifa where id = rp;
  rp := public.guardar_rifa(null, 'Rifa 044 venta', 'Perfume', null, 100, 50, 10);
  reset role; -- directo en la tabla: la bitácora también lo anota
  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono) values (rp, 1, 'Ana', '3312345678');
  update public.rifa_boleto set pagado = true where rifa_id = rp and numero = 1;
  update public.rifa_boleto set pagado = false where rifa_id = rp and numero = 1;
  delete from public.rifa_boleto where rifa_id = rp and numero = 1;
  set local role authenticated;
  delete from public.rifa where id = rp;
  reset role;
  insert into _p values (418,'cada paso queda en la bitácora, aunque se borre la rifa','creada apartado cobrado pago_quitado liberado borrada true',
    (select string_agg(tipo, ' ' order by id) || ' ' || bool_and(hecho_por = 'cccccccc-0000-0000-0000-000000000003') from public.rifa_evento where rifa_id = rp));
  insert into _p values (419,'el motivo de una cancelación no se pega a lo que sigue','0',
    (select count(*)::text from public.rifa_evento where rifa_id = rp and motivo is not null));

  -- nadie edita la bitácora
  set local role authenticated;
  begin insert into public.rifa_evento (rifa_id, tipo) values (rf, 'creada'); r := 'ESCRIBIO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  begin update public.rifa_evento set motivo = 'x' where rifa_id = rf; r := r || ' CAMBIO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  begin delete from public.rifa_evento where rifa_id = rf; r := r || ' BORRO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  reset role;
  begin update public.rifa_evento set motivo = 'x' where rifa_id = rf; r := r || ' CAMBIO'; exception when raise_exception then r := r || ' bloqueado'; end;
  insert into _p values (420,'nadie escribe, cambia ni borra la bitácora','bloqueado bloqueado bloqueado bloqueado',r);

  set local role authenticated;
  begin perform public.apartar_boletos(r2, array[5], 'Ana', '123'); r := 'APARTO'; exception when check_violation then r := 'bloqueado'; end;
  reset role;
  insert into _p values (421,'un boleto con teléfono de 3 dígitos','bloqueado',r);

  -- un cliente y un anónimo
  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  select count(*) into n from public.rifa_evento;
  begin perform public.marcar_sin_rifa(array[v4]); r := n || ' MARCO'; exception when insufficient_privilege then r := n || ' bloqueado'; end;
  reset role;
  insert into _p values (422,'un cliente no lee la bitácora ni decide quién participa','0 bloqueado',r);
  set local role anon;
  begin select count(*) into n from public.rifa_evento; r := 'LEYO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  begin perform public.marcar_sin_rifa(array[v4]); r := r || ' MARCO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (423,'un anónimo tampoco','bloqueado bloqueado',r);

  -- el cliente cancela su propia solicitud en la página
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'consultado', 1000) returning id into v1;
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  perform public.boleto_por_venta(v1);
  reset role;
  select count(*) into i from public.rifa_boleto where pedido_id = v1;
  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  perform public.cancelar_mi_pedido(v1);
  reset role;
  insert into _p values (424,'si el cliente cancela en la página, su boleto también se libera','1 0',
    i || ' ' || (select count(*) from public.rifa_boleto where pedido_id = v1));
  update public.rifa set estado = 'cancelada', cancelacion_motivo = 'prueba' where id in (rf, r2) and estado = 'abierta';
end $$;

-- ------------------------------------------------------------- 045 sorteo con acta
do $$
declare beto bigint; pf bigint; rf bigint; r2 bigint; rv bigint; v1 bigint; v2 bigint; v3 bigint; r text; j jsonb; n int; a public.rifa_sorteo; nums text;
        c_admin text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated","email":"admin@prueba.mx"}';
        c_beto  text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
begin
  update public.rifa set estado = 'cancelada', cancelacion_motivo = 'prueba' where automatica is not null and estado = 'abierta';
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select pr.id into pf from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id
   where pe.publicado and pe.tipo <> 'Body mist' order by pr.id limit 1;

  -- rifa que se vende: tres pagados y uno sin pagar
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  rv := public.guardar_rifa(null, 'Rifa 045', 'Khamrah', null, 100, 50, 10);
  n := public.apartar_boletos(rv, array[2,5,5,9], 'Ana', '3312345678', true);
  perform public.apartar_boletos(rv, array[7], ' Luis ', '');
  begin perform public.apartar_boletos(rv, array[1,5], 'Eva'); r := 'APARTO'; exception when raise_exception then r := sqlerrm; end;
  reset role;
  insert into _p values (430,'apartar varios: todos o ninguno, y dice cuál estaba ocupado','3 Ya estaba apartado: 5. Recarga y elige otros. 4',
    n || ' ' || r || ' ' || (select count(*) from public.rifa_boleto where rifa_id = rv));
  set local role authenticated;
  begin perform public.apartar_boletos(rv, array[11], 'Eva'); r := 'APARTO'; exception when raise_exception then r := 'bloqueado'; end;
  begin perform public.apartar_boletos(rv, array[]::integer[], 'Eva'); r := r || ' APARTO'; exception when raise_exception then r := r || ' bloqueado'; end;
  begin perform public.apartar_boletos(rv, array[1], '  '); r := r || ' APARTO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (431,'fuera del rango, sin números o sin nombre','bloqueado bloqueado bloqueado',r);

  -- un pagado no se libera, ni por la función ni directo en la tabla
  set local role authenticated;
  begin perform public.liberar_boletos(rv, array[2,7], 'Ya no quiso'); r := 'LIBERO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  begin delete from public.rifa_boleto where rifa_id = rv and numero = 2; r := r || ' LIBERO'; exception when raise_exception then r := r || ' bloqueado'; end;
  set local role authenticated;
  begin perform public.cobrar_boletos(rv, array[2], false, ' '); r := r || ' QUITO'; exception when raise_exception then r := r || ' bloqueado'; end;
  begin perform public.liberar_boletos(rv, array[7], null); r := r || ' LIBERO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (432,'un pagado no se libera, y quitar pago o liberar pide motivo','bloqueado bloqueado bloqueado bloqueado 4',
    r || ' ' || (select count(*) from public.rifa_boleto where rifa_id = rv));
  set local role authenticated;
  perform public.cobrar_boletos(rv, array[2], false, 'Transferencia rechazada');
  perform public.liberar_boletos(rv, array[2], 'Ya no quiso');
  perform public.cobrar_boletos(rv, array[9], true);
  begin perform public.cobrar_boletos(rv, array[9,10], true); r := 'COBRO'; exception when raise_exception then r := 'bloqueado'; end;
  reset role;
  insert into _p values (433,'con motivo sí, y queda escrito; cobrar uno libre no','pago_quitado:Transferencia rechazada liberado:Ya no quiso bloqueado',
    (select string_agg(tipo || ':' || motivo, ' ' order by id) from public.rifa_evento where rifa_id = rv and motivo is not null) || ' ' || r);

  -- con boletos no se borra; abierta no se archiva
  set local role authenticated;
  begin delete from public.rifa where id = rv; r := 'BORRO'; exception when raise_exception then r := 'bloqueado'; end;
  begin perform public.archivar_rifa(rv); r := r || ' ARCHIVO'; exception when raise_exception then r := r || ' bloqueado'; end;
  begin perform public.sortear_rifa(rv, 5); r := r || ' SORTEO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (434,'no se borra con boletos, no se archiva abierta y un número de fuera pide de dónde salió','bloqueado bloqueado bloqueado',r);

  -- al azar: el acta dice todo y la cuenta se puede repetir
  set local role authenticated;
  n := public.sortear_rifa(rv);
  select * into a from public.rifa_sorteo where rifa_id = rv;
  reset role;
  insert into _p values (435,'el acta guarda cómo, quién, participantes y los que no entraron','azar Ana true [5, 9] 7:sin_pagar admin@prueba.mx true',
    concat_ws(' ', a.modalidad, a.ganador_nombre, (a.numero = n)::text, jsonb_path_query_array(a.participantes, '$[*].numero'),
      (a.fuera->0->>'numero') || ':' || (a.fuera->0->>'motivo'), a.hecho_por_correo, (a.hecho_por = 'cccccccc-0000-0000-0000-000000000003')::text));
  nums := '5,9';
  insert into _p values (436,'repetir la cuenta con la semilla da el mismo ganador','true',
    ((array[5,9])[(('x' || substr(encode(sha256(convert_to(a.semilla || '|' || nums, 'UTF8')), 'hex'), 1, 15))::bit(60)::bigint % 2 + 1)::int] = n)::text);
  select count(distinct privado.lugar_ganador(i::text, nums, 7)) || ' ' || min(privado.lugar_ganador(i::text, nums, 7)) || ' ' || max(privado.lugar_ganador(i::text, nums, 7))
         || ' ' || (select (min(c) > 800 and max(c) < 1200)::text from (select count(*) c from generate_series(1, 7000) k group by privado.lugar_ganador(k::text, nums, 7)) z)
    into r from generate_series(1, 7000) i;
  insert into _p values (437,'todos los lugares pueden ganar, parejo','7 1 7 true',r);

  set local role authenticated;
  begin update public.rifa_sorteo set numero = 1 where rifa_id = rv; r := 'CAMBIO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  begin insert into public.rifa_sorteo (rifa_id, modalidad, numero, ganador_nombre, premio, rifa_nombre, boletos, participantes, semilla) values (rv, 'azar', 1, 'X', 'X', 'X', 10, '[]', 'x'); r := r || ' ESCRIBIO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  begin perform public.sortear_rifa(rv); r := r || ' SORTEO'; exception when raise_exception then r := r || ' bloqueado'; end;
  begin perform public.apartar_boletos(rv, array[1], 'Tarde'); r := r || ' APARTO'; exception when raise_exception then r := r || ' bloqueado'; end;
  begin insert into public.rifa_boleto (rifa_id, numero, nombre) values (rv, 1, 'Tarde'); r := r || ' APARTO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  begin delete from public.rifa where id = rv; r := r || ' BORRO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  begin delete from public.rifa_sorteo where rifa_id = rv; r := r || ' BORRO'; exception when raise_exception then r := r || ' bloqueado'; end;
  insert into _p values (438,'tras el sorteo nada se cambia, repite ni borra','bloqueado bloqueado bloqueado bloqueado bloqueado bloqueado bloqueado',r);

  set local role authenticated;
  perform public.archivar_rifa(rv);
  select (archivada_en is not null)::text into r from public.rifa where id = rv;
  perform public.archivar_rifa(rv, false);
  select r || ' ' || (archivada_en is null)::text into r from public.rifa where id = rv;
  reset role;
  insert into _p values (439,'una sorteada se archiva y se regresa','true true',r);

  -- automática: venta sin boleto, cancelar la rifa y volver a entrar
  set local role authenticated;
  rf := public.guardar_rifa(null, 'Rifa 045 a', 'Perfume', null, 0, 0, 20, null, null, 'frasco');
  reset role;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'entregado', 1000) returning id into v1;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'entregado', 1000) returning id into v2;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (beto, pf, 'comprado', 1000) returning id into v3;
  update public.rifa set creada_en = now() - interval '1 minute' where id = rf;
  -- las demás entregadas de estas pruebas comparten la hora: solo cuenta lo que cambia
  set local role authenticated;
  select ventas into n from public.ventas_sin_boleto() where rifa_id = rf;
  perform public.boleto_por_venta(v1);
  r := (n - (select ventas from public.ventas_sin_boleto() where rifa_id = rf))::text;
  perform public.boleto_por_venta(v3);
  r := r || ' ' || (n - (select ventas from public.ventas_sin_boleto() where rifa_id = rf));
  perform public.marcar_sin_rifa(array[v2]);
  r := r || ' ' || (n - (select ventas from public.ventas_sin_boleto() where rifa_id = rf));
  reset role;
  insert into _p values (440,'ventas sin boleto baja al darlo o si no quiso; la no entregada no cuenta','1 1 2',r);

  set local role authenticated;
  begin perform public.cobrar_boletos(rf, array[1], false, 'por error'); r := 'QUITO'; exception when raise_exception then r := 'bloqueado'; end;
  begin perform public.cancelar_rifa(rf, ''); r := r || ' CANCELO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (441,'un boleto gratis no tiene pago que quitar; cancelar pide motivo','bloqueado bloqueado',r);

  set local role authenticated;
  perform public.cancelar_rifa(rf, 'Cambió el premio');
  begin perform public.sortear_rifa(rf); r := 'SORTEO'; exception when raise_exception then r := 'bloqueado'; end;
  r2 := public.guardar_rifa(null, 'Rifa 045 b', 'Perfume', null, 0, 0, 20, null, null, 'frasco');
  j := public.boleto_por_venta(v1);
  reset role;
  insert into _p values (442,'cancelada conserva sus boletos, no se sortea y sus ventas entran a la nueva','2 bloqueado boleto cancelada:Cambió el premio',
    (select count(*) from public.rifa_boleto where rifa_id = rf) || ' ' || r || ' ' || (j->>'motivo') || ' ' ||
    (select string_agg(tipo || ':' || motivo, ' ') from public.rifa_evento where rifa_id = rf and motivo is not null));

  -- sorteo por fuera, y borrar después la venta que ganó
  set local role authenticated;
  n := public.sortear_rifa(r2, (j->>'numero')::int, 'Lotería Nacional del 24 de diciembre');
  reset role;
  delete from public.pedido where id = v1;
  insert into _p values (443,'el número de fuera guarda de dónde salió, y el acta sobrevive a la venta','externo Lotería Nacional del 24 de diciembre true 1',
    (select concat_ws(' ', modalidad, evidencia, (semilla is null)::text) from public.rifa_sorteo where rifa_id = r2) || ' ' ||
    (select count(*) from public.rifa_boleto where rifa_id = r2 and pedido_id is null));

  -- una vacía sí se borra
  set local role authenticated;
  rf := public.guardar_rifa(null, 'Rifa vacía', 'Perfume', null, 0, 50, 10);
  delete from public.rifa where id = rf;
  get diagnostics n = row_count;
  reset role;
  insert into _p values (444,'una rifa abierta y sin boletos sí se borra','1',n::text);

  -- un cliente y un anónimo
  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  select count(*)::text into r from public.rifa_sorteo;
  begin perform public.apartar_boletos(rv, array[1], 'Beto'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.cobrar_boletos(rv, array[7]); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.liberar_boletos(rv, array[7], 'xxx'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.cancelar_rifa(rv, 'xxx'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.archivar_rifa(rv); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.sortear_rifa(rv); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.ventas_sin_boleto(); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  insert into _p values (445,'un cliente no lee actas ni mueve rifas','0 no no no no no no no',r);
  set local role anon;
  begin select count(*)::text into r from public.rifa_sorteo; r := 'LEYO'; exception when insufficient_privilege then r := 'no'; end;
  begin perform public.apartar_boletos(rv, array[1], 'X'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.sortear_rifa(rv); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.ventas_sin_boleto(); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  insert into _p values (446,'un anónimo tampoco','no no no no',r);
end $$;

-- ===== FAMILIAS DE AROMA (047) =====
do $$
declare
  c_jorge text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
  c_beto  text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
  pv bigint; oc bigint; na bigint; nb bigint; nc bigint; r text; n int; d jsonb;
begin
  reset role;
  insert into _p values (470,'once familias y ninguna subfamilia dentro de otra','11 0',
    (select count(*) from public.familia_aroma where padre is null) || ' ' ||
    (select count(*) from public.familia_aroma h join public.familia_aroma f on f.clave = h.padre where f.padre is not null));
  -- en una base vacía no hay notas todavía
  insert into public.nota (nombre, familia_aroma) values ('vainilla','vainilla'), ('cítrico','citrico'), ('fresco',null)
    on conflict (nombre) do nothing;

  perform set_config('request.jwt.claims', c_jorge, true);
  select id into na from public.nota where nombre = 'vainilla';
  select id into nb from public.nota where nombre = 'cítrico';
  select id into nc from public.nota where nombre = 'fresco';
  set local role authenticated;
  d := jsonb_build_object('marca','Marca Aroma','nombre','Perfume Aroma','tipo','EDP',
    'genero_id',(select id from public.genero limit 1),'categoria_id',(select id from public.categoria limit 1),
    'publicado',true,'presentaciones',jsonb_build_array(jsonb_build_object('ml',100,'precio_venta',900,'costo',400)),
    'notas',jsonb_build_array(na, nb));
  pv := public.guardar_perfume(d);
  oc := public.guardar_perfume(d || '{"nombre":"Perfume Aroma Oculto","publicado":false}');
  update public.perfume_nota set fuerza = 1, fuente = 'https://ejemplo.mx/aroma' where perfume_id = pv and nota_id = na;
  -- editar en el panel: quita una nota, agrega otra y conserva la que sigue
  perform public.guardar_perfume(d || jsonb_build_object('id', pv, 'notas', jsonb_build_array(na, nc),
    'presentaciones', (select jsonb_agg(jsonb_build_object('id',id,'ml',ml,'precio_venta',precio_venta,'costo',400)) from public.presentacion where perfume_id = pv)));
  reset role;
  insert into _p values (471,'editar un perfume conserva la fuerza y la fuente de sus notas','fresco - | vainilla 1',
    (select string_agg(concat_ws(' ', no.nombre, coalesce(pn.fuerza::text, '-')), ' | ' order by no.nombre)
     from public.perfume_nota pn join public.nota no on no.id = pn.nota_id
     where pn.perfume_id = pv and (pn.fuente is null) = (pn.fuerza is null)));

  set local role authenticated;
  insert into public.perfume_familia_manual (perfume_id, familia, papel) values (pv,'cuero','principal'), (oc,'cuero','principal');
  begin insert into public.perfume_familia_manual (perfume_id, familia, papel) values (pv,'ambar','principal'); r := 'DOS';
  exception when unique_violation then r := 'una'; end;
  reset role;
  insert into _p values (472,'un perfume tiene una sola familia principal','una',r);

  set local role anon;
  select concat_ws(' ', c.familias_manual #>> '{0,clave}', c.familias_manual #>> '{0,papel}',
    (select concat_ws(' ', x->>'fuerza', x->>'aroma', x->>'subaroma') from json_array_elements(c.notas) x where x->>'nota' = 'vainilla'))
    into r from public.catalogo_publico c where c.id = pv;
  select count(*) into n from public.perfume_familia_manual where perfume_id in (pv, oc);
  reset role;
  insert into _p values (473,'el catálogo público trae fuerza, familia y corrección','cuero principal 1 gourmand vainilla',r);
  insert into _p values (474,'un anónimo no ve la corrección de un perfume oculto','1',n::text);

  set local role anon;
  begin insert into public.familia_aroma (clave, nombre) values ('x','X'); r := 'PUDO'; exception when insufficient_privilege then r := 'no'; end;
  begin delete from public.perfume_familia_manual where true; r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  begin insert into public.familia_aroma (clave, nombre) values ('x','X'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin insert into public.perfume_familia_manual (perfume_id, familia, papel) values (pv,'ambar','secundaria'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  delete from public.perfume_familia_manual where true; get diagnostics n = row_count; r := r || ' ' || n;
  update public.perfume_nota set fuerza = 9 where true; get diagnostics n = row_count; r := r || ' ' || n;
  reset role;
  insert into _p values (475,'ni un anónimo ni un cliente cambian familias, correcciones o fuerza','no no no no 0 0',r);
end $$;

-- ------------------------------------------------------------- 048 seguimiento del ganador
do $$
declare rv bigint; r text; f timestamptz; ped bigint; ra bigint; rc bigint;
        c_admin text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
        c_beto  text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
begin
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  rv := public.guardar_rifa(null, 'Rifa 048', 'Khamrah', null, 100, 50, 10);
  perform public.apartar_boletos(rv, array[1], 'Ana', '3312345678', true);
  begin perform public.marcar_ganador(rv, 'avisado'); r := 'MARCO'; exception when raise_exception then r := 'bloqueado'; end;
  perform public.sortear_rifa(rv);
  begin perform public.marcar_ganador(rv, 'otra cosa'); r := r || ' MARCO'; exception when raise_exception then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (450,'sin ganador no hay a quién avisar, y un paso desconocido no pasa','bloqueado bloqueado',r);
  set local role authenticated;
  perform public.marcar_ganador(rv, 'avisado');
  perform public.marcar_ganador(rv, 'entregado');
  select ganador_avisado_en into f from public.rifa where id = rv;
  perform public.marcar_ganador(rv, 'avisado');
  perform public.marcar_ganador(rv, 'entregado', false);
  reset role;
  insert into _p values (451,'avisado y entregado se marcan y se quitan, y todo queda en la bitácora','true true ganador_avisado premio_entregado entrega_quitada',
    (select concat_ws(' ', (ganador_avisado_en = f)::text, (premio_entregado_en is null)::text) from public.rifa where id = rv) || ' ' ||
    (select string_agg(tipo, ' ' order by id) from public.rifa_evento where rifa_id = rv and tipo in ('ganador_avisado', 'aviso_quitado', 'premio_entregado', 'entrega_quitada', 'editada')));

  -- ni el admin escribe directo en los boletos
  set local role authenticated;
  begin insert into public.rifa_boleto (rifa_id, numero, nombre) values (rv, 2, 'X'); r := 'ESCRIBIO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  begin update public.rifa_boleto set nombre = 'X' where rifa_id = rv; r := r || ' CAMBIO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  begin delete from public.rifa_boleto where rifa_id = rv; r := r || ' BORRO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  select r || ' ' || count(*) into r from public.rifa_boleto where rifa_id = rv;
  reset role;
  insert into _p values (452,'los boletos se leen, pero solo se escriben por sus funciones','bloqueado bloqueado bloqueado 1',r);

  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  begin perform public.marcar_ganador(rv, 'avisado', false); r := 'MARCO'; exception when insufficient_privilege then r := 'bloqueado'; end;
  begin perform public.renombrar_boletos(array[1::bigint], 'X'); r := r || ' RENOMBRO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  reset role;
  set local role anon;
  begin perform public.marcar_ganador(rv, 'avisado', false); r := r || ' MARCO'; exception when insufficient_privilege then r := r || ' bloqueado'; end;
  reset role;
  insert into _p values (453,'un cliente o un anónimo no marcan al ganador ni renombran boletos','bloqueado bloqueado bloqueado',r);

  -- cambiar el cliente de una venta: solo mueve los boletos de rifas abiertas
  select id into ped from public.pedido where estado <> 'cancelado' and not exists (select 1 from public.rifa_boleto b where b.pedido_id = pedido.id) order by id limit 1;
  insert into public.rifa (nombre, premio, precio_boleto, boletos) values ('Rifa 048 abierta', 'Khamrah', 50, 10) returning id into ra;
  insert into public.rifa (nombre, premio, precio_boleto, boletos) values ('Rifa 048 cancelada', 'Khamrah', 50, 10) returning id into rc;
  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado, pedido_id) values (rc, 1, 'Ana', '3312345678', true, ped);
  perform set_config('request.jwt.claims', c_admin, true);
  set local role authenticated;
  perform public.cancelar_rifa(rc, 'Prueba');
  reset role;
  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado, pedido_id) values (ra, 1, 'Ana', '3312345678', true, ped), (ra, 2, 'Otra', null, true, null);
  set local role authenticated;
  r := public.renombrar_boletos(array[ped], '  Eva Mora ', '')::text || ' ' || public.renombrar_boletos(array[-1::bigint], 'Eva')::text;
  reset role;
  insert into _p values (454,'cambiar el cliente renombra sus boletos abiertos y nada más','1 0 Eva Mora -, Otra -, Ana 3312345678', r || ' ' ||
    (select string_agg(nombre || ' ' || coalesce(telefono, '-'), ', ' order by rifa_id = rc, numero) from public.rifa_boleto where rifa_id in (ra, rc)));
end $$;

-- ------------------------------------------------------------- 049 participantes y mensajes
do $$
declare rv bigint; rg bigint; r text; ca bigint; cb bigint; m bigint; m2 bigint; ped bigint; n int;
        c_admin text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
        c_beto  text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
begin
  reset role;
  perform set_config('request.jwt.claims', c_admin, true);
  insert into public.cliente (nombre, telefono) values ('Lola Cuarenta', '3390000001') returning id into ca;
  insert into public.cliente (nombre, telefono) values ('Lola C.', '3390000002') returning id into cb;
  set local role authenticated;
  rv := public.guardar_rifa(null, 'Rifa 049', 'Khamrah', null, 100, 50, 10);
  perform public.apartar_boletos(rv, array[1, 2], 'Lola', '3390000001', true);
  perform public.apartar_boletos(rv, array[3], 'Sin liga', '3390000009');
  reset role;
  select id into ped from public.pedido where estado <> 'cancelado' and not exists (select 1 from public.rifa_boleto b where b.pedido_id = pedido.id) order by id limit 1;
  insert into public.rifa_boleto (rifa_id, numero, nombre, pagado, pedido_id) values (rv, 4, 'De venta', true, ped);
  insert into _p values (480,'la base no liga sola aunque el WhatsApp coincida','0', (select count(cliente_id)::text from public.rifa_boleto where rifa_id = rv));

  set local role authenticated;
  r := public.ligar_boletos(rv, array[1, 2], ca)::text;
  begin perform public.ligar_boletos(rv, array[3, 4], ca); r := r || ' LIGO'; exception when raise_exception then r := r || ' venta no'; end;
  begin perform public.ligar_boletos(rv, array[3], -1); r := r || ' LIGO'; exception when raise_exception then r := r || ' cliente no'; end;
  reset role;
  insert into _p values (481,'se liga un boleto a mano; uno de venta o a un cliente que no existe, no','2 venta no cliente no', r);

  -- preparar no es enviar; repetir no duplica
  set local role authenticated;
  m := public.preparar_mensaje(rv, 'confirmacion', '3390000001', 'Hola');
  m2 := public.preparar_mensaje(rv, 'confirmacion', '3390000001', 'Hola otra vez');
  reset role;
  select (m = m2)::text || ' ' || estado || ' ' || (enviado_en is null)::text || ' ' || texto || ' ' || (cliente_id = ca)::text into r from public.mensaje where id = m;
  insert into _p values (482,'preparar dos veces deja un solo mensaje, preparado y sin hora de envío','true preparado true Hola otra vez true', r);

  set local role authenticated;
  perform public.marcar_mensaje(m, 'enviado');
  begin perform public.marcar_mensaje(m, 'descartado'); r := 'DESCARTO'; exception when raise_exception then r := 'no'; end;
  m2 := public.preparar_mensaje(rv, 'confirmacion', '3390000001', 'Segundo');
  begin perform public.marcar_mensaje(m, 'preparado'); r := r || ' REGRESO'; exception when raise_exception then r := r || ' no'; end;
  perform public.marcar_mensaje(m2, 'descartado');
  perform public.marcar_mensaje(m, 'preparado');
  perform public.marcar_mensaje(m, 'enviado');
  reset role;
  insert into _p values (483,'enviado solo cuando se confirma, se puede deshacer y no se descarta','no no enviado true descartado',
    r || ' ' || (select estado || ' ' || (enviado_en is not null)::text from public.mensaje where id = m) || ' ' || (select estado from public.mensaje where id = m2));

  -- invitar a crear su cuenta: solo a un cliente, y sin guardar el código
  set local role authenticated;
  m2 := public.preparar_mensaje(rv, 'cuenta', '3390000001', 'Entra: https://x/#enlazar=0123456789abcdef0123456789abcdef y listo');
  begin perform public.preparar_mensaje(rv, 'cuenta', '3390000009', 'X'); r := 'PREPARO'; exception when raise_exception then r := 'sin cliente'; end;
  reset role;
  insert into _p values (489,'la invitación a su cuenta no guarda el código del enlace','Entra: https://x/#enlazar=… y listo sin cliente', (select texto from public.mensaje where id = m2) || ' ' || r);
  delete from public.mensaje where id = m2;

  -- a quién y cuándo
  set local role authenticated;
  begin perform public.preparar_mensaje(rv, 'confirmacion', '3399999999', 'X'); r := 'PREPARO'; exception when raise_exception then r := 'ajeno'; end;
  begin perform public.preparar_mensaje(rv, 'ganador', '3390000001', 'X'); r := r || ' PREPARO'; exception when raise_exception then r := r || ' sin sorteo'; end;
  perform public.anotar_permiso(ca, 'avisos', false, 'Me lo dijo en el tianguis');
  begin perform public.preparar_mensaje(rv, 'aviso_sorteo', '3390000001', 'X'); r := r || ' PREPARO'; exception when raise_exception then r := r || ' baja'; end;
  perform public.anotar_permiso(ca, 'avisos', true, 'Por WhatsApp');
  perform public.preparar_mensaje(rv, 'aviso_sorteo', '3390000001', 'X');
  perform public.anotar_permiso(ca, 'avisos', false, 'Por WhatsApp');
  perform public.anotar_permiso(ca, 'promociones', false, 'Por WhatsApp');
  begin perform public.anotar_permiso(ca, 'avisos', true, ' '); r := r || ' ANOTO'; exception when raise_exception then r := r || ' sin cómo'; end;
  reset role;
  insert into _p values (484,'solo a quien tiene boleto, en su momento y si no pidió la baja','ajeno sin sorteo baja sin cómo', r);

  -- gana Lola: el aviso sale aunque pidió la baja, y marcarlo avisa en la rifa
  set local role authenticated;
  perform public.sortear_rifa(rv, 1, 'Prueba 049');
  begin perform public.preparar_mensaje(rv, 'ganador', '3390000009', 'X'); r := 'PREPARO'; exception when raise_exception then r := 'no gano'; end;
  begin perform public.preparar_mensaje(rv, 'seguimiento', '3390000001', 'X'); r := r || ' PREPARO'; exception when raise_exception then r := r || ' baja'; end;
  m := public.preparar_mensaje(rv, 'ganador', '3390000001', 'Ganaste');
  reset role;
  r := r || ' ' || (select (ganador_avisado_en is null)::text from public.rifa where id = rv);
  set local role authenticated;
  perform public.marcar_mensaje(m, 'enviado');
  reset role;
  insert into _p values (485,'al ganador siempre se le avisa, y solo cuenta al confirmarlo','no gano baja true true', r || ' ' || (select (ganador_avisado_en is not null)::text from public.rifa where id = rv));

  -- unir: rifa ya cerrada, con boletos, mensajes y permisos
  set local role authenticated;
  perform public.unir_clientes(ca, cb);
  reset role;
  insert into _p values (486,'unir clientes pasa boletos a mano, mensajes y permisos','2 4 4',
    (select count(*) from public.rifa_boleto where cliente_id = cb) || ' ' || (select count(*) from public.mensaje where cliente_id = cb) || ' ' || (select count(*) from public.cliente_permiso where cliente_id = cb));

  -- nadie más, y ni el admin escribe directo
  set local role authenticated;
  begin insert into public.mensaje (rifa_id, tipo, telefono, texto) values (rv, 'ganador', '3390000001', 'X'); r := 'ESCRIBIO'; exception when insufficient_privilege then r := 'no'; end;
  begin update public.mensaje set estado = 'preparado', enviado_en = null; r := r || ' CAMBIO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin delete from public.cliente_permiso; r := r || ' BORRO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  insert into _p values (487,'mensajes y permisos solo se escriben por sus funciones','no no no', r);

  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  select count(*) into n from public.mensaje; r := n::text;
  select count(*) into n from public.cliente_permiso; r := r || ' ' || n;
  begin perform public.preparar_mensaje(rv, 'ganador', '3390000001', 'X'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.marcar_mensaje(m, 'preparado'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.anotar_permiso(cb, 'avisos', true, 'Yo mismo'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform public.ligar_boletos(rv, array[1], cb); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  set local role anon;
  begin select count(*) into n from public.mensaje; r := r || ' LEYO'; exception when insufficient_privilege then r := r || ' anon no'; end;
  begin perform public.preparar_mensaje(rv, 'ganador', '3390000001', 'X'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  insert into _p values (488,'un cliente o un anónimo no ven ni preparan mensajes','0 0 no no no no anon no no', r);
end $$;

-- ------------------------------------------------------------- 050 seguimiento a clientes
do $$
declare r text; ca bigint; cb bigint; cc bigint; cd bigint; pres bigint; pe bigint; m bigint; m2 bigint; i integer; u uuid := gen_random_uuid();
        c_admin text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
        c_beto  text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
begin
  reset role;
  perform set_config('request.jwt.claims', c_admin, true);
  select id into pres from public.presentacion order by id limit 1;
  update privado.lealtad set arranque = now() - interval '200 days', compras_desde = now() - interval '200 days';
  insert into public.cliente (nombre, telefono) values ('Seg Sin Cuenta', '3391000001') returning id into ca;
  insert into public.cliente (nombre, telefono) values ('Seg Regalo', '3391000002') returning id into cb;
  insert into public.cliente (nombre, telefono) values ('Seg Botella', '3391000003') returning id into cc;
  insert into public.cliente (nombre) values ('Seg Sin Telefono') returning id into cd;
  -- un decant pagado hace 6 días: sin cuenta manda la invitación, no el «¿qué tal?»
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, creado_en) values (ca, pres, 'entregado', 50, 50, 5, now() - interval '6 days');
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, creado_en) values (cd, pres, 'entregado', 50, 50, 5, now() - interval '6 days');
  update public.pedido_evento e set creado_en = p.creado_en from public.pedido p where p.id = e.pedido_id and p.cliente_id in (ca, cd);
  update public.pedido_pago e set creado_en = p.creado_en from public.pedido p where p.id = e.pedido_id and p.cliente_id in (ca, cd);

  set local role authenticated;
  select string_agg(tipo || ' ' || clave || ' ' || (datos->>'sellos'), ',') into r from public.seguimiento_pendiente() where cliente_id = ca;
  r := r || ' ' || (select count(*) from public.seguimiento_pendiente() where cliente_id = cd);
  reset role;
  insert into _p values (500,'con sellos y sin cuenta toca invitarlo, una sola vez en la lista; sin WhatsApp no sale','cuenta cuenta:1 2 0', r);

  -- preparar no es enviar, no duplica y no guarda el código
  set local role authenticated;
  m := public.preparar_seguimiento(ca, 'cuenta:1', 'Entra https://x/#enlazar=0123456789abcdef0123456789abcdef');
  m2 := public.preparar_seguimiento(ca, 'cuenta:1', 'Entra https://x/#enlazar=0123456789abcdef0123456789abcdef hoy');
  r := (m = m2)::text || ' ' || (select texto || ' ' || estado from public.mensaje where id = m) || ' ' || (select count(*) from public.seguimiento_pendiente() where cliente_id = ca);
  begin perform public.preparar_seguimiento(ca, 'regalo:1', 'X'); r := r || ' PREPARO'; exception when raise_exception then r := r || ' no'; end;
  reset role;
  insert into _p values (501,'preparar no duplica, no guarda el código y sigue en la lista; lo que no le toca se rechaza','true Entra https://x/#enlazar=… hoy preparado 1 no', r);

  set local role authenticated;
  perform public.marcar_mensaje(m, 'enviado');
  select count(*)::text into r from public.seguimiento_pendiente() where cliente_id = ca;
  reset role;
  update public.mensaje set enviado_en = now() - interval '6 days' where id = m;
  r := r || ' ' || (select count(*) from privado.seguimiento(ca));
  update public.mensaje set enviado_en = now() - interval '8 days' where id = m;
  r := r || ' ' || (select clave from privado.seguimiento(ca));
  insert into _p values (502,'enviado sale de la lista y a los 7 días toca un recordatorio','0 0 cuenta:2', r);
  insert into public.mensaje (cliente_id, tipo, clave, telefono, texto, estado, enviado_en) values (ca, 'cuenta', 'cuenta:2', '3391000001', 'X', 'enviado', now() - interval '8 days');
  -- agotadas las dos invitaciones, queda lo de su compra
  insert into _p values (503,'después de dos invitaciones no se insiste con la cuenta','compra', (select string_agg(tipo, ',') from privado.seguimiento(ca)));

  -- omitir no lo vuelve a sacar
  set local role authenticated;
  select clave into r from public.seguimiento_pendiente() where cliente_id = ca;
  m := public.preparar_seguimiento(ca, r, 'Omitido');
  perform public.marcar_mensaje(m, 'descartado');
  reset role;
  insert into _p values (504,'lo que omites no vuelve a salir','0', (select count(*)::text from privado.seguimiento(ca)));

  -- con cuenta y ocho compras: regalo, aunque ayer se le escribió
  insert into auth.users (id, email, email_confirmed_at) values (u, 'seg050@x.mx', now() - interval '100 days');
  delete from public.cliente where auth_user_id = u;
  update public.cliente set auth_user_id = u where id = cb;
  for i in 1..7 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, anticipo, decant_ml, creado_en) values (cb, pres, 'entregado', 50, 50, 5, now() - interval '3 days');
  end loop;
  insert into public.mensaje (cliente_id, tipo, telefono, texto, estado, enviado_en) values (cb, 'confirmacion', '3391000002', 'X', 'enviado', now() - interval '1 day');
  select tipo || ' ' || clave || ' ' || (datos->>'valor') into r from privado.seguimiento(cb);
  insert into _p values (505,'un regalo ganado se avisa aunque ayer se le escribió de otra cosa','regalo regalo:1 50', r);

  -- el regalo está por vencer: es otro aviso
  update public.pedido_evento e set creado_en = now() - interval '55 days' from public.pedido p where p.id = e.pedido_id and p.cliente_id = cb;
  update public.pedido_pago e set creado_en = now() - interval '55 days' from public.pedido p where p.id = e.pedido_id and p.cliente_id = cb;
  update public.pedido set creado_en = now() - interval '55 days' where cliente_id = cb;
  insert into _p values (506,'a 10 días o menos de vencer el aviso cambia','vence vence:1', (select tipo || ' ' || clave from privado.seguimiento(cb)));

  -- le faltan dos
  select max(id) into pe from public.pedido where cliente_id = cb;
  delete from public.pedido where id = pe;
  delete from public.mensaje where cliente_id = cb;
  insert into _p values (507,'con cuenta y 7 de 8 se le dice que le falta poco','poco poco:1 7', (select tipo || ' ' || clave || ' ' || (datos->>'sellos') from privado.seguimiento(cb)));

  -- solo botella: no hay sellos, pero sí seguimiento de su compra y luego de que no ha vuelto
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, creado_en) values (cc, pres, 'entregado', 900, now() - interval '5 days') returning id into pe;
  update public.pedido_evento set creado_en = now() - interval '5 days' where pedido_id = pe;
  select tipo || ' ' || (clave = 'compra:' || pe) into r from privado.seguimiento(cc);
  update public.pedido set creado_en = now() - interval '20 days' where id = pe;
  update public.pedido_evento set creado_en = now() - interval '20 days' where pedido_id = pe;
  r := r || ' ' || (select count(*) from privado.seguimiento(cc));
  update public.pedido set creado_en = now() - interval '60 days' where id = pe;
  update public.pedido_evento set creado_en = now() - interval '60 days' where pedido_id = pe;
  r := r || ' ' || (select tipo from privado.seguimiento(cc));
  insert into _p values (508,'después de comprar: a los 5 días, nada a los 20 y a los 60 «volver»','compra true 0 volver', r);

  -- quien pidió no recibir promociones no sale, y tampoco se le prepara
  set local role authenticated;
  perform public.anotar_permiso(cc, 'promociones', false, 'Me lo dijo por WhatsApp');
  select count(*)::text into r from public.seguimiento_pendiente() where cliente_id = cc;
  begin perform public.preparar_seguimiento(cc, 'volver:' || pe, 'X'); r := r || ' PREPARO'; exception when raise_exception then r := r || ' no'; end;
  reset role;
  insert into _p values (509,'quien pidió no recibir promociones no sale en la lista','0 no', r);

  -- unir dos clientes con el mismo aviso preparado no truena
  insert into public.mensaje (cliente_id, tipo, clave, telefono, texto) values (ca, 'cuenta', 'cuenta:1', '3391000001', 'X'), (cc, 'cuenta', 'cuenta:1', '3391000003', 'X');
  set local role authenticated;
  perform public.unir_clientes(ca, cc);
  reset role;
  insert into _p values (510,'unir dos clientes con el mismo aviso preparado funciona','2', (select count(*)::text from public.mensaje where cliente_id = cc and clave = 'cuenta:1' and estado = 'preparado'));

  perform set_config('request.jwt.claims', c_beto, true);
  set local role authenticated;
  begin perform public.seguimiento_pendiente(); r := 'VIO'; exception when insufficient_privilege then r := 'no'; end;
  begin perform public.preparar_seguimiento(cb, 'poco:1', 'X'); r := r || ' PUDO'; exception when insufficient_privilege then r := r || ' no'; end;
  begin perform privado.seguimiento(); r := r || ' VIO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  set local role anon;
  begin perform public.seguimiento_pendiente(); r := r || ' VIO'; exception when insufficient_privilege then r := r || ' no'; end;
  reset role;
  insert into _p values (511,'un cliente o un anónimo no ven ni preparan seguimiento','no no no no', r);
end $$;

-- ------------------------------------------------------------- 051 siguiente rifa automática
do $$
declare beto bigint; pf bigint; r1 bigint; r2 bigint; v bigint[] := '{}'; x bigint; r text; j jsonb; i integer; antes integer;
        c_admin text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
begin
  reset role;
  update public.rifa set estado = 'cancelada', cancelacion_motivo = 'prueba' where automatica is not null and estado = 'abierta';
  select id into beto from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select pr.id into pf from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id where pe.tipo <> 'Body mist' order by pr.id limit 1;
  perform set_config('request.jwt.claims', c_admin, true);
  select public.guardar_rifa(null, 'Actual', 'Khamrah', null, 0, 0, 2, null, null, 'decant') into r1;
  select public.guardar_rifa(null, 'Siguiente', 'Asad', null, 0, 0, 3, null, null, 'decant') into r2;
  begin perform public.guardar_rifa(null, 'Tercera', 'Otro', null, 0, 0, 3, null, null, 'decant'); r := 'CREO'; exception when raise_exception then r := 'no'; end;
  -- editar cualquiera de las dos sigue funcionando, y otro tipo no estorba
  perform public.guardar_rifa(r1, 'Actual', 'Khamrah 100', null, 0, 0, 2, null, null, 'decant');
  perform public.guardar_rifa(r2, 'Siguiente', 'Asad 100', null, 0, 0, 3, null, null, 'decant');
  perform public.guardar_rifa(null, 'Botellas 051', 'Otro', null, 0, 0, 3, null, null, 'frasco');
  insert into _p values (520,'se puede dejar lista la siguiente, pero no una tercera','no 2', r || ' ' || (select count(*) from public.rifa where automatica = 'decant' and estado = 'abierta'));

  -- las que ya había en esta prueba no son parte del caso
  select coalesce(sum(ventas), 0) into antes from public.ventas_sin_boleto() s where s.rifa_id in (r1, r2);
  for i in 1..7 loop
    insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (beto, pf, 'entregado', 60, 5) returning id into x;
    v := v || x;
  end loop;
  insert into _p values (521,'las ventas sin boleto se cuentan una sola vez, en la actual','7',
    (select string_agg((ventas - antes)::text, ',') from public.ventas_sin_boleto() s where s.rifa_id in (r1, r2)));
  r := '';
  for i in 1..3 loop
    j := public.boleto_por_venta(v[i]);
    r := r || (j->>'rifa') || ' ' || (j->>'numero') || ' ' || coalesce(j->>'siguiente', '-') || ' ';
  end loop;
  insert into _p values (522,'primero se llena la actual y la venta que sigue entra a la siguiente','Actual 1 Siguiente Actual 2 Siguiente Siguiente 1 - ', r);
  j := public.boleto_por_venta(v[1]); r := (j->>'motivo') || ' ' || (j->>'rifa') || ' ' || (j->>'numero');
  j := public.boleto_por_venta(v[3]); r := r || ' ' || (j->>'motivo') || ' ' || (j->>'rifa') || ' ' || (j->>'numero');
  insert into _p values (523,'repetir una venta no da otro boleto en ninguna de las dos','ya_tenia Actual 1 ya_tenia Siguiente 1 3', r || ' ' || (select count(*) from public.rifa_boleto where rifa_id in (r1, r2)));
  insert into _p values (524,'con la actual llena, las que faltan salen en la siguiente','4',
    (select string_agg((ventas - antes)::text, ',') from public.ventas_sin_boleto() s where s.rifa_id = r2) || coalesce((select ' ' || ventas from public.ventas_sin_boleto() s where s.rifa_id = r1), ''));

  -- se libera uno de la actual: ese número lo toma la próxima venta
  perform public.liberar_boletos(r1, array[2], 'Prueba');
  j := public.boleto_por_venta(v[4]); r := (j->>'rifa') || ' ' || (j->>'numero');
  insert into _p values (525,'un número que se libera en la actual se vuelve a dar antes de seguir','Actual 2', r);

  -- sortear la actual no mueve la siguiente, y ya se puede preparar otra
  perform public.sortear_rifa(r1);
  j := public.boleto_por_venta(v[5]); r := (j->>'rifa') || ' ' || (j->>'numero');
  j := public.boleto_por_venta(v[1]); r := r || ' ' || (j->>'motivo');
  perform public.guardar_rifa(null, 'Tercera', 'Otro', null, 0, 0, 2, null, null, 'decant');
  insert into _p values (526,'sorteada la actual, la siguiente sigue llenándose y se puede preparar otra','Siguiente 2 ya_participo', r);
  perform public.boleto_por_venta(v[6]);
  update public.rifa set estado = 'cancelada', cancelacion_motivo = 'prueba' where nombre = 'Tercera' and estado = 'abierta';
  j := public.boleto_por_venta(v[7]);
  insert into _p values (527,'sin lugar en ninguna, avisa que está llena','llena Siguiente', (j->>'motivo') || ' ' || (j->>'rifa'));
end $$;

-- 052: entregar un pedido descuenta la pieza (y nunca dos veces)
do $$
declare cli bigint; pf bigint; a bigint; b bigint; c bigint; d bigint; r text;
begin
  perform set_config('request.jwt.claims','{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  select id into cli from public.cliente where auth_user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  select id into pf from public.presentacion order by id limit 1;
  insert into public.existencia (presentacion_id, piezas) values (pf, 2) on conflict (presentacion_id) do update set piezas = 2;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (cli, pf, 'comprado', 100) returning id into a;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado, decant_ml) values (cli, pf, 'comprado', 60, 5) returning id into b;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (cli, pf, 'comprado', 100) returning id into c;
  insert into public.pedido (cliente_id, presentacion_id, estado, precio_pactado) values (cli, pf, 'comprado', 100) returning id into d;

  update public.pedido set estado = 'entregado' where id = a;
  select piezas || ' ' || (select count(*) from public.existencia_movimiento where pedido_id = a and motivo = 'venta' and cambio = -1) into r
    from public.existencia where presentacion_id = pf;
  insert into _p values (528,'entregar un pedido descuenta una pieza con su movimiento','1 1', r);
  update public.pedido set estado = 'entregado' where id = b;
  insert into _p values (529,'entregar un decant no descuenta frascos','1', (select piezas::text from public.existencia where presentacion_id = pf));
  insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, pedido_id) values (pf, -1, 1, 'venta', c);
  update public.pedido set estado = 'entregado' where id = c;
  insert into _p values (530,'si ya tenía su movimiento de venta, no se repite','1', (select piezas::text from public.existencia where presentacion_id = pf));
  update public.existencia set piezas = 0 where presentacion_id = pf;
  update public.pedido set estado = 'entregado' where id = d;
  insert into _p values (531,'sin piezas (sobre pedido) se entrega y no queda en negativo','entregado 0 0',
    (select estado from public.pedido where id = d) || ' ' || (select piezas from public.existencia where presentacion_id = pf) || ' ' || (select count(*) from public.existencia_movimiento where pedido_id = d));
end $$;

-- 053: permisos de visitante, correos temporales y funciones nuevas
do $$
declare r text;
begin
  insert into _p values (532,'anon no tiene permiso de escribir en ninguna tabla','0',
    (select count(*)::text from information_schema.role_table_grants
      where grantee = 'anon' and table_schema = 'public' and privilege_type in ('INSERT','UPDATE','DELETE')));
  begin
    insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'x@guerrillamailblock.com', '{"nombre":"Bot"}');
    r := 'ENTRO';
  exception when others then r := 'rechazado'; end;
  insert into _p values (533,'otro dominio de correo temporal','rechazado', r);
  create table public._nueva (id int);
  insert into _p values (534,'una tabla nueva no nace con escritura para anon','false',
    has_table_privilege('anon', 'public._nueva', 'insert, update, delete')::text);
  insert into _p values (535,'anon sigue leyendo el catálogo','true',
    has_table_privilege('anon', 'public.catalogo_publico', 'select')::text);
end $$;

select n, prueba, esperado, obtenido,
       case when obtenido = esperado then 'OK' else 'FALLA' end as estado
from _p order by n;

rollback;
