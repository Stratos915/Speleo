// Area del magazzino per il materiale ACAR: bombole, erogatori, maschere.
// Per ogni pezzo: matricola, scadenza della revisione e, per le bombole,
// tipologia (composito / acciaio), capacità, pressione e percentuale di ossigeno.
// Come il materiale scuola la vedono tutti tranne i soci semplici; la modificano
// admin, presidente e magazziniere (migrazioni 20 e 21).
import { useCallback, useEffect, useMemo, useState } from 'react';
import usePermissions from '../hooks/usePermissions.js';
import { canDeleteAcar, canEditAcar, canViewAcar } from '../utils/permissions.js';
import { tornaAllaScheda } from '../utils/scorrimento.js';
import {
  REVISIONE_WARNING_DAYS,
  TIPI_ACAR,
  TIPOLOGIE_BOMBOLA,
  avvisoRevisione,
  corrispondeAcar,
  datiTecnici,
  raggruppaAcar,
  riepilogoAcar,
  tipoAcar,
} from '../utils/acar.js';
import {
  MigrazioneAcarMancante,
  aggiornaAcar,
  aggiungiAcar,
  eliminaAcar,
  getMaterialeAcar,
  impostaFotoAcar,
} from '../services/acar.js';
import { caricaFotoMateriale, rimuoviFotoMateriale, urlFotoMateriale } from '../services/fotoMateriali.js';
import { MigrazionePrestitiMancante, getPrestitiAperti } from '../services/prestitiSpeciali.js';
import { returnLoan } from '../services/loans.js';
import { getUscite } from '../services/uscite.js';
import { descriviPrestito } from '../utils/prestitiSpeciali.js';
import PrestitoMateriale from './PrestitoMateriale.jsx';

const CHIAVE_APERTA = 'speleo-magazzino-acar-aperto';
const VUOTO = {
  tipo: 'bombola',
  descrizione: '',
  matricola: '',
  tipologia: '',
  capacita_litri: '',
  pressione_bar: '',
  percentuale_ossigeno: '',
  scadenza_revisione: '',
  scheda_url: '',
  note: '',
};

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

function valoriDa(pezzo) {
  const testo = (v) => (v === null || v === undefined ? '' : String(v));
  return {
    tipo: pezzo.tipo ?? 'altro',
    descrizione: testo(pezzo.descrizione),
    matricola: testo(pezzo.matricola),
    tipologia: testo(pezzo.tipologia),
    capacita_litri: testo(pezzo.capacita_litri),
    pressione_bar: testo(pezzo.pressione_bar),
    percentuale_ossigeno: testo(pezzo.percentuale_ossigeno),
    scadenza_revisione: testo(pezzo.scadenza_revisione).slice(0, 10),
    scheda_url: testo(pezzo.scheda_url),
    note: testo(pezzo.note),
  };
}

