-- =====================================================================================================
-- ALL I CAN · KI-Einstellung je Firma (Phase D, D5b) · Supabase / PostgreSQL 15+ · wiederholbar
--   · org_settings.ai_provider (sim/ollama/n8n, Standard sim) und org_settings.ai_model (Ollama-Modell): gilt für alle
--     Geräte der Firma. Adressen und Geheimnisse stehen nie in der Datenbank (.env.local auf dem App-Server).
--   · Lesen und ändern wie die übrigen Firmen-Einstellungen (Policies set_select / set_update: ändern ab Administrator,
--     nie Tablet, kein anon). Jede Änderung protokolliert der vorhandene Trigger org_settings_audit (master_data_log, Hash-Kette).
-- VORAUSSETZUNG: Migrationen bis stammdaten / anbindung.
-- =====================================================================================================

alter table public.org_settings add column if not exists ai_provider text not null default 'sim';
alter table public.org_settings add column if not exists ai_model text not null default 'qwen2.5:7b';
alter table public.org_settings drop constraint if exists org_settings_ai_check;
alter table public.org_settings add constraint org_settings_ai_check
  check (ai_provider in ('sim', 'ollama', 'n8n') and ai_model ~ '^[a-zA-Z0-9._:-]+$' and char_length(ai_model) <= 80);
