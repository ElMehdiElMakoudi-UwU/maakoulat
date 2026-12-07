-- =====================================================================
-- Maakoulat — Migration "Demandes de devis" (aux fournisseurs)
-- À exécuter dans Supabase > SQL Editor. Idempotent.
-- =====================================================================

create extension if not exists "pgcrypto";

-- Stockage des images de référence (bucket partagé avec les photos produits)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "product_images_write" on storage.objects;
create policy "product_images_write" on storage.objects for all to authenticated
  using (bucket_id = 'product-images') with check (bucket_id = 'product-images');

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
