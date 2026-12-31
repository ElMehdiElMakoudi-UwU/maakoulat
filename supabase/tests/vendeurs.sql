-- Contrôle des accès de migration_vendeurs.sql, sur une base PostgreSQL locale jetable :
--   createdb maakoulat_test && psql -v ON_ERROR_STOP=1 -d maakoulat_test -f supabase/tests/vendeurs.sql
-- Ne jamais lancer sur la base de production.
\set QUIET on
set client_min_messages = warning;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
-- Ce que Supabase fournit d'office
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage, public to anon, authenticated;
grant all on storage.objects to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;

\ir ../schema.sql
\ir ../migration_finance.sql
\ir ../migration_products.sql
\ir ../migration_clients.sql
\ir ../migration_settings.sql
\ir ../migration_traiteur_price.sql
\ir ../migration_trips.sql
\ir ../migration_bonuses.sql
\ir ../migration_client_discounts.sql
\ir ../migration_product_image.sql

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@test');
\ir ../migration_vendeurs.sql
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000b', 'hamza@test'), ('00000000-0000-0000-0000-00000000000c', 'mohammed@test'),
  ('00000000-0000-0000-0000-00000000000d', 'inconnu@test');
insert into sellers (id, name) values ('10000000-0000-0000-0000-000000000001', 'Hamza'), ('10000000-0000-0000-0000-000000000002', 'Mohammed');
insert into products (id, name, purchase_price, sale_price, vat_rate) values ('20000000-0000-0000-0000-000000000001', 'Tortilla', 7, 10, 20);
insert into clients (id, name, seller_id) values
  ('30000000-0000-0000-0000-000000000001', 'Client Hamza', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', 'Client Mohammed', '10000000-0000-0000-0000-000000000002');
insert into client_product_discounts values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 5);
insert into sales (product_id, seller_id, sale_date, quantity, sale_price)
  select '20000000-0000-0000-0000-000000000001', s.id, d.day, d.q, 10 from sellers s,
    (values (date_trunc('month', now() at time zone 'Africa/Casablanca')::date, 30), ((date_trunc('month', now() at time zone 'Africa/Casablanca') - interval '1 day')::date, 500)) d(day, q)
  where s.name = 'Hamza';
insert into sales (product_id, seller_id, sale_date, quantity, sale_price) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', date_trunc('month', now() at time zone 'Africa/Casablanca'), 900, 10);
insert into seller_bonus_tiers (month, seller_id, threshold, bonus) select to_char(now() at time zone 'Africa/Casablanca', 'YYYY-MM'), id, t, t from sellers, unnest(array[400, 250]) t where name = 'Hamza';
insert into seller_bonus_tiers (month, seller_id, threshold, bonus) select to_char(now() at time zone 'Africa/Casablanca', 'YYYY-MM'), id, 999, 999 from sellers where name = 'Mohammed';
-- Hamza remet 4 tortillas à Mohammed ; Mohammed a aussi sa propre caisse
insert into seller_trips (id, seller_id, trip_date, closed, sales_total) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-17', true, 33),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '2026-12-17', false, 0);
insert into seller_trip_lines (trip_id, product_id, unit_price, in_car, returned) values ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 11, 10, 3);
insert into seller_trip_columns (id, trip_id, kind, label, target_trip_id) values ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'out_seller', 'Hamza → Mohammed', '50000000-0000-0000-0000-000000000002');
insert into seller_trip_cells values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 4);
insert into seller_trip_cash (trip_id, kind, label, amount) values ('50000000-0000-0000-0000-000000000002', 'expense', 'Caisse de Mohammed', 5);
insert into seller_trips (seller_id, trip_date) select '10000000-0000-0000-0000-000000000001', date '2026-10-01' + i from generate_series(1, 20) i;
insert into app_secrets (key, value) values ('gmail_app_password', 'secret');
-- Relancer les migrations ne doit rouvrir aucun accès ni rendre un vendeur propriétaire
\ir ../schema.sql
\ir ../migration_clients.sql
\ir ../migration_vendeurs.sql

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';
select set_account_access('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001');
select set_account_access('00000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-000000000002');
do $$ begin
  assert my_role() = 'owner' and (select count(*) from clients) = 2, 'le propriétaire voit tout';
  assert (select count(*) from list_accounts()) = 4, 'liste des comptes';
  begin perform set_account_access(auth.uid(), 'none'); assert false, 'se retirer soi-même';
  exception when raise_exception then assert sqlerrm = 'own_account'; end;
