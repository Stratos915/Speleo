import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { createMember, getMembers, updateMember } from '../services/members.js';
import { getEquipment } from '../services/equipment.js';
import { getActivityLogs } from '../services/activityLogs.js';
import useAuth from '../context/useAuth.js';
import { dedupeMembers, emailSocio, formatMemberLabel, mappaEmailSoci, ordinaSociPerNome } from '../utils/members.js';
import { canViewAcar, canViewQuote, canViewSacchiScuola, getAllRoles } from '../utils/permissions.js';
import { MigrazioneSacchiMancante, getSacchi } from '../services/sacchiScuola.js';
import { colonneSacchi, colonneSacchiPdf, consegneSacchi, riepilogoSacchi, righeSacchi } from '../utils/sacchiExport.js';
import { MigrazioneAcarMancante, getMaterialeAcar } from '../services/acar.js';
import { getPrestitiAperti } from '../services/prestitiSpeciali.js';
import { riepilogoAcar } from '../utils/acar.js';
import { colonneAcar, colonneAcarPdf, righeAcar } from '../utils/acarExport.js';
import AccountRegistrati from '../components/AccountRegistrati.jsx';
import SceltaRuoli from '../components/SceltaRuoli.jsx';
import { fetchAccessEvents, fetchDailyVisits } from '../services/analytics.js';
import { loadScuolaData } from '../services/scuola.js';
import { getAdesioni } from '../services/adesioni.js';
import { contaAttivita, etichettaTipo, nomeAttivita, testoConteggio } from '../utils/tipiUscita.js';
import { buildUscitaSingola, scaricaUscitaSingola } from '../utils/uscitaExport.js';
import {
  buildCsv,
  buildXlsxBlob,
  downloadCsv as exportCsv,
  downloadPdf as exportPdf,
  downloadPdfTable,
  downloadXlsx as exportXlsx,
  formatDate,
  formatDateTime,
  summarizeClientInfo,
  triggerDownload,
} from '../utils/exporters.js';

