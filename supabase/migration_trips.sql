-- =====================================================================
-- Tournées vendeurs : remplace les fiches Excel « FS MM-AAAA ».
--
-- Une tournée = un vendeur + une date. Par produit :
--   départ = voiture (retour de la tournée précédente)
--          + colonnes d'entrée (sorties dépôt, commandes)
--          + colonnes reçues d'un autre vendeur (ex. Hamza -> Mohammed)
--          - colonnes de sortie (remis à un vendeur ou à un client)
--   vendu  = départ - retour
-- Caisse : reste = reste précédent + CA - dépenses - remises - versements - espèces.
-- À la clôture : les quantités vendues vont dans `sales` ; pour le
-- responsable du dépôt (Hamza) le retour devient l'inventaire du jour.
-- Idempotent.
-- =====================================================================

alter table sellers add column if not exists depot_manager boolean not null default false;
update sellers set depot_manager = true where lower(trim(name)) = 'hamza' and not depot_manager;

create table if not exists seller_trips (
  id           uuid primary key default gen_random_uuid(),
  seller_id    uuid not null references sellers(id) on delete cascade,
  trip_date    date not null,
  closed       boolean not null default false,
  sales_total  numeric(12,2) not null default 0,  -- CA TTC, recalculé à chaque enregistrement
  cash_total   numeric(12,2) not null default 0,  -- Σ lignes de caisse
  credit_adjust numeric(12,2) not null default 0, -- reprise du solde Excel / correction
  created_at   timestamptz not null default now(),
  unique (seller_id, trip_date)
);
create index if not exists idx_trips_seller_date on seller_trips(seller_id, trip_date);

create table if not exists seller_trip_lines (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references seller_trips(id) on delete cascade,
  product_id  uuid not null references products(id) on delete cascade,
  unit_price  numeric(12,2) not null default 0,   -- prix TTC figé
  in_car      numeric(12,3) not null default 0,   -- « Voiture »
  returned    numeric(12,3),                      -- null = retour pas encore compté
  unique (trip_id, product_id)
);

-- Colonnes ajoutables : 'in' = entrée (sortie dépôt, commande),
-- 'out_seller' = remis à un autre vendeur (entre dans sa tournée target_trip_id),
-- 'out_client' = remis à un client sans paiement (ex. Hamdouni Morad).
create table if not exists seller_trip_columns (
  id             uuid primary key default gen_random_uuid(),
  trip_id        uuid not null references seller_trips(id) on delete cascade,
  kind           text not null check (kind in ('in','out_seller','out_client')),
  label          text not null,
  target_trip_id uuid references seller_trips(id) on delete cascade,
  sort_order     int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists idx_trip_columns_trip on seller_trip_columns(trip_id);
create index if not exists idx_trip_columns_target on seller_trip_columns(target_trip_id);

create table if not exists seller_trip_cells (
  column_id   uuid not null references seller_trip_columns(id) on delete cascade,
  product_id  uuid not null references products(id) on delete cascade,
  quantity    numeric(12,3) not null default 0,
  primary key (column_id, product_id)
);

-- Lignes de caisse ajoutables. Remise : montant = quantité × remise unitaire
-- (ex. Sindibad : 18 tortillas × 5 DH = 90 DH).
create table if not exists seller_trip_cash (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references seller_trips(id) on delete cascade,
  kind        text not null check (kind in ('expense','discount','deposit','cash')),
  label       text not null default '',
  quantity    numeric(12,3),
  unit_amount numeric(12,2),
  amount      numeric(12,2) not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists idx_trip_cash_trip on seller_trip_cash(trip_id);

do $$
declare t text;
begin
  foreach t in array array['seller_trips','seller_trip_lines','seller_trip_columns','seller_trip_cells','seller_trip_cash'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "auth_all" on %I', t);
    execute format('create policy "auth_all" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;