end $$;

-- Aucune table lisible ni modifiable en direct par un vendeur, un inconnu ou un visiteur
create function pg_temp.assert_no_access() returns void language plpgsql as $$
declare t text; n int;
begin
  for t in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') loop
    execute format('select count(*) from public.%I', t) into n;
    assert n = 0, format('%s lit %s', current_setting('test.uid'), t);
  end loop;
  update clients set name = 'x'; get diagnostics n = row_count; assert n = 0;
  delete from clients; get diagnostics n = row_count; assert n = 0;
  begin insert into clients (name) values ('x'); assert false, 'insertion directe'; exception when insufficient_privilege then null; end;
  begin insert into app_owners values (auth.uid()); assert false, 'devenir propriétaire'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id) values ('product-images'); assert false, 'photo'; exception when insufficient_privilege then null; end;
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000b'; select pg_temp.assert_no_access();
set test.uid = '00000000-0000-0000-0000-00000000000d'; select pg_temp.assert_no_access();
do $$ begin
  assert my_role() = 'none';
  begin perform rep_sync(); assert false; exception when raise_exception then assert sqlerrm = 'not_a_rep'; end;
end $$;
set role anon; set test.uid = ''; select pg_temp.assert_no_access(); set role authenticated;

set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$
declare
  r jsonb; ops jsonb; ok text;
