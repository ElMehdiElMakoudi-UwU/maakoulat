-- =====================================================================
-- Espace vendeur : verrouillage des accès, ventes et crédits par client.
-- À exécuter dans Supabase > SQL Editor APRÈS toutes les autres. Idempotent.
--
-- Trois types de comptes :
--   • accès complet (table app_owners) : l'application de gestion ;
--   • vendeur (sellers.user_id)        : l'espace /vendeur, AUCUNE table en
--     direct, seulement la fonction rep_sync() limitée à ses propres clients ;
--   • aucun accès : tout autre compte connecté (défaut d'un nouveau compte).
--
-- Les comptes qui existent à la première exécution gardent l'accès complet.
-- Pour changer un accès : page « Vendeurs » de l'application.
-- =====================================================================

-- ---------- Comptes ----------
create table if not exists app_owners (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table app_owners enable row level security; -- aucune policy : fonctions ci-dessous uniquement

alter table sellers add column if not exists user_id uuid unique references auth.users(id) on delete set null;

-- Première exécution seulement : sinon un vendeur redeviendrait propriétaire.
insert into app_owners (user_id)
  select id from auth.users where not exists (select 1 from app_owners);

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_owners where user_id = auth.uid());
$$;

create or replace function my_seller_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from sellers where user_id = auth.uid() and active;
$$;

-- 'owner' | 'rep' | 'none' : sert à ouvrir le bon espace après la connexion.
create or replace function my_role() returns text
language sql stable security definer set search_path = public as $$
  select case when is_owner() then 'owner' when my_seller_id() is not null then 'rep' else 'none' end;
$$;

create or replace function list_accounts()
returns table (user_id uuid, email text, access text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'unauthorized'; end if;
  return query
    select u.id, u.email::text, case when o.user_id is not null then 'owner' else coalesce(s.id::text, 'none') end
    from auth.users u
    left join app_owners o on o.user_id = u.id
    left join sellers s on s.user_id = u.id
    order by u.created_at;
end $$;

-- p_access : 'owner', 'none' ou l'identifiant du vendeur.
create or replace function set_account_access(p_user uuid, p_access text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'unauthorized'; end if;
  if p_user = auth.uid() then raise exception 'own_account'; end if; -- toujours au moins un propriétaire
  update sellers set user_id = null where user_id = p_user;
  delete from app_owners where user_id = p_user;
  if p_access = 'owner' then
    insert into app_owners (user_id) values (p_user);
  elsif p_access <> 'none' then
    update sellers set user_id = p_user where id = p_access::uuid;
    if not found then raise exception 'unknown_seller'; end if;
  end if;
end $$;

-- ---------- Ventes et paiements par client ----------
alter table clients add column if not exists seller_id uuid references sellers(id) on delete set null;
-- Dette reprise de Karny ; null = pas encore saisie.
alter table clients add column if not exists opening_debt numeric(12,2);
create index if not exists idx_clients_seller on clients(seller_id);

-- Les id viennent du téléphone : renvoyer deux fois la même vente ne la crée qu'une fois.
create table if not exists client_sales (
  id           uuid primary key,
  client_id    uuid not null references clients(id) on delete restrict,
  seller_id    uuid not null references sellers(id) on delete restrict,
  made_at      timestamptz not null,
  total        numeric(12,2) not null,
  paid         numeric(12,2) not null default 0,
  price_gap    boolean not null default false, -- un prix diffère du catalogue au moment de la synchro
  cancelled_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists idx_client_sales_client on client_sales(client_id);
create index if not exists idx_client_sales_seller on client_sales(seller_id, made_at);

create table if not exists client_sale_lines (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references client_sales(id) on delete cascade,
  product_id   uuid references products(id) on delete set null,
  product_name text not null,
  quantity     numeric(12,3) not null check (quantity > 0),
  unit_price   numeric(12,2) not null check (unit_price >= 0) -- TTC, remise du client déduite
);
create index if not exists idx_client_sale_lines_sale on client_sale_lines(sale_id);

create table if not exists client_payments (
  id           uuid primary key,
  client_id    uuid not null references clients(id) on delete restrict,
  seller_id    uuid not null references sellers(id) on delete restrict,
  made_at      timestamptz not null,
  amount       numeric(12,2) not null check (amount > 0),
  cancelled_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists idx_client_payments_client on client_payments(client_id);
create index if not exists idx_client_payments_seller on client_payments(seller_id, made_at);

create or replace view client_balances with (security_invoker = on) as
  select c.id as client_id, c.seller_id,
    coalesce(c.opening_debt, 0)
    + coalesce((select sum(s.total - s.paid) from client_sales s where s.client_id = c.id and s.cancelled_at is null), 0)
    - coalesce((select sum(p.amount) from client_payments p where p.client_id = c.id and p.cancelled_at is null), 0) as balance
  from clients c;

-- Prix TTC d'un produit pour un vendeur (même règle que sellerSalePrice + ttc dans src/lib/format.ts).
create or replace function seller_price_ttc(p products, p_kind text) returns numeric
language sql immutable as $$
  select (case when p_kind = 'traiteur' then coalesce(p.traiteur_price, p.sale_price) else p.sale_price end)
         * (1 + coalesce(p.vat_rate, 0) / 100);
$$;

-- ---------- Synchronisation du téléphone ----------
-- Seul point d'entrée des vendeurs. Enregistre les opérations en attente puis
-- renvoie l'état à jour. Une opération refusée n'empêche pas les autres.
create or replace function rep_sync(p_ops jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me sellers;
  op jsonb;
  res jsonb := '[]';
  v_client uuid;
  v_id uuid;
  v_at timestamptz;
  v_total numeric;
  v_new boolean;
  v_month date := date_trunc('month', now() at time zone 'Africa/Casablanca')::date;
begin
  select * into me from sellers where id = my_seller_id();
  if me.id is null then raise exception 'not_a_rep'; end if;

  for op in select * from jsonb_array_elements(p_ops) loop
    begin
      v_id := (op->>'id')::uuid;
      v_client := (op->>'client_id')::uuid;
      v_at := least(coalesce((op->>'made_at')::timestamptz, now()), now());

      if op->>'type' = 'client' then
        if coalesce(trim(op->>'name'), '') = '' then raise exception 'invalid'; end if;
        insert into clients (id, name, phone, address, seller_id, wants_invoice, sort_order)
          values (v_client, trim(op->>'name'), nullif(trim(op->>'phone'), ''), nullif(trim(op->>'address'), ''), me.id, false,
                  (select coalesce(max(sort_order), 0) + 1 from clients))
          on conflict (id) do nothing;
      end if;

      -- Verrou : deux envois simultanés du même client passent l'un après l'autre.
      perform 1 from clients where id = v_client and seller_id = me.id for update;
      if not found then raise exception 'client_not_yours'; end if;

      case op->>'type'
        when 'client' then null;
        when 'contact' then
          update clients set phone = nullif(trim(op->>'phone'), ''), address = nullif(trim(op->>'address'), '') where id = v_client;
        when 'opening' then
          -- Une seule fois par client ; ensuite, seul le propriétaire corrige.
          if (op->>'amount')::numeric < 0 then raise exception 'invalid'; end if;
          update clients set opening_debt = (op->>'amount')::numeric where id = v_client and opening_debt is null;
        when 'payment' then
          insert into client_payments (id, client_id, seller_id, made_at, amount)
            values (v_id, v_client, me.id, v_at, (op->>'amount')::numeric)
            on conflict (id) do nothing;
        when 'sale' then
          select sum(round((l->>'quantity')::numeric * (l->>'unit_price')::numeric, 2)) into v_total
            from jsonb_array_elements(op->'lines') l;
          if v_total is null or (op->>'paid')::numeric < 0 or (op->>'paid')::numeric > v_total + 0.05 then
            raise exception 'invalid';
          end if;
          insert into client_sales (id, client_id, seller_id, made_at, total, paid)
            values (v_id, v_client, me.id, v_at, v_total, least((op->>'paid')::numeric, v_total))
            on conflict (id) do nothing
            returning true into v_new;
          if v_new then
            insert into client_sale_lines (sale_id, product_id, product_name, quantity, unit_price)
              select v_id, p.id, p.name, (l->>'quantity')::numeric, (l->>'unit_price')::numeric
              from jsonb_array_elements(op->'lines') l join products p on p.id = (l->>'product_id')::uuid;
            if (select count(*) from client_sale_lines where sale_id = v_id) <> jsonb_array_length(op->'lines') then
              raise exception 'invalid';
            end if;
            -- Le téléphone a pu vendre hors ligne avant un changement de prix : la vente
            -- réelle est gardée, l'écart est signalé au propriétaire.
            update client_sales set price_gap = exists (
              select 1 from client_sale_lines x
                join products p on p.id = x.product_id
                left join client_product_discounts d on d.client_id = v_client and d.product_id = x.product_id
              where x.sale_id = v_id
                and abs(x.unit_price - greatest(round(seller_price_ttc(p, me.kind) - coalesce(d.amount, 0), 2), 0)) > 0.011
            ) where id = v_id;
          end if;
        else raise exception 'invalid';
      end case;
      res := res || jsonb_build_object('id', op->>'id', 'ok', true);
    exception when others then
      res := res || jsonb_build_object('id', op->>'id', 'ok', false,
        'error', case when sqlerrm in ('client_not_yours', 'invalid') then sqlerrm else 'invalid' end);
    end;
  end loop;

  return jsonb_build_object(
    'results', res,
    'seller', jsonb_build_object('id', me.id, 'name', me.name, 'depot_manager', me.depot_manager),
    'category_order', (select value from app_settings where key = 'category_order'),
    -- Mêmes chiffres que la page Paie : CA HT des ventes officielles et paliers du mois.
    'performance', (select jsonb_build_object(
        'month', to_char(v_month, 'YYYY-MM'), 'ca', coalesce(sum(s.quantity * s.sale_price), 0), 'last_date', max(s.sale_date),
        'tiers', (select coalesce(jsonb_agg(jsonb_build_object('threshold', b.threshold, 'bonus', b.bonus) order by b.threshold), '[]')
          from seller_bonus_tiers b where b.seller_id = me.id and b.month = to_char(v_month, 'YYYY-MM')))
      from sales s where s.seller_id = me.id and s.sale_date >= v_month and s.sale_date < v_month + interval '1 month'),
    -- Totaux de toutes ses tournées (le reste dû se calcule depuis le début), fiche des plus récentes.
    -- shortcut: 15 fiches gardées sur le téléphone, charger à la demande s'il en faut de plus anciennes.
    'trips', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'trip_date', t.trip_date, 'closed', t.closed, 'sales_total', t.sales_total,
        'cash_total', t.cash_total, 'credit_adjust', t.credit_adjust,
        'sheet', case when t.n <= 15 then jsonb_build_object(
          'columns', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'trip_id', c.trip_id, 'kind', c.kind,
              'label', c.label, 'target_trip_id', c.target_trip_id) order by c.sort_order, c.created_at), '[]')
            from seller_trip_columns c where t.id in (c.trip_id, c.target_trip_id)),
          'cash', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'kind', h.kind, 'label', h.label,
              'quantity', h.quantity, 'unit_amount', h.unit_amount, 'amount', h.amount) order by h.created_at), '[]')
            from seller_trip_cash h where h.trip_id = t.id),
          -- Même prix que la page Tournées : figé à la clôture, sinon prix actuel.
          'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', p.category,
              'sort_order', p.sort_order, 'in_car', coalesce(l.in_car, 0), 'returned', l.returned,
              'price', case when t.closed and l.id is not null then l.unit_price else seller_price_ttc(p, me.kind) end,
              'qty', coalesce(q.qty, '{}'))), '[]')
            from products p
            left join seller_trip_lines l on l.product_id = p.id and l.trip_id = t.id
            left join (select x.product_id, jsonb_object_agg(x.column_id, x.quantity) qty
              from seller_trip_cells x join seller_trip_columns c on c.id = x.column_id
              where t.id in (c.trip_id, c.target_trip_id) group by 1) q on q.product_id = p.id
            where (l.id is not null or q.qty is not null) and lower(trim(coalesce(p.category, ''))) <> 'traiteur')) end
      ) order by t.trip_date desc), '[]')
      from (select x.*, row_number() over (order by x.trip_date desc) n from seller_trips x where x.seller_id = me.id) t),
    'products', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'name_fr', p.name_fr, 'category', p.category, 'unit', p.unit,
        'sort_order', p.sort_order, 'price', round(seller_price_ttc(p, me.kind), 2))), '[]')
      from products p
      where p.active and seller_price_ttc(p, me.kind) > 0
        and (me.kind = 'traiteur' or lower(trim(coalesce(p.category, ''))) <> 'traiteur')),
    'discounts', (select coalesce(jsonb_agg(jsonb_build_object(
        'client_id', d.client_id, 'product_id', d.product_id, 'amount', d.amount)), '[]')
      from client_product_discounts d join clients c on c.id = d.client_id where c.seller_id = me.id),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'phone', c.phone, 'address', c.address,
        'has_opening', c.opening_debt is not null, 'balance', b.balance)), '[]')
      from clients c join client_balances b on b.client_id = c.id where c.seller_id = me.id and c.active),
    'moves', (select coalesce(jsonb_agg(m), '[]') from (
        select s.id, 'sale' as type, s.client_id, s.made_at, s.total, s.paid,
          (select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'name', l.product_name,
             'quantity', l.quantity, 'unit_price', l.unit_price)) from client_sale_lines l where l.sale_id = s.id) as lines
        from client_sales s join clients c on c.id = s.client_id
        where c.seller_id = me.id and s.seller_id = me.id and s.cancelled_at is null and s.made_at > now() - interval '30 days'
        union all
        select p.id, 'payment', p.client_id, p.made_at, 0, p.amount, null
        from client_payments p join clients c on c.id = p.client_id
        where c.seller_id = me.id and p.seller_id = me.id and p.cancelled_at is null and p.made_at > now() - interval '30 days'
      ) m));
