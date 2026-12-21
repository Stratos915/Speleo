import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import useAuth from '../context/useAuth.js';
import usePermissions from '../hooks/usePermissions.js';

export default function ProtectedRoute({ children, roles = [], page }) {
  const { loading, user, role, needsPasswordReset, approvalStatus } = useAuth();
  const { canViewPage } = usePermissions();
  const location = useLocation();
  const isResetPath = ['/reset', '/reset-password'].includes(location.pathname);
  const isApprovalPath = location.pathname === '/approval-pending';

  if (loading) {
    return <CaricamentoCredenziali />;
  }

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (user && needsPasswordReset && !isResetPath) {
    return <Navigate to="/reset-password?reason=setup" replace />;
  }

  if (user && approvalStatus && approvalStatus !== 'approved' && !isApprovalPath) {
    return <Navigate to="/approval-pending" replace />;
  }

  if (page && !canViewPage(page)) {
    return <Navigate to="/dashboard" replace />;
  }

  if (roles.length > 0 && !roles.includes(role)) {
    // Reindirizziamo alla dashboard per evitare loop verso la login quando il ruolo non è autorizzato.
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

const ATTESA_MASSIMA_MS = 10000;

/** Togli la sessione salvata nel browser senza passare dal client Supabase (che può essere bloccato). */
function dimenticaSessione() {
  try {
    for (const chiave of Object.keys(window.localStorage)) {
      if (chiave.startsWith('sb-')) window.localStorage.removeItem(chiave);
    }
  } catch {
    // Archivio del browser non disponibile: si ricarica comunque la pagina.
  }
}

/** Attesa del profilo; dopo 10 secondi offre «Riprova» ed «Esci» invece di restare bloccata. */
function CaricamentoCredenziali() {
  const [troppoLungo, setTroppoLungo] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setTroppoLungo(true), ATTESA_MASSIMA_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (!troppoLungo) {
    return <p>Caricamento credenziali...</p>;
  }

  return (
    <div style={{ padding: '1rem' }}>
      <p>Il caricamento sta impiegando troppo tempo.</p>
      <p style={{ color: 'var(--color-muted)' }}>
        Se il problema continua, chiudi le altre schede della SpeleoApp e riprova.
      </p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '1rem' }}>
        <button type="button" onClick={() => window.location.reload()}>
          Riprova
        </button>
        <button
          type="button"
          onClick={() => {
            dimenticaSessione();
            window.location.replace('/');
          }}
        >
          Esci e accedi di nuovo
        </button>
      </div>
    </div>
  );
}
