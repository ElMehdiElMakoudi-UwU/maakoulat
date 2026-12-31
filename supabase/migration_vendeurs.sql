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

-- ---------- Stock voiture et chargements ----------
-- Un chargement = une colonne « dépôt → vendeur » sur la tournée en cours du responsable
-- du dépôt (comme sur la page Tournées) : elle sort de son stock et entre dans celui du
-- vendeur. La colonne porte l'id de la demande ; les quantités chargées ne sont que là.
create table if not exists load_requests (
  id         uuid primary key, -- vient du téléphone : un renvoi ne crée pas de doublon
  seller_id  uuid not null references sellers(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending','approved','refused','cancelled')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create index if not exists idx_load_requests_seller on load_requests(seller_id, created_at);
-- Quantités demandées ; aucune ligne pour un chargement direct, sans demande.
create table if not exists load_request_lines (
  request_id uuid not null references load_requests(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  quantity   numeric(12,3) not null check (quantity > 0),
  primary key (request_id, product_id)
);

-- Lignes d'une tournée : mêmes règles de signe que src/lib/trips.ts (colSign, isReceivedCheckOnly).
create or replace function trip_rows(p_trip uuid)
returns table (product_id uuid, unit_price numeric, dep numeric, returned numeric)
language sql stable set search_path = public as $$
  with own_in as (
    select exists (select 1 from seller_trip_columns c join seller_trip_cells x on x.column_id = c.id
      join seller_trips t on t.id = c.trip_id join sellers s on s.id = t.seller_id
      where c.trip_id = p_trip and c.kind = 'in' and x.quantity <> 0 and not s.depot_manager) as only_check
  ), moves as (
    select x.product_id, sum(x.quantity * case when c.trip_id <> p_trip then case when only_check then 0 else 1 end
      when c.kind = 'in' then 1 else -1 end) as qty
    from seller_trip_columns c join seller_trip_cells x on x.column_id = c.id cross join own_in
    where p_trip in (c.trip_id, c.target_trip_id) group by 1
  )
  select coalesce(l.product_id, m.product_id), l.unit_price, coalesce(l.in_car, 0) + coalesce(m.qty, 0), l.returned
  from (select * from seller_trip_lines where trip_id = p_trip) l full join moves m on m.product_id = l.product_id;
$$;

-- Début réel d'une tournée. Créée le jour même : ce qui précède sa création est dans la tournée d'avant.
create or replace function trip_since(t seller_trips) returns timestamptz
language sql stable as $$
  select case when (t.created_at at time zone 'Africa/Casablanca')::date = t.trip_date then t.created_at
    else t.trip_date::timestamp at time zone 'Africa/Casablanca' end;
$$;

-- Stock dans la voiture (ou au dépôt pour son responsable), d'après la dernière tournée :
-- en cours, départ moins ce que le vendeur a saisi comme vendu ; clôturée ou comptée, le retour.
create or replace function seller_stock(p_seller uuid)
returns table (product_id uuid, name text, category text, sort_order int, loaded numeric, sold numeric, quantity numeric)
language sql stable set search_path = public as $$
  with t as (
    select x.id, x.closed, trip_since(x) as since from seller_trips x where seller_id = p_seller order by trip_date desc limit 1
  ), app as (
    select l.product_id, sum(l.quantity) as qty from t join client_sales s on s.seller_id = p_seller and s.made_at >= t.since and s.cancelled_at is null
      join client_sale_lines l on l.sale_id = s.id where not t.closed group by 1
  ), r as (
    select coalesce(x.product_id, app.product_id) as product_id, x.returned, coalesce(x.dep, 0) as dep, coalesce(app.qty, 0) as qty
    from (select tr.* from t, trip_rows(t.id) tr) x full join app on app.product_id = x.product_id
  )
  select p.id, p.name, p.category, p.sort_order, r.dep,
    case when t.closed or r.returned is not null then r.dep - coalesce(r.returned, 0) else r.qty end,
    case when t.closed or r.returned is not null then coalesce(r.returned, 0) else r.dep - r.qty end
  from t, r join products p on p.id = r.product_id
  where (r.dep <> 0 or r.qty <> 0 or r.returned <> 0) and lower(trim(coalesce(p.category, ''))) <> 'traiteur';
$$;

-- Tournée en cours du vendeur. Si la dernière est clôturée, en ouvre une avec
-- « Voiture » = son retour, comme le bouton Créer de la page Tournées.
create or replace function open_trip(p_seller sellers) returns uuid
language plpgsql set search_path = public as $$
declare
  last seller_trips;
  v_id uuid;
begin
  select * into last from seller_trips where seller_id = p_seller.id order by trip_date desc limit 1;
  if last.id is not null and not last.closed then return last.id; end if;
  insert into seller_trips (seller_id, trip_date)
    values (p_seller.id, greatest((now() at time zone 'Africa/Casablanca')::date, last.trip_date + 1)) returning id into v_id;
  insert into seller_trip_lines (trip_id, product_id, in_car, unit_price)
    select v_id, p.id, l.returned, round(seller_price_ttc(p, p_seller.kind), 2)
    from seller_trip_lines l join products p on p.id = l.product_id
    where l.trip_id = last.id and l.returned > 0 and lower(trim(coalesce(p.category, ''))) <> 'traiteur';
  return v_id;
end $$;

create or replace function can_load() returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner() or exists (select 1 from sellers where id = my_seller_id() and depot_manager);
$$;

-- Charge un vendeur depuis le dépôt : accepte la demande p_id (quantités ajustables),
-- ou enregistre un chargement direct si p_id n'est pas une demande.
-- p_lines : [{product_id, quantity}]. Propriétaire ou responsable du dépôt.
create or replace function record_load(p_id uuid, p_seller uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  d sellers;
  s sellers;
  r load_requests;
  v_from uuid;
  v_to uuid;
  v_col uuid;
  v_day text := to_char(now() at time zone 'Africa/Casablanca', 'DD/MM');
begin
  if not can_load() then raise exception 'unauthorized'; end if;
  select * into d from sellers where depot_manager and active order by sort_order limit 1;
  if d.id is null then raise exception 'no_depot'; end if;
  select * into s from sellers where id = p_seller and active and not depot_manager;
  if s.id is null then raise exception 'invalid'; end if;
  perform 1 from sellers where id in (d.id, s.id) order by id for update; -- un chargement à la fois

  select * into r from load_requests where id = p_id;
  if r.id is null then
    insert into load_requests (id, seller_id, status, decided_at, decided_by) values (p_id, s.id, 'approved', now(), auth.uid());
  else
    if r.status = 'approved' and r.decided_by = auth.uid() then return; end if; -- renvoi après coupure
    if r.status <> 'pending' then raise exception 'already_decided'; end if;
    if r.seller_id <> s.id then raise exception 'invalid'; end if;
    update load_requests set status = 'approved', decided_at = now(), decided_by = auth.uid() where id = p_id;
  end if;

  v_from := open_trip(d);
  v_to := open_trip(s);
  insert into seller_trip_columns (id, trip_id, kind, label, target_trip_id, sort_order)
    values (p_id, v_from, 'out_seller', d.name || ' → ' || s.name || ' ' || v_day, v_to,
            (select count(*) from seller_trip_columns where trip_id = v_from));
  insert into seller_trip_cells (column_id, product_id, quantity)
    select p_id, p.id, (l->>'quantity')::numeric from jsonb_array_elements(p_lines) l join products p on p.id = (l->>'product_id')::uuid
    where (l->>'quantity')::numeric > 0 and lower(trim(coalesce(p.category, ''))) <> 'traiteur';
  if jsonb_array_length(p_lines) = 0 or (select count(*) from seller_trip_cells where column_id = p_id) <> jsonb_array_length(p_lines) then
    raise exception 'invalid';
  end if;

  -- Chargement déjà saisi à la main sur sa fiche : seules ses propres colonnes comptent
  -- (la colonne reçue sert de contrôle), donc on y ajoute aussi ce chargement.
  if exists (select 1 from seller_trip_columns c join seller_trip_cells x on x.column_id = c.id
             where c.trip_id = v_to and c.kind = 'in' and x.quantity <> 0) then
    insert into seller_trip_columns (trip_id, kind, label, sort_order)
      values (v_to, 'in', 'Chargement ' || v_day, (select count(*) from seller_trip_columns where trip_id = v_to)) returning id into v_col;
    insert into seller_trip_cells select v_col, product_id, quantity from seller_trip_cells where column_id = p_id;
  end if;

  update seller_trips t set sales_total =
      coalesce((select round(sum((x.dep - x.returned) * x.unit_price), 2) from trip_rows(t.id) x where x.returned is not null), 0)
    where t.id in (v_from, v_to);
end $$;

create or replace function refuse_load(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_load() then raise exception 'unauthorized'; end if;
  update load_requests set status = 'refused', decided_at = now(), decided_by = auth.uid()
    where id = p_id and (status = 'pending' or (status = 'refused' and decided_by = auth.uid()));
  if not found then raise exception 'already_decided'; end if;
end $$;

-- ---------- Caisse : remises, versements à la banque, écarts ----------
-- Un vendeur déclare ce qu'il remet ; le responsable du dépôt ou le propriétaire saisit ce
-- qu'il a reçu. À la confirmation, le montant reçu devient une ligne de caisse de la tournée.
create table if not exists cash_handovers (
  id          uuid primary key,
  seller_id   uuid not null references sellers(id) on delete restrict,
  trip_id     uuid references seller_trips(id) on delete set null,
  status      text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  cash        numeric(12,2) not null check (cash >= 0),
  cheques     numeric(12,2) not null check (cheques >= 0),
  got_cash    numeric(12,2) check (got_cash >= 0),
  got_cheques numeric(12,2) check (got_cheques >= 0),
  receiver_id uuid references sellers(id) on delete set null, -- null = le propriétaire
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid,
  check (cash + cheques > 0)
);
create index if not exists idx_cash_handovers_seller on cash_handovers(seller_id, created_at);

-- Versement à la banque par le responsable du dépôt : un montant par vendeur (le sien, celui de Mohammed).
create table if not exists cash_deposits (
  id           uuid primary key,
  seller_id    uuid not null references sellers(id) on delete restrict,
  day          date not null,
  created_at   timestamptz not null default now(),
  cancelled_at timestamptz
);
create table if not exists cash_deposit_parts (
  deposit_id uuid not null references cash_deposits(id) on delete cascade,
  seller_id  uuid not null references sellers(id) on delete restrict,
  amount     numeric(12,2) not null check (amount > 0),
  primary key (deposit_id, seller_id)
);
-- Dépenses payées par le vendeur sur son encaisse. Seul le propriétaire valide ; avant, rien n'est soustrait.
create table if not exists seller_expenses (
  id         uuid primary key,
  seller_id  uuid not null references sellers(id) on delete restrict,
  trip_id    uuid references seller_trips(id) on delete set null,
  status     text not null default 'pending' check (status in ('pending','approved','refused','cancelled')),
  day        date not null,
  label      text not null check (trim(label) <> ''),
  amount     numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create index if not exists idx_seller_expenses_seller on seller_expenses(seller_id, created_at);
-- Remise, versement ou dépense à l'origine de la ligne : elle ne se corrige qu'en annulant celui-ci.
alter table seller_trip_cash add column if not exists source_id uuid;
create index if not exists idx_trip_cash_source on seller_trip_cash(source_id);

create or replace function trip_cash_total(p_trip uuid) returns void
language sql set search_path = public as $$
  update seller_trips set cash_total = coalesce((select round(sum(case when kind = 'discount' and quantity is not null and unit_amount is not null
    then quantity * unit_amount else amount end), 2) from seller_trip_cash where trip_id = p_trip), 0) where id = p_trip;
$$;

-- Caisse d'un vendeur, tournée par tournée depuis sa première saisie dans l'application.
-- balance = ce qu'il devrait avoir en main à la fin de la tournée (reports compris).
create or replace function seller_cash(p_seller uuid)
returns table (trip_id uuid, trip_date date, closed boolean, collected numeric, handed numeric, expenses numeric, balance numeric)
language sql stable set search_path = public as $$
  with t as (
    select x.id, x.trip_date, x.closed, case when lag(x.id) over w is null then '-infinity' else trip_since(x) end as since,
      coalesce(trip_since(lead(x) over w), 'infinity') as until
    from seller_trips x where x.seller_id = p_seller window w as (order by x.trip_date)
  ), r as (
    select t.*,
      coalesce((select sum(s.paid) from client_sales s where s.seller_id = p_seller and s.cancelled_at is null and s.made_at >= t.since and s.made_at < t.until), 0)
      + coalesce((select sum(p.amount) from client_payments p where p.seller_id = p_seller and p.cancelled_at is null and p.made_at >= t.since and p.made_at < t.until), 0) as collected,
      coalesce((select sum(c.amount) from seller_trip_cash c where c.trip_id = t.id and c.kind in ('cash', 'deposit')), 0) as handed,
      coalesce((select sum(c.amount) from seller_trip_cash c where c.trip_id = t.id and c.kind = 'expense'), 0) as expenses,
      exists (select 1 from seller_trip_cash c where c.trip_id = t.id and c.source_id is not null) as used
    from t
  ), started as (
    select r.*, bool_or(r.collected <> 0 or r.used) over (order by r.trip_date) as on_app from r
  )
  select id, trip_date, closed, collected, handed, expenses, sum(collected - handed - expenses) over (order by trip_date)
  from started where on_app order by trip_date desc;
$$;

-- État complet : pour un vendeur, le sien ; pour le responsable du dépôt et le propriétaire (null), tout.
create or replace function cash_state(p_seller uuid default null) returns jsonb
language sql stable set search_path = public as $$
  with d as (select id from sellers where depot_manager and active order by sort_order limit 1),
  who as (
    select s.* from sellers s where s.id = p_seller
      or ((p_seller is null or p_seller = (select id from d)) and s.active and s.kind = 'retail')
  )
  select jsonb_build_object(
    'sellers', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'depot_manager', w.depot_manager,
        'trips', (select coalesce(jsonb_agg(c order by c.trip_date desc), '[]') from (select * from seller_cash(w.id) limit 15) c),
        -- Espèces confiées au responsable du dépôt, pas encore à la banque
        'held', case when w.depot_manager then 0 else
          coalesce((select sum(h.got_cash) from cash_handovers h where h.seller_id = w.id and h.status = 'confirmed' and h.receiver_id = (select id from d)), 0)
          - coalesce((select sum(p.amount) from cash_deposit_parts p join cash_deposits x on x.id = p.deposit_id
              where p.seller_id = w.id and x.cancelled_at is null), 0) end) order by w.depot_manager desc, w.sort_order), '[]') from who w),
    'handovers', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'seller_id', h.seller_id, 'seller', w.name, 'status', h.status,
        'cash', h.cash, 'cheques', h.cheques, 'got_cash', h.got_cash, 'got_cheques', h.got_cheques, 'receiver', r.name, 'created_at', h.created_at)
        order by h.created_at desc), '[]')
      from cash_handovers h join who w on w.id = h.seller_id left join sellers r on r.id = h.receiver_id
      where h.status = 'pending' or h.created_at > now() - interval '60 days'),
    -- Chaque vendeur voit ses dépenses ; le propriétaire, toutes.
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'seller', s.name, 'status', e.status, 'day', e.day,
        'label', e.label, 'amount', e.amount, 'seller_id', e.seller_id) order by e.day desc, e.created_at desc), '[]')
      from seller_expenses e join sellers s on s.id = e.seller_id
      where (p_seller is null or e.seller_id = p_seller) and (e.status = 'pending' or e.created_at > now() - interval '60 days')),
    'deposits', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'day', x.day, 'cancelled', x.cancelled_at is not null,
        'parts', (select jsonb_agg(jsonb_build_object('seller_id', p.seller_id, 'seller', s.name, 'amount', p.amount) order by s.depot_manager desc, s.sort_order)
          from cash_deposit_parts p join sellers s on s.id = p.seller_id where p.deposit_id = x.id)) order by x.day desc, x.created_at desc), '[]')
      from cash_deposits x where x.day > current_date - 60 and (p_seller is null or p_seller = (select id from d))));
