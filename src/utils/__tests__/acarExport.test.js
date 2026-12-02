import { describe, expect, it } from 'vitest';
import { colonneAcar, colonneAcarPdf, righeAcar } from '../acarExport.js';

const oggi = new Date('2026-12-02T10:00:00');
const materiale = [
  { id: 'm1', tipo: 'maschera', descrizione: 'Maschera X', matricola: 'MA-1' },
  {
    id: 'b2',
    tipo: 'bombola',
    descrizione: 'Faber',
    matricola: 'B-2',
    tipologia: 'acciaio',
    capacita_litri: 10,
    pressione_bar: 200,
    percentuale_ossigeno: 21,
    scadenza_revisione: '2026-12-20',
    scheda_url: 'https://drive.google.com/x',
  },
  { id: 'e1', tipo: 'erogatore', descrizione: 'Apeks', matricola: 'E-1', scadenza_revisione: '2027-06-01' },
];

describe('esportazione magazzino ACAR', () => {
  it('una riga per pezzo, nell\'ordine bombole, erogatori, maschere', () => {
    const righe = righeAcar(materiale, new Map(), new Map(), oggi);
    expect(righe.map((r) => r.tipo)).toEqual(['Bombola', 'Erogatore', 'Maschera']);
    expect(righe[0]).toMatchObject({
      tipologia: 'Acciaio',
      capacita_litri: '10',
      pressione_bar: '200',
      ossigeno: '21% (aria)',
      dati: 'Acciaio · 10 L · 200 bar · O₂ 21% (aria)',
      scadenza_revisione: '20/12/2026',
      stato: 'Revisione tra 18 giorni',
      scheda_url: 'https://drive.google.com/x',
    });
    expect(righe[1].stato).toBe('In regola');
    expect(righe[2].stato).toBe('Data non indicata');
  });

  it('indica a chi è in prestito il pezzo e con quale uscita', () => {
    const prestiti = new Map([['e1', { borrower_name: 'Mario Rossi', delivered_at: '2026-11-30T09:00:00', uscita_id: 'u1' }]]);
    const uscite = new Map([['u1', { titolo: 'Buca del Diavolo' }]]);
    const righe = righeAcar(materiale, prestiti, uscite, oggi);
    expect(righe[1].prestito).toContain('Mario Rossi');
    expect(righe[1].prestito).toContain('uscita: Buca del Diavolo');
    expect(righe[0].prestito).toBe('');
  });

  it('la colonna dei prestiti c\'è solo se serve', () => {
    expect(colonneAcar(false).some((c) => c.key === 'prestito')).toBe(false);
    expect(colonneAcar(true).some((c) => c.key === 'prestito')).toBe(true);
    expect(colonneAcarPdf(true).find((c) => c.gruppo).key).toBe('tipo');
  });
});
