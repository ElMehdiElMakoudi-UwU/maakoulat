-- =====================================================================
-- Maakoulat — Migration "Demandes de devis" (aux fournisseurs)
-- À exécuter dans Supabase > SQL Editor, après migration_product_image.sql
-- (les images de référence utilisent le bucket « product-images »). Idempotent.
-- =====================================================================

create extension if not exists "pgcrypto";

create table if not exists quote_requests (
  id             uuid primary key default gen_random_uuid(),
  request_date   date not null default current_date,
  supplier_name  text,                 -- libre : le fournisseur n'est pas forcément dans la liste
  supplier_email text,
  intro          text,                 -- paragraphe d'ouverture du courrier
  closing        text,                 -- demande + formule de politesse
  status         text not null default 'draft' check (status in ('draft','sent')),
  created_at     timestamptz not null default now()
);
create index if not exists idx_qr_date on quote_requests(request_date);

create table if not exists quote_request_items (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references quote_requests(id) on delete cascade,
  reference    text,
  designation  text not null,
  image_url    text,                   -- image de référence (bucket product-images, dossier quotes/)
  sort_order   int not null default 0
);
create index if not exists idx_qr_items_request on quote_request_items(request_id);

alter table quote_requests      enable row level security;
alter table quote_request_items enable row level security;

do $$
declare t text;
begin
  foreach t in array array['quote_requests','quote_request_items']
  loop
    execute format('drop policy if exists "auth_all" on %I;', t);
    execute format(
      'create policy "auth_all" on %I for all to authenticated using (true) with check (true);', t);
  end loop;
end $$;
