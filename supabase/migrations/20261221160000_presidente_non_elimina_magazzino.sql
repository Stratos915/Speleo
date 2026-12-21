-- Migrazione 26: il presidente non può più eliminare materiale dal magazzino.
-- Può ancora aggiungere e modificare. Possono eliminare:
--   inventario (equipment) e Magazzino ACAR: admin e magazziniere;
--   sacchi scuola e loro pezzi: admin, magazziniere e direttore scuola.
-- Lettura, inserimento e modifica restano come prima.

-- Inventario: la regola di eliminazione esclude il presidente.
alter policy equipment_delete_staff on public.equipment
  using (has_any_role(array['admin', 'magazziniere']));

-- Magazzino ACAR: la regola unica «write» (tutte le operazioni) diventa tre regole.
drop policy if exists acar_materiale_write on public.acar_materiale;

create policy acar_materiale_insert on public.acar_materiale
  for insert to authenticated
  with check (has_any_role(array['admin', 'presidente', 'magazziniere']));

create policy acar_materiale_update on public.acar_materiale
  for update to authenticated
  using (has_any_role(array['admin', 'presidente', 'magazziniere']))
  with check (has_any_role(array['admin', 'presidente', 'magazziniere']));

create policy acar_materiale_delete on public.acar_materiale
  for delete to authenticated
  using (has_any_role(array['admin', 'magazziniere']));

-- Sacchi scuola.
drop policy if exists scuola_sacchi_write on public.scuola_sacchi;

create policy scuola_sacchi_insert on public.scuola_sacchi
  for insert to authenticated
  with check (has_any_role(array['admin', 'presidente', 'magazziniere', 'direttore_scuola']));

create policy scuola_sacchi_update on public.scuola_sacchi
  for update to authenticated
  using (has_any_role(array['admin', 'presidente', 'magazziniere', 'direttore_scuola']))
  with check (has_any_role(array['admin', 'presidente', 'magazziniere', 'direttore_scuola']));

create policy scuola_sacchi_delete on public.scuola_sacchi
  for delete to authenticated
  using (has_any_role(array['admin', 'magazziniere', 'direttore_scuola']));

-- Pezzi dentro i sacchi scuola.
drop policy if exists scuola_sacchi_materiale_write on public.scuola_sacchi_materiale;

create policy scuola_sacchi_materiale_insert on public.scuola_sacchi_materiale
  for insert to authenticated
  with check (has_any_role(array['admin', 'presidente', 'magazziniere', 'direttore_scuola']));

create policy scuola_sacchi_materiale_update on public.scuola_sacchi_materiale
  for update to authenticated
  using (has_any_role(array['admin', 'presidente', 'magazziniere', 'direttore_scuola']))
  with check (has_any_role(array['admin', 'presidente', 'magazziniere', 'direttore_scuola']));

create policy scuola_sacchi_materiale_delete on public.scuola_sacchi_materiale
  for delete to authenticated
  using (has_any_role(array['admin', 'magazziniere', 'direttore_scuola']));
