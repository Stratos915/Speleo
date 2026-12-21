// Cartella del magazzino riservata alla scuola: il materiale diviso per numero di sacco.
// Ogni sacco contiene un elenco di pezzi, ognuno con il link alla sua scheda d'ispezione.
// La consegna a un corsista è facoltativa e serve solo durante un corso.
// I soci semplici non vedono questa sezione (e il database non gliela fa leggere,
// migrazione 19).
import { useCallback, useEffect, useMemo, useState } from 'react';
import usePermissions from '../hooks/usePermissions.js';
import { canDeleteSacchiScuola, canEditSacchiScuola, canViewSacchiScuola } from '../utils/permissions.js';
import { getDpiAlerts } from '../utils/dpi.js';
import { tornaAllaScheda } from '../utils/scorrimento.js';
import {
  MigrazioneSacchiMancante,
  aggiornaPezzo,
  aggiornaSacco,
  aggiungiPezzo,
  copiaElenco,
  creaSacchiNumerati,
  creaSacco,
  duplicaSacco,
  eliminaPezzo,
  eliminaSacco,
  getSacchi,
} from '../services/sacchiScuola.js';
import { MigrazionePrestitiMancante, getPrestitiAperti } from '../services/prestitiSpeciali.js';
import { returnLoan } from '../services/loans.js';
import { getUscite } from '../services/uscite.js';
import { descriviPrestito } from '../utils/prestitiSpeciali.js';
import PrestitoMateriale from './PrestitoMateriale.jsx';

const CHIAVE_APERTA = 'speleo-materiale-scuola-aperto';
const SACCO_VUOTO = { numero: '', consegnato_a: '', consegnato_il: '', note: '' };
const PEZZO_VUOTO = { nome: '', quantita: '1', matricola: '', scheda_url: '', prossima_ispezione: '', fine_vita: '', note: '' };

function leggiAperta() {
  try {
    return window.localStorage.getItem(CHIAVE_APERTA) === '1';
  } catch {
    return false;
  }
}

function salvaAperta(valore) {
  try {
    window.localStorage.setItem(CHIAVE_APERTA, valore ? '1' : '0');
  } catch {
    // Solo una comodità: se il browser non salva, si riparte chiusa.
  }
}