end $$;

-- ---------- Contrôle : fiches de tournée contre saisie du vendeur ----------
-- Quantités officielles (table sales, remplie à la clôture) et quantités saisies
-- sur le téléphone. Lecture seule : rien n'est ajouté au CA.
create or replace function rep_gap(p_seller uuid, p_from date, p_to date)
returns table (product_id uuid, name text, sheet numeric, entered numeric)
language sql stable set search_path = public as $$
  with a as (
    select s.product_id, sum(s.quantity) q from sales s
    where s.seller_id = p_seller and s.sale_date between p_from and p_to group by 1
  ), b as (
    select l.product_id, sum(l.quantity) q from client_sale_lines l join client_sales s on s.id = l.sale_id
    where s.seller_id = p_seller and s.cancelled_at is null
      and (s.made_at at time zone 'Africa/Casablanca')::date between p_from and p_to group by 1
  )
  select p.id, p.name, coalesce(a.q, 0), coalesce(b.q, 0)
  from products p left join a on a.product_id = p.id left join b on b.product_id = p.id
  where coalesce(a.q, 0) <> coalesce(b.q, 0)
  order by abs(coalesce(a.q, 0) - coalesce(b.q, 0)) desc;
$$;

-- ---------- Verrouillage de toutes les tables ----------
-- Policy RESTRICTIVE : elle s'ajoute à « auth_all » (condition ET), donc relancer
-- une ancienne migration ne rouvre pas les accès. Relancer ce fichier après avoir
-- créé une nouvelle table.
do $$
declare r record;
begin
  for r in select c.relname, c.relrowsecurity from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
             and c.relname not in ('app_owners', 'app_secrets') loop
    if not r.relrowsecurity then
      execute format('alter table public.%I enable row level security', r.relname);
    end if;
    execute format('drop policy if exists "auth_all" on public.%I', r.relname);
    execute format('create policy "auth_all" on public.%I for all to authenticated using (true) with check (true)', r.relname);
    execute format('drop policy if exists "owner_only" on public.%I', r.relname);
    execute format('create policy "owner_only" on public.%I as restrictive for all to public using ((select is_owner())) with check ((select is_owner()))', r.relname);
  end loop;
