-- =====================================================================================================
-- ALL I CAN · Fehlermeldung: Foto ist standardmäßig freiwillig (bisher „beim Anlegen“ Pflicht). Wiederholbar.
-- Entscheidung des Inhabers vom 02.01.2027. Einzige Änderung am Katalog: defect.photos Standard 'anlegen' → 'aus'.
-- Eine Firma kann das Foto unter Pflichtfelder weiterhin verlangen; bereits gespeicherte Firmen-Einstellungen bleiben unverändert.
-- src/lib/requiredLogic.ts spiegelt den Katalog (requiredLogic.test.ts vergleicht mit dieser Datei).
-- =====================================================================================================
create or replace function public.required_catalog()
returns table (form text, field text, label text, module text, tbl text, col text, vtype text, min_len int, cond_key text, cond_val text, alt_col text, allowed text[], def text, core boolean, ord int)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('defect', 'article',       'Artikel / Bauteil',            'fehler', 'defects', 'article',       'text',   2,  null::text, null::text, null::text, '{aus,anlegen,abschliessen}'::text[], 'anlegen', false, 10),
    ('defect', 'batch',         'Charge oder Auftragsnummer',   'fehler', 'defects', 'batch',         'text',   3,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 20),
    ('defect', 'error_type',    'Fehlerart',                    'fehler', 'defects', 'error_type',    'text',   1,  null, null, null, '{anlegen}',                  'anlegen', true,  30),
    ('defect', 'location',      'Fehlerort',                    'fehler', 'defects', 'location',      'text',   1,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 40),
    ('defect', 'blocked',       'Sperre ja/nein',               'fehler', 'defects', 'blocked',       'bool',   0,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 50),
    ('defect', 'description',   'Fehlerbeschreibung (mind. 15 Zeichen)', 'fehler', 'defects', 'description', 'text', 15, null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 60),
    ('defect', 'qty',           'Menge',                        'fehler', 'defects', 'qty',           'num',    0,  null, null, null, '{aus,anlegen,abschliessen}', 'aus',     false, 70),
    ('defect', 'photos',        'Foto (mind. eines)',           'fehler', 'defects', 'id',            'photos', 0,  null, null, null, '{aus,anlegen,abschliessen}', 'aus',     false, 80),
    ('defect', 'product_group', 'Produktgruppe (Reklamation)',  'fehler', 'defects', 'product_group', 'text',   1,  'origin', 'reklamation', null, '{aus,anlegen,abschliessen}', 'anlegen', false, 90),
    ('defect', 'fehlerbild',    'Fehlerbild (Reklamation)',     'fehler', 'defects', 'fehlerbild',    'text',   1,  'origin', 'reklamation', 'fehlerbild_proposal', '{aus,anlegen,abschliessen}', 'anlegen', false, 100),
    ('defect', 'delivery_date', 'Lieferdatum (Reklamation)',    'fehler', 'defects', 'delivery_date', 'date',   0,  'origin', 'reklamation', null, '{aus,anlegen,abschliessen}', 'anlegen', false, 110),
    ('document', 'title',         'Titel',                      'dokumente', 'documents', 'title',      'text', 1,  null, null, null, '{anlegen}',          'anlegen', true,  10),
    ('document', 'kind',          'Dokumentart',                'dokumente', 'documents', 'kind',       'text', 1,  null, null, null, '{anlegen}',          'anlegen', true,  20),
    ('document', 'owner',         'Verantwortlich für den Inhalt', 'dokumente', 'documents', 'owner',   'text', 1,  null, null, null, '{aus,anlegen}',      'anlegen', false, 30),
    ('document', 'issuer',        'Herausgeber (externe Dokumente)', 'dokumente', 'documents', 'issuer', 'text', 1, 'kind', 'EXT', null, '{aus,anlegen}', 'anlegen', false, 40),
    ('document', 'process',       'Prozess',                    'dokumente', 'documents', 'process',    'text', 1,  null, null, null, '{aus,anlegen}',      'aus',     false, 50),
    ('document', 'purpose',       'Zweck der Fassung',          'dokumente', 'document_revisions', 'purpose', 'text', 3, 'doc_mode', 'text', null, '{aus,abschliessen}', 'aus', false, 60),
    ('document', 'scope',         'Geltungsbereich der Fassung', 'dokumente', 'document_revisions', 'scope', 'text', 3, 'doc_mode', 'text', null, '{aus,abschliessen}', 'aus', false, 70)
  ) v (form, field, label, module, tbl, col, vtype, min_len, cond_key, cond_val, alt_col, allowed, def, core, ord)
$$;
-- Rechte unverändert (wie 20261215160000): nur angemeldete Konten und der Server, nie anon
revoke execute on function public.required_catalog() from public, anon;
grant execute on function public.required_catalog() to authenticated, service_role;
