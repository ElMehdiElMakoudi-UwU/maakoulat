-- =====================================================================
-- Maakoulat — Migration "Registre des ventes du dossier comptable"
-- (additive, idempotente). À exécuter dans Supabase > SQL Editor APRÈS
-- migration_compta.sql.
--
-- Les factures de vente du dossier comptable (générées depuis les crédits
-- du relevé bancaire) ont désormais leurs propres tables, séparées des
-- factures de la page « Factures » (sales_invoices / sales_invoice_items).
-- La numérotation reste commune (app_settings.invoice_start_number).
-- Les factures existantes marquées source = 'dossier' sont déplacées.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------- En-tête ----------
create table if not exists dossier_sales_invoices (
  id                  uuid primary key default gen_random_uuid(),
  inv_number          int,                                    -- n° attribué à la finalisation
  month               text not null,                          -- 'YYYY-MM' (dossier)
  client_id           uuid references clients(id) on delete set null,
  client_name         text,
  client_ice          text,
  client_if           text,
  client_address      text,
  inv_date            date not null default current_date,
  target_ttc          numeric(14,2) not null default 0,       -- montant TTC (crédit du relevé)
  discount_rate       numeric(5,2) not null default 0,
  vat_rate            numeric(5,2),                           -- taux unique de la facture
  payment_mode        text,                                   -- 'espece','virement','cheque','autre'
  bank_transaction_id uuid references bank_transactions(id) on delete set null,
  status              text not null default 'draft' check (status in ('draft','final')),
  note                text,
  created_at          timestamptz not null default now()
);
create index if not exists idx_dsinv_month on dossier_sales_invoices(month);
create unique index if not exists uq_dsinv_number on dossier_sales_invoices(inv_number) where inv_number is not null;

-- ---------- Lignes ----------
create table if not exists dossier_sales_invoice_items (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references dossier_sales_invoices(id) on delete cascade,
  product_id   uuid references products(id) on delete set null,
  designation  text not null,
  unit         text,
  quantity     numeric(12,2) not null default 0,
  unit_price   numeric(12,3) not null default 0,              -- PU HT
  vat_rate     numeric(5,2) not null default 0,
  sort_order   int not null default 0
);
create index if not exists idx_dsitems_invoice on dossier_sales_invoice_items(invoice_id);

-- ---------- RLS ----------
alter table dossier_sales_invoices      enable row level security;
alter table dossier_sales_invoice_items enable row level security;
drop policy if exists "auth_all" on dossier_sales_invoices;
create policy "auth_all" on dossier_sales_invoices for all to authenticated using (true) with check (true);
drop policy if exists "auth_all" on dossier_sales_invoice_items;
create policy "auth_all" on dossier_sales_invoice_items for all to authenticated using (true) with check (true);

-- ---------- Déplacement des factures existantes du dossier ----------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_name = 'sales_invoices' and column_name = 'source') then
    insert into dossier_sales_invoices (
      id, inv_number, month, client_id, client_name, client_ice, client_if, client_address,
      inv_date, target_ttc, discount_rate, vat_rate, payment_mode, bank_transaction_id,
      status, note, created_at)
    select id, inv_number, month, client_id, client_name, client_ice, client_if, client_address,
           inv_date, target_ttc, discount_rate, vat_rate, payment_mode, bank_transaction_id,
           status, note, created_at
      from sales_invoices where source = 'dossier'
    on conflict (id) do nothing;

    insert into dossier_sales_invoice_items (
      id, invoice_id, product_id, designation, unit, quantity, unit_price, vat_rate, sort_order)
    select it.id, it.invoice_id, it.product_id, it.designation, it.unit, it.quantity,
           it.unit_price, it.vat_rate, it.sort_order
      from sales_invoice_items it
      join sales_invoices s on s.id = it.invoice_id
     where s.source = 'dossier'
    on conflict (id) do nothing;

    -- les lignes partent en cascade
    delete from sales_invoices where source = 'dossier';
  end if;
end $$;