$$;

-- Confirme une remise avec les montants comptés. Celui qui confirme est celui qui a l'argent.
create or replace function confirm_handover(p_id uuid, p_cash numeric, p_cheques numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  h cash_handovers;
  v_to text;
begin
  if not can_load() then raise exception 'unauthorized'; end if;
  select * into h from cash_handovers where id = p_id for update;
  if h.id is null or p_cash is null or p_cheques is null or p_cash < 0 or p_cheques < 0 then raise exception 'invalid'; end if;
  if h.status = 'confirmed' and h.decided_by = auth.uid() then return; end if; -- renvoi après coupure
  if h.status <> 'pending' then raise exception 'already_decided'; end if;
  if h.seller_id = my_seller_id() then raise exception 'unauthorized'; end if;
  update cash_handovers set status = 'confirmed', got_cash = p_cash, got_cheques = p_cheques, decided_at = now(), decided_by = auth.uid(),
    receiver_id = case when is_owner() then null else my_seller_id() end where id = p_id;
  select 'Remis' || coalesce(' à ' || max(name), ' au responsable') || to_char(h.created_at at time zone 'Africa/Casablanca', ' DD/MM')
    into v_to from sellers where id = my_seller_id() and not is_owner();
  insert into seller_trip_cash (trip_id, kind, label, amount, source_id)
    select h.trip_id, k, l, a, p_id from (values ('cash', v_to, p_cash), ('deposit', 'Chèques · ' || v_to, p_cheques)) x(k, l, a)
    where a > 0 and h.trip_id is not null;
  perform trip_cash_total(h.trip_id);
end $$;

-- Valide (la dépense devient une ligne de la tournée) ou refuse. Propriétaire uniquement.
create or replace function decide_expense(p_id uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  e seller_expenses;
  v_trip uuid;
begin
  if not is_owner() then raise exception 'unauthorized'; end if;
  update seller_expenses set status = case when p_ok then 'approved' else 'refused' end, decided_at = now(), decided_by = auth.uid()
    where id = p_id and status = 'pending' returning * into e;
  if e.id is null then raise exception 'already_decided'; end if;
  if p_ok then
    -- Tournée clôturée entre-temps : sa fiche ne bouge plus, la dépense va sur la dernière.
    select id into v_trip from seller_trips where seller_id = e.seller_id order by (id = e.trip_id and not closed) desc nulls last, trip_date desc limit 1;
    if v_trip is null then raise exception 'no_trip'; end if;
    insert into seller_trip_cash (trip_id, kind, label, amount, source_id)
      values (v_trip, 'expense', e.label || to_char(e.day, ' DD/MM'), e.amount, e.id);
    perform trip_cash_total(v_trip);
  end if;
end $$;

-- Erreur de saisie : le propriétaire annule une remise confirmée, un versement ou une dépense validée.
create or replace function cancel_cash(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_trip uuid;
begin
  if not is_owner() then raise exception 'unauthorized'; end if;
  update cash_handovers set status = 'cancelled' where id = p_id;
  update seller_expenses set status = 'cancelled' where id = p_id;
  update cash_deposits set cancelled_at = coalesce(cancelled_at, now()) where id = p_id;
  for v_trip in select distinct trip_id from seller_trip_cash where source_id = p_id loop
    delete from seller_trip_cash where source_id = p_id and trip_id = v_trip;
    perform trip_cash_total(v_trip);
  end loop;
end $$;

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
  v_trip uuid;
  v_month date := date_trunc('month', now() at time zone 'Africa/Casablanca')::date;
begin
  select * into me from sellers where id = my_seller_id();
  if me.id is null then raise exception 'not_a_rep'; end if;

  for op in select * from jsonb_array_elements(p_ops) loop
    begin
      v_id := (op->>'id')::uuid;
      v_client := nullif(op->>'client_id', '')::uuid;
      v_at := least(coalesce((op->>'made_at')::timestamptz, now()), now());

      if op->>'type' like 'load%' or op->>'type' like 'cash%' then
        case op->>'type'
          when 'load_request' then
            if me.depot_manager then raise exception 'invalid'; end if;
            insert into load_requests (id, seller_id, created_at) values (v_id, me.id, v_at)
              on conflict (id) do nothing returning true into v_new;
            if v_new then
              insert into load_request_lines (request_id, product_id, quantity)
                select v_id, (l->>'product_id')::uuid, (l->>'quantity')::numeric from jsonb_array_elements(op->'lines') l;
              if not found then raise exception 'invalid'; end if;
            end if;
          when 'load_cancel' then
            update load_requests set status = 'cancelled', decided_at = now(), decided_by = auth.uid()
              where id = (op->>'request_id')::uuid and seller_id = me.id and status in ('pending', 'cancelled');
            if not found then raise exception 'already_decided'; end if;
          when 'load' then perform record_load(coalesce((op->>'request_id')::uuid, v_id), (op->>'seller_id')::uuid, op->'lines');
          when 'load_refuse' then perform refuse_load((op->>'request_id')::uuid);
          when 'cash_handover' then
            if me.depot_manager then raise exception 'invalid'; end if;
            -- Même clôturée, la dernière tournée est celle dont il rend l'argent.
            select id into v_trip from seller_trips where seller_id = me.id order by trip_date desc limit 1;
            if v_trip is null then raise exception 'no_trip'; end if;
            insert into cash_handovers (id, seller_id, trip_id, cash, cheques, created_at)
              values (v_id, me.id, v_trip, (op->>'cash')::numeric, (op->>'cheques')::numeric, v_at) on conflict (id) do nothing;
          when 'cash_cancel' then
            update cash_handovers set status = 'cancelled', decided_at = now(), decided_by = auth.uid()
              where id = (op->>'request_id')::uuid and seller_id = me.id and (status = 'pending' or (status = 'cancelled' and decided_by = auth.uid()));
            if not found then
              update seller_expenses set status = 'cancelled', decided_at = now(), decided_by = auth.uid()
                where id = (op->>'request_id')::uuid and seller_id = me.id and (status = 'pending' or (status = 'cancelled' and decided_by = auth.uid()));
            end if;
            if not found then raise exception 'already_decided'; end if;
          when 'cash_expense' then
            select id into v_trip from seller_trips where seller_id = me.id order by trip_date desc limit 1;
            if v_trip is null then raise exception 'no_trip'; end if;
            insert into seller_expenses (id, seller_id, trip_id, day, label, amount, created_at)
              values (v_id, me.id, v_trip, least((op->>'day')::date, (now() at time zone 'Africa/Casablanca')::date), trim(op->>'label'), (op->>'amount')::numeric, v_at)
              on conflict (id) do nothing;
          when 'cash_confirm' then perform confirm_handover((op->>'request_id')::uuid, (op->>'cash')::numeric, (op->>'cheques')::numeric);
          when 'cash_deposit' then
            if not me.depot_manager then raise exception 'unauthorized'; end if;
            insert into cash_deposits (id, seller_id, day) values (v_id, me.id, least((op->>'day')::date, (now() at time zone 'Africa/Casablanca')::date))
              on conflict (id) do nothing returning true into v_new;
            if v_new then
              insert into cash_deposit_parts (deposit_id, seller_id, amount)
                select v_id, s.id, (l->>'amount')::numeric from jsonb_array_elements(op->'parts') l join sellers s on s.id = (l->>'seller_id')::uuid;
              if (select count(*) from cash_deposit_parts where deposit_id = v_id) <> greatest(jsonb_array_length(op->'parts'), 1) then raise exception 'invalid'; end if;
              -- Son propre argent solde sa tournée ; celui des autres l'a déjà fait à la confirmation.
              if exists (select 1 from cash_deposit_parts where deposit_id = v_id and seller_id = me.id) then
                select id into v_trip from seller_trips where seller_id = me.id order by trip_date desc limit 1;
                if v_trip is null then raise exception 'no_trip'; end if;
                insert into seller_trip_cash (trip_id, kind, label, amount, source_id)
                  select v_trip, 'deposit', 'Banque ' || to_char(d.day, 'DD/MM'), p.amount, v_id
                  from cash_deposit_parts p join cash_deposits d on d.id = p.deposit_id where d.id = v_id and p.seller_id = me.id;
                perform trip_cash_total(v_trip);
              end if;
            end if;
          else raise exception 'invalid';
        end case;
        res := res || jsonb_build_object('id', op->>'id', 'ok', true);
        continue;
      end if;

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
        'error', case when sqlerrm in ('client_not_yours', 'invalid', 'already_decided', 'no_depot', 'no_trip', 'unauthorized') then sqlerrm else 'invalid' end);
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
    'cash', cash_state(me.id),
    'stock', (select coalesce(jsonb_agg(k), '[]') from seller_stock(me.id) k),
    -- Ses demandes et chargements ; ceux de tous les vendeurs pour le responsable du dépôt.
    'loads', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', q.id, 'seller_id', q.seller_id, 'seller', s.name, 'status', q.status, 'created_at', q.created_at,
        'lines', (select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'category', p.category,
            'sort_order', p.sort_order, 'asked', a.quantity, 'loaded', x.quantity)), '[]')
          from products p
          left join load_request_lines a on a.product_id = p.id and a.request_id = q.id
          left join seller_trip_cells x on x.product_id = p.id and x.column_id = q.id
          where a.quantity is not null or x.quantity is not null)) order by q.created_at desc), '[]')
      from load_requests q join sellers s on s.id = q.seller_id
      where (me.depot_manager or q.seller_id = me.id) and (q.status = 'pending' or q.created_at > now() - interval '30 days')),
    'load_sellers', case when me.depot_manager then (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.sort_order), '[]')
      from sellers s where s.active and not s.depot_manager and s.kind = 'retail') end,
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
                           'rep_sync(jsonb)', 'rep_gap(uuid, date, date)', 'can_load()', 'record_load(uuid, uuid, jsonb)', 'refuse_load(uuid)',
                           'trip_rows(uuid)', 'seller_stock(uuid)', 'open_trip(sellers)', 'trip_since(seller_trips)', 'trip_cash_total(uuid)',
                           'seller_cash(uuid)', 'cash_state(uuid)', 'confirm_handover(uuid, numeric, numeric)', 'cancel_cash(uuid)', 'decide_expense(uuid, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- Évaluée par les policies aussi pour un visiteur non connecté (réponse : false).
grant execute on function is_owner() to anon;

-- Contrôle : les comptes listés ici ont l'accès complet. Si un vendeur y figure,
-- changez son accès dans la page « Vendeurs » avant de lui donner l'application.
select u.email as acces_complet from app_owners o join auth.users u on u.id = o.user_id;
