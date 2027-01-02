import React, { useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

const API = 'https://baye-ai-gateway.onrender.com';
const PERMISSIONS = [
  ['billing:read', 'Consulter la facturation'],
  ['billing:manage', 'Gérer la facturation'],
  ['plans:read', 'Consulter les offres'],
  ['plans:manage', 'Gérer les offres'],
  ['users:read', 'Consulter les utilisateurs'],
  ['users:support', 'Assistance utilisateurs'],
  ['providers:read', 'Consulter les fournisseurs'],
  ['audit:read', 'Consulter les audits'],
];

async function api(path, token, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Erreur HTTP ' + response.status);
  return data;
}

export default function OwnerDashboard() {
  const [token, setToken] = useState('');
  const [enrollmentToken, setEnrollmentToken] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [needsRegistration, setNeedsRegistration] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState(0);
  const [owner, setOwner] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [adminsAvailable, setAdminsAvailable] = useState(false);
  const [audit, setAudit] = useState({ items: [], page: 1, pageSize: 25, total: 0 });
  const [auditAvailable, setAuditAvailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newCredential, setNewCredential] = useState('');
  const [form, setForm] = useState({ displayName: '', email: '', permissions: ['users:read'] });

  async function openDashboard(nextSessionToken, expiresIn = 600) {
    // A verified WebAuthn session is authoritative. Optional dashboard data
    // must never turn a successful authentication into a false login failure.
    setToken('');
    setSessionToken(nextSessionToken);
    setSessionExpiresAt(Date.now() + Math.max(1, Number(expiresIn) || 600) * 1000);
    setOwner({ authenticated: true, principal: { id: 'Propriétaire' } });
    setAdmins([]);
    setAudit({ items: [], page: 1, pageSize: 25, total: 0 });
    setAdminsAvailable(false);
    setAuditAvailable(false);
    setNeedsRegistration(false);

    const results = await Promise.allSettled([
      api('/api/owner/admins', nextSessionToken),
      api('/api/owner/audit?page=1&pageSize=25', nextSessionToken),
    ]);
    const failures = [];
    if (results[0].status === 'fulfilled') {
      setAdmins(results[0].value.admins || []);
      setAdminsAvailable(true);
    } else {
      failures.push('registre des administrateurs');
    }
    if (results[1].status === 'fulfilled') {
      setAudit(results[1].value);
      setAuditAvailable(true);
    } else {
      failures.push('journal d’audit');
    }
    if (failures.length) {
      setError('Session OWNER ouverte, mais chargement indisponible : ' + failures.join(' et ') + '. Réessayez avec Actualiser.');
    }
  }

  async function authenticateWithPasskey() {
    const ceremony = await api('/api/owner/webauthn/auth/options', null, { method: 'POST', body: '{}' });
    const assertion = await startAuthentication({ optionsJSON: ceremony.options });
    const verified = await api('/api/owner/webauthn/auth/verify', null, {
      method: 'POST', body: JSON.stringify({ response: assertion, challenge: ceremony.challenge }),
    });
    await openDashboard(verified.sessionToken, verified.expiresIn);
  }

  async function connectWithPasskey() {
    if (loading) return;
    setLoading(true); setError(''); setNotice('');
    try {
      if (!window.PublicKeyCredential) throw new Error('Ce navigateur ne prend pas en charge les passkeys WebAuthn.');
      await authenticateWithPasskey();
    } catch (err) {
      setOwner(null); setAdmins([]);
      setError(err.message || 'Authentification par passkey impossible.');
    } finally { setLoading(false); }
  }

  async function connect(event) {
    event.preventDefault();
    if (!token.trim() || loading) return;
    setLoading(true); setError(''); setNotice('');
    try {
      if (!window.PublicKeyCredential) throw new Error('Ce navigateur ne prend pas en charge les passkeys WebAuthn.');
      const access = await api('/api/owner/access', token.trim());
      if (!access.passkeyEnrolled) {
        setNeedsRegistration(true);
        setEnrollmentToken('');
        setNotice('Première configuration : une autorisation distincte, à usage unique, est nécessaire avant l’enregistrement de la passkey.');
        return;
      }
      await authenticateWithPasskey();
    } catch (err) {
      setOwner(null); setAdmins([]);
      setError(err.message || 'Authentification OWNER impossible.');
    } finally { setLoading(false); }
  }

  async function registerPasskey() {
    const enrollment = enrollmentToken.trim();
    if (!token.trim() || enrollment.length < 32 || loading) return;
    setEnrollmentToken('');
    setLoading(true); setError(''); setNotice('');
    try {
      if (!window.PublicKeyCredential) throw new Error('Ce navigateur ne prend pas en charge les passkeys WebAuthn.');
      const ceremony = await api('/api/owner/webauthn/register/options', token.trim(), {
        method: 'POST', body: JSON.stringify({ enrollmentToken: enrollment }),
      });
      const attestation = await startRegistration({ optionsJSON: ceremony.options });
      const verified = await api('/api/owner/webauthn/register/verify', token.trim(), {
        method: 'POST', body: JSON.stringify({ response: attestation, challenge: ceremony.challenge }),
      });
      await openDashboard(verified.sessionToken);
      setNotice('Passkey OWNER enregistrée et vérifiée. Session temporaire ouverte.');
    } catch (err) {
      setError(err.message || 'Enregistrement de la passkey impossible.');
    } finally { setLoading(false); }
  }

  async function disconnect() {
    const activeToken = sessionToken;
    if (activeToken) await api('/api/owner/logout', activeToken, { method: 'POST', body: '{}' }).catch(() => {});
    setToken(''); setEnrollmentToken(''); setSessionToken(''); setSessionExpiresAt(0); setNeedsRegistration(false); setOwner(null); setAdmins([]);
    setAudit({ items: [], page: 1, pageSize: 25, total: 0 });
    setAdminsAvailable(false); setAuditAvailable(false); setNewCredential('');
    setError(''); setNotice('');
  }

  useEffect(() => {
    if (!sessionToken || !sessionExpiresAt) return undefined;
    const expireIfNeeded = () => {
      if (Date.now() < sessionExpiresAt) return;
      setSessionToken('');
      setSessionExpiresAt(0);
      setOwner(null);
      setAdmins([]);
      setAdminsAvailable(false);
      setAudit({ items: [], page: 1, pageSize: 25, total: 0 });
      setAuditAvailable(false);
      setNewCredential('');
      setError('La session OWNER a expiré. Authentifiez-vous de nouveau.');
    };
    const timer = window.setTimeout(expireIfNeeded, Math.max(0, sessionExpiresAt - Date.now()));
    document.addEventListener('visibilitychange', expireIfNeeded);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', expireIfNeeded);
    };
  }, [sessionToken, sessionExpiresAt]);

  async function refreshAdmins() {
    const result = await api('/api/owner/admins', sessionToken);
    setAdmins(result.admins || []);
    setAdminsAvailable(true);
  }

  async function refreshAudit(page = 1) {
    const result = await api('/api/owner/audit?page=' + page + '&pageSize=25', sessionToken);
    setAudit(result);
    setAuditAvailable(true);
  }

  async function createAdmin(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true); setError(''); setNotice(''); setNewCredential('');
    try {
      const result = await api('/api/owner/admins', sessionToken, {
        method: 'POST', body: JSON.stringify(form),
      });
      setAdmins(current => [result.admin, ...current.filter(item => item.id !== result.admin.id)]);
      setAdminsAvailable(true);
      setNewCredential(result.credential);
      setForm({ displayName: '', email: '', permissions: ['users:read'] });
      setNotice('Administrateur créé. Copiez son jeton maintenant : il ne sera plus affiché.');
    } catch (err) { setError(err.message || 'Création impossible.'); }
    finally { setLoading(false); }
  }

  async function revokeAdmin(admin) {
    if (loading || admin.status === 'revoked') return;
    if (!window.confirm('Révoquer immédiatement l’accès de ' + admin.displayName + ' ?')) return;
    setLoading(true); setError(''); setNotice('');
    try {
      await api('/api/owner/admins/' + encodeURIComponent(admin.id), sessionToken, {
        method: 'DELETE', body: JSON.stringify({ reason: 'Révocation depuis BAYE OWNER' }),
      });
      await refreshAdmins();
      setNotice('Accès administrateur révoqué.');
    } catch (err) { setError(err.message || 'Révocation impossible.'); }
    finally { setLoading(false); }
  }

  function togglePermission(permission) {
    setForm(current => ({
      ...current,
      permissions: current.permissions.includes(permission)
        ? current.permissions.filter(value => value !== permission)
        : [...current.permissions, permission],
    }));
  }

  async function copyCredential() {
    try {
      await navigator.clipboard.writeText(newCredential);
      setNotice('Jeton copié. Transmettez-le à son destinataire par un canal sûr.');
    } catch { setError('Copie automatique indisponible. Sélectionnez le jeton et copiez-le manuellement.'); }
  }

  return <section className="ownerWorkspace">
    <div className="ownerHero">
      <div><p className="eyebrow">BAYE / CONTRÔLE DE PROPRIÉTÉ</p>
        <h1>OWNER <em>CONTROL</em></h1>
        <p>Un espace réservé au propriétaire. Les actions sensibles restent authentifiées et contrôlées par le serveur.</p>
      </div><div className="ownerSeal" aria-hidden="true">B<span>OWNER</span></div>
    </div>

    {!owner ? <form className="panel ownerLogin" onSubmit={connect}>
      <p className="eyebrow">AUTHENTIFICATION PROPRIÉTAIRE</p>
      <h2>Accès sécurisé</h2>
      <p>Utilisez le jeton OWNER configuré côté serveur. Il reste uniquement en mémoire pendant cette session et n’est pas enregistré dans le navigateur.</p>
      <button className="secondary wide" type="button" onClick={connectWithPasskey} disabled={loading}>{loading ? 'Vérification…' : 'Se connecter avec ma passkey'}</button>
      <label htmlFor="owner-token">Jeton OWNER (premier enrôlement ou accès initial)</label>
      <input id="owner-token" type="password" autoComplete="off" value={token}
        onChange={event => setToken(event.target.value)} placeholder="Coller le jeton propriétaire" required />
      <button className="primary wide" type="submit" disabled={loading || !token.trim()}>{loading ? 'Vérification…' : 'Authentifier le propriétaire ↗'}</button>
      <small className="ownerHint">Le secret OWNER sert uniquement à démarrer la cérémonie. Les données du tableau de bord exigent ensuite une passkey WebAuthn vérifiée par le serveur.</small>
      {needsRegistration && <div className="ownerPasskeySetup">
        <p><b>Première configuration de la passkey</b></p>
        <p>Android peut demander votre empreinte ou le code de déverrouillage de l’appareil. BAYE ne reçoit ni ne stocke ce code ni vos données biométriques.</p>
        <label htmlFor="owner-enrollment-token">Autorisation distincte d’enrôlement (usage unique)</label>
        <input id="owner-enrollment-token" type="password" autoComplete="off" value={enrollmentToken}
          onChange={event => setEnrollmentToken(event.target.value)} placeholder="Coller l’autorisation initiale" minLength={32} required />
        <small className="ownerHint">Cette autorisation est distincte du jeton OWNER. Le serveur la consomme une seule fois et ne conserve jamais sa valeur brute. En cas d’échec après consommation, une intervention de récupération côté serveur sera nécessaire.</small>
        <button className="primary wide" type="button" onClick={registerPasskey} disabled={loading || enrollmentToken.trim().length < 32}>{loading ? 'Enregistrement…' : 'Enregistrer la passkey sur ce téléphone'}</button>
      </div>}
    </form> : <>
      <div className="ownerToolbar">
        <div><span className="ownerOnline"/> <b>Session OWNER authentifiée</b><small>{owner.principal?.id || 'Propriétaire'}</small></div>
        <button className="secondary" onClick={disconnect}>Fermer la session</button>
      </div>
      <div className="ownerStats">
        <article className="panel"><small>ADMINISTRATEURS</small><strong>{admins.length}</strong><span>Registre PostgreSQL</span></article>
        <article className="panel"><small>ACCÈS ACTIFS</small><strong>{admins.filter(a => a.status === 'active').length}</strong><span>Jetons actuellement actifs</span></article>
        <article className="panel"><small>ACCÈS RÉVOQUÉS</small><strong>{admins.filter(a => a.status === 'revoked').length}</strong><span>Conservés dans le registre</span></article>
      </div>

      <div className="ownerSectionHead"><div><p className="eyebrow">GOUVERNANCE / 01</p><h2>Administrateurs</h2></div><button className="secondary" onClick={() => refreshAdmins().catch(err => setError(err.message))}>Actualiser ↻</button></div>
      <div className="ownerColumns">
        <form className="panel ownerCreate" onSubmit={createAdmin}>
          <p className="eyebrow">NOUVEL ACCÈS</p><h3>Créer un administrateur</h3>
          <label htmlFor="admin-name">Nom affiché</label>
          <input id="admin-name" value={form.displayName} maxLength={120} onChange={e => setForm({...form, displayName:e.target.value})} required />
          <label htmlFor="admin-email">Adresse e-mail</label>
          <input id="admin-email" type="email" value={form.email} maxLength={254} onChange={e => setForm({...form, email:e.target.value})} required />
          <fieldset className="ownerPermissions"><legend>Permissions accordées</legend>
            {PERMISSIONS.map(([value,label]) => <label key={value}><input type="checkbox" checked={form.permissions.includes(value)} onChange={() => togglePermission(value)} /> <span>{label}</span></label>)}
          </fieldset>
          <button className="primary wide" type="submit" disabled={loading || !form.permissions.length}>{loading ? 'Traitement…' : 'Créer et générer un jeton ↗'}</button>
          <small className="ownerHint">Le jeton est généré aléatoirement et affiché une seule fois. Les permissions OWNER ne sont jamais attribuables aux administrateurs.</small>
        </form>
        <div className="panel ownerRegistry"><p className="eyebrow">REGISTRE PERSISTANT</p><h3>Accès enregistrés</h3>
          {!adminsAvailable ? <p className="ownerEmpty">Registre indisponible. Utilisez « Actualiser » pour réessayer.</p> : admins.length === 0 ? <p className="ownerEmpty">Aucun administrateur enregistré.</p> : admins.map(admin => <article className="ownerAdmin" key={admin.id}>
            <div className="ownerAdminTop"><div><b>{admin.displayName}</b><small>{admin.email}</small></div><span className={'ownerState ' + (admin.status === 'active' ? 'active' : 'revoked')}>{admin.status === 'active' ? 'ACTIF' : 'RÉVOQUÉ'}</span></div>
            <div className="ownerTags">{(admin.permissions || []).map(permission => <span key={permission}>{permission}</span>)}</div>
            <div className="ownerAdminFoot"><small>Dernière activité : {admin.lastUsedAt ? new Date(admin.lastUsedAt).toLocaleString('fr-FR') : 'Jamais'}</small>
              {admin.status === 'active' && <button className="ownerRevoke" onClick={() => revokeAdmin(admin)} disabled={loading}>Révoquer l’accès</button>}
            </div>
          </article>)}
        </div>
      </div>

      <div className="ownerSectionHead"><div><p className="eyebrow">GOUVERNANCE / 02</p><h2>Journal d’audit</h2></div><button className="secondary" onClick={() => refreshAudit(audit.page).catch(err => setError(err.message))}>Actualiser ↻</button></div>
      <div className="panel ownerRegistry" aria-live="polite">
        <p className="eyebrow">ÉVÉNEMENTS SENSIBLES / {audit.total} ENREGISTRÉS</p>
        {!auditAvailable ? <p className="ownerEmpty">Journal d’audit indisponible. Utilisez « Actualiser » pour réessayer.</p> : audit.items.length === 0 ? <p className="ownerEmpty">Aucun événement d’audit enregistré.</p> : audit.items.map(item => <article className="ownerAdmin" key={item.id}>
          <div className="ownerAdminTop"><div><b>{item.action}</b><small>{item.actorRole} · {item.actorId}</small></div><span className="ownerState active">{item.targetType}</span></div>
          <div className="ownerAdminFoot"><small>Cible : {item.targetId} · {item.createdAt ? new Date(item.createdAt).toLocaleString('fr-FR') : 'Date inconnue'}</small></div>
        </article>)}
        <div className="ownerAdminFoot"><small>Page {audit.page} · {audit.total} événements</small><div><button className="secondary" disabled={audit.page <= 1} onClick={() => refreshAudit(audit.page - 1).catch(err => setError(err.message))}>Précédent</button> <button className="secondary" disabled={audit.page * audit.pageSize >= audit.total} onClick={() => refreshAudit(audit.page + 1).catch(err => setError(err.message))}>Suivant</button></div></div>
      </div>

      <div className="ownerSectionHead"><div><p className="eyebrow">PÉRIMÈTRE / 03</p><h2>Autres contrôles</h2></div></div>
      <div className="ownerFutureGrid">
        {[
          ['Utilisateurs','Consultation et assistance','En attente des routes sécurisées'],
          ['Facturation','Plans, prix et transactions','Fondation Billing Core — intégration à poursuivre'],
          ['Fournisseurs IA','Configuration et suivi des services','Aucune action exposée ici'],
          ['Déploiements','Contrôle des versions et mises en production','Aucune action exposée ici'],
          
        ].map(([title,description,status]) => <article className="panel ownerFuture" key={title}><b>{title}</b><p>{description}</p><small>{status}</small></article>)}
      </div>
    </>}

    {error && <div className="error ownerFeedback" role="alert">{error}</div>}
    {notice && <div className="info ownerFeedback" role="status">{notice}</div>}
    {newCredential && <div className="panel ownerCredential"><p className="eyebrow">JETON ADMINISTRATEUR / AFFICHÉ UNE SEULE FOIS</p><p>Copiez ce jeton et transmettez-le au destinataire par un canal sûr. Fermer ou actualiser cette page fera perdre cet affichage.</p><textarea readOnly rows="3" value={newCredential} aria-label="Jeton administrateur généré" /><button className="secondary" onClick={copyCredential}>Copier le jeton ↗</button></div>}
  </section>;
}