begin
  assert my_role() = 'rep';
  begin perform get_app_secret('gmail_app_password'); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
  begin perform set_account_access(auth.uid(), 'owner'); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
  begin perform list_accounts(); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;

  r := rep_sync();
  assert jsonb_array_length(r->'clients') = 1 and r->'clients'->0->>'name' = 'Client Hamza', 'ses clients seulement';
  assert (r->'products'->0->>'price')::numeric = 12, 'prix TTC';
  assert (r->'performance'->>'ca')::numeric = 300, 'CA du mois, du vendeur seul';
  assert r->'performance'->'tiers' = '[{"threshold":250,"bonus":250},{"threshold":400,"bonus":400}]', 'ses paliers du mois';
  assert jsonb_array_length(r->'trips') = 21 and r->'trips'->0->>'id' = '50000000-0000-0000-0000-000000000001', 'ses tournées seulement';
  assert (select count(*) from jsonb_array_elements(r->'trips') x where x->'sheet' <> 'null') = 15, 'fiches récentes seulement';
  assert (r#>>'{trips,0,sheet,lines,0,price}')::numeric = 11 and (r#>>'{trips,0,sheet,lines,0,qty,60000000-0000-0000-0000-000000000001}')::numeric = 4, 'prix figé et colonnes';
  assert r::text not like '%Caisse de Mohammed%', 'jamais la caisse d''un autre vendeur';
  assert r::text not like '%purchase%', 'jamais le prix d''achat';

  ops := '[
    {"type":"opening","id":"40000000-0000-0000-0000-000000000001","client_id":"30000000-0000-0000-0000-000000000001","amount":100},
    {"type":"sale","id":"40000000-0000-0000-0000-000000000002","client_id":"30000000-0000-0000-0000-000000000001","paid":20,
     "lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":10,"unit_price":7}]},
    {"type":"payment","id":"40000000-0000-0000-0000-000000000003","client_id":"30000000-0000-0000-0000-000000000001","amount":30,"made_at":"2999-01-01T00:00:00Z"},
    {"type":"payment","id":"40000000-0000-0000-0000-000000000004","client_id":"30000000-0000-0000-0000-000000000002","amount":30},
    {"type":"client","id":"40000000-0000-0000-0000-000000000005","client_id":"30000000-0000-0000-0000-000000000003","name":"Nouveau"},
    {"type":"client","id":"40000000-0000-0000-0000-000000000006","client_id":"30000000-0000-0000-0000-000000000002","name":"Vol"},
    {"type":"payment","id":"40000000-0000-0000-0000-000000000007","client_id":"30000000-0000-0000-0000-000000000001","amount":-5},
    {"type":"opening","id":"40000000-0000-0000-0000-000000000008","client_id":"30000000-0000-0000-0000-000000000001","amount":0},
    {"type":"sale","id":"40000000-0000-0000-0000-000000000009","client_id":"30000000-0000-0000-0000-000000000003","paid":1,
     "lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1,"unit_price":1}]}]';
  r := rep_sync(ops);
  select string_agg(case when (x->>'ok')::boolean then '1' else '0' end, '') into ok from jsonb_array_elements(r->'results') x;
  assert ok = '111010011', 'résultats : ' || ok;
  r := rep_sync(ops); -- renvoi après coupure : rien en double
  assert (select (c->>'balance')::numeric from jsonb_array_elements(r->'clients') c where c->>'name' = 'Client Hamza') = 100 + 70 - 20 - 30, 'solde';
  assert jsonb_array_length(r->'moves') = 3, 'mouvements';
end $$;

set test.uid = '00000000-0000-0000-0000-00000000000c';
do $$ declare r jsonb := rep_sync()->'trips'; begin
  assert jsonb_array_length(r) = 1 and r#>>'{0,id}' = '50000000-0000-0000-0000-000000000002', 'tournée de Mohammed';
  assert (r#>>'{0,sheet,lines,0,qty,60000000-0000-0000-0000-000000000001}')::numeric = 4, 'quantité reçue sans ligne saisie';
  assert (r#>>'{0,sheet,lines,0,price}')::numeric = 12 and (r#>>'{0,sheet,lines,0,in_car}')::numeric = 0, 'prix actuel, rien de la fiche de Hamza';
end $$;

set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select not price_gap from client_sales where id = '40000000-0000-0000-0000-000000000002'), 'prix remisé conforme';
  assert (select price_gap from client_sales where id = '40000000-0000-0000-0000-000000000009'), 'prix modifié signalé';
  assert (select max(made_at) <= now() from client_payments), 'jamais dans le futur';
  assert (select sheet - coalesce((select sum(quantity) from sales where seller_id = '10000000-0000-0000-0000-000000000001' and sale_date >= current_date - 1), 0) = 0 and entered = 11 from rep_gap('10000000-0000-0000-0000-000000000001', current_date - 1, current_date + 1)), 'écart';
  update client_sales set cancelled_at = now() where id = '40000000-0000-0000-0000-000000000002';
  assert (select balance = 70 from client_balances where client_id = '30000000-0000-0000-0000-000000000001'), 'annulation';
  update sellers set active = false where name = 'Hamza';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$ begin assert my_role() = 'none', 'vendeur désactivé'; end $$;

-- ---------- Stock et chargements ----------
-- Mohammed : tournée en cours avec 4 tortillas reçues. Hamza (dépôt) : dernière tournée clôturée, retour 3.
set test.uid = '00000000-0000-0000-0000-00000000000a';
update sellers set active = true, depot_manager = true where name = 'Hamza';
set test.uid = '00000000-0000-0000-0000-00000000000c';
create function pg_temp.stock(r jsonb) returns numeric language sql as $$ select sum((x->>'quantity')::numeric) from jsonb_array_elements(r->'stock') x $$;
create function pg_temp.op(p text) returns jsonb language sql as $$ select rep_sync(jsonb_build_array(p::jsonb)) $$;
do $$ declare r jsonb; begin
  r := rep_sync();
  assert pg_temp.stock(r) = 4 and r->'load_sellers' = 'null', 'stock de la voiture';
  r := pg_temp.op('{"type":"load_request","id":"80000000-0000-0000-0000-000000000001","client_id":"","lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":6}]}');
  assert r#>>'{results,0,ok}' = 'true' and r#>>'{loads,0,status}' = 'pending' and pg_temp.stock(r) = 4, 'demande : le stock ne bouge pas';
  -- Mohammed ne peut ni accepter sa demande, ni se charger lui-même, ni toucher au stock de Hamza
  r := pg_temp.op('{"type":"load","id":"80000000-0000-0000-0000-000000000009","request_id":"80000000-0000-0000-0000-000000000001","seller_id":"10000000-0000-0000-0000-000000000002","lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":6}]}');
  assert r#>>'{results,0,error}' = 'unauthorized' and pg_temp.stock(r) = 4, 'pas d''auto-validation';
  begin perform record_load(gen_random_uuid(), '10000000-0000-0000-0000-000000000002', '[]'); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
  begin perform refuse_load('80000000-0000-0000-0000-000000000001'); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
  assert (select count(*) from seller_stock('10000000-0000-0000-0000-000000000001')) = 0, 'stock de Hamza illisible';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$ declare r jsonb; o text := '{"type":"load","id":"80000000-0000-0000-0000-000000000002","request_id":"80000000-0000-0000-0000-000000000001","seller_id":"10000000-0000-0000-0000-000000000002","lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":5}]}'; begin
  r := rep_sync();
  assert pg_temp.stock(r) = 3 and jsonb_array_length(r->'loads') = 1 and r#>>'{load_sellers,0,name}' = 'Mohammed', 'Hamza voit la demande';
  r := pg_temp.op(o); r := pg_temp.op(o); -- renvoi : une seule fois
  assert r#>>'{results,0,ok}' = 'true' and pg_temp.stock(r) = -2, 'sorti du stock du dépôt une seule fois';
  assert (r#>>'{loads,0,lines,0,asked}')::numeric = 6 and (r#>>'{loads,0,lines,0,loaded}')::numeric = 5, 'quantité ajustée';
  assert r#>>'{trips,0,closed}' = 'false' and jsonb_array_length(r->'trips') = 22, 'nouvelle tournée ouverte avec le retour';
  r := pg_temp.op('{"type":"load","id":"80000000-0000-0000-0000-000000000003","seller_id":"10000000-0000-0000-0000-000000000002","lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":2}]}');
  assert r#>>'{results,0,ok}' = 'true' and pg_temp.stock(r) = -4, 'chargement direct';
  r := pg_temp.op('{"type":"load","id":"80000000-0000-0000-0000-000000000004","seller_id":"10000000-0000-0000-0000-000000000002","lines":[]}');
  assert r#>>'{results,0,error}' = 'invalid' and jsonb_array_length(r->'loads') = 2, 'chargement vide refusé, rien d''enregistré';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000c';
do $$ declare r jsonb; begin
  r := rep_sync();
  assert pg_temp.stock(r) = 11, 'entré dans la voiture : 4 + 5 + 2';
  r := pg_temp.op('{"type":"load_cancel","id":"80000000-0000-0000-0000-000000000005","request_id":"80000000-0000-0000-0000-000000000001"}');
  assert r#>>'{results,0,error}' = 'already_decided', 'trop tard pour annuler';
  r := pg_temp.op('{"type":"sale","id":"80000000-0000-0000-0000-000000000006","client_id":"30000000-0000-0000-0000-000000000002","paid":0,"lines":[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":3,"unit_price":12}]}');
  assert pg_temp.stock(r) = 8, 'vente déduite du stock';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$ declare t uuid := '50000000-0000-0000-0000-000000000002'; c uuid; begin
  -- Chargement saisi à la main sur la fiche de Mohammed : la colonne reçue ne compte plus, le suivant s'y ajoute
  insert into seller_trip_columns (trip_id, kind, label) values (t, 'in', 'À la main') returning id into c;
  insert into seller_trip_cells values (c, '20000000-0000-0000-0000-000000000001', 11);
  assert (select dep from trip_rows(t)) = 11, 'pas compté deux fois';
  perform record_load(gen_random_uuid(), '10000000-0000-0000-0000-000000000002', '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]');
  assert (select dep from trip_rows(t)) = 12, 'chargement direct du propriétaire';
  insert into seller_trip_lines (trip_id, product_id, unit_price, in_car, returned) values (t, '20000000-0000-0000-0000-000000000001', 12, 0, 2);
  perform record_load(gen_random_uuid(), '10000000-0000-0000-0000-000000000002', '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]');
  assert (select sales_total from seller_trips where id = t) = 11 * 12, 'CA recalculé';
  assert (select quantity from seller_stock('10000000-0000-0000-0000-000000000002')) = 2, 'retour compté : c''est lui le stock';
end $$;

-- ---------- Caisse ----------
-- Mohammed a une tournée en cours et encaisse 1000 ; dépense de 5 déjà sur sa fiche.
set test.uid = '00000000-0000-0000-0000-00000000000c';
create function pg_temp.cash(r jsonb, who text) returns jsonb language sql as $$ select x from jsonb_array_elements(r#>'{cash,sellers}') x where x->>'name' = who $$;
do $$ declare r jsonb; begin
  r := pg_temp.op('{"type":"payment","id":"90000000-0000-0000-0000-000000000001","client_id":"30000000-0000-0000-0000-000000000002","amount":1000}');
  assert (pg_temp.cash(r, 'Mohammed')#>>'{trips,0,balance}')::numeric = 995, 'en main = encaissé - dépenses';
  assert jsonb_array_length(r#>'{cash,sellers}') = 1, 'Mohammed ne voit pas la caisse de Hamza';
  r := pg_temp.op('{"type":"cash_handover","id":"90000000-0000-0000-0000-000000000002","client_id":"","cash":700,"cheques":200}');
  assert r#>>'{results,0,ok}' = 'true' and r#>>'{cash,handovers,0,status}' = 'pending' and (pg_temp.cash(r, 'Mohammed')#>>'{trips,0,balance}')::numeric = 995, 'déclaré, pas encore compté';
  r := pg_temp.op('{"type":"cash_confirm","id":"90000000-0000-0000-0000-000000000003","request_id":"90000000-0000-0000-0000-000000000002","cash":700,"cheques":200}');
  assert r#>>'{results,0,error}' = 'unauthorized', 'il ne confirme pas sa propre remise';
  r := pg_temp.op('{"type":"cash_deposit","id":"90000000-0000-0000-0000-000000000004","day":"2026-12-31","parts":[{"seller_id":"10000000-0000-0000-0000-000000000002","amount":10}]}');
  assert r#>>'{results,0,error}' = 'unauthorized', 'versement réservé au responsable du dépôt';
  begin perform cancel_cash('90000000-0000-0000-0000-000000000002'); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$ declare r jsonb; o text; i int; begin
  o := '{"type":"cash_confirm","id":"90000000-0000-0000-0000-000000000005","request_id":"90000000-0000-0000-0000-000000000002","cash":650,"cheques":200}';
  r := pg_temp.op(o); r := pg_temp.op(o); -- renvoi : une seule fois
  assert r#>>'{results,0,ok}' = 'true' and (pg_temp.cash(r, 'Mohammed')#>>'{trips,0,balance}')::numeric = 145, 'écart de 50 : reste à la charge de Mohammed';
  assert (pg_temp.cash(r, 'Mohammed')->>'held')::numeric = 650 and r#>>'{cash,handovers,0,receiver}' = 'Hamza', 'espèces chez Hamza';
  -- Hamza verse son argent et celui de Mohammed ensemble
  i := (pg_temp.cash(r, 'Hamza')#>>'{trips,0,balance}')::numeric;
  o := '{"type":"cash_deposit","id":"90000000-0000-0000-0000-000000000006","day":"2026-12-31","parts":[{"seller_id":"10000000-0000-0000-0000-000000000001","amount":300},{"seller_id":"10000000-0000-0000-0000-000000000002","amount":600}]}';
  r := pg_temp.op(o); r := pg_temp.op(o);
  assert (pg_temp.cash(r, 'Hamza')#>>'{trips,0,handed}')::numeric = 300 and (pg_temp.cash(r, 'Mohammed')->>'held')::numeric = 50, 'deux montants, 50 encore chez Hamza';
  assert jsonb_array_length(r#>'{cash,deposits}') = 1 and jsonb_array_length(r#>'{cash,deposits,0,parts}') = 2, 'un seul versement';
  r := pg_temp.op('{"type":"cash_deposit","id":"90000000-0000-0000-0000-000000000007","day":"2026-12-31","parts":[]}');
  assert r#>>'{results,0,error}' = 'invalid', 'versement vide';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$ declare t uuid := '50000000-0000-0000-0000-000000000002'; begin
  assert jsonb_array_length(cash_state()->'sellers') = 2, 'le propriétaire voit tout';
  assert (select cash_total from seller_trips where id = t) = 5 + 650 + 200, 'fiche de Mohammed à jour';
  perform cancel_cash('90000000-0000-0000-0000-000000000002');
  assert (select cash_total from seller_trips where id = t) = 5 and (select balance from seller_cash('10000000-0000-0000-0000-000000000002') limit 1) = 995, 'annulation : ligne retirée';
  perform cancel_cash('90000000-0000-0000-0000-000000000006');
  assert (select count(*) from seller_trip_cash where source_id is not null) = 0, 'versement annulé';
end $$;

-- Dépenses : soustraites après validation du propriétaire seulement
set test.uid = '00000000-0000-0000-0000-00000000000c';
do $$ declare r jsonb; begin
  r := pg_temp.op('{"type":"cash_expense","id":"91000000-0000-0000-0000-000000000001","client_id":"","day":"2026-12-31","label":"Gasoil","amount":200}');
  r := pg_temp.op('{"type":"cash_expense","id":"91000000-0000-0000-0000-000000000002","client_id":"","day":"2026-12-31","label":"Repas","amount":40}');
  assert jsonb_array_length(r#>'{cash,expenses}') = 2 and (pg_temp.cash(r, 'Mohammed')#>>'{trips,0,balance}')::numeric = 995, 'pas encore soustraite';
  begin perform decide_expense('91000000-0000-0000-0000-000000000001', true); assert false; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
  r := pg_temp.op('{"type":"cash_expense","id":"91000000-0000-0000-0000-000000000003","client_id":"","day":"2026-12-31","label":" ","amount":40}');
  assert r#>>'{results,0,error}' = 'invalid', 'motif obligatoire';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin perform decide_expense('91000000-0000-0000-0000-000000000001', true); assert false, 'Hamza valide'; exception when raise_exception then assert sqlerrm = 'unauthorized'; end;
  assert rep_sync()#>'{cash,expenses}' = '[]', 'Hamza ne voit que ses dépenses';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$ declare m uuid := '10000000-0000-0000-0000-000000000002'; begin
  perform decide_expense('91000000-0000-0000-0000-000000000001', true);
  perform decide_expense('91000000-0000-0000-0000-000000000002', false);
  assert (select balance from seller_cash(m) limit 1) = 795, 'validée : soustraite ; refusée : non';
  begin perform decide_expense('91000000-0000-0000-0000-000000000001', true); assert false; exception when raise_exception then assert sqlerrm = 'already_decided'; end;
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000c';
do $$ declare r jsonb; begin
  r := pg_temp.op('{"type":"cash_cancel","id":"91000000-0000-0000-0000-000000000004","request_id":"91000000-0000-0000-0000-000000000001"}');
  assert r#>>'{results,0,error}' = 'already_decided' and (pg_temp.cash(r, 'Mohammed')#>>'{trips,0,balance}')::numeric = 795, 'trop tard pour annuler';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform cancel_cash('91000000-0000-0000-0000-000000000001');
  assert (select balance from seller_cash('10000000-0000-0000-0000-000000000002') limit 1) = 995, 'annulée par le propriétaire';
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000d'; select pg_temp.assert_no_access();
\echo OK