end $$;

drop policy if exists "product_images_owner" on storage.objects;
create policy "product_images_owner" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'product-images' or (select is_owner()))
  with check (bucket_id <> 'product-images' or (select is_owner()));

-- Mot de passe Gmail : propriétaire uniquement (remplace les versions de migration_settings.sql).
create or replace function set_app_secret(p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'unauthorized'; end if;
  if not app_secret_key_ok(p_key) then raise exception 'invalid key'; end if;
  if coalesce(trim(p_value), '') = '' then
    delete from app_secrets where key = p_key;
  else
    insert into app_secrets (key, value, updated_at) values (p_key, p_value, now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
end $$;

create or replace function get_app_secret(p_key text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'unauthorized'; end if;
  if not app_secret_key_ok(p_key) then raise exception 'invalid key'; end if;
  return (select value from app_secrets where key = p_key);
end $$;

do $$
declare f text;
begin
  foreach f in array array['is_owner()', 'my_seller_id()', 'my_role()', 'list_accounts()', 'set_account_access(uuid, text)',
                           'rep_sync(jsonb)', 'rep_gap(uuid, date, date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- Évaluée par les policies aussi pour un visiteur non connecté (réponse : false).
grant execute on function is_owner() to anon;

-- Contrôle : les comptes listés ici ont l'accès complet. Si un vendeur y figure,
-- changez son accès dans la page « Vendeurs » avant de lui donner l'application.
select u.email as acces_complet from app_owners o join auth.users u on u.id = o.user_id;
