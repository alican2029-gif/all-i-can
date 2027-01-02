-- =====================================================================================================
-- ALL I CAN · Bucket „files“: nur erlaubte Dateitypen annehmen (Server-Schutz hinter der Prüfung in der App). Wiederholbar.
--
-- Anlass: Testlauf Staging 02.01.2027. Eine .exe ließ sich an ein Dokument anhängen, der Bucket kannte nur file_size_limit.
-- Die Migration 20261203100000_dateien.sql bleibt unverändert; hier kommt nur allowed_mime_types dazu, file_size_limit bleibt 25 MB.
-- Die Liste entspricht src/lib/uploadAllow.ts (Dokumente, Anlagen) plus die Typen, die andere Module bewusst im selben Bucket ablegen:
--   · Fotos/Bilder: image/jpeg, image/png, image/webp (Prüfkarten, Schichtübergabe, Fehlerfotos, LPA, Anleitungen)
--   · Maß-Modul: image/vnd.dxf, application/dxf (Zeichnung, Scan), model/stl, model/step (3D-Modell)
-- Bewusst NICHT enthalten: image/svg+xml, text/html, JavaScript, Programme, Skripte, application/octet-stream.
-- Die App setzt den Typ vor dem Hochladen selbst (uploadAllow.ts: Endung + Dateianfang, storageBlob), weil Browser bei DXF, STL, STEP und
-- Office-Dateien oft „application/octet-stream“ oder nichts liefern. Die Demo-Zeichnung im Maß-Modul wird als PNG abgelegt.
-- Bereits gespeicherte Objekte (auch alte SVG-Demos) bleiben lesbar; die Liste gilt nur für neue Uploads.
-- =====================================================================================================
update storage.buckets
   set allowed_mime_types = array[
         'application/pdf',
         'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'image/jpeg', 'image/png', 'image/webp',
         'image/vnd.dxf', 'application/dxf',
         'model/stl', 'model/step'
       ],
       file_size_limit = 26214400,
       public = false
 where id = 'files';

do $$ begin
  if not exists (select 1 from storage.buckets where id = 'files' and allowed_mime_types is not null and file_size_limit = 26214400) then
    raise exception 'Bucket files nicht gefunden oder Liste nicht gesetzt';
  end if;
end $$;
