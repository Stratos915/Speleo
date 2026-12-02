-- =====================================================================
-- 24 · Avvisi per foto e feedback su uscite/eventi chiusi
-- ---------------------------------------------------------------------
-- Regola: dopo la chiusura di un'uscita o di un evento
--   * aggiungere o togliere partecipanti NON manda avvisi (né email né push);
--   * l'avviso parte SOLO quando si aggiungono foto (o link ad album) o
--     quando si scrive/cambia il feedback.
--
-- Un trigger annota in uscite_contenuti cosa è stato aggiunto a
-- un'uscita che era GIÀ chiusa prima del salvataggio. Il job
-- notification-cron legge queste righe, aspetta qualche minuto di calma
-- (così un caricamento di molte foto diventa un solo avviso) e avvisa i
-- partecipanti e il responsabile, escluso chi ha caricato.
--
-- I partecipanti non vengono mai annotati: per questo cambiarli a uscita
-- chiusa non genera nulla. Gli altri avvisi già esistenti saltano da
-- sempre le uscite chiuse.
--
-- Sicurezza per la sezione Uscite: il trigger non blocca MAI il
-- salvataggio. Se l'annotazione fallisce, l'errore diventa un semplice
-- avviso nel log del database e la modifica dell'uscita va a buon fine.
--
-- Script idempotente. Richiede le migrazioni 05 (stato aperta/chiusa) e 09.
-- =====================================================================

create table if not exists public.uscite_contenuti (
  id         bigint generated always as identity primary key,
  uscita_id  uuid not null,
  foto       text[] not null default '{}',   -- link/foto aggiunti con questo salvataggio
  feedback   boolean not null default false, -- feedback scritto o cambiato
  autore     uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists uscite_contenuti_created_idx on public.uscite_contenuti (created_at);

-- Solo il job (chiave di servizio) legge e scrive: nessuna policy per il browser.
alter table public.uscite_contenuti enable row level security;
revoke all on public.uscite_contenuti from anon, authenticated;


create or replace function public.uscite_annota_contenuti()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_foto text[];
  v_feedback boolean;
begin
  begin
    -- Solo uscite che erano già chiuse prima di questo salvataggio.
    if coalesce(old.status, 'aperta') = 'chiusa' and coalesce(new.status, 'aperta') = 'chiusa' then
      select coalesce(array_agg(f), '{}') into v_foto
        from unnest(coalesce(new.photo_urls, '{}')) as f
       where not (f = any (coalesce(old.photo_urls, '{}')));

      v_feedback := nullif(trim(coalesce(new.feedback, '')), '') is not null
        and trim(coalesce(new.feedback, '')) is distinct from trim(coalesce(old.feedback, ''));

      if cardinality(v_foto) > 0 or v_feedback then
        insert into public.uscite_contenuti (uscita_id, foto, feedback)
        values (new.id, v_foto, v_feedback);
      end if;
    end if;
  exception when others then
    raise warning 'uscite_annota_contenuti: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.uscite_annota_contenuti() from public, anon, authenticated;

drop trigger if exists uscite_annota_contenuti on public.uscite;
create trigger uscite_annota_contenuti
after update of photo_urls, feedback on public.uscite
for each row execute function public.uscite_annota_contenuti();


-- =====================================================================
-- VERIFICA DOPO L'ESECUZIONE
-- =====================================================================
--
-- select trigger_name from information_schema.triggers
--  where event_object_table = 'uscite';
--
-- select uscita_id, cardinality(foto) as foto, feedback, created_at
--   from public.uscite_contenuti order by created_at desc limit 10;
--
-- =====================================================================
