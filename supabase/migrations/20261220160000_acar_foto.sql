-- =====================================================================
-- 25 · Foto del materiale ACAR
-- ---------------------------------------------------------------------
-- * acar_materiale.foto_path: percorso della foto nell'archivio
--   «materiali-foto» (lo stesso dell'inventario, migrazione 12), nella
--   sottocartella acar/<id pezzo>/.
-- * Nessuna nuova policy: caricare, sostituire ed eliminare foto in
--   quell'archivio è già permesso solo ad admin, presidente e
--   magazziniere, cioè a chi può modificare il magazzino ACAR.
-- * Lettura tramite link con nome casuale, come per l'inventario: sono
--   foto di attrezzatura, senza dati personali.
--
-- Non tocca gli altri dati del magazzino ACAR né i prestiti.
-- Script idempotente. Richiede le migrazioni 12 e 20.
-- =====================================================================

alter table public.acar_materiale add column if not exists foto_path text;

-- =====================================================================
-- VERIFICA: deve restituire 1 riga
-- =====================================================================
-- select column_name from information_schema.columns
--  where table_name = 'acar_materiale' and column_name = 'foto_path';