export default function MagazzinoAcar() {
  const { roles } = usePermissions();
  const puoVedere = canViewAcar(roles);
  const puoModificare = canEditAcar(roles);
  // Il presidente può modificare ma non eliminare (migrazione 26).
  const puoEliminare = puoModificare && canDeleteAcar(roles);

  const [aperta, setAperta] = useState(leggiAperta);
  const [materiale, setMateriale] = useState([]);
  const [caricato, setCaricato] = useState(false);
  const [mancaMigrazione, setMancaMigrazione] = useState(false);
  const [errore, setErrore] = useState('');
  const [inCorso, setInCorso] = useState(false);
  const [cerca, setCerca] = useState('');
  const [soloDaRevisionare, setSoloDaRevisionare] = useState(false);
  // Modulo aperto: { id|null }
  const [modulo, setModulo] = useState(null);
  const [valori, setValori] = useState(VUOTO);
  // Prestiti aperti per pezzo (migrazione 22); null finché non si sa se è attiva.
  const [prestiti, setPrestiti] = useState(() => new Map());
  const [prestitiAttivi, setPrestitiAttivi] = useState(null);
  const [usciteMap, setUsciteMap] = useState(() => new Map());
  const [presta, setPresta] = useState(null);
  // Foto (migrazione 25): pezzo in caricamento e foto ingrandita.
  const [fotoInCaricamento, setFotoInCaricamento] = useState(null);
  const [fotoGrande, setFotoGrande] = useState(null);
  // Foto scelta nel modulo (nuovo pezzo o modifica) e richiesta di toglierla.
  const [fotoFile, setFotoFile] = useState(null);
  const [fotoRimossa, setFotoRimossa] = useState(false);

  const carica = useCallback(async () => {
    try {
      const [elenco, aperti, uscite] = await Promise.all([
        getMaterialeAcar(),
        getPrestitiAperti('acar').catch((error) => error),
        getUscite().catch(() => []),
      ]);
      setMateriale(elenco);
      if (aperti instanceof MigrazionePrestitiMancante) {
        setPrestitiAttivi(false);
      } else if (aperti instanceof Error) {
        setPrestitiAttivi(true);
        setErrore(aperti.message);
      } else {
        setPrestitiAttivi(true);
        setPrestiti(aperti);
      }
      setUsciteMap(new Map((uscite ?? []).map((u) => [String(u.id), u])));
      setMancaMigrazione(false);
      if (!(aperti instanceof Error) || aperti instanceof MigrazionePrestitiMancante) setErrore('');
    } catch (error) {
      if (error instanceof MigrazioneAcarMancante) setMancaMigrazione(true);
      else setErrore(error.message);
    } finally {
      setCaricato(true);
    }
  }, []);

  useEffect(() => {
    if (puoVedere && aperta && !caricato) carica();
  }, [puoVedere, aperta, caricato, carica]);

  // Le foto si mostrano se la colonna foto_path esiste (migrazione 25);
  // con il magazzino vuoto non si può sapere, e il campo foto resta visibile.
  const fotoAttive = useMemo(
    () => !materiale.length || materiale.some((pezzo) => Object.prototype.hasOwnProperty.call(pezzo, 'foto_path')),
    [materiale],
  );

  const daRevisionare = useMemo(() => materiale.filter((p) => avvisoRevisione(p)).length, [materiale]);
  const inPrestito = useMemo(() => materiale.filter((p) => prestiti.has(p.id)).length, [materiale, prestiti]);

  const gruppi = useMemo(() => {
    const filtrati = materiale.filter(
      (pezzo) => corrispondeAcar(pezzo, cerca) && (!soloDaRevisionare || avvisoRevisione(pezzo)),
    );
    return raggruppaAcar(filtrati);
  }, [materiale, cerca, soloDaRevisionare]);

  if (!puoVedere) return null;

  const cambiaAperta = () => {
    setAperta((prima) => {
      salvaAperta(!prima);
      return !prima;
    });
  };

  const azzeraFoto = () => {
    setFotoFile(null);
    setFotoRimossa(false);
  };

  const chiudiModulo = () => {
    setModulo(null);
    azzeraFoto();
    setErrore('');
  };

  const esegui = async (azione, dopo) => {
    setInCorso(true);
    setErrore('');
    try {
      const esito = await azione();
      await carica();
      const destinazione = typeof dopo === 'function' ? dopo(esito) : dopo;
      if (destinazione) tornaAllaScheda(destinazione);
      return true;
    } catch (error) {
      setErrore(error.message);
      return false;
    } finally {
      setInCorso(false);
    }
  };

  const nuovo = (tipo) => {
    setValori({ ...VUOTO, tipo, percentuale_ossigeno: tipo === 'bombola' ? '21' : '' });
    azzeraFoto();
    setModulo({ id: null });
    tornaAllaScheda('acar-modulo-nuovo');
  };

  // Stessi dati, senza matricola né scheda: comodo per più bombole uguali.
  const duplica = (pezzo) => {
    setValori({ ...valoriDa(pezzo), matricola: '', scheda_url: '' });
    azzeraFoto();
    setModulo({ id: null });
    tornaAllaScheda('acar-modulo-nuovo');
  };

  const modifica = (pezzo) => {
    setValori(valoriDa(pezzo));
    azzeraFoto();
    setModulo({ id: pezzo.id });
  };

  const salva = async (event) => {
    event.preventDefault();
    if (valori.tipo === 'bombola' && valori.percentuale_ossigeno !== '') {
      const o2 = Number(String(valori.percentuale_ossigeno).replace(',', '.'));
      if (!Number.isFinite(o2) || o2 <= 0 || o2 > 100) {
        setErrore('La percentuale di ossigeno va da 1 a 100 (21 = aria).');
        return;
      }
    }
    const id = modulo.id;
    const vecchiaFoto = id ? materiale.find((pezzo) => pezzo.id === id)?.foto_path ?? null : null;
    let fotoNonSalvata = '';
    const ok = await esegui(
      async () => {
        const esito = id ? (await aggiornaAcar(id, valori), { id }) : await aggiungiAcar(valori);
        // Il pezzo è salvato: la foto si carica dopo, e un suo errore non annulla il salvataggio.
        try {
          if (fotoFile) {
            const nuova = await caricaFotoMateriale(`acar/${esito.id}`, fotoFile);
            try {
              await impostaFotoAcar(esito.id, nuova);
            } catch (error) {
              await rimuoviFotoMateriale(nuova);
              throw error;
            }
            if (vecchiaFoto) await rimuoviFotoMateriale(vecchiaFoto);
          } else if (fotoRimossa && vecchiaFoto) {
            await impostaFotoAcar(esito.id, null);
            await rimuoviFotoMateriale(vecchiaFoto);
          }
        } catch (error) {
          fotoNonSalvata = `Materiale salvato, ma la foto no: ${error.message ?? 'errore sconosciuto'}`;
        }
        return esito;
      },
      (esito) => (esito?.id ? `acar-${esito.id}` : null),
    );
    if (ok) {
      setModulo(null);
      azzeraFoto();
      if (fotoNonSalvata) setErrore(fotoNonSalvata);
    }
  };

  const elimina = async (pezzo) => {
    if (!puoEliminare) return;
    const nome = [tipoAcar(pezzo.tipo).label, pezzo.descrizione, pezzo.matricola ? `matr. ${pezzo.matricola}` : '']
      .filter(Boolean)
      .join(' ');
    if (!window.confirm(`Eliminare «${nome}» dal magazzino ACAR?`)) return;
    const ok = await esegui(() => eliminaAcar(pezzo.id));
    if (ok && pezzo.foto_path) await rimuoviFotoMateriale(pezzo.foto_path);
  };

  // Foto del pezzo: caricata nell'archivio delle foto dei materiali, sottocartella acar/.
  const caricaFoto = async (pezzo, file) => {
    if (!file || !puoModificare) return;
    setErrore('');
    setFotoInCaricamento(pezzo.id);
    try {
      const nuova = await caricaFotoMateriale(`acar/${pezzo.id}`, file);
      try {
        await impostaFotoAcar(pezzo.id, nuova);
      } catch (error) {
        await rimuoviFotoMateriale(nuova);
        throw error;
      }
      if (pezzo.foto_path) await rimuoviFotoMateriale(pezzo.foto_path);
      await carica();
    } catch (error) {
      setErrore(`Foto non caricata: ${error.message ?? 'errore sconosciuto'}`);
    } finally {
      setFotoInCaricamento(null);
    }
  };

  const eliminaFoto = async (pezzo) => {
    if (!pezzo.foto_path || !puoModificare) return;
    if (!window.confirm(`Eliminare la foto di «${pezzo.descrizione || tipoAcar(pezzo.tipo).label}»?`)) return;
    setErrore('');
    setFotoInCaricamento(pezzo.id);
    try {
      await impostaFotoAcar(pezzo.id, null);
      await rimuoviFotoMateriale(pezzo.foto_path);
      await carica();
    } catch (error) {
      setErrore(`Foto non eliminata: ${error.message ?? 'errore sconosciuto'}`);
    } finally {
      setFotoInCaricamento(null);
    }
  };

  const rientrato = async (pezzo) => {
    const prestito = prestiti.get(pezzo.id);
    if (!prestito) return;
    const nome = pezzo.descrizione || tipoAcar(pezzo.tipo).label;
    if (!window.confirm(`«${nome}» è rientrato da ${prestito.borrower_name}?`)) return;
    await esegui(() => returnLoan({ loanId: prestito.id }), `acar-${pezzo.id}`);
  };

  const campo = (nome) => ({
    value: valori[nome] ?? '',
    onChange: (event) => setValori((prima) => ({ ...prima, [nome]: event.target.value })),
  });

  const bombola = valori.tipo === 'bombola';
  const moduloPezzo = (
    <form className="scuola-modulo scuola-modulo--pezzo" onSubmit={salva}>
      <strong>{modulo?.id ? 'Modifica materiale ACAR' : 'Nuovo materiale ACAR'}</strong>
      <div className="scuola-campi">
        <label>
          Tipo
          <select {...campo('tipo')}>
            {TIPI_ACAR.map((tipo) => (
              <option key={tipo.value} value={tipo.value}>{tipo.label}</option>
            ))}
          </select>
        </label>
        <label>
          Marca / modello
          <input type="text" placeholder={bombola ? 'Es. Faber 10 L' : 'Es. Apeks XTX50'} {...campo('descrizione')} />
        </label>
        <label>
          Matricola / n° di serie
          <input type="text" {...campo('matricola')} />
        </label>
      </div>

      {bombola && (
        <fieldset className="scuola-consegna">
          <legend>Dati della bombola</legend>
          <div className="acar-tipologia" role="radiogroup" aria-label="Tipologia">
            {TIPOLOGIE_BOMBOLA.map((t) => (
              <label key={t.value} className="acar-scelta">
                <input
                  type="radio"
                  name="acar-tipologia"
                  value={t.value}
                  checked={valori.tipologia === t.value}
                  onChange={() => setValori((prima) => ({ ...prima, tipologia: t.value }))}
                />
                {t.label}
              </label>
            ))}
          </div>
          <div className="scuola-campi">
            <label>
              Capacità (litri)
              <input type="number" min="0.1" step="0.1" inputMode="decimal" {...campo('capacita_litri')} />
            </label>
            <label>
              Pressione di esercizio (bar)
              <input type="number" min="1" step="1" inputMode="numeric" {...campo('pressione_bar')} />
            </label>
            <label>
              Ossigeno (%)
              <input type="number" min="1" max="100" step="0.1" inputMode="decimal" placeholder="21 = aria" {...campo('percentuale_ossigeno')} />
            </label>
          </div>
        </fieldset>
      )}

      <div className="scuola-campi">
        <label style={{ minWidth: 0 }}>
          Scadenza revisione
          {/* Su iPhone il campo data ha una larghezza minima propria: così resta nel riquadro. */}
          <input type="date" style={{ minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' }} {...campo('scadenza_revisione')} />
        </label>
        <label>
          Link certificato / scheda revisione
          <input type="url" placeholder="https://drive.google.com/…" {...campo('scheda_url')} />
        </label>
      </div>
      <label>
        Note
        <input type="text" {...campo('note')} />
      </label>
      {fotoAttive && (
        <CampoFotoAcar
          attuale={fotoRimossa || !modulo?.id ? null : materiale.find((pezzo) => pezzo.id === modulo.id)?.foto_path ?? null}
          file={fotoFile}
          onScegli={(file) => {
            setFotoFile(file);
            setFotoRimossa(false);
          }}
          onTogli={() => {
            setFotoFile(null);
            setFotoRimossa(true);
          }}
        />
      )}
      {errore && <p className="scuola-errore">{errore}</p>}
      <div className="scuola-azioni">
        <button type="submit" disabled={inCorso}>{inCorso ? 'Salvataggio…' : modulo?.id ? 'Salva' : 'Aggiungi'}</button>
        <button type="button" className="scuola-btn-neutro" onClick={chiudiModulo}>Annulla</button>
      </div>
    </form>
  );

  const riepilogo = caricato && !mancaMigrazione
    ? materiale.length
      ? ` · ${riepilogoAcar(materiale)}`
      : ' · vuoto'
    : '';

  return (
    <section className="card scuola-cartella acar-cartella" aria-label="Magazzino ACAR">
      <button type="button" className="scuola-cartella-titolo" aria-expanded={aperta} onClick={cambiaAperta}>
        <span aria-hidden="true">{aperta ? '📂' : '📁'}</span>
        <span className="scuola-cartella-nome">
          Magazzino ACAR
          <small>
            Riservato: non visibile ai soci{riepilogo}
            {daRevisionare ? ` · ⚠️ ${daRevisionare} da revisionare` : ''}
            {inPrestito ? ` · 🔁 ${inPrestito} in prestito` : ''}
          </small>
        </span>
        <span aria-hidden="true" className="scuola-freccia">{aperta ? '▾' : '▸'}</span>
      </button>

      {aperta && (
        <div className="scuola-contenuto">
          {!caricato && <p>Caricamento…</p>}

          {mancaMigrazione && (
            <p className="scuola-errore">
              Questa sezione non è ancora attiva: va eseguita la migrazione 20 (magazzino ACAR) su Supabase.
            </p>
          )}

          {caricato && !mancaMigrazione && (
            <>
              {puoModificare && (
                <div className="scuola-barra">
                  {TIPI_ACAR.map((tipo) => (
                    <button
                      key={tipo.value}
                      type="button"
                      className={tipo.value === 'altro' ? 'scuola-btn-neutro' : undefined}
                      onClick={() => nuovo(tipo.value)}
                      disabled={inCorso}
                    >
                      + {tipo.label}
                    </button>
                  ))}
                </div>
              )}

              {modulo && !modulo.id && <div id="acar-modulo-nuovo">{moduloPezzo}</div>}

              {materiale.length > 0 && (
                <div className="acar-filtri">
                  <input
                    type="search"
                    placeholder="Cerca per tipo, modello, matricola, % ossigeno"
                    value={cerca}
                    onChange={(event) => setCerca(event.target.value)}
                  />
                  {daRevisionare > 0 && (
                    <label className="acar-scelta">
                      <input
                        type="checkbox"
                        checked={soloDaRevisionare}
                        onChange={(event) => setSoloDaRevisionare(event.target.checked)}
                      />
                      Solo da revisionare
                    </label>
                  )}
                </div>
              )}

              {errore && !modulo && <p className="scuola-errore">{errore}</p>}

              {!materiale.length && (
                <p className="scuola-vuoto">
                  Nessun materiale ACAR ancora.{puoModificare ? ' Aggiungi bombole, erogatori e maschere con i pulsanti qui sopra.' : ''}
                </p>
              )}

              {gruppi.map((gruppo) => (
                <section key={gruppo.value} className="scuola-contenuto-sacco" aria-label={gruppo.plurale}>
                  <h4>
                    <span aria-hidden="true">{gruppo.icona}</span> {gruppo.plurale}
                    <small> · {gruppo.pezzi.length}</small>
                  </h4>
                  <ul className="scuola-pezzi">
                    {gruppo.pezzi.map((pezzo) => {
                      if (modulo?.id === pezzo.id) {
                        return <li key={pezzo.id} id={`acar-${pezzo.id}`}>{moduloPezzo}</li>;
                      }
                      const avviso = avvisoRevisione(pezzo);
                      const tecnici = datiTecnici(pezzo);
                      return (
                        <li key={pezzo.id} id={`acar-${pezzo.id}`} className="scuola-pezzo">
                          <div className="scuola-pezzo-testa">
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                              {fotoAttive && (
                                <FotoPezzo
                                  pezzo={pezzo}
                                  modificabile={puoModificare}
                                  inCaricamento={fotoInCaricamento === pezzo.id}
                                  onApri={(url) => setFotoGrande({ url, nome: pezzo.descrizione || tipoAcar(pezzo.tipo).label })}
                                  onCarica={(file) => caricaFoto(pezzo, file)}
                                  onElimina={() => eliminaFoto(pezzo)}
                                />
                              )}
                              <span>
                                <strong>{pezzo.descrizione || tipoAcar(pezzo.tipo).label}</strong>
                                {pezzo.matricola ? <small> · matr. {pezzo.matricola}</small> : null}
                              </span>
                            </span>
                            {pezzo.scheda_url && (
                              <a href={pezzo.scheda_url} target="_blank" rel="noreferrer">📄 Certificato</a>
                            )}
                          </div>
                          {tecnici && <span className="acar-tecnici">{tecnici}</span>}
                          <small className="scuola-date">
                            {pezzo.scadenza_revisione
                              ? `Scadenza revisione: ${dataIt(pezzo.scadenza_revisione)}`
                              : 'Scadenza revisione non indicata'}
                          </small>
                          {avviso && (
                            <span className={`scuola-avviso scuola-avviso--${avviso.level}`}>
                              {avviso.text}
                              {avviso.level === 'expired' && pezzo.tipo === 'bombola' ? ' · non caricare' : ''}
                            </span>
                          )}
                          {pezzo.note && <small className="scuola-note">{pezzo.note}</small>}
                          {prestiti.has(pezzo.id) && (
                            <span className="prestito-in-corso">
                              🔁 In prestito a {descriviPrestito(prestiti.get(pezzo.id), usciteMap.get(String(prestiti.get(pezzo.id).uscita_id)))}
                            </span>
                          )}
                          {presta === pezzo.id && (
                            <PrestitoMateriale
                              tipo="acar"
                              itemId={pezzo.id}
                              titolo={`Presta: ${pezzo.descrizione || tipoAcar(pezzo.tipo).label}${pezzo.matricola ? ` · matr. ${pezzo.matricola}` : ''}`}
                              onAnnulla={() => setPresta(null)}
                              onFatto={async () => {
                                setPresta(null);
                                await carica();
                                tornaAllaScheda(`acar-${pezzo.id}`);
                              }}
                            />
                          )}
                          {puoModificare && presta !== pezzo.id && (
                            <div className="scuola-azioni scuola-azioni--piccole">
                              {prestitiAttivi && (prestiti.has(pezzo.id) ? (
                                <button type="button" className="prestito-btn-rientro" onClick={() => rientrato(pezzo)} disabled={inCorso}>
                                  ✓ Rientrato
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="prestito-btn"
                                  onClick={() => setPresta(pezzo.id)}
                                  disabled={inCorso || avviso?.level === 'expired'}
                                  title={avviso?.level === 'expired' ? 'Revisione scaduta: non si può prestare.' : undefined}
                                >
                                  🔁 Presta
                                </button>
                              ))}
                              <button type="button" onClick={() => modifica(pezzo)} disabled={inCorso}>Modifica</button>
                              <button type="button" className="scuola-btn-neutro" onClick={() => duplica(pezzo)} disabled={inCorso}>
                                ⧉ Duplica
                              </button>
                              {puoEliminare && (
                                <button
                                  type="button"
                                  className="scuola-btn-elimina"
                                  onClick={() => elimina(pezzo)}
                                  disabled={inCorso || prestiti.has(pezzo.id)}
                                  title={prestiti.has(pezzo.id) ? 'È in prestito: registra prima il rientro.' : undefined}
                                >
                                  Elimina
                                </button>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}

              {materiale.length > 0 && !gruppi.length && (
                <p className="scuola-vuoto">Nessun materiale corrisponde alla ricerca.</p>
              )}
              {materiale.length > 0 && (
                <small className="scuola-vuoto">
                  L&apos;avviso compare {REVISIONE_WARNING_DAYS} giorni prima della scadenza della revisione.
                  {prestitiAttivi === false && puoModificare
                    ? ' Per prestare il materiale ACAR va eseguita la migrazione 22 su Supabase.'
                    : ''}
                </small>
              )}
            </>
          )}
        </div>
      )}
      {fotoGrande && (
        <div
          className="foto-grande"
          role="dialog"
          aria-label={`Foto di ${fotoGrande.nome}`}
          onClick={() => setFotoGrande(null)}
          onKeyDown={(event) => event.key === 'Escape' && setFotoGrande(null)}
          tabIndex={-1}
        >
          <img src={fotoGrande.url} alt={fotoGrande.nome} />
          <p>{fotoGrande.nome} · tocca per chiudere</p>
        </div>
      )}
    </section>
  );
}

// Miniatura del pezzo: tocca per ingrandire. Chi modifica il magazzino ACAR
// aggiunge la foto da qui (sul telefono si apre la fotocamera) o la toglie con ✕.
function FotoPezzo({ pezzo, modificabile, inCaricamento, onApri, onCarica, onElimina }) {
  const url = urlFotoMateriale(pezzo.foto_path);
  const nome = pezzo.descrizione || tipoAcar(pezzo.tipo).label;
  if (url) {
    return (
      <span className="mat-foto-box">
        <button type="button" className="mat-foto" onClick={() => onApri(url)} aria-label={`Ingrandisci la foto di ${nome}`}>
          <img src={url} alt="" loading="lazy" />
        </button>
        {modificabile && (
          <button
            type="button"
            className="mat-foto-elimina"
            onClick={onElimina}
            disabled={inCaricamento}
            aria-label={`Elimina la foto di ${nome}`}
            title="Elimina foto"
          >
            {inCaricamento ? '…' : '✕'}
          </button>
        )}
      </span>
    );
  }
  if (!modificabile) {
    return (
      <span className="mat-foto mat-foto--vuota" aria-hidden="true">
        {tipoAcar(pezzo.tipo).icona ?? '🤿'}
      </span>
    );
  }
  return (
    <label className="mat-foto mat-foto--vuota mat-foto--aggiungi" title="Aggiungi una foto">
      {inCaricamento ? '…' : '📷'}
      <input
        type="file"
        accept="image/*"
        hidden
        disabled={inCaricamento}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onCarica(file);
        }}
      />
    </label>
  );
}

// Campo foto del modulo: anteprima della foto scelta o di quella già salvata.
function CampoFotoAcar({ attuale, file, onScegli, onTogli }) {
  const anteprima = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
  useEffect(() => () => anteprima && URL.revokeObjectURL(anteprima), [anteprima]);
  const mostrata = anteprima || urlFotoMateriale(attuale);
  return (
    <div style={{ display: 'grid', gap: '0.4rem' }}>
      <span>Foto (facoltativa)</span>
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        {mostrata ? (
          <img src={mostrata} alt="" className="mat-foto" style={{ objectFit: 'cover' }} />
        ) : (
          <span className="mat-foto mat-foto--vuota" aria-hidden="true">
            📷
          </span>
        )}
        <label className="pill-button" style={{ cursor: 'pointer' }}>
          {mostrata ? 'Cambia foto' : 'Scegli o scatta una foto'}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const scelto = event.target.files?.[0];
              event.target.value = '';
              if (scelto) onScegli(scelto);
            }}
          />
        </label>
        {mostrata && (
          <button type="button" className="scuola-btn-neutro" onClick={onTogli}>
            Togli foto
          </button>
        )}
      </div>
      <small style={{ color: 'var(--color-muted)' }}>La foto viene ridotta automaticamente prima del caricamento.</small>
    </div>
  );
}