const csvColumns = {
  uscita: [
    { key: 'titolo', label: 'Titolo' },
    { key: 'luogo', label: 'Luogo' },
    { key: 'data', label: 'Data' },
    { key: 'categoria', label: 'Uscita/Evento' },
    { key: 'tipo', label: 'Tipo' },
    { key: 'responsabile', label: 'Responsabile' },
    { key: 'participants', label: 'Partecipanti soci' },
    { key: 'participants_manual', label: 'Partecipanti esterni' },
    { key: 'note', label: 'Note' },
  ],
  magazzino: [
    { key: 'name', label: 'Nome' },
    { key: 'description', label: 'Descrizione' },
    { key: 'quantity', label: 'Quantità' },
  ],
  soci: [
    { key: 'full_name', label: 'Nome completo' },
    { key: 'old_id', label: 'Numero tessera' },
  ],
  soci_full: [
    { key: 'year', label: 'Anno' },
    { key: 'full_name', label: 'Nome completo' },
    { key: 'old_id', label: 'Numero tessera' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Telefono' },
    { key: 'status_label', label: 'Quota' },
  ],
  scuola_instructors: [
    { key: 'year_label', label: 'Anno' },
    { key: 'course_name', label: 'Corso' },
    { key: 'course_status', label: 'Stato corso' },
    { key: 'full_name', label: 'Nome completo' },
    { key: 'membership_number', label: 'Numero tessera' },
    { key: 'qualification', label: 'Qualifica' },
    { key: 'custom_qualification', label: 'Note aggiuntive' },
    { key: 'email', label: 'Email' },
  ],
  scuola_corsisti: [
    { key: 'year_label', label: 'Anno' },
    { key: 'course_name', label: 'Corso' },
    { key: 'course_status', label: 'Stato corso' },
    { key: 'first_name', label: 'Nome' },
    { key: 'last_name', label: 'Cognome' },
    { key: 'birth_date', label: 'Data di nascita' },
    { key: 'payment_status', label: 'Pagamento' },
    { key: 'regulation_read', label: 'Regolamento' },
    { key: 'privacy_accepted', label: 'Privacy' },
    { key: 'equipment_delivery', label: 'Consegna attrezzatura' },
    { key: 'equipment_return', label: 'Restituzione attrezzatura' },
    { key: 'equipment_notes', label: 'Note attrezzatura' },
  ],
  scuola_registry: [
    { key: 'year_label', label: 'Anno' },
    { key: 'full_name', label: 'Nome completo' },
    { key: 'membership_number', label: 'Numero tessera' },
    { key: 'qualification', label: 'Qualifica' },
    { key: 'qualification_date', label: 'Conseguimento' },
    { key: 'last_maintenance_date', label: 'Ultimo mantenimento' },
    { key: 'next_maintenance_date', label: 'Prossimo mantenimento' },
    { key: 'activities', label: 'Attività ultimi 5 anni' },
    { key: 'email', label: 'Email' },
  ],
  activity_logs: [
    { key: 'created_at', label: 'Data' },
    { key: 'user_email', label: 'Utente' },
    { key: 'user_role', label: 'Ruolo' },
    { key: 'action', label: 'Azione' },
    { key: 'entity', label: 'Entità' },
    { key: 'entity_id', label: 'ID' },
    { key: 'message', label: 'Messaggio' },
  ],
  analytics_visits: [
    { key: 'day', label: 'Giorno' },
    { key: 'visits', label: 'Visite' },
    { key: 'unique_users', label: 'Utenti unici' },
  ],
  access_events: [
    { key: 'user_email', label: 'Email' },
    { key: 'access_at', label: 'Accesso' },
    { key: 'client_info', label: 'Client' },
  ],
};


const YEAR_START = 2025;
const YEAR_END = 2050;

const qualificationLabels = {
  istruttore: 'Istruttore',
  aiuto_istruttore: 'Aiuto istruttore',
  itca: 'ITCA · Istruttore cavità artificiali',
};

const sociSummaryColumns = [
  { key: 'year', label: 'Anno' },
  { key: 'total', label: 'Totale soci' },
  { key: 'paid', label: 'Quote pagate' },
  { key: 'unpaid', label: 'Quote da saldare' },
];

// Nel Report gli elenchi vanno dal più recente al più vecchio.
function dalPiuRecente(list, getDate) {
  const tempo = (item) => {
    const value = getDate(item);
    const parsed = value ? new Date(value).getTime() : NaN;
    return Number.isNaN(parsed) ? Number.MIN_SAFE_INTEGER : parsed;
  };
  return [...(list ?? [])].sort((a, b) => tempo(b) - tempo(a));
}

function resolveYearValue(input) {
  if (Number.isFinite(input)) return Number(input);
  const numeric = Number(input);
  if (Number.isFinite(numeric)) return numeric;
  const match = String(input ?? '').match(/(20\d{2})/);
  if (match) return Number(match[0]);
  return null;
}

const downloadCsv = (rows, key) => exportCsv(rows, key, csvColumns[key]);
const downloadPdf = (rows, key) => exportPdf(rows, key, csvColumns[key]);
const downloadXlsx = (rows, key) => exportXlsx(rows, key, csvColumns[key]);

export default function Report() {
  const { role, roles, isAuthenticated, user } = useAuth();
  // Stato delle quote: solo admin, presidente, consiglio e tesoriere.
  const vedeQuote = canViewQuote(roles?.length ? roles : [role]);
  const vedeSacchi = canViewSacchiScuola(roles?.length ? roles : [role]);
  const [sacchiBusy, setSacchiBusy] = useState(false);
  // Magazzino ACAR: lo vedono tutti tranne i soci semplici (come nella pagina Magazzino).
  const vedeAcar = canViewAcar(roles?.length ? roles : [role]);
  const [acarBusy, setAcarBusy] = useState(false);
  const colonneSociCompleto = vedeQuote
    ? csvColumns.soci_full
    : csvColumns.soci_full.filter((col) => col.key !== 'status_label');
  const canViewActivityLog = role === 'admin' || role === 'presidente';
  const canApproveUsers = role === 'admin' || role === 'presidente';
  // Statistiche di accesso: dati personali, visibili solo ad admin e presidente.
  const canViewAnalytics = role === 'admin' || role === 'presidente';
  const rolesList = useMemo(() => getAllRoles(), []);
  const [members, setMembers] = useState([]);
  const [uscite, setUscite] = useState([]);
  const [magazzino, setMagazzino] = useState([]);
  const [activityLogs, setActivityLogs] = useState([]);
  const [pendingProfiles, setPendingProfiles] = useState([]);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [approvalsError, setApprovalsError] = useState('');
  const [approvalsUpdating, setApprovalsUpdating] = useState({});
  const [roleAssignments, setRoleAssignments] = useState({});
  // Ruoli in più scelti per ogni richiesta (undefined: migrazione 14 non ancora eseguita).
  const [extraAssignments, setExtraAssignments] = useState({});
  const [approvalHistory, setApprovalHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [visitsRange, setVisitsRange] = useState(30);
  const [visitsData, setVisitsData] = useState([]);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [activeUsers, setActiveUsers] = useState([]);
  const [activeLoading, setActiveLoading] = useState(false);
  const [activeError, setActiveError] = useState('');
  const [activeRange, setActiveRange] = useState('2m');
  const ACTIVE_REFRESH_MS = 30_000;
  const visitsSummary = useMemo(() => {
    if (!visitsData.length) {
      return { total: 0, lastDay: null };
    }
    const total = visitsData.reduce((sum, row) => sum + Number(row?.visits ?? 0), 0);
    // L'elenco parte dal giorno più recente.
    const lastDay = visitsData[0] ?? null;
    return { total, lastDay };
  }, [visitsData]);
  const visitsRows = useMemo(
    () =>
      visitsData.map((row) => ({
        day: row.day ? formatDate(row.day) : '',
        visits: row.visits ?? 0,
        unique_users: row.unique_users ?? 0,
      })),
    [visitsData],
  );
  const activeRows = useMemo(
    () =>
      activeUsers.map((session) => ({
        user_email: session.user_email ?? '',
        access_at: formatDateTime(session.created_at ?? session.last_seen_at),
        client_info: summarizeClientInfo(session.meta ?? session.client_info),
      })),
    [activeUsers],
  );
  const [scuolaData, setScuolaData] = useState(null);
  const [scuolaError, setScuolaError] = useState('');
  const refreshScuolaData = useCallback(async () => {
    try {
      const remote = await loadScuolaData();
      setScuolaError('');
      setScuolaData(remote ? { ...remote.document, updatedAt: remote.updatedAt } : null);
    } catch (loadError) {
      console.error('[Report] Impossibile leggere i dati della scuola:', loadError);
      setScuolaError('Impossibile caricare i dati della scuola dal server.');
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    async function loadData() {
      setLoading(true);
      setError('');
      const logsPromise = canViewActivityLog ? getActivityLogs(500) : Promise.resolve([]);
      const [membersRes, usciteRes, equipmentRes, logsRes] = await Promise.allSettled([
        getMembers(),
        supabase
          .from('uscite')
          .select('*')
          .order('data', { ascending: false }),
        getEquipment(),
        logsPromise,
      ]);
      if (ignore) return;

      if (membersRes.status === 'fulfilled') {
        setMembers(membersRes.value ?? []);
      } else {
        console.warn('[Report] Impossibile caricare i soci:', membersRes.reason?.message ?? membersRes.reason);
      }

      if (usciteRes.status === 'fulfilled') {
        setUscite(dalPiuRecente(usciteRes.value.data ?? [], (item) => item?.data));
      } else {
        console.warn('[Report] Impossibile caricare le uscite:', usciteRes.reason?.message ?? usciteRes.reason);
      }

      if (equipmentRes.status === 'fulfilled') {
        setMagazzino(equipmentRes.value ?? []);
      } else {
        console.warn('[Report] Impossibile caricare il magazzino:', equipmentRes.reason?.message ?? equipmentRes.reason);
      }

      if (logsRes.status === 'fulfilled') {
        setActivityLogs(canViewActivityLog ? dalPiuRecente(logsRes.value ?? [], (log) => log?.created_at) : []);
      } else if (canViewActivityLog) {
        console.warn('[Report] Impossibile caricare i log:', logsRes.reason?.message ?? logsRes.reason);
      }

      if (
        membersRes.status === 'rejected' ||
        usciteRes.status === 'rejected' ||
        equipmentRes.status === 'rejected' ||
        (canViewActivityLog && logsRes.status === 'rejected')
      ) {
        setError('Impossibile caricare tutti i dati, riprova più tardi.');
      }

      setLoading(false);
    }

    loadData();
    return () => {
      ignore = true;
    };
  }, [canViewActivityLog]);

  useEffect(() => {
    if (!isAuthenticated || !canViewAnalytics) {
      setVisitsData([]);
      return undefined;
    }
    let ignore = false;
    async function loadVisits() {
      setAnalyticsError('');
      setVisitsLoading(true);
      try {
        const rows = await fetchDailyVisits({ days: visitsRange });
        if (!ignore) setVisitsData(dalPiuRecente(rows, (row) => row?.day));
      } catch (analyticsErr) {
        console.error('[Report] Impossibile caricare le statistiche visite:', analyticsErr);
        if (!ignore) {
          setAnalyticsError('Impossibile caricare le statistiche di accesso.');
          setVisitsData([]);
        }
      } finally {
        if (!ignore) setVisitsLoading(false);
      }
    }

    loadVisits();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, canViewAnalytics, visitsRange]);

  useEffect(() => {
    if (!isAuthenticated || !canViewAnalytics) {
      setActiveUsers([]);
      return undefined;
    }
    let ignore = false;
    let firstLoad = true;

    async function loadActiveUsers() {
      setActiveError('');
      if (firstLoad) setActiveLoading(true);
      try {
        let rows = [];
        if (activeRange === 'all') {
          rows = await fetchAccessEvents({ minutes: null, hours: null, days: null, limit: 2000 });
        } else if (activeRange.endsWith('d')) {
          const days = Number(activeRange.replace('d', ''));
          rows = await fetchAccessEvents({ days, limit: 2000 });
        } else if (activeRange.endsWith('h')) {
          const hours = Number(activeRange.replace('h', '')) || 1;
          rows = await fetchAccessEvents({ hours, limit: 2000 });
        } else {
          const minutes = Number(activeRange.replace('m', '')) || 2;
          rows = await fetchAccessEvents({ minutes, limit: 2000 });
        }
        if (!ignore) setActiveUsers(dalPiuRecente(rows, (row) => row?.created_at ?? row?.last_seen_at));
      } catch (activeErr) {
        console.error('[Report] Impossibile caricare gli accessi utenti:', activeErr);
        if (!ignore) setActiveError('Impossibile caricare gli accessi utenti.');
      } finally {
        if (firstLoad && !ignore) {
          setActiveLoading(false);
          firstLoad = false;
        }
      }
    }

    loadActiveUsers();
    const interval = setInterval(loadActiveUsers, ACTIVE_REFRESH_MS);
    return () => {
      ignore = true;
      clearInterval(interval);
    };
  }, [isAuthenticated, canViewAnalytics, ACTIVE_REFRESH_MS, activeRange]);

  const loadPendingProfiles = useCallback(async () => {
    if (!canApproveUsers) return;
    setApprovalsLoading(true);
    setApprovalsError('');
    try {
      const { data, error: profilesError } = await supabase
        .from('profiles')
        .select('*')
        .eq('approval_status', 'pending')
        .order('created_at', { ascending: false });
      if (profilesError) throw profilesError;
      const rows = dalPiuRecente(data ?? [], (row) => row?.created_at);
      setPendingProfiles(rows);
      const nextAssignments = {};
      const nextExtra = {};
      rows.forEach((row) => {
        nextAssignments[row.id] = row.role ?? 'socio';
        nextExtra[row.id] = Array.isArray(row.ruoli_extra) ? row.ruoli_extra : undefined;
      });
      setRoleAssignments(nextAssignments);
      setExtraAssignments(nextExtra);
    } catch (loadError) {
      setApprovalsError(loadError.message ?? 'Impossibile caricare le richieste in attesa.');
    } finally {
      setApprovalsLoading(false);
    }
  }, [canApproveUsers]);

  const loadApprovalHistory = useCallback(async () => {
    if (!canApproveUsers) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data, error: historyErrorRes } = await supabase
        .from('approval_audit')
        .select('id,created_at,actor_email,target_email,action,from_status,to_status,from_role,to_role')
        .order('created_at', { ascending: false })
        .limit(200);
      if (historyErrorRes) throw historyErrorRes;
      setApprovalHistory(dalPiuRecente(data ?? [], (row) => row?.created_at));
    } catch (loadError) {
      setHistoryError(loadError.message ?? 'Impossibile caricare lo storico.');
    } finally {
      setHistoryLoading(false);
    }
  }, [canApproveUsers]);

  useEffect(() => {
    if (!canApproveUsers) {
      setPendingProfiles([]);
      setApprovalHistory([]);
      return;
    }
    loadPendingProfiles();
    loadApprovalHistory();
  }, [canApproveUsers, loadPendingProfiles, loadApprovalHistory]);

  useEffect(() => {
    refreshScuolaData();
    if (typeof window === 'undefined') return undefined;
    const handleFocus = () => refreshScuolaData();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshScuolaData]);

  const membersMap = useMemo(
    () => new Map(members.map((member) => [String(member.id), member])),
    [members],
  );
  // Email del socio: se manca nella riga dell'anno si prende da un altro anno dello stesso socio.
  const emailPerNome = useMemo(() => mappaEmailSoci(members), [members]);

  const normalizeName = useCallback((value) => {
    return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  }, []);

  const buildProfileFullName = useCallback(
    (profile) => `${profile?.first_name ?? ''} ${profile?.last_name ?? ''}`.trim(),
    [],
  );

  const findMemberMatch = useCallback(
    (profile) => {
      const targetName = normalizeName(buildProfileFullName(profile));
      if (!targetName) return null;
      return (
        members.find((member) => {
          const fullName = normalizeName(member.full_name);
          const itaName = normalizeName(`${member.nome ?? ''} ${member.cognome ?? ''}`.trim());
          const altName = normalizeName(`${member.first_name ?? ''} ${member.last_name ?? ''}`.trim());
          return [fullName, itaName, altName].some((candidate) => candidate && candidate === targetName);
        }) ?? null
      );
    },
    [members, buildProfileFullName, normalizeName],
  );

  const ensureMemberForProfile = useCallback(
    async (profile) => {
      if (!profile) return { memberId: null, action: 'none' };
      const profileName = buildProfileFullName(profile);
      const profileEmail = profile.email?.trim() ?? '';
      const profilePhone = profile.phone?.trim() ?? '';
      let member =
        profile.member_id && membersMap.has(String(profile.member_id))
          ? membersMap.get(String(profile.member_id))
          : null;
      if (!member && profileName) {
        member = findMemberMatch(profile);
      }
      if (!member && profileName) {
        const payload = {
          full_name: profileName,
          email: profileEmail || null,
          phone: profilePhone || null,
          membership_year: new Date().getFullYear(),
          membership_paid: false,
        };
        const created = await createMember(payload);
        return { memberId: created.id, action: 'created' };
      }
      if (member) {
        const updates = {};
        if (profileName && !member.full_name) updates.full_name = profileName;
        if (profileEmail && !member.email) updates.email = profileEmail;
        if (profilePhone && !member.phone) updates.phone = profilePhone;
        if (Object.keys(updates).length) {
          await updateMember(member.id, updates);
        }
        return { memberId: member.id, action: 'linked' };
      }
      return { memberId: null, action: 'none' };
    },
    [buildProfileFullName, findMemberMatch, membersMap],
  );

  const handleApproveProfile = useCallback(
    async (profileId) => {
      setApprovalsUpdating((prev) => ({ ...prev, [profileId]: true }));
      setApprovalsError('');
      try {
        const nextRole = roleAssignments[profileId] ?? 'socio';
        const nextExtra = extraAssignments[profileId];
        const target = pendingProfiles.find((row) => row.id === profileId);
        const { memberId } = await ensureMemberForProfile(target);
        const { error: updateError } = await supabase
          .from('profiles')
          .update({
            approval_status: 'approved',
            role: nextRole,
            ...(Array.isArray(nextExtra) ? { ruoli_extra: nextExtra } : {}),
            approved_at: new Date().toISOString(),
            member_id: memberId ?? target?.member_id ?? null,
          })
          .eq('id', profileId);
        if (updateError) throw updateError;
        await supabase.from('approval_audit').insert({
          actor_id: user?.id ?? null,
          actor_email: user?.email ?? null,
          target_id: profileId,
          target_email: target?.email ?? null,
          action: 'approve',
          from_status: target?.approval_status ?? 'pending',
          to_status: 'approved',
          from_role: target?.role ?? null,
          to_role: [nextRole, ...(nextExtra ?? [])].join(' + '),
        });
        if (target?.email) {
          try {
            const { error: notifyError } = await supabase.functions.invoke('send-approval-email', {
              body: {
                email: target.email,
                first_name: target.first_name ?? '',
                last_name: target.last_name ?? '',
                app_url: window.location.origin,
              },
            });
            if (notifyError) {
              setApprovalsError(`Approvazione ok, ma email non inviata: ${notifyError.message ?? 'errore'}`);
            } else {
              await supabase.from('approval_audit').insert({
                actor_id: user?.id ?? null,
                actor_email: user?.email ?? null,
                target_id: profileId,
                target_email: target?.email ?? null,
                action: 'notify_email',
                from_status: 'approved',
                to_status: 'approved',
                from_role: nextRole,
                to_role: nextRole,
              });
            }
          } catch (notifyErr) {
            console.warn('[Report] Invio email approvazione fallito:', notifyErr);
            setApprovalsError('Approvazione ok, ma email non inviata (errore SMTP).');
          }
        }
        await loadPendingProfiles();
        await loadApprovalHistory();
      } catch (updateError) {
        setApprovalsError(updateError.message ?? 'Impossibile approvare il profilo.');
      } finally {
        setApprovalsUpdating((prev) => ({ ...prev, [profileId]: false }));
      }
    },
    [roleAssignments, extraAssignments, loadPendingProfiles, pendingProfiles, loadApprovalHistory, user, ensureMemberForProfile],
  );

  const handleRejectProfile = useCallback(
    async (profileId) => {
      setApprovalsUpdating((prev) => ({ ...prev, [profileId]: true }));
      setApprovalsError('');
      try {
        const target = pendingProfiles.find((row) => row.id === profileId);
        const { error: updateError } = await supabase
          .from('profiles')
          .update({
            approval_status: 'rejected',
            approved_at: null,
          })
          .eq('id', profileId);
        if (updateError) throw updateError;
        await supabase.from('approval_audit').insert({
          actor_id: user?.id ?? null,
          actor_email: user?.email ?? null,
          target_id: profileId,
          target_email: target?.email ?? null,
          action: 'reject',
          from_status: target?.approval_status ?? 'pending',
          to_status: 'rejected',
          from_role: target?.role ?? null,
          to_role: target?.role ?? null,
        });
        await loadPendingProfiles();
        await loadApprovalHistory();
      } catch (updateError) {
        setApprovalsError(updateError.message ?? 'Impossibile rifiutare il profilo.');
      } finally {
        setApprovalsUpdating((prev) => ({ ...prev, [profileId]: false }));
      }
    },
    [loadPendingProfiles, pendingProfiles, loadApprovalHistory, user],
  );

  // Richiesta da eliminare del tutto (account doppio, sconosciuto, di prova).
  const handleDeletePending = useCallback(
    async (profile) => {
      const etichetta = profile.email ?? 'questo account';
      if (!window.confirm(`Eliminare l'account ${etichetta}?\n\nLa richiesta sparisce e la persona non potrà accedere. L'operazione non si può annullare.`)) return;
      setApprovalsUpdating((prev) => ({ ...prev, [profile.id]: true }));
      setApprovalsError('');
      try {
        const { error: deleteError } = await supabase.rpc('elimina_account', { p_user_id: profile.id });
        if (deleteError) throw deleteError;
        await loadPendingProfiles();
        await loadApprovalHistory();
      } catch (deleteError) {
        setApprovalsError(
          deleteError?.code === 'PGRST202'
            ? 'Funzione non ancora attiva: va eseguita la migrazione 13 (elimina_account) su Supabase.'
            : deleteError.message ?? 'Impossibile eliminare l\'account.',
        );
      } finally {
        setApprovalsUpdating((prev) => ({ ...prev, [profile.id]: false }));
      }
    },
    [loadPendingProfiles, loadApprovalHistory],
  );

  const handleRoleChange = useCallback(
    async (profile) => {
      const nextRole = roleAssignments[profile.id] ?? 'socio';
      const nextExtra = extraAssignments[profile.id];
      const extraUguali =
        !Array.isArray(nextExtra) || JSON.stringify(nextExtra) === JSON.stringify(profile.ruoli_extra ?? []);
      if (nextRole === profile.role && extraUguali) return;
      setApprovalsUpdating((prev) => ({ ...prev, [profile.id]: true }));
      setApprovalsError('');
      try {
        const { error: updateError } = await supabase
          .from('profiles')
          .update({ role: nextRole, ...(Array.isArray(nextExtra) ? { ruoli_extra: nextExtra } : {}) })
          .eq('id', profile.id);
        if (updateError) throw updateError;
        await supabase.from('approval_audit').insert({
          actor_id: user?.id ?? null,
          actor_email: user?.email ?? null,
          target_id: profile.id,
          target_email: profile.email ?? null,
          action: 'role_change',
          from_status: profile.approval_status ?? null,
          to_status: profile.approval_status ?? null,
          from_role: profile.role ?? null,
          to_role: [nextRole, ...(nextExtra ?? [])].join(' + '),
        });
        await loadPendingProfiles();
        await loadApprovalHistory();
      } catch (updateError) {
        setApprovalsError(updateError.message ?? 'Impossibile aggiornare il ruolo.');
      } finally {
        setApprovalsUpdating((prev) => ({ ...prev, [profile.id]: false }));
      }
    },
    [roleAssignments, extraAssignments, loadPendingProfiles, loadApprovalHistory, user],
  );

  const detectMembershipYear = useCallback((member) => {
    if (member.membership_year) return member.membership_year;
    if (member.year) return member.year;
    if (member.anno) return member.anno;
    if (member.created_at) {
      const parsed = new Date(member.created_at);
      if (!Number.isNaN(parsed.getTime())) return parsed.getFullYear();
    }
    return 'N/D';
  }, []);

  const currentMembershipYear = String(new Date().getFullYear());
  const [membersYearFilter, setMembersYearFilter] = useState('all');
  // Uscite: anno dell'elenco complessivo e uscita singola da esportare.
  const [usciteAnno, setUsciteAnno] = useState('all');
  const [uscitaSingolaId, setUscitaSingolaId] = useState('');
  const [uscitaSingolaBusy, setUscitaSingolaBusy] = useState(false);
  const usciteAnni = useMemo(
    () =>
      [...new Set(uscite.map((item) => String(item.data ?? '').slice(0, 4)).filter((year) => /^\d{4}$/.test(year)))].sort(
        (a, b) => b.localeCompare(a),
      ),
    [uscite],
  );
  const usciteDellAnno = useMemo(
    () => (usciteAnno === 'all' ? uscite : uscite.filter((item) => String(item.data ?? '').startsWith(usciteAnno))),
    [uscite, usciteAnno],
  );
  const [scuolaYearFilter, setScuolaYearFilter] = useState('all');

  const membersSummary = useMemo(() => {
    const map = new Map();
    members.forEach((member) => {
      const year = detectMembershipYear(member);
      const entry = map.get(year) ?? { year, total: 0, paid: 0, unpaid: 0 };
      entry.total += 1;
      if (member.membership_paid) entry.paid += 1;
      else entry.unpaid += 1;
      map.set(year, entry);
    });
    return Array.from(map.values()).sort((a, b) => {
      const yearA = Number(a.year);
      const yearB = Number(b.year);
      if (!Number.isNaN(yearA) && !Number.isNaN(yearB)) {
        return yearB - yearA;
      }
      return String(a.year).localeCompare(String(b.year));
    });
  }, [members, detectMembershipYear]);

  const activityRows = useMemo(
    () =>
      activityLogs.map((log) => ({
        created_at: log.created_at ? new Date(log.created_at).toLocaleString('it-IT') : '',
        user_email: log.user_email ?? 'N/D',
        user_role: log.user_role ?? 'N/D',
        action: log.action,
        entity: log.entity ?? '',
        entity_id: log.entity_id ?? '',
        message: log.message ?? '',
      })),
    [activityLogs],
  );

  const memberYears = useMemo(() => {
    const set = new Set();
    for (let year = YEAR_START; year <= YEAR_END; year += 1) {
      set.add(String(year));
    }
    members.forEach((member) => {
      const year = detectMembershipYear(member);
      if (year) {
        set.add(String(year));
      }
    });
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [members, detectMembershipYear]);

  const membersFullRows = useMemo(() => {
    const rows = members.map((member) => {
      const year = detectMembershipYear(member);
      const numericCard = Number(member.old_id ?? member.membership_number);
      return {
        id: member.id,
        year,
        full_name: member.full_name ?? 'Socio senza nome',
        old_id: member.old_id ?? member.membership_number ?? '',
        email: member.email ?? '',
        phone: member.phone ?? '',
        status_label: member.membership_paid ? 'Pagato' : 'Da saldare',
        order_number: Number.isNaN(numericCard) ? null : numericCard,
      };
    });
    rows.sort((a, b) => {
      if (a.order_number !== null || b.order_number !== null) {
        if (a.order_number === null) return 1;
        if (b.order_number === null) return -1;
        if (a.order_number !== b.order_number) return a.order_number - b.order_number;
      }
      return a.full_name.localeCompare(b.full_name, 'it', { sensitivity: 'base' });
    });
    return rows;
  }, [members, detectMembershipYear]);

  const filteredMembersFullRows = useMemo(() => {
    if (membersYearFilter === 'all') return membersFullRows;
    return membersFullRows.filter((row) => String(row.year) === membersYearFilter);
  }, [membersFullRows, membersYearFilter]);

  const scuolaSummary = useMemo(() => {
    if (!scuolaData) return null;
    const exportedAt = scuolaData.updatedAt ? new Date(scuolaData.updatedAt) : null;
    const yearFolders = Array.isArray(scuolaData.yearFolders) ? scuolaData.yearFolders : [];
    const registry = Array.isArray(scuolaData.registry) ? scuolaData.registry : [];
    return { exportedAt, yearFolders, registry };
  }, [scuolaData]);

  const scuolaYearOptions = useMemo(() => {
    const options = [];
    for (let year = YEAR_END; year >= YEAR_START; year -= 1) {
      options.push(String(year));
    }
    return options;
  }, []);

  const filteredYearFolders = useMemo(() => {
    if (!scuolaSummary) return [];
    const anno = (folder) => resolveYearValue(folder.year ?? folder.value ?? folder.label ?? folder.id) ?? 0;
    const ordinate = [...scuolaSummary.yearFolders].sort((a, b) => anno(b) - anno(a));
    if (scuolaYearFilter === 'all') return ordinate;
    return ordinate.filter((folder) => {
      const folderYear = resolveYearValue(folder.year ?? folder.value ?? folder.label ?? folder.id);
      if (!folderYear) return false;
      return String(folderYear) === scuolaYearFilter;
    });
  }, [scuolaSummary, scuolaYearFilter]);

  const courseOptions = useMemo(() => {
    if (!filteredYearFolders.length) return [];
    return filteredYearFolders.flatMap((folder) =>
      (folder.courses ?? []).map((course) => ({
        key: `${folder.id}::${course.id}`,
        yearId: folder.id,
        yearLabel: folder.label,
        courseId: course.id,
        courseName: course.name,
        instructors: course.instructors ?? [],
        students: course.students ?? [],
      })),
    );
  }, [filteredYearFolders]);

  const [selectedCourseKey, setSelectedCourseKey] = useState(null);

  useEffect(() => {
    if (!courseOptions.length) {
      setSelectedCourseKey(null);
    } else if (!selectedCourseKey || !courseOptions.some((option) => option.key === selectedCourseKey)) {
      setSelectedCourseKey(courseOptions[0].key);
    }
  }, [courseOptions, selectedCourseKey]);

  const selectedCourse = courseOptions.find((option) => option.key === selectedCourseKey) ?? null;

  const filteredCourseStats = useMemo(() => {
    const instructors = courseOptions.reduce((sum, course) => sum + course.instructors.length, 0);
    const students = courseOptions.reduce((sum, course) => sum + course.students.length, 0);
    return {
      folders: filteredYearFolders.length,
      courses: courseOptions.length,
      instructors,
      students,
    };
  }, [courseOptions, filteredYearFolders]);

  function buildInstructorRows(year, course) {
    return (course.instructors ?? []).map((item) => {
      const member = membersMap.get(item.memberId);
      return {
        id: `${year.id}-${course.id}-${item.memberId}`,
        year_label: year.label,
        course_id: course.id,
        course_name: course.name,
        course_status: course.isClosed ? 'chiuso' : 'aperto',
        member_id: item.memberId,
        full_name: member?.full_name ?? 'Socio senza nome',
        membership_number: member?.old_id ?? member?.membership_number ?? '',
        qualification: qualificationLabels[item.qualification] ?? item.qualification,
        custom_qualification: item.customQualification || '',
        email: emailSocio(member, emailPerNome),
      };
    });
  }

  function buildStudentRows(year, course) {
    return (course.students ?? []).map((student) => ({
      id: student.id,
      year_label: year.label,
      course_id: course.id,
      course_name: course.name,
      course_status: course.isClosed ? 'chiuso' : 'aperto',
      first_name: student.firstName,
      last_name: student.lastName,
      birth_date: student.birthDate,
      payment_status: student.paymentStatus,
      regulation_read: Boolean(student.regulationRead),
      privacy_accepted: Boolean(student.privacyAccepted),
      equipment_delivery: student.equipmentDelivery,
      equipment_return: student.equipmentReturn,
      equipment_notes: student.equipmentNotes,
    }));
  }

  const registryRows = useMemo(() => {
    if (!scuolaSummary) return [];
    const yearLabelMap = new Map(
      (scuolaSummary.yearFolders ?? []).map((year) => [year.id, year.label]),
    );
    const rows = (scuolaSummary.registry ?? []).map((entry) => {
      const member = membersMap.get(entry.memberId);
      return {
        id: entry.id,
        year_label: yearLabelMap.get(entry.yearId) ?? 'Anno non indicato',
        member_id: entry.memberId,
        full_name: member?.full_name ?? 'Socio senza nome',
        membership_number: member?.old_id ?? member?.membership_number ?? '',
        qualification_type: entry.qualificationType,
        qualification: qualificationLabels[entry.qualificationType] ?? entry.qualificationType,
        custom_qualification: entry.customQualification,
        qualification_date: entry.qualificationDate,
        last_maintenance_date: entry.lastMaintenanceDate,
        next_maintenance_date: entry.nextMaintenanceDate,
        activities: entry.activities,
        email: emailSocio(member, emailPerNome),
      };
    });
    // Anni dal più recente; dentro l'anno il registro resta in ordine alfabetico.
    const registry = scuolaSummary.registry ?? [];
    const annoDi = (row) => resolveYearValue(row.year_label) ?? 0;
    const perNome = ordinaSociPerNome(registry.map((entry) => membersMap.get(entry.memberId)).filter(Boolean));
    const posizione = (row) => {
      const indice = perNome.indexOf(membersMap.get(row.member_id));
      return indice === -1 ? Number.MAX_SAFE_INTEGER : indice;
    };
    return rows.sort((a, b) => annoDi(b) - annoDi(a) || posizione(a) - posizione(b));
  }, [scuolaSummary, membersMap, emailPerNome]);

  function handleExport(key, format = 'csv') {
    setError('');
    const dataMap = {
      uscita: prepareUsciteForExport(),
      magazzino,
      soci: members,
    };
    const rows = dataMap[key];
    if (!rows?.length) {
      setError('Non ci sono dati da esportare per questa sezione.');
      return;
    }
    if (format === 'pdf' && key === 'uscita') {
      const anno = usciteAnno === 'all' ? '' : ` ${usciteAnno}`;
      downloadPdfTable(
        `Uscite ed eventi${anno} (${testoConteggio(contaAttivita(usciteDellAnno))})`,
        csvColumns.uscita,
        rows,
        `uscite-eventi${anno ? `-${usciteAnno}` : ''}-${new Date().toISOString().slice(0, 10)}.pdf`,
      );
    } else if (format === 'pdf') {
      downloadPdf(rows, key);
    } else if (format === 'xlsx') {
      downloadXlsx(rows, key);
    } else {
      downloadCsv(rows, key);
    }
  }

  // Sacchi della scuola (migrazione 19): si leggono al momento dell'esportazione.
  async function handleSacchiExport(format = 'csv') {
    setError('');
    setSacchiBusy(true);
    try {
      const sacchi = await getSacchi();
      if (!sacchi.length) {
        setError('Non ci sono sacchi della scuola da esportare.');
        return;
      }
      const righe = righeSacchi(sacchi);
      const conConsegna = sacchi.some((sacco) => sacco.consegnato_a);
      const giorno = new Date().toISOString().slice(0, 10);
      const nomeFile = `sacchi-scuola-${giorno}`;
      if (format === 'pdf') {
        await downloadPdfTable(
          'Materiale scuola · Sacchi',
          colonneSacchiPdf(),
          righe,
          `${nomeFile}.pdf`,
          {
            intro: [
              `Situazione al ${new Date().toLocaleDateString('it-IT')}: ${riepilogoSacchi(sacchi)}`,
              ...consegneSacchi(sacchi),
            ],
          },
        );
      } else if (format === 'xlsx') {
        triggerDownload(buildXlsxBlob(colonneSacchi(conConsegna), righe), `${nomeFile}.xlsx`);
      } else {
        triggerDownload(buildCsv(righe, colonneSacchi(conConsegna)), `${nomeFile}.csv`, 'text/csv;charset=utf-8;');
      }
    } catch (exportError) {
      setError(
        exportError instanceof MigrazioneSacchiMancante
          ? exportError.message
          : exportError.message ?? 'Esportazione dei sacchi non riuscita.',
      );
    } finally {
      setSacchiBusy(false);
    }
  }

  // Magazzino ACAR (migrazione 20): si legge al momento dell'esportazione.
  // I prestiti aperti (migrazione 22) si aggiungono se disponibili, altrimenti la colonna non c'è.
  async function handleAcarExport(format = 'csv') {
    setError('');
    setAcarBusy(true);
    try {
      const [materiale, prestiti] = await Promise.all([
        getMaterialeAcar(),
        getPrestitiAperti('acar').catch(() => new Map()),
      ]);
      if (!materiale.length) {
        setError('Non ci sono pezzi nel magazzino ACAR da esportare.');
        return;
      }
      const usciteMap = new Map(uscite.map((item) => [String(item.id), item]));
      const righe = righeAcar(materiale, prestiti, usciteMap);
      const conPrestiti = righe.some((riga) => riga.prestito);
      const nomeFile = `magazzino-acar-${new Date().toISOString().slice(0, 10)}`;
      if (format === 'pdf') {
        await downloadPdfTable('Magazzino ACAR', colonneAcarPdf(conPrestiti), righe, `${nomeFile}.pdf`, {
          intro: [`Situazione al ${new Date().toLocaleDateString('it-IT')}: ${riepilogoAcar(materiale)}`],
        });
      } else if (format === 'xlsx') {
        triggerDownload(buildXlsxBlob(colonneAcar(conPrestiti), righe), `${nomeFile}.xlsx`);
      } else {
        triggerDownload(buildCsv(righe, colonneAcar(conPrestiti)), `${nomeFile}.csv`, 'text/csv;charset=utf-8;');
      }
    } catch (exportError) {
      setError(
        exportError instanceof MigrazioneAcarMancante
          ? exportError.message
          : exportError.message ?? 'Esportazione del magazzino ACAR non riuscita.',
      );
    } finally {
      setAcarBusy(false);
    }
  }

  function handleScuolaExport(yearId, courseId, target, format = 'csv') {
    setError('');
    if (!scuolaSummary) {
      setError('Genera i dati dalla pagina Scuola prima di esportare.');
      return;
    }
    const year = scuolaSummary.yearFolders.find((item) => item.id === yearId);
    if (!year) {
      setError('Anno non disponibile. Reinvialo dalla pagina Scuola.');
      return;
    }
    const course = year.courses.find((item) => item.id === courseId);
    if (!course) {
      setError('Corso non disponibile. Reinvialo dalla pagina Scuola.');
      return;
    }
    const rows = target === 'instructors' ? buildInstructorRows(year, course) : buildStudentRows(year, course);
    if (!rows.length) {
      setError(
        target === 'instructors'
          ? `La cartella "${course.name}" non ha istruttori nell'ultima esportazione.`
          : `La cartella "${course.name}" non ha corsisti nell'ultima esportazione.`,
      );
      return;
    }
    const key = target === 'instructors' ? 'scuola_instructors' : 'scuola_corsisti';
    if (format === 'pdf') {
      downloadPdf(rows, key);
    } else if (format === 'xlsx') {
      downloadXlsx(rows, key);
    } else {
      downloadCsv(rows, key);
    }
  }

  function prepareUsciteForExport() {
    return usciteDellAnno.map((item) => {
      const responsabileMember = item.responsabile_id ? membersMap.get(item.responsabile_id) : null;
      const responsabileLabel =
        (responsabileMember && formatMemberLabel(responsabileMember)) ||
        (item.responsabile_nome?.trim() || 'Non assegnato');
      const participantNames = (item.participants_ids ?? [])
        .map((id) => membersMap.get(id))
        .filter(Boolean)
        .map((member) => formatMemberLabel(member));

      return {
        titolo: item.titolo,
        luogo: item.luogo,
        // La data resta in formato AAAA-MM-GG: la formatta l'esportazione.
        data: item.data ?? '',
        categoria: nomeAttivita(item.tipo),
        tipo: etichettaTipo(item.tipo, item.tipo_descrizione),
        responsabile: responsabileLabel,
        participants: participantNames.join(', '),
        participants_manual: item.participants_manual ?? '',
        note: item.note ?? '',
      };
    });
  }

  async function handleUscitaSingolaExport(format = 'pdf') {
    setError('');
    const uscita = uscite.find((item) => String(item.id) === uscitaSingolaId);
    if (!uscita) {
      setError("Scegli prima l'uscita o l'evento da esportare.");
      return;
    }
    setUscitaSingolaBusy(true);
    try {
      // Senza la migrazione 15 (o in caso di errore) si esporta solo l'elenco ufficiale.
      const adesioni = await getAdesioni(uscita.id).catch(() => null);
      const nomeSocio = (memberId) => {
        const member = membersMap.get(String(memberId));
        return member ? formatMemberLabel(member, { includeMembership: false }) : null;
      };
      await scaricaUscitaSingola(buildUscitaSingola({ uscita, nomeSocio, adesioni }), format);
    } catch (exportError) {
      setError(exportError.message ?? 'Esportazione non riuscita.');
    } finally {
      setUscitaSingolaBusy(false);
    }
  }

  function handleRegistryExport(format = 'csv') {
    setError('');
    const rows = registryRows;
    if (!rows.length) {
      setError('Il registro istruttori non contiene dati esportabili.');
      return;
    }
    const key = 'scuola_registry';
    if (format === 'pdf') {
      downloadPdf(rows, key);
    } else if (format === 'xlsx') {
      downloadXlsx(rows, key);
    } else {
      downloadCsv(rows, key);
    }
  }

  async function handleMembersSummaryExport(format = 'csv') {
    setError('');
    if (!membersSummary.length) {
      setError('Nessun dato riepilogativo soci disponibile.');
      return;
    }
    if (format === 'pdf') {
      await downloadPdfTable(
        'Riepilogo soci per anno',
        sociSummaryColumns,
        membersSummary,
        `soci-summary-${new Date().toISOString()}.pdf`,
      );
    } else if (format === 'xlsx') {
      const blob = buildXlsxBlob(sociSummaryColumns, membersSummary);
      triggerDownload(blob, `soci-summary-${new Date().toISOString()}.xlsx`);
    } else {
      const csv = buildCsv(membersSummary, sociSummaryColumns);
      triggerDownload(csv, `soci-summary-${new Date().toISOString()}.csv`, 'text/csv;charset=utf-8;');
    }
  }

  async function handleMembersFullExport(format = 'csv') {
    setError('');
    const rows = filteredMembersFullRows;
    if (!rows.length) {
      setError('Nessun socio disponibile da esportare.');
      return;
    }
    const suffix = membersYearFilter !== 'all' ? `-${membersYearFilter}` : '';
    if (format === 'pdf') {
      await downloadPdfTable(
        'Elenco soci completo',
        colonneSociCompleto,
        rows,
        `soci-full${suffix}-${new Date().toISOString()}.pdf`,
      );
    } else if (format === 'xlsx') {
      const blob = buildXlsxBlob(colonneSociCompleto, rows);
      triggerDownload(blob, `soci-full${suffix}-${new Date().toISOString()}.xlsx`);
    } else {
      const csv = buildCsv(rows, colonneSociCompleto);
      triggerDownload(csv, `soci-full${suffix}-${new Date().toISOString()}.csv`, 'text/csv;charset=utf-8;');
    }
  }

  async function handleMembersStatusExport(status, format = 'csv') {
    setError('');
    const scopedRows =
      membersYearFilter === 'all'
        ? membersFullRows.filter((row) => String(row.year) === currentMembershipYear)
        : filteredMembersFullRows;
    const totalEnrolled = dedupeMembers(
      scopedRows.map((row) => ({
        ...row,
        membership_number: row.old_id || null,
      })),
    ).length;
    const rows = scopedRows.filter((row) =>
      status === 'paid' ? row.status_label === 'Pagato' : row.status_label === 'Da saldare',
    );
    const dedupedRows = dedupeMembers(
      rows.map((row) => ({
        ...row,
        membership_number: row.old_id || null,
      })),
    ).map((row) => {
      const nextRow = { ...row };
      delete nextRow.membership_number;
      return nextRow;
    });
    const effectiveYear = membersYearFilter === 'all' ? currentMembershipYear : membersYearFilter;
    const rowsWithTotal = [
      ...dedupedRows,
      {
        year: '',
        full_name:
          status === 'paid'
            ? `Totale soci saldati / iscritti (${effectiveYear})`
            : `Totale soci da saldare / iscritti (${effectiveYear})`,
        old_id: `${dedupedRows.length} / ${totalEnrolled}`,
        email: '',
        phone: '',
        status_label: status === 'paid' ? 'Pagato' : 'Da saldare',
      },
    ];
    if (!dedupedRows.length) {
      setError(status === 'paid' ? 'Nessun socio saldato da esportare.' : 'Nessun socio da saldare da esportare.');
      return;
    }
    const suffix = effectiveYear ? `-${effectiveYear}` : '';
    const baseName = status === 'paid' ? 'soci-paid' : 'soci-unpaid';
    const title = status === 'paid' ? 'Elenco soci saldato' : 'Elenco soci da saldare';
    if (format === 'pdf') {
      await downloadPdfTable(
        title,
        csvColumns.soci_full,
        rowsWithTotal,
        `${baseName}${suffix}-${new Date().toISOString()}.pdf`,
      );
    } else if (format === 'xlsx') {
      const blob = buildXlsxBlob(csvColumns.soci_full, rowsWithTotal);
      triggerDownload(blob, `${baseName}${suffix}-${new Date().toISOString()}.xlsx`);
    } else {
      const csv = buildCsv(rowsWithTotal, csvColumns.soci_full);
      triggerDownload(csv, `${baseName}${suffix}-${new Date().toISOString()}.csv`, 'text/csv;charset=utf-8;');
    }
  }

  async function handleActivityExport(format = 'csv') {
    setError('');
    if (!activityRows.length) {
      setError('Nessun log attività disponibile.');
      return;
    }
    if (format === 'pdf') {
      await downloadPdfTable(
        'Activity log',
        csvColumns.activity_logs,
        activityRows,
        `activity-log-${new Date().toISOString()}.pdf`,
      );
    } else if (format === 'xlsx') {
      const blob = buildXlsxBlob(csvColumns.activity_logs, activityRows);
      triggerDownload(blob, `activity-log-${new Date().toISOString()}.xlsx`);
    } else {
      const csv = buildCsv(activityRows, csvColumns.activity_logs);
      triggerDownload(csv, `activity-log-${new Date().toISOString()}.csv`, 'text/csv;charset=utf-8;');
    }
  }

  async function handleVisitsExport(format = 'csv') {
    setError('');
    if (!visitsRows.length) {
      setError('Nessun dato accessi disponibile.');
      return;
    }
    const suffix = visitsRange ? `-${visitsRange}g` : '';
    if (format === 'pdf') {
      await downloadPdfTable(
        'Statistiche accessi',
        csvColumns.analytics_visits,
        visitsRows,
        `statistiche-accessi${suffix}-${new Date().toISOString()}.pdf`,
      );
    } else if (format === 'xlsx') {
      const blob = buildXlsxBlob(csvColumns.analytics_visits, visitsRows);
      triggerDownload(blob, `statistiche-accessi${suffix}-${new Date().toISOString()}.xlsx`);
    } else {
      const csv = buildCsv(visitsRows, csvColumns.analytics_visits);
      triggerDownload(
        csv,
        `statistiche-accessi${suffix}-${new Date().toISOString()}.csv`,
        'text/csv;charset=utf-8;',
      );
    }
  }

  async function handleActiveUsersExport(format = 'csv') {
    setError('');
    if (!activeRows.length) {
      setError('Nessun accesso disponibile.');
      return;
    }
    const suffix = activeRange ? `-${activeRange}` : '';
    if (format === 'pdf') {
      await downloadPdfTable(
        'Accessi utenti',
        csvColumns.access_events,
        activeRows,
        `utenti-collegati${suffix}-${new Date().toISOString()}.pdf`,
      );
    } else if (format === 'xlsx') {
      const blob = buildXlsxBlob(csvColumns.access_events, activeRows);
      triggerDownload(blob, `utenti-collegati${suffix}-${new Date().toISOString()}.xlsx`);
    } else {
      const csv = buildCsv(activeRows, csvColumns.access_events);
      triggerDownload(
        csv,
        `utenti-collegati${suffix}-${new Date().toISOString()}.csv`,
        'text/csv;charset=utf-8;',
      );
    }
  }

  return (
    <section className="page-grid">
      <header>
        <h1>Report amministratore</h1>
        <p>Scarica gli elenchi aggiornati o sincronizza i dati con strumenti esterni.</p>
      </header>
      {canViewAnalytics && (
        <>
        <article className="card">
          <details open>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Statistiche accessi</summary>
          <p style={{ color: 'var(--color-muted)', margin: '0 0 0.5rem' }}>
            Cronologia delle visite registrate dal portale amministrativo.
          </p>
          <div
            style={{
              display: 'flex',
              gap: '1rem',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              marginBottom: '0.75rem',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              Periodo
              <select value={visitsRange} onChange={(event) => setVisitsRange(Number(event.target.value))}>
                <option value={1}>Giorno</option>
                <option value={7}>Settimana</option>
                <option value={30}>Mese</option>
                <option value={365}>Anno</option>
              </select>
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => handleVisitsExport()}>
                CSV
              </button>
              <button type="button" style={{ background: '#228be6' }} onClick={() => handleVisitsExport('pdf')}>
                PDF
              </button>
              <button type="button" style={{ background: '#adb5bd' }} onClick={() => handleVisitsExport('xlsx')}>
                XLSX
              </button>
            </div>
            <div style={{ color: 'var(--color-muted)', fontSize: '0.9rem' }}>
              Visite totali nel periodo:{' '}
              <strong style={{ color: 'var(--color-foreground)' }}>{visitsSummary.total}</strong>.{' '}
              {visitsSummary.lastDay ? (
                <>
                  Ultimo giorno (<strong>{formatDate(visitsSummary.lastDay.day)}</strong>):
                  visite {visitsSummary.lastDay.visits}, utenti unici {visitsSummary.lastDay.unique_users}.
                </>
              ) : (
                'Nessun dato registrato.'
              )}
            </div>
          </div>
          {analyticsError && <p style={{ color: '#c92a2a' }}>{analyticsError}</p>}
          {visitsLoading ? (
            <p>Caricamento statistiche...</p>
          ) : visitsData.length ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Giorno</th>
                    <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Visite</th>
                    <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Utenti unici</th>
                  </tr>
                </thead>
                <tbody>
                  {visitsData.map((row, index) => (
                    <tr key={`${row.day ?? index}`}>
                      <td style={{ padding: '0.35rem 0' }}>{formatDate(row.day)}</td>
                      <td style={{ padding: '0.35rem 0' }}>{row.visits}</td>
                      <td style={{ padding: '0.35rem 0' }}>{row.unique_users}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Nessuna visita registrata nel periodo selezionato.</p>
          )}
          </details>
        </article>

        <article className="card">
          <details open>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Accessi utenti</summary>
          <div
            style={{
              display: 'flex',
              gap: '1rem',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              marginBottom: '0.75rem',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              Periodo
              <select value={activeRange} onChange={(event) => setActiveRange(event.target.value)}>
                <option value="2m">Ultimi 2 minuti</option>
                <option value="1h">Ultima ora</option>
                <option value="1d">Ultimo giorno</option>
                <option value="7d">Ultima settimana</option>
                <option value="30d">Ultimo mese</option>
                <option value="all">Tutti</option>
              </select>
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => handleActiveUsersExport()}>
                CSV
              </button>
              <button type="button" style={{ background: '#228be6' }} onClick={() => handleActiveUsersExport('pdf')}>
                PDF
              </button>
              <button type="button" style={{ background: '#adb5bd' }} onClick={() => handleActiveUsersExport('xlsx')}>
                XLSX
              </button>
            </div>
          </div>
          {activeError && <p style={{ color: '#c92a2a' }}>{activeError}</p>}
          {activeLoading ? (
            <p>Verifica utenti online...</p>
          ) : activeUsers.length ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Email</th>
                    <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Accesso</th>
                    <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Client</th>
                  </tr>
                </thead>
                <tbody>
                  {activeUsers.map((session) => (
                    <tr key={`${session.user_email}-${session.created_at ?? session.last_seen_at}`}>
                      <td style={{ padding: '0.35rem 0' }}>{session.user_email}</td>
                      <td style={{ padding: '0.35rem 0' }}>
                        {formatDateTime(session.created_at ?? session.last_seen_at)}
                      </td>
                      <td style={{ padding: '0.35rem 0' }}>
                        {summarizeClientInfo(session.meta ?? session.client_info)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Nessun accesso registrato nel periodo selezionato.</p>
          )}
          </details>
        </article>
        </>
      )}

      {canApproveUsers && (
        <article className="card">
          <details open>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Approvazioni accessi</summary>
            <div style={{ marginTop: '0.75rem' }}>
              {approvalsError && <p style={{ color: '#c92a2a' }}>{approvalsError}</p>}
              {approvalsLoading ? (
                <p>Caricamento richieste...</p>
              ) : pendingProfiles.length ? (
                <div style={{ display: 'grid', gap: '0.75rem' }}>
                  {pendingProfiles.map((profile) => (
                    <div
                      key={profile.id}
                      style={{
                        border: '1px solid var(--color-border)',
                        borderRadius: '0.75rem',
                        padding: '0.75rem',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.75rem',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <strong>{profile.email ?? 'Email non disponibile'}</strong>
                        {profile.first_name || profile.last_name ? (
                          <p style={{ margin: '0.25rem 0', color: 'var(--color-muted)' }}>
                            {`${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim()}
                            {profile.phone ? ` · ${profile.phone}` : ''}
                          </p>
                        ) : null}
                        <p style={{ margin: '0.25rem 0', color: 'var(--color-muted)' }}>
                          Stato: in attesa · Creato il {profile.created_at ? formatDateTime(profile.created_at) : 'N/D'}
                        </p>
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <SceltaRuoli
                          label="Ruolo"
                          ruoli={rolesList}
                          role={roleAssignments[profile.id] ?? 'socio'}
                          extra={extraAssignments[profile.id]}
                          onChange={(scelta) => {
                            setRoleAssignments((prev) => ({ ...prev, [profile.id]: scelta.role }));
                            setExtraAssignments((prev) => ({ ...prev, [profile.id]: scelta.extra }));
                          }}
                          disabled={approvalsUpdating[profile.id]}
                        />
                        <button
                          type="button"
                          style={{ background: '#adb5bd' }}
                          onClick={() => handleRoleChange(profile)}
                          disabled={approvalsUpdating[profile.id]}
                        >
                          Aggiorna ruolo
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveProfile(profile.id)}
                          disabled={approvalsUpdating[profile.id]}
                        >
                          Approva
                        </button>
                        <button
                          type="button"
                          style={{ background: '#adb5bd' }}
                          onClick={() => handleRejectProfile(profile.id)}
                          disabled={approvalsUpdating[profile.id]}
                        >
                          Rifiuta
                        </button>
                        <button
                          type="button"
                          style={{ background: '#e03131' }}
                          onClick={() => handleDeletePending(profile)}
                          disabled={approvalsUpdating[profile.id]}
                        >
                          Elimina
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p>Nessuna richiesta in attesa.</p>
              )}
              <AccountRegistrati currentUserId={user?.id} onEliminato={loadApprovalHistory} />
              <div style={{ marginTop: '1rem' }}>
                <strong>Storico approvazioni</strong>
                {historyError && <p style={{ color: '#c92a2a' }}>{historyError}</p>}
                {historyLoading ? (
                  <p>Caricamento storico...</p>
                ) : approvalHistory.length ? (
                  <div style={{ overflowX: 'auto', marginTop: '0.5rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Data</th>
                          <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Azione</th>
                          <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Utente</th>
                          <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Da</th>
                          <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>A</th>
                          <th style={{ textAlign: 'left', borderBottom: '1px solid var(--color-border)' }}>Operatore</th>
                        </tr>
                      </thead>
                      <tbody>
                        {approvalHistory.map((entry) => (
                          <tr key={entry.id}>
                            <td style={{ padding: '0.35rem 0' }}>{formatDateTime(entry.created_at)}</td>
                            <td style={{ padding: '0.35rem 0' }}>{entry.action}</td>
                            <td style={{ padding: '0.35rem 0' }}>{entry.target_email ?? 'N/D'}</td>
                            <td style={{ padding: '0.35rem 0' }}>
                              {entry.from_status ?? ''} {entry.from_role ? `· ${entry.from_role}` : ''}
                            </td>
                            <td style={{ padding: '0.35rem 0' }}>
                              {entry.to_status ?? ''} {entry.to_role ? `· ${entry.to_role}` : ''}
                            </td>
                            <td style={{ padding: '0.35rem 0' }}>{entry.actor_email ?? 'N/D'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>Nessuna azione registrata.</p>
                )}
              </div>
            </div>
          </details>
        </article>
      )}

      {loading && <p>Raccolta dati in corso...</p>}
      {error && <p style={{ color: '#c92a2a' }}>{error}</p>}

      <article className="card">
        <details open>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Scuola</summary>
        <h3 style={{ margin: '0.25rem 0' }}>Corsi</h3>
        {scuolaError && <p style={{ color: '#c92a2a' }}>{scuolaError}</p>}
        {scuolaSummary ? (
          scuolaSummary.yearFolders.length ? (
            <>
              <div
                style={{
                  marginTop: '0.25rem',
                  color: 'var(--color-muted)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                }}
              >
                <span>
                  Ultimo aggiornamento:{' '}
                  {scuolaSummary.exportedAt ? scuolaSummary.exportedAt.toLocaleString('it-IT') : 'non disponibile'}.
                </span>
                <button type="button" style={{ background: '#adb5bd' }} onClick={refreshScuolaData}>
                  Aggiorna elenco
                </button>
              </div>
              <div
                className="card"
                style={{
                  marginTop: '1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  alignItems: 'center',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: '220px' }}>
                  Anno corsi
                  <select value={scuolaYearFilter} onChange={(event) => setScuolaYearFilter(event.target.value)}>
                    <option value="all">Tutti</option>
                    {scuolaYearOptions.map((yearOption) => (
                      <option key={yearOption} value={yearOption}>
                        {yearOption}
                      </option>
                    ))}
                  </select>
                </label>
                <p style={{ margin: 0, color: 'var(--color-muted)' }}>
                  Riepilogo cartelle: {filteredCourseStats.folders} · Corsi: {filteredCourseStats.courses} · Istruttori: {filteredCourseStats.instructors} ·
                  Corsisti: {filteredCourseStats.students}
                </p>
              </div>
              <div
                className="card"
                style={{
                  marginTop: '1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  alignItems: 'center',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: '220px' }}>
                  Seleziona corso
                  <select
                    value={selectedCourseKey ?? ''}
                    onChange={(event) => setSelectedCourseKey(event.target.value)}
                    disabled={!courseOptions.length}
                  >
                    {!courseOptions.length && <option value="">Nessun corso disponibile</option>}
                    {courseOptions.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.courseName} · {option.yearLabel}
                      </option>
                    ))}
                  </select>
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div>
                    <strong>Esporta istruttori</strong>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                      <button
                        type="button"
                        onClick={() => selectedCourse && handleScuolaExport(selectedCourse.yearId, selectedCourse.courseId, 'instructors')}
                        disabled={!selectedCourse}
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        style={{ background: '#228be6' }}
                        onClick={() => selectedCourse && handleScuolaExport(selectedCourse.yearId, selectedCourse.courseId, 'instructors', 'pdf')}
                        disabled={!selectedCourse}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        style={{ background: '#adb5bd' }}
                        onClick={() => selectedCourse && handleScuolaExport(selectedCourse.yearId, selectedCourse.courseId, 'instructors', 'xlsx')}
                        disabled={!selectedCourse}
                      >
                        XLSX
                      </button>
                    </div>
                  </div>
                  <div>
                    <strong>Esporta corsisti</strong>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                      <button
                        type="button"
                        onClick={() => selectedCourse && handleScuolaExport(selectedCourse.yearId, selectedCourse.courseId, 'students')}
                        disabled={!selectedCourse}
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        style={{ background: '#228be6' }}
                        onClick={() => selectedCourse && handleScuolaExport(selectedCourse.yearId, selectedCourse.courseId, 'students', 'pdf')}
                        disabled={!selectedCourse}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        style={{ background: '#adb5bd' }}
                        onClick={() => selectedCourse && handleScuolaExport(selectedCourse.yearId, selectedCourse.courseId, 'students', 'xlsx')}
                        disabled={!selectedCourse}
                      >
                        XLSX
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div
                className="card"
                style={{
                  marginTop: '1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  alignItems: 'center',
                }}
              >
                <div>
                  <h3 style={{ margin: '0 0 0.25rem' }}>Registro corpo istruttori</h3>
                  <p style={{ color: 'var(--color-muted)', margin: '0 0 0.5rem' }}>
                    Totale registrazioni: {registryRows.length}. Esporta l&apos;anagrafica completa del registro.
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => handleRegistryExport()} disabled={!registryRows.length}>
                      CSV
                    </button>
                    <button
                      type="button"
                      style={{ background: '#228be6' }}
                      onClick={() => handleRegistryExport('pdf')}
                      disabled={!registryRows.length}
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      style={{ background: '#adb5bd' }}
                      onClick={() => handleRegistryExport('xlsx')}
                      disabled={!registryRows.length}
                    >
                      XLSX
                    </button>
                  </div>
                </div>
              </div>
              <small style={{ display: 'block', marginTop: '0.75rem', color: 'var(--color-muted)' }}>
                I dati si aggiornano automaticamente quando modifichi la pagina Scuola. Puoi forzare un aggiornamento con il pulsante
                &quot;Aggiorna elenco&quot;.
              </small>
            </>
          ) : (
            <p style={{ marginTop: '0.25rem', color: 'var(--color-muted)' }}>
              Nessuna cartella corso presente nell&apos;ultima esportazione. Aggiorna dalla pagina Scuola.
            </p>
          )
        ) : (
          <p style={{ marginTop: '0.25rem', color: 'var(--color-muted)' }}>
            Non ci sono ancora dati della Scuola salvati. Compila corsi, istruttori e corsisti dalla pagina Scuola per consultarli qui.
          </p>
        )}
        </details>
      </article>

      <article className="card">
        <details open>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Esportazioni</summary>
          {memberYears.length > 0 && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: '220px' }}>
                Anno da esportare
                <select value={membersYearFilter} onChange={(event) => setMembersYearFilter(event.target.value)}>
                  <option value="all">Tutti</option>
                  {memberYears.map((year) => (
                    <option key={year} value={String(year)}>
                      {year}
                    </option>
                  ))}
                </select>
              </label>
              <p style={{ margin: 0, color: 'var(--color-muted)' }}>
                Seleziona l&apos;anno prima di scaricare l&apos;elenco soci completo per esportare solo la cartella desiderata.
              </p>
            </div>
          )}
          <div className="card-list" style={{ marginTop: '0.75rem' }}>
            <article className="card" style={{ padding: 0 }}>
              <details open>
                <summary style={{ cursor: 'pointer', fontWeight: 600, padding: '0.9rem 1rem' }}>Uscite ed eventi</summary>
                <div style={{ padding: '0 1rem 1rem', display: 'grid', gap: '0.75rem' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', maxWidth: '260px' }}>
                    Anno
                    <select
                      value={usciteAnno}
                      onChange={(event) => {
                        setUsciteAnno(event.target.value);
                        setUscitaSingolaId('');
                      }}
                    >
                      <option value="all">Tutti gli anni</option>
                      {usciteAnni.map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </label>
                  <ReportCard
                    title={usciteAnno === 'all' ? 'Tutte le uscite e gli eventi' : `Uscite ed eventi del ${usciteAnno}`}
                    description={`Elenco complessivo: ${testoConteggio(contaAttivita(usciteDellAnno))}, con responsabile e partecipanti. La colonna «Uscita/Evento» li distingue.`}
                    onCsv={() => handleExport('uscita')}
                    onPdf={() => handleExport('uscita', 'pdf')}
                    onXlsx={() => handleExport('uscita', 'xlsx')}
                    disabled={loading}
                  />
                  <article className="card">
                    <h3 style={{ margin: '0 0 0.25rem' }}>Uscita o evento singolo</h3>
                    <p style={{ color: 'var(--color-muted)' }}>
                      Dati dell&apos;uscita o dell&apos;evento e chi partecipa: elenco ufficiale, esterni e risposte Partecipo · Forse · No.
                    </p>
                    <select
                      value={uscitaSingolaId}
                      onChange={(event) => setUscitaSingolaId(event.target.value)}
                      style={{ maxWidth: '100%' }}
                    >
                      <option value="">Scegli l&apos;uscita o l&apos;evento...</option>
                      {usciteDellAnno.map((item) => (
                        <option key={item.id} value={String(item.id)}>
                          {item.data ? formatDate(item.data) : 'senza data'} · {nomeAttivita(item.tipo)} · {item.titolo ?? ''}
                        </option>
                      ))}
                    </select>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => handleUscitaSingolaExport('csv')}
                        disabled={loading || uscitaSingolaBusy || !uscitaSingolaId}
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        style={{ background: '#228be6' }}
                        onClick={() => handleUscitaSingolaExport('pdf')}
                        disabled={loading || uscitaSingolaBusy || !uscitaSingolaId}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        style={{ background: '#adb5bd' }}
                        onClick={() => handleUscitaSingolaExport('xlsx')}
                        disabled={loading || uscitaSingolaBusy || !uscitaSingolaId}
                      >
                        XLSX
                      </button>
                    </div>
                  </article>
                </div>
              </details>
            </article>
            <ReportCard
              title="Inventario"
              description="Scarica lo stato del magazzino."
              onCsv={() => handleExport('magazzino')}
              onPdf={() => handleExport('magazzino', 'pdf')}
              onXlsx={() => handleExport('magazzino', 'xlsx')}
              disabled={loading}
            />
            {vedeSacchi && (
              <ReportCard
                title="Materiale scuola · Sacchi"
                description="Contenuto di ogni sacco: articoli, matricole, scadenze e, in CSV ed Excel, il link alla scheda d'ispezione."
                onCsv={() => handleSacchiExport()}
                onPdf={() => handleSacchiExport('pdf')}
                onXlsx={() => handleSacchiExport('xlsx')}
                disabled={loading || sacchiBusy}
              />
            )}
            {vedeAcar && (
              <ReportCard
                title="Magazzino ACAR"
                description="Bombole, erogatori e maschere: matricole, dati tecnici, scadenze di revisione e prestiti in corso; in CSV ed Excel anche il link alla scheda di revisione."
                onCsv={() => handleAcarExport()}
                onPdf={() => handleAcarExport('pdf')}
                onXlsx={() => handleAcarExport('xlsx')}
                disabled={loading || acarBusy}
              />
            )}
            <article className="card" style={{ padding: 0 }}>
              <details open>
                <summary style={{ cursor: 'pointer', fontWeight: 600, padding: '0.9rem 1rem' }}>Soci</summary>
                <div className="card-list" style={{ padding: '0 1rem 1rem', marginTop: 0 }}>
                  <ReportCard
                    title="Elenco soci completo"
                    description={
                      vedeQuote
                        ? "Scarica l'anagrafica dettagliata con anno e stato quota."
                        : "Scarica l'anagrafica dettagliata con anno."
                    }
                    onCsv={() => handleMembersFullExport()}
                    onPdf={() => handleMembersFullExport('pdf')}
                    onXlsx={() => handleMembersFullExport('xlsx')}
                    disabled={loading}
                  />
                  {vedeQuote && (
                  <>
                  <ReportCard
                    title="Riepilogo soci per anno"
                    description="Totale soci e quote pagate suddivisi per anno."
                    onCsv={() => handleMembersSummaryExport()}
                    onPdf={() => handleMembersSummaryExport('pdf')}
                    onXlsx={() => handleMembersSummaryExport('xlsx')}
                    disabled={loading}
                  />
                  <ReportCard
                    title="Elenco soci saldato"
                    description="Esporta solo i soci con quota pagata."
                    onCsv={() => handleMembersStatusExport('paid')}
                    onPdf={() => handleMembersStatusExport('paid', 'pdf')}
                    onXlsx={() => handleMembersStatusExport('paid', 'xlsx')}
                    disabled={loading}
                  />
                  <ReportCard
                    title="Elenco soci da saldare"
                    description="Esporta solo i soci con quota da saldare."
                    onCsv={() => handleMembersStatusExport('unpaid')}
                    onPdf={() => handleMembersStatusExport('unpaid', 'pdf')}
                    onXlsx={() => handleMembersStatusExport('unpaid', 'xlsx')}
                    disabled={loading}
                  />
                  </>
                  )}
                </div>
              </details>
            </article>
            {canViewActivityLog && (
              <ReportCard
                title="Log attività"
                description="Eventi recenti eseguiti dagli utenti nell'app."
                onCsv={() => handleActivityExport()}
                onPdf={() => handleActivityExport('pdf')}
                onXlsx={() => handleActivityExport('xlsx')}
                disabled={loading}
              />
            )}
          </div>
        </details>
      </article>
    </section>
  );
}

function ReportCard({ title, description, onCsv, onPdf, onXlsx, disabled }) {
  return (
    <article className="card">
      <h3 style={{ margin: '0 0 0.25rem' }}>{title}</h3>
      <p style={{ color: 'var(--color-muted)' }}>{description}</p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
        <button type="button" onClick={onCsv} disabled={disabled}>
          CSV
        </button>
        <button type="button" style={{ background: '#228be6' }} onClick={onPdf} disabled={disabled}>
          PDF
        </button>
        <button type="button" style={{ background: '#adb5bd' }} onClick={onXlsx} disabled={disabled}>
          XLSX
        </button>
      </div>
    </article>
  );
}
