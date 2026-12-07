-- Photo produit : utilisée dans le tableau Produits et dans le catalogue client (PDF).
-- À exécuter dans Supabase > SQL Editor. Idempotent.
alter table products add column if not exists image_url text;

-- Bucket public (lecture libre par URL, pour l'affichage et l'impression du catalogue).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Seuls les utilisateurs connectés peuvent ajouter, remplacer ou supprimer des photos.
drop policy if exists "product_images_write" on storage.objects;
create policy "product_images_write" on storage.objects for all to authenticated
  using (bucket_id = 'product-images') with check (bucket_id = 'product-images');
