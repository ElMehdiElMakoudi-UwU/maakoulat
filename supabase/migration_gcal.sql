-- =====================================================================
-- Maakoulat — Migration "Chèques depuis Google Agenda" (additive)
-- À exécuter dans Supabase > SQL Editor APRÈS migration_cheques.sql et
-- migration_settings.sql. Idempotent. Aucune nouvelle table : inutile de
-- relancer migration_vendeurs.sql.
-- =====================================================================

-- Événement d'où vient le chèque (null = saisi dans l'application).
-- L'index unique empêche deux onglets ouverts d'importer deux fois le même chèque.
alter table supplier_cheques add column if not exists gcal_key text;
create unique index if not exists idx_cheques_gcal_key on supplier_cheques(gcal_key);

-- L'adresse secrète de l'agenda est rangée avec le mot de passe Gmail (app_secrets).
create or replace function app_secret_key_ok(p_key text) returns boolean
language sql immutable as $$
  select p_key in ('gmail_app_password', 'gcal_ics_url');
$$;