function dataIt(valore) {
  if (!valore) return '';
  const data = new Date(`${String(valore).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(data.getTime())) return String(valore);
  return data.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** «Imbrago, Croll, Moschettoni ×3» */
function composizione(materiale) {
  return materiale.map((p) => (p.quantita > 1 ? `${p.nome} ×${p.quantita}` : p.nome)).join(', ');
}

function prossimoNumero(sacchi) {
  return sacchi.reduce((max, sacco) => Math.max(max, Number(sacco.numero) || 0), 0) + 1;
}

export default function MaterialeScuola() {
  const { roles } = usePermissions();
  const puoVedere = canViewSacchiScuola(roles);
  const puoModificare = canEditSacchiScuola(roles);
  // Il presidente può modificare ma non eliminare sacchi o pezzi (migrazione 26).
  const puoEliminare = puoModificare && canDeleteSacchiScuola(roles);

  const [aperta, setAperta] = useState(leggiAperta);
  const [sacchi, setSacchi] = useState([]);
  const [caricato, setCaricato] = useState(false);
  const [mancaMigrazione, setMancaMigrazione] = useState(false);
  const [errore, setErrore] = useState('');
  const [inCorso, setInCorso] = useState(false);
  const [cerca, setCerca] = useState('');
  const [saccoAperto, setSaccoAperto] = useState(() => new Set());
  // Modulo aperto: { tipo: 'sacco', id|null } oppure { tipo: 'pezzo', saccoId, id|null }
  const [modulo, setModulo] = useState(null);
  const [valori, setValori] = useState(SACCO_VUOTO);
  const [quantiSacchi, setQuantiSacchi] = useState('');
  // Consegne registrate come prestiti (migrazione 22); null finché non si sa se è attiva.
  const [prestiti, setPrestiti] = useState(() => new Map());
  const [prestitiAttivi, setPrestitiAttivi] = useState(null);
  const [usciteMap, setUsciteMap] = useState(() => new Map());
  const [consegna, setConsegna] = useState(null);

  const carica = useCallback(async () => {
    try {
      const [elenco, aperti, uscite] = await Promise.all([
        getSacchi(),
        getPrestitiAperti('sacco').catch((error) => error),
        getUscite().catch(() => []),
      ]);
      setSacchi(elenco);
      if (aperti instanceof MigrazionePrestitiMancante) setPrestitiAttivi(false);
      else if (!(aperti instanceof Error)) {
        setPrestitiAttivi(true);
        setPrestiti(aperti);
      } else setPrestitiAttivi(true);
      setUsciteMap(new Map((uscite ?? []).map((u) => [String(u.id), u])));
      setMancaMigrazione(false);
      setErrore(aperti instanceof Error && !(aperti instanceof MigrazionePrestitiMancante) ? aperti.message : '');
    } catch (error) {
      if (error instanceof MigrazioneSacchiMancante) setMancaMigrazione(true);
      else setErrore(error.message);
    } finally {
      setCaricato(true);
    }
  }, []);

  useEffect(() => {
    if (puoVedere && aperta && !caricato) carica();
  }, [puoVedere, aperta, caricato, carica]);

  const avvisiTotali = useMemo(
    () => sacchi.reduce((somma, sacco) => somma + sacco.materiale.filter((p) => getDpiAlerts(p).length).length, 0),
    [sacchi],
  );

  const filtrati = useMemo(() => {
    const testo = cerca.trim().toLowerCase();
    if (!testo) return sacchi;
    return sacchi.filter((sacco) =>
      String(sacco.numero) === testo ||
      [sacco.consegnato_a, sacco.note, prestiti.get(sacco.id)?.borrower_name, prestiti.get(sacco.id)?.corso_nome]
        .some((v) => String(v ?? '').toLowerCase().includes(testo)) ||
      sacco.materiale.some((p) => [p.nome, p.matricola, p.note].some((v) => String(v ?? '').toLowerCase().includes(testo))),
    );
  }, [sacchi, cerca, prestiti]);

  if (!puoVedere) return null;

  const cambiaAperta = () => {
    setAperta((prima) => {
      salvaAperta(!prima);
      return !prima;
    });
  };

  const apriSacco = (id, forza) => {
    setSaccoAperto((prima) => {
      const nuovo = new Set(prima);
      if (forza === true || (forza === undefined && !nuovo.has(id))) nuovo.add(id);
      else nuovo.delete(id);
      return nuovo;
    });
  };

  const chiudiModulo = () => {
    setModulo(null);
    setErrore('');
  };

  const esegui = async (azione, dopo) => {
    setInCorso(true);
    setErrore('');
    try {
      await azione();
      await carica();
      if (dopo) tornaAllaScheda(dopo);
      return true;
    } catch (error) {
      setErrore(error.message);
      return false;
    } finally {
      setInCorso(false);
    }
  };

  // ---- Sacchi ----------------------------------------------------------
  const nuovoSacco = () => {
    setValori({ ...SACCO_VUOTO, numero: String(prossimoNumero(sacchi)) });
    setModulo({ tipo: 'sacco', id: null });
  };

  const modificaSacco = (sacco) => {
    setValori({
      numero: String(sacco.numero),
      consegnato_a: sacco.consegnato_a ?? '',
      consegnato_il: sacco.consegnato_il ?? '',
      note: sacco.note ?? '',
    });
    setModulo({ tipo: 'sacco', id: sacco.id });
  };

  const salvaSacco = async (event) => {
    event.preventDefault();
    const numero = Number(valori.numero);
    if (!Number.isInteger(numero) || numero < 1) {
      setErrore('Il numero del sacco deve essere un numero intero da 1 in su.');
      return;
    }
    const id = modulo.id;
    let nuovoId = id;
    const ok = await esegui(async () => {
      if (id) await aggiornaSacco(id, valori);
      else nuovoId = (await creaSacco(valori)).id;
    });
    if (ok) {
      if (!id && nuovoId) {
        // Sacco nuovo: si apre subito il suo contenuto, pronto per il primo pezzo.
        setValori(PEZZO_VUOTO);
        setModulo({ tipo: 'pezzo', saccoId: nuovoId, id: null });
      } else {
        setModulo(null);
      }
      if (nuovoId) {
        apriSacco(nuovoId, true);
        tornaAllaScheda(`sacco-${nuovoId}`);
      }
    }
  };

  const preparaSacchi = async () => {
    const quanti = Number(quantiSacchi);
    if (!Number.isInteger(quanti) || quanti < 1 || quanti > 100) {
      setErrore('Indica quanti sacchi preparare (da 1 a 100).');
      return;
    }
    const primo = prossimoNumero(sacchi);
    const numeri = Array.from({ length: quanti }, (_, i) => primo + i);
    const ok = await esegui(() => creaSacchiNumerati(numeri));
    if (ok) setQuantiSacchi('');
  };

  const cancellaSacco = async (sacco) => {
    if (!puoEliminare) return;
    const pezzi = sacco.materiale.length;
    const conferma = window.confirm(
      `Eliminare il sacco n° ${sacco.numero}${pezzi ? ` e l'elenco dei ${pezzi} pezzi che contiene` : ''}?\n` +
        'Le schede d\'ispezione su Drive non vengono toccate.',
    );
    if (!conferma) return;
    await esegui(() => eliminaSacco(sacco.id));
  };

  const copiaDa = async (sacco, daId) => {
    const origine = sacchi.find((s) => s.id === daId);
    if (!origine) return;
    if (!origine.materiale.length) {
      setErrore(`Il sacco n° ${origine.numero} è vuoto.`);
      return;
    }
    await esegui(() => copiaElenco(origine, sacco.id, sacco.materiale.length), `sacco-${sacco.id}`);
  };

  const duplica = async (sacco) => {
    const primo = prossimoNumero(sacchi);
    const risposta = window.prompt(
      `Quante copie del sacco n° ${sacco.numero}?\n` +
        `Saranno numerate da ${primo} in poi, con gli stessi articoli (solo nome e quantità).\n` +
        'Matricole e schede d\'ispezione le aggiungi poi in ogni sacco.',
      '1',
    );
    if (risposta === null) return;
    const quante = Number(String(risposta).trim());
    if (!Number.isInteger(quante) || quante < 1 || quante > 100) {
      setErrore('Indica quante copie fare (da 1 a 100).');
      return;
    }
    const numeri = Array.from({ length: quante }, (_, i) => primo + i);
    let creati = [];
    const ok = await esegui(async () => {
      creati = await duplicaSacco(sacco, numeri);
    });
    if (ok && creati.length) {
      const primoNuovo = creati.find((s) => s.numero === primo) ?? creati[0];
      apriSacco(primoNuovo.id, true);
      tornaAllaScheda(`sacco-${primoNuovo.id}`);
    }
  };

  // ---- Pezzi -----------------------------------------------------------
  const nuovoPezzo = (sacco) => {
    setValori(PEZZO_VUOTO);
    setModulo({ tipo: 'pezzo', saccoId: sacco.id, id: null });
    apriSacco(sacco.id, true);
  };

  const modificaPezzo = (pezzo) => {
    setValori({
      nome: pezzo.nome ?? '',
      quantita: String(pezzo.quantita ?? 1),
      matricola: pezzo.matricola ?? '',
      scheda_url: pezzo.scheda_url ?? '',
      prossima_ispezione: pezzo.prossima_ispezione ?? '',
      fine_vita: pezzo.fine_vita ?? '',
      note: pezzo.note ?? '',
    });
    setModulo({ tipo: 'pezzo', saccoId: pezzo.sacco_id, id: pezzo.id });
  };

  const salvaPezzo = async (event) => {
    event.preventDefault();
    const { saccoId, id } = modulo;
    const sacco = sacchi.find((s) => s.id === saccoId);
    const ok = await esegui(async () => {
      if (id) await aggiornaPezzo(id, valori);
      else await aggiungiPezzo(saccoId, valori, sacco?.materiale.length ?? 0);
    }, id ? `pezzo-${id}` : `sacco-${saccoId}`);
    if (ok) {
      if (id) setModulo(null);
      else setValori(PEZZO_VUOTO); // pronto per il pezzo successivo
    }
  };

  const cancellaPezzo = async (pezzo) => {
    if (!puoEliminare) return;
    if (!window.confirm(`Togliere «${pezzo.nome}» dall'elenco del sacco?`)) return;
    await esegui(() => eliminaPezzo(pezzo.id), `sacco-${pezzo.sacco_id}`);
  };

  const rientrato = async (sacco) => {
    const prestito = prestiti.get(sacco.id);
    if (!prestito) return;
    if (!window.confirm(`Il sacco n° ${sacco.numero} è rientrato da ${prestito.borrower_name}?`)) return;
    await esegui(() => returnLoan({ loanId: prestito.id }), `sacco-${sacco.id}`);
  };

  const campo = (nome) => ({
    value: valori[nome] ?? '',
    onChange: (event) => setValori((prima) => ({ ...prima, [nome]: event.target.value })),
  });

  // ---- Moduli ----------------------------------------------------------
  const moduloSacco = (
    <form className="card scuola-modulo" onSubmit={salvaSacco}>
      <h3>{modulo?.id ? 'Modifica sacco' : 'Nuovo sacco'}</h3>
      <div className="scuola-campi">
        <label>
          Numero del sacco
          <input type="number" min="1" step="1" required {...campo('numero')} />
        </label>
      </div>
      <label>
        Note
        <textarea rows={2} {...campo('note')} />
      </label>
      {prestitiAttivi !== true && (
      <fieldset className="scuola-consegna">
        <legend>Consegna al corsista (facoltativa, solo durante un corso)</legend>
        <div className="scuola-campi">
          <label>
            Corsista
            <input type="text" placeholder="Nome e cognome" {...campo('consegnato_a')} />
          </label>
          <label>
            Consegnato il
            <input type="date" {...campo('consegnato_il')} />
          </label>
        </div>
        {(valori.consegnato_a || valori.consegnato_il) && (
          <button
            type="button"
            className="scuola-btn-neutro scuola-btn-piccolo"
            onClick={() => setValori((prima) => ({ ...prima, consegnato_a: '', consegnato_il: '' }))}
          >
            Togli la consegna (sacco restituito)
          </button>
        )}
      </fieldset>
      )}
      {errore && <p className="scuola-errore">{errore}</p>}
      <div className="scuola-azioni">
        <button type="submit" disabled={inCorso}>{inCorso ? 'Salvataggio…' : 'Salva'}</button>
        <button type="button" className="scuola-btn-neutro" onClick={chiudiModulo}>Annulla</button>
      </div>
    </form>
  );

  const moduloPezzo = (
    <form className="scuola-modulo scuola-modulo--pezzo" onSubmit={salvaPezzo}>
      <strong>{modulo?.id ? 'Modifica materiale' : 'Aggiungi materiale al sacco'}</strong>
      <div className="scuola-campi">
        <label>
          Materiale
          <input type="text" required placeholder="Es. Imbrago, Croll, Discensore…" {...campo('nome')} />
        </label>
        <label>
          Quantità
          <input type="number" min="1" step="1" {...campo('quantita')} />
        </label>
        <label>
          Matricola / n° di serie
          <input type="text" {...campo('matricola')} />
        </label>
      </div>
      <label>
        Link scheda d&apos;ispezione (Drive)
        <input type="url" placeholder="https://drive.google.com/…" {...campo('scheda_url')} />
      </label>
      <div className="scuola-campi">
        <label>
          Prossima ispezione
          <input type="date" {...campo('prossima_ispezione')} />
        </label>
        <label>
          Fine vita
          <input type="date" {...campo('fine_vita')} />
        </label>
      </div>
      <label>
        Note
        <input type="text" {...campo('note')} />
      </label>
      {errore && <p className="scuola-errore">{errore}</p>}
      <div className="scuola-azioni">
        <button type="submit" disabled={inCorso}>
          {inCorso ? 'Salvataggio…' : modulo?.id ? 'Salva' : 'Aggiungi'}
        </button>
        <button type="button" className="scuola-btn-neutro" onClick={chiudiModulo}>
          {modulo?.id ? 'Annulla' : 'Chiudi'}
        </button>
      </div>
    </form>
  );

  // ---- Vista -----------------------------------------------------------
  const conMateriale = sacchi.filter((s) => s.materiale.length);

  return (
    <section className="card scuola-cartella" aria-label="Materiale della scuola">
      <button
        type="button"
        className="scuola-cartella-titolo"
        aria-expanded={aperta}
        onClick={cambiaAperta}
      >
        <span aria-hidden="true">{aperta ? '📂' : '📁'}</span>
        <span className="scuola-cartella-nome">
          Materiale scuola
          <small>
            Riservato: non visibile ai soci
            {caricato && !mancaMigrazione ? ` · ${sacchi.length} ${sacchi.length === 1 ? 'sacco' : 'sacchi'}` : ''}
            {prestiti.size ? ` · 🎓 ${prestiti.size} consegnati` : ''}
            {avvisiTotali ? ` · ⚠️ ${avvisiTotali} da controllare` : ''}
          </small>
        </span>
        <span aria-hidden="true" className="scuola-freccia">{aperta ? '▾' : '▸'}</span>
      </button>

      {aperta && (
        <div className="scuola-contenuto">
          {!caricato && <p>Caricamento…</p>}

          {mancaMigrazione && (
            <p className="scuola-errore">
              Questa sezione non è ancora attiva: va eseguita la migrazione 19 (sacchi della scuola) su Supabase.
            </p>
          )}

          {caricato && !mancaMigrazione && (
            <>
              {puoModificare && (
                <div className="scuola-barra">
                  <button type="button" onClick={nuovoSacco} disabled={inCorso}>+ Nuovo sacco</button>
                  <span className="scuola-prepara">
                    <input
                      type="number"
                      min="1"
                      max="100"
                      placeholder="Quanti"
                      aria-label="Quanti sacchi preparare"
                      value={quantiSacchi}
                      onChange={(event) => setQuantiSacchi(event.target.value)}
                    />
                    <button type="button" className="scuola-btn-neutro" onClick={preparaSacchi} disabled={inCorso}>
                      Prepara sacchi numerati
                    </button>
                  </span>
                </div>
              )}

              {sacchi.length > 0 && (
                <input
                  type="search"
                  placeholder="Cerca sacco, corsista, materiale o matricola"
                  value={cerca}
                  onChange={(event) => setCerca(event.target.value)}
                />
              )}

              {errore && !modulo && <p className="scuola-errore">{errore}</p>}
              {modulo?.tipo === 'sacco' && !modulo.id && moduloSacco}

              {!sacchi.length && (
                <p className="scuola-vuoto">
                  Nessun sacco ancora.{puoModificare ? ' Crea il primo con «+ Nuovo sacco» o preparane più di uno insieme.' : ''}
                </p>
              )}

              <div className="card-list">
                {filtrati.map((sacco) => {
                  if (modulo?.tipo === 'sacco' && modulo.id === sacco.id) {
                    return <div key={sacco.id} id={`sacco-${sacco.id}`}>{moduloSacco}</div>;
                  }
                  const espanso = saccoAperto.has(sacco.id) || Boolean(cerca.trim());
                  const avvisi = sacco.materiale.filter((p) => getDpiAlerts(p).length).length;
                  const altri = conMateriale.filter((s) => s.id !== sacco.id);
                  return (
                    <article key={sacco.id} id={`sacco-${sacco.id}`} className="scuola-sacco">
                      <button
                        type="button"
                        className="scuola-sacco-titolo"
                        aria-expanded={espanso}
                        onClick={() => apriSacco(sacco.id)}
                      >
                        <span className="scuola-numero">{sacco.numero}</span>
                        <span className="scuola-sacco-info">
                          <strong>
                            Sacco n° {sacco.numero}
                            {avvisi ? <span className="scuola-avvisi-sacco"> · ⚠️ {avvisi}</span> : null}
                          </strong>
                          <small className="scuola-composto">
                            {sacco.materiale.length
                              ? `Composto da: ${composizione(sacco.materiale)}`
                              : 'Sacco vuoto'}
                          </small>
                          {prestiti.has(sacco.id) ? (
                            <small className="scuola-consegnato">
                              🎓 Consegnato a {descriviPrestito(prestiti.get(sacco.id), usciteMap.get(String(prestiti.get(sacco.id).uscita_id)))}
                            </small>
                          ) : sacco.consegnato_a && (
                            <small className="scuola-consegnato">
                              🎓 Consegnato a {sacco.consegnato_a}
                              {sacco.consegnato_il ? ` il ${dataIt(sacco.consegnato_il)}` : ''}
                            </small>
                          )}
                        </span>
                        <span aria-hidden="true" className="scuola-freccia">{espanso ? '▾' : '▸'}</span>
                      </button>

                      {espanso && (
                        <div className="scuola-sacco-corpo">
                          {sacco.note && <p className="scuola-note">Note: {sacco.note}</p>}

                          <section className="scuola-contenuto-sacco" aria-label={`Contenuto del sacco ${sacco.numero}`}>
                            <h4>
                              Contenuto sacco
                              <small>
                                {sacco.materiale.length
                                  ? ` · ${sacco.materiale.length} ${sacco.materiale.length === 1 ? 'voce' : 'voci'}`
                                  : ''}
                              </small>
                            </h4>
                            {sacco.materiale.length ? (
                              <ul className="scuola-pezzi">
                                {sacco.materiale.map((pezzo) => {
                                  if (modulo?.tipo === 'pezzo' && modulo.id === pezzo.id) {
                                    return <li key={pezzo.id} id={`pezzo-${pezzo.id}`}>{moduloPezzo}</li>;
                                  }
                                  const avvisiPezzo = getDpiAlerts(pezzo);
                                  return (
                                    <li key={pezzo.id} id={`pezzo-${pezzo.id}`} className="scuola-pezzo">
                                      <div className="scuola-pezzo-testa">
                                        <span>
                                          <strong>{pezzo.nome}</strong>
                                          {pezzo.quantita > 1 ? ` ×${pezzo.quantita}` : ''}
                                          {pezzo.matricola ? <small> · matr. {pezzo.matricola}</small> : null}
                                        </span>
                                        {pezzo.scheda_url ? (
                                          <a href={pezzo.scheda_url} target="_blank" rel="noreferrer">📄 Scheda ispezione</a>
                                        ) : (
                                          <small className="scuola-senza-scheda">Nessuna scheda collegata</small>
                                        )}
                                      </div>
                                      {(pezzo.prossima_ispezione || pezzo.fine_vita) && (
                                        <small className="scuola-date">
                                          {pezzo.prossima_ispezione ? `Prossima ispezione: ${dataIt(pezzo.prossima_ispezione)}` : ''}
                                          {pezzo.prossima_ispezione && pezzo.fine_vita ? ' · ' : ''}
                                          {pezzo.fine_vita ? `Fine vita: ${dataIt(pezzo.fine_vita)}` : ''}
                                        </small>
                                      )}
                                      {avvisiPezzo.map((avviso) => (
                                        <span
                                          key={avviso.kind}
                                          className={`scuola-avviso scuola-avviso--${avviso.level}`}
                                        >
                                          {avviso.text}
                                          {avviso.kind === 'fine_vita' && avviso.level === 'expired' ? ' · non usare, da ritirare' : ''}
                                        </span>
                                      ))}
                                      {pezzo.note && <small className="scuola-note">{pezzo.note}</small>}
                                      {puoModificare && (
                                        <div className="scuola-azioni scuola-azioni--piccole">
                                          <button type="button" onClick={() => modificaPezzo(pezzo)} disabled={inCorso}>Modifica</button>
                                          {puoEliminare && (
                                            <button type="button" className="scuola-btn-elimina" onClick={() => cancellaPezzo(pezzo)} disabled={inCorso}>
                                              Togli
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : (
                              <p className="scuola-vuoto">Il sacco è vuoto: aggiungi il materiale che contiene.</p>
                            )}

                            {modulo?.tipo === 'pezzo' && !modulo.id && modulo.saccoId === sacco.id && moduloPezzo}

                            {puoModificare && !(modulo?.tipo === 'pezzo' && !modulo.id && modulo.saccoId === sacco.id) && (
                              <div className="scuola-azioni">
                                <button type="button" onClick={() => nuovoPezzo(sacco)} disabled={inCorso}>+ Aggiungi materiale</button>
                                {!sacco.materiale.length && altri.length > 0 && (
                                  <select
                                    aria-label="Copia l'elenco da un altro sacco"
                                    value=""
                                    disabled={inCorso}
                                    onChange={(event) => copiaDa(sacco, event.target.value)}
                                  >
                                    <option value="">Copia l&apos;elenco dal sacco…</option>
                                    {altri.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        n° {s.numero} ({s.materiale.length} {s.materiale.length === 1 ? 'pezzo' : 'pezzi'})
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            )}
                          </section>

                          {consegna === sacco.id && (
                            <PrestitoMateriale
                              tipo="sacco"
                              itemId={sacco.id}
                              titolo={`Consegna il sacco n° ${sacco.numero}`}
                              onAnnulla={() => setConsegna(null)}
                              onFatto={async () => {
                                setConsegna(null);
                                await carica();
                                tornaAllaScheda(`sacco-${sacco.id}`);
                              }}
                            />
                          )}

                          {puoModificare && prestitiAttivi && consegna !== sacco.id && (
                            <div className="scuola-azioni">
                              {prestiti.has(sacco.id) ? (
                                <button type="button" className="prestito-btn-rientro" onClick={() => rientrato(sacco)} disabled={inCorso}>
                                  ✓ Sacco rientrato
                                </button>
                              ) : (
                                <button type="button" className="prestito-btn" onClick={() => setConsegna(sacco.id)} disabled={inCorso}>
                                  🎓 Consegna a corsista o socio
                                </button>
                              )}
                            </div>
                          )}

                          {puoModificare && (
                            <div className="scuola-azioni">
                              {sacco.materiale.length > 0 && (
                                <button type="button" onClick={() => duplica(sacco)} disabled={inCorso}>
                                  ⧉ Duplica sacco
                                </button>
                              )}
                              <button type="button" className="scuola-btn-neutro" onClick={() => modificaSacco(sacco)} disabled={inCorso}>
                                Modifica sacco
                              </button>
                              {puoEliminare && (
                                <button
                                  type="button"
                                  className="scuola-btn-elimina"
                                  onClick={() => cancellaSacco(sacco)}
                                  disabled={inCorso || prestiti.has(sacco.id)}
                                  title={prestiti.has(sacco.id) ? 'È consegnato: registra prima il rientro.' : undefined}
                                >
                                  Elimina sacco
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
              {cerca.trim() && !filtrati.length && <p className="scuola-vuoto">Nessun sacco corrisponde alla ricerca.</p>}
            </>
          )}
        </div>
      )}
    </section>
  );
}
