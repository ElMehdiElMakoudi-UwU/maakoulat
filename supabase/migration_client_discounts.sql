-- =====================================================================
-- Remises clients par produit (DH par unité), saisies une fois sur la page
-- Clients et reprises automatiquement dans la caisse des tournées
-- (ex. Sindibad : 5 DH par tortilla 30 cm). Idempotent.
-- =====================================================================

create table if not exists client_product_discounts (
  client_id   uuid not null references clients(id) on delete cascade,
  product_id  uuid not null references products(id) on delete cascade,
  amount      numeric(12,2) not null default 0 check (amount >= 0),
  primary key (client_id, product_id)
);

alter table client_product_discounts enable row level security;
drop policy if exists "auth_all" on client_product_discounts;
create policy "auth_all" on client_product_discounts for all to authenticated using (true) with check (true);

-- Lignes de remise de la caisse : client et produit concernés
alter table seller_trip_cash add column if not exists client_id uuid references clients(id) on delete set null;
alter table seller_trip_cash add column if not exists product_id uuid references products(id) on delete set null;
