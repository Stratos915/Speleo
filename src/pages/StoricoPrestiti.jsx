import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import useAuth from '../context/useAuth.js';
import usePermissions from '../hooks/usePermissions.js';
import useAlerts from '../hooks/useAlerts.js';
import AlertList from '../components/AlertList.jsx';
import { getEquipment } from '../services/equipment.js';
import { getUscite } from '../services/uscite.js';
import { returnLoan, setLoanUscita } from '../services/loans.js';

const FILTERS = [
  { value: 'all', label: 'Tutti' },
  { value: 'in_corso', label: 'In corso' },
  { value: 'chiuso', label: 'Chiusi' },
];

export default function StoricoPrestiti() {
  const { user } = useAuth();
  const { canEditSection } = usePermissions();
  const canManageLoans = canEditSection('prestiti');
  // Chi gestisce i prestiti (admin, presidente, magazziniere) puo' anche
  // eliminarli dallo storico, come gia' consente il database.
  const canDeleteLoans = canManageLoans;
  const navigate = useNavigate();
  const { adminAlerts, dismissAlert } = useAlerts();
  const [loans, setLoans] = useState([]);
  const [equipmentList, setEquipmentList] = useState([]);
  const [usciteList, setUsciteList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [query, setQuery] = useState('');
  const [returnMissingById, setReturnMissingById] = useState({});
  const [returnNotesById, setReturnNotesById] = useState({});
  // Prestito di cui è aperta la scelta dell'uscita, e uscita scelta.
  const [collegaId, setCollegaId] = useState(null);
  const [collegaUscita, setCollegaUscita] = useState('');

  useEffect(() => {
    loadLoans();
  }, []);

  const equipmentMap = useMemo(() => {
    const map = new Map();
    equipmentList.forEach((item) => {
      const key = String(item.id ?? item.equipment_id ?? '');
      if (key) {
        map.set(key, item);
      }
    });
    return map;
  }, [equipmentList]);

  async function loadLoans() {
    setLoading(true);
    setError('');
    try {
      const [{ data, error: fetchError }, equipmentData, usciteData] = await Promise.all([
        supabase
          .from('loans')
          // Tutte le colonne: con la migrazione 22 arrivano anche materiale ACAR e sacchi.
          .select('*')
          .order('delivered_at', { ascending: false }),
        getEquipment(),
        getUscite(),
      ]);
      if (fetchError) {
        throw fetchError;
      }
      setLoans(data ?? []);
      setEquipmentList(equipmentData ?? []);
      setUsciteList(usciteData ?? []);
    } catch (loadError) {
      console.error('[StoricoPrestiti] Errore caricamento prestiti:', loadError);
      setLoans([]);
      setError('Impossibile caricare lo storico dei prestiti.');
    } finally {
      setLoading(false);
    }
  }

  const filteredLoans = useMemo(() => {
    const term = query.trim().toLowerCase();
    return loans.filter((loan) => {
      const matchesFilter = filter === 'all' || loan.status === filter;
      const equipmentName = (equipmentMap.get(String(loan.equipment_id ?? ''))?.name ?? loan.materiale_nome ?? '').toLowerCase();
      const matchesQuery =
        !term ||
        loan.borrower_name?.toLowerCase().includes(term) ||
        equipmentName.includes(term);
      return matchesFilter && matchesQuery;
    });
  }, [loans, filter, query, equipmentMap]);

  const usciteMap = useMemo(() => {
    const map = new Map();
    usciteList.forEach((uscita) => {
      if (uscita?.id) {
        map.set(String(uscita.id), uscita);
      }
    });
    return map;
  }, [usciteList]);

  function addDays(dateValue, days) {
    if (!dateValue) return null;
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return null;
    date.setDate(date.getDate() + days);
    return date;
  }

  async function handleRestitution(loan) {
    const loanEmail = loan.borrower_email || loan.borrower_name;
    const isOwner = loanEmail && user?.email && loanEmail === user.email;
    if (!canManageLoans && !isOwner) return;
    setProcessingId(loan.id);
    setError('');
    const missingRaw = returnMissingById[loan.id];
    const missingQuantity = missingRaw === '' || missingRaw === undefined ? 0 : Number(missingRaw);
    if (Number.isNaN(missingQuantity) || missingQuantity < 0 || missingQuantity > Number(loan.quantity)) {
      setError('Quantita mancante non valida.');
      setProcessingId(null);
      return;
    }
    const missingNotes = returnNotesById[loan.id]?.trim() || null;

    try {
      await returnLoan({ loanId: loan.id, missingQuantity, missingNotes });
    } catch (loanError) {
      setError(loanError.message);
      setProcessingId(null);
      return;
    }

    setProcessingId(null);
    loadLoans();
  }

  /** Uscite ed eventi non chiusi, dal giorno del prestito in avanti (più quella già collegata). */
  function usciteCollegabili(loan) {
    const dal = String(loan.delivered_at ?? '').slice(0, 10);
    return usciteList.filter(
      (uscita) =>
        String(uscita.id) === String(loan.uscita_id ?? '') ||
        (uscita.status !== 'chiusa' && (!dal || String(uscita.data ?? '') >= dal)),
    );
  }

  function apriCollega(loan) {
    setError('');
    setCollegaId(loan.id);
    setCollegaUscita(loan.uscita_id ? String(loan.uscita_id) : '');
  }

  async function salvaCollegamento(loan, uscitaId) {
    if (!canManageLoans) return;
    if (!uscitaId && !window.confirm("Scollegare questo prestito dall'uscita?")) return;
    setProcessingId(loan.id);
    setError('');
    try {
      await setLoanUscita(loan.id, uscitaId || null);
      setCollegaId(null);
      await loadLoans();
    } catch (linkError) {
      setError(linkError.message);
    } finally {
      setProcessingId(null);
    }
  }

  async function handleDeleteLoan(loan) {
    if (!canDeleteLoans) return;
    if (!window.confirm('Eliminare questa voce dal registro prestiti?')) {
      return;
    }
    setProcessingId(loan.id);
    setError('');
    const { error: deleteError } = await supabase.from('loans').delete().eq('id', loan.id);
    if (deleteError) {
      setError('Impossibile eliminare il prestito selezionato.');
    }
    setProcessingId(null);
    await loadLoans();
  }

  function formatDate(value) {
    if (!value) return '—';
    return new Intl.DateTimeFormat('it-IT', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  }

  function formatDateOnly(value) {
    if (!value) return '—';
    return new Intl.DateTimeFormat('it-IT', {
      dateStyle: 'medium',
    }).format(new Date(value));
  }

  return (
    <section className="page-grid">
      <AlertList alerts={adminAlerts} navigate={navigate} onDismiss={dismissAlert} />
      <div>
        <h1>Storico prestiti</h1>
        <p>Consulta tutti i prestiti registrati e gestisci le restituzioni del materiale.</p>
      </div>

      <input
        type="search"
        placeholder="Cerca per materiale o persona"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <div className="pill-group">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setFilter(item.value)}
            className={`pill-button ${filter === item.value ? 'pill-button--active' : ''}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && <p style={{ color: 'var(--color-accent)' }}>{error}</p>}

      {loading ? (
        <p>Caricamento storico...</p>
      ) : (
        <div className="card-list">
          {filteredLoans.map((loan) => {
            const equipmentRow = equipmentMap.get(String(loan.equipment_id ?? ''));
            const equipmentName = equipmentRow?.name ?? loan.materiale_nome ?? 'Materiale';
            const reservedUntil = loan.reserved_until ? formatDateOnly(loan.reserved_until) : null;
            const uscita = loan.uscita_id ? usciteMap.get(String(loan.uscita_id)) : null;
            const uscitaDue = uscita?.data ? addDays(uscita.data, 7) : null;
            const uscitaDueLabel = uscitaDue ? formatDateOnly(uscitaDue) : null;
            return (
              <article className="card" key={loan.id}>
                <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <h3 style={{ marginBottom: '0.25rem' }}>
                      {equipmentName} x {loan.quantity}
                    </h3>
                    <p style={{ margin: 0, color: 'var(--color-muted)' }}>
                      a: {loan.borrower_name}
                      {loan.acar_id ? ' · materiale ACAR' : ''}
                      {loan.sacco_id ? ' · sacco della scuola' : ''}
                      {loan.corso_nome ? ` · corso: ${loan.corso_nome}` : ''}
                    </p>
                  </div>
                  <span
                    className="chip"
                    style={{
                      background: loan.status === 'in_corso' ? 'rgba(244, 162, 97, 0.2)' : 'rgba(76, 201, 91, 0.2)',
                      color: loan.status === 'in_corso' ? '#d9480f' : '#2b8a3e',
                    }}
                  >
                    stato: {loan.status === 'in_corso' ? 'in corso' : 'chiuso'}
                  </span>
                </header>
                <p style={{ margin: '0.5rem 0', color: 'var(--color-muted)' }}>il: {formatDate(loan.delivered_at)}</p>
                {loan.status === 'chiuso' && (
                  <p style={{ margin: '0.25rem 0', color: 'var(--color-muted)' }}>
                    restituito il: {formatDate(loan.returned_at)}
                  </p>
                )}
                {loan.status === 'chiuso' && loan.missing_quantity > 0 && (
                  <p style={{ margin: '0.25rem 0', color: '#c92a2a' }}>
                    Materiale mancante: x{loan.missing_quantity}
                    {loan.missing_notes ? ` · ${loan.missing_notes}` : ''}
                  </p>
                )}
                {reservedUntil && (
                  <p style={{ margin: '0.25rem 0', color: '#d9480f' }}>Disponibile in sede entro {reservedUntil}</p>
                )}
                {uscita && (
                  <p style={{ margin: '0.25rem 0', color: 'var(--color-muted)' }}>
                    Uscita: {uscita.titolo || 'senza titolo'} · {formatDateOnly(uscita.data)}
                  </p>
                )}
                {uscitaDueLabel && (
                  <p style={{ margin: '0.25rem 0', color: 'var(--color-muted)' }}>
                    Riconsegna entro 7 giorni dalla data dell&apos;uscita: {uscitaDueLabel}
                  </p>
                )}
                {loan.notes && <p style={{ fontStyle: 'italic' }}>Note: {loan.notes}</p>}
                {(canManageLoans || (user?.email && (loan.borrower_email || loan.borrower_name) === user.email)) &&
                  loan.status === 'in_corso' && (
                  <div style={{ display: 'grid', gap: '0.35rem', marginTop: '0.35rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--color-muted)' }}>
                      Quantita mancante (0 se tutto restituito)
                      <input
                        type="number"
                        min={0}
                        max={loan.quantity}
                        value={returnMissingById[loan.id] ?? ''}
                        onChange={(event) =>
                          setReturnMissingById((prev) => ({ ...prev, [loan.id]: event.target.value }))
                        }
                        style={{ marginTop: '0.25rem' }}
                      />
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Note materiale mancante (facoltative)"
                      value={returnNotesById[loan.id] ?? ''}
                      onChange={(event) =>
                        setReturnNotesById((prev) => ({ ...prev, [loan.id]: event.target.value }))
                      }
                    />
                  </div>
                )}
                {canManageLoans && collegaId === loan.id && (
                  <div style={{ display: 'grid', gap: '0.35rem', marginTop: '0.35rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--color-muted)' }}>
                      Uscita o evento a cui collegare il prestito
                      <select
                        value={collegaUscita}
                        onChange={(event) => setCollegaUscita(event.target.value)}
                        style={{ marginTop: '0.25rem' }}
                      >
                        <option value="">— scegli —</option>
                        {usciteCollegabili(loan).map((item) => (
                          <option key={item.id} value={String(item.id)}>
                            {formatDateOnly(item.data)} · {item.titolo || 'senza titolo'}
                            {item.luogo ? ` (${item.luogo})` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!usciteCollegabili(loan).length && (
                      <p style={{ margin: 0, fontSize: '0.85rem' }}>Nessuna uscita in programma dal giorno del prestito.</p>
                    )}
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={!collegaUscita || processingId === loan.id}
                        onClick={() => salvaCollegamento(loan, collegaUscita)}
                      >
                        {processingId === loan.id ? 'Salvataggio...' : 'Salva collegamento'}
                      </button>
                      <button type="button" style={{ background: '#868e96' }} onClick={() => setCollegaId(null)}>
                        Annulla
                      </button>
                    </div>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {loan.uscita_id && (
                    <button
                      type="button"
                      style={{ background: '#228be6' }}
                      onClick={() => navigate(`/uscite/${loan.uscita_id}`)}
                    >
                      Apri uscita
                    </button>
                  )}
                  {canManageLoans && loan.status === 'in_corso' && collegaId !== loan.id && (
                    <button
                      type="button"
                      style={{ background: '#1098ad' }}
                      disabled={processingId === loan.id}
                      onClick={() => apriCollega(loan)}
                    >
                      {loan.uscita_id ? 'Cambia uscita' : "🔗 Collega a un'uscita"}
                    </button>
                  )}
                  {canManageLoans && loan.status === 'in_corso' && loan.uscita_id && collegaId !== loan.id && (
                    <button
                      type="button"
                      style={{ background: '#868e96' }}
                      disabled={processingId === loan.id}
                      onClick={() => salvaCollegamento(loan, null)}
                    >
                      Scollega
                    </button>
                  )}
                  {(canManageLoans || (user?.email && (loan.borrower_email || loan.borrower_name) === user.email)) &&
                    loan.status === 'in_corso' && (
                    <button type="button" disabled={processingId === loan.id} onClick={() => handleRestitution(loan)}>
                      {processingId === loan.id ? 'Aggiornamento...' : 'Restituisci'}
                    </button>
                  )}
                  {canDeleteLoans && (
                    <button
                      type="button"
                      style={{ background: '#e03131' }}
                      disabled={processingId === loan.id}
                      onClick={() => handleDeleteLoan(loan)}
                    >
                      Elimina
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {!filteredLoans.length && <p>Nessun prestito trovato per il filtro selezionato.</p>}
        </div>
      )}
    </section>
  );
}
