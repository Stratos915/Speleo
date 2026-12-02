// Esportazione del magazzino ACAR (pagina Report): una riga per pezzo,
// nell'ordine Bombole, Erogatori, Maschere, Altro.
import { avvisoRevisione, datiTecnici, raggruppaAcar, testoOssigeno, etichettaTipologia } from './acar.js';
import { descriviPrestito } from './prestitiSpeciali.js';
import { formatDate } from './exporters.js';

function dataGiorno(valore) {
  if (!valore) return '';
  return formatDate(`${String(valore).slice(0, 10)}T12:00:00`);
}

function numeroTesto(valore) {
  if (valore === null || valore === undefined || valore === '') return '';
  return String(valore).replace('.', ',');
}

/** Colonne complete per CSV ed Excel (anche il link alla scheda di revisione). */
export function colonneAcar(conPrestiti) {
  return [
    { key: 'tipo', label: 'Tipo' },
    { key: 'descrizione', label: 'Descrizione' },
    { key: 'matricola', label: 'Matricola' },
    { key: 'tipologia', label: 'Tipologia bombola' },
    { key: 'capacita_litri', label: 'Capacità (L)' },
    { key: 'pressione_bar', label: 'Pressione (bar)' },
    { key: 'ossigeno', label: 'O₂' },
    { key: 'scadenza_revisione', label: 'Scadenza revisione' },
    { key: 'stato', label: 'Stato revisione' },
    ...(conPrestiti ? [{ key: 'prestito', label: 'In prestito a' }] : []),
    { key: 'scheda_url', label: 'Scheda revisione' },
    { key: 'note', label: 'Note' },
  ];
}

/** Colonne per il PDF: un blocco per tipo, dati tecnici in una colonna, niente link. */
export function colonneAcarPdf(conPrestiti) {
  return [
    { key: 'tipo', label: 'Tipo', gruppo: true, intestazione: 'intestazione' },
    { key: 'descrizione', label: 'Descrizione', chars: conPrestiti ? 20 : 28 },
    { key: 'matricola', label: 'Matricola', chars: 12 },
    { key: 'dati_pdf', label: 'Dati tecnici', chars: conPrestiti ? 20 : 26 },
    { key: 'scadenza_revisione', label: 'Revisione', chars: 13 },
    { key: 'stato', label: 'Stato', chars: 16 },
    ...(conPrestiti ? [{ key: 'prestito', label: 'In prestito a', chars: 20 }] : []),
  ];
}

/**
 * Righe dell'esportazione.
 * prestiti: Map id pezzo → prestito aperto (può essere vuota);
 * usciteMap: Map id uscita → uscita, per dire a quale uscita è collegato il prestito.
 */
export function righeAcar(materiale, prestiti = new Map(), usciteMap = new Map(), oggi = new Date()) {
  return raggruppaAcar(materiale).flatMap((gruppo) =>
    gruppo.pezzi.map((pezzo) => {
      const avviso = avvisoRevisione(pezzo, oggi);
      const prestito = prestiti.get(pezzo.id);
      return {
        tipo: gruppo.label,
        intestazione: `${gruppo.plurale} (${gruppo.pezzi.length})`,
        descrizione: pezzo.descrizione ?? '',
        matricola: pezzo.matricola ?? '',
        tipologia: etichettaTipologia(pezzo.tipologia),
        capacita_litri: numeroTesto(pezzo.capacita_litri),
        pressione_bar: numeroTesto(pezzo.pressione_bar),
        ossigeno: testoOssigeno(pezzo.percentuale_ossigeno),
        dati: datiTecnici(pezzo),
        // Il font del PDF non ha il pedice: «O₂» diventa «O2».
        dati_pdf: datiTecnici(pezzo).replace('O₂', 'O2'),
        scadenza_revisione: dataGiorno(pezzo.scadenza_revisione),
        stato: avviso ? avviso.text : pezzo.scadenza_revisione ? 'In regola' : 'Data non indicata',
        prestito: prestito ? descriviPrestito(prestito, usciteMap.get(String(prestito.uscita_id)) ?? null) : '',
        scheda_url: pezzo.scheda_url ?? '',
        note: pezzo.note ?? '',
      };
    }),
  );
}
