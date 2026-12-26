import React, { useEffect, useState } from 'react';
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';

const API = (import.meta.env.VITE_BAYE_API_URL || 'https://baye-ai-gateway.onrender.com').replace(/\/+$/, '');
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
      Authorization: 'Bearer ' + token,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Erreur HTTP ' + response.status);
  return data;
}

async function publicApi(path, body) {
  const response = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Erreur HTTP ' + response.status);
  return data;
}

export default function OwnerDashboard() {
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [legacyPhrase, setLegacyPhrase] = useState('');
  const [enrollmentCode, setEnrollmentCode] = useState('');
  const [enrollmentConfirmation, setEnrollmentConfirmation] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const [replacementCode, setReplacementCode] = useState('');
  const [replacementConfirmation, setReplacementConfirmation] = useState('');
  const [securityStatus, setSecurityStatus] = useState(null);
  const [passkeys, setPasskeys] = useState([]);
  const [deviceLabel, setDeviceLabel] = useState('Samsung principal');
  const [owner, setOwner] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [audit, setAudit] = useState({ items: [], page: 1, pageSize: 25, total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newCredential, setNewCredential] = useState('');
  const [form, setForm] = useState({ displayName: '', email: '', permissions: ['users:read'] });

  useEffect(() => {
    let active = true;
    fetch(API + '/api/owner/security/status', { cache: 'no-store' })
      .then(response => response.json().then(data => ({ response, data })))
      .then(({ response, data }) => {
        if (!response.ok) throw new Error(data.error || 'État OWNER indisponible.');
        if (active) setSecurityStatus(data);
      })
      .catch(err => { if (active) { setSecurityStatus({ unavailable: true }); setError(err.message || 'État OWNER indisponible.'); } });
    return () => { active = false; };
  }, []);

  async function enroll(event) {
    event.preventDefault();
    if (loading) return;
    if (!browserSupportsWebAuthn()) { setError('Ce navigateur ne prend pas en charge les passkeys.'); return; }
    if (enrollmentCode !== enrollmentConfirmation) { setError('Les deux saisies du nouveau code ne correspondent pas.'); return; }
    setLoading(true); setError(''); setNotice('');
    try {
      const prepared = await publicApi('/api/owner/enroll/options', {
        legacyPhrase,
        label: deviceLabel,
      });
      const registration = await startRegistration({ optionsJSON: prepared.options });
      const result = await publicApi('/api/owner/enroll/verify', {
        ceremonyId: prepared.ceremonyId,
        response: registration,
        newPassphrase: enrollmentCode,
        label: deviceLabel,
      });
      setSecurityStatus({ initialized: true, activePasskeys: 1, requiresEnrollment: false });
      setNotice('BAYE OWNER est initialisé. Ton code personnel est protégé par dérivation cryptographique ; connecte-toi maintenant avec ce code et la vérification de ton appareil.');
    } catch (err) {
      setError(err.message || 'Initialisation OWNER impossible.');
    } finally {
      setLegacyPhrase(''); setEnrollmentCode(''); setEnrollmentConfirmation('');
      setLoading(false);
    }
  }

  async function connect(event) {
    event.preventDefault();
    if (!code || loading) return;
    if (!browserSupportsWebAuthn()) { setError('Ce navigateur ne prend pas en charge les passkeys.'); return; }
    let temporarySessionToken = '';
    setLoading(true); setError(''); setNotice('');
    try {
      const firstFactor = await publicApi('/api/owner/login/code', { code });
      const prepared = await publicApi('/api/owner/login/options', { preAuthToken: firstFactor.preAuthToken });
      const assertion = await startAuthentication({ optionsJSON: prepared.options });
      const authentication = await publicApi('/api/owner/login/verify', {
        preAuthToken: firstFactor.preAuthToken,
        ceremonyId: prepared.ceremonyId,
        response: assertion,
      });
      if (typeof authentication.sessionToken !== 'string') throw new Error('Session OWNER complète non reçue.');
      temporarySessionToken = authentication.sessionToken;
      const sessionToken = authentication.sessionToken;
      const [access, registry, auditLog, deviceRegistry] = await Promise.all([
        api('/api/owner/access', sessionToken),
        api('/api/owner/admins', sessionToken),
        api('/api/owner/audit?page=1&pageSize=25', sessionToken),
        api('/api/owner/security/passkeys', sessionToken),
      ]);
      setToken(sessionToken);
      temporarySessionToken = '';
      setOwner(access); setAdmins(registry.admins || []); setAudit(auditLog);
      setPasskeys(deviceRegistry.passkeys || []);
    } catch (err) {
      if (temporarySessionToken) {
        try { await api('/api/owner/session', temporarySessionToken, { method: 'DELETE' }); } catch {}
      }
      setToken(''); setOwner(null); setAdmins([]); setPasskeys([]);
      setError(err.message || 'Authentification impossible.');
    } finally { setCode(''); setLoading(false); }
  }

  async function disconnect() {
    const activeToken = token.trim();
    setToken(''); setOwner(null); setAdmins([]); setPasskeys([]);
    setAudit({ items: [], page: 1, pageSize: 25, total: 0 });
    setNewCredential('');
    setError(''); setNotice('');
    try {
      if (activeToken) await api('/api/owner/session', activeToken, { method: 'DELETE' });
      setNotice('Session OWNER révoquée côté serveur et fermée dans le navigateur.');
    } catch (err) {
      setError('Session fermée dans le navigateur, mais révocation côté serveur non confirmée. Elle expirera au plus tard dans 15 minutes. ' + (err.message || ''));
    }
  }

  async function refreshPasskeys() {
    const result = await api('/api/owner/security/passkeys', token.trim());
    setPasskeys(result.passkeys || []);
  }

  async function addPasskey(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true); setError(''); setNotice('');
    try {
      const prepared = await api('/api/owner/security/passkeys/options', token.trim(), {
        method: 'POST', body: JSON.stringify({ label: deviceLabel }),
      });
      const registration = await startRegistration({ optionsJSON: prepared.options });
      await api('/api/owner/security/passkeys/verify', token.trim(), {
        method: 'POST', body: JSON.stringify({
          ceremonyId: prepared.ceremonyId, response: registration, label: deviceLabel,
        }),
      });
      await refreshPasskeys();
      setNotice('Nouvel appareil enregistré. Conserve plusieurs appareils avant de révoquer ton téléphone principal.');
    } catch (err) { setError(err.message || 'Ajout de l’appareil impossible.'); }
    finally { setLoading(false); }
  }

  async function revokePasskey(passkey) {
    if (loading || passkey.status === 'revoked') return;
    if (passkeys.filter(item => item.status === 'active').length <= 1) {
      setError('Le dernier appareil actif ne peut pas être révoqué. Enregistre d’abord un appareil de secours.');
      return;
    }
    if (!window.confirm('Révoquer définitivement l’appareil « ' + passkey.label + ' » ?')) return;
    setLoading(true); setError(''); setNotice('');
    try {
      await api('/api/owner/security/passkeys/' + encodeURIComponent(passkey.id), token.trim(), { method: 'DELETE' });
      try { await api('/api/owner/session', token.trim(), { method: 'DELETE' }); } catch {}
      setToken(''); setOwner(null); setAdmins([]); setPasskeys([]);
      setSecurityStatus(current => ({ ...(current || {}), initialized: true }));
      setNotice('Appareil révoqué et session locale fermée par sécurité. Reconnecte-toi avec un appareil encore actif.');
    } catch (err) { setError(err.message || 'Révocation impossible.'); }
    finally { setLoading(false); }
  }

  async function changeOwnerCode(event) {
    event.preventDefault();
    if (loading) return;
    if (replacementCode !== replacementConfirmation) { setError('Les deux saisies du nouveau code ne correspondent pas.'); return; }
    setLoading(true); setError(''); setNotice('');
    try {
      await api('/api/owner/security/passphrase', token.trim(), {
        method: 'POST',
        body: JSON.stringify({ currentCode, newCode: replacementCode }),
      });
      setToken(''); setOwner(null); setAdmins([]); setPasskeys([]);
      setCurrentCode(''); setReplacementCode(''); setReplacementConfirmation('');
      setNotice('Code secret modifié. Toutes les sessions ont été révoquées ; reconnecte-toi avec le nouveau code et ton appareil.');
    } catch (err) { setError(err.message || 'Modification du code impossible.'); }
    finally { setLoading(false); }
  }

  async function refreshAdmins() {
    const result = await api('/api/owner/admins', token.trim());
    setAdmins(result.admins || []);
  }

  async function refreshAudit(page = 1) {
    const result = await api('/api/owner/audit?page=' + page + '&pageSize=25', token.trim());
    setAudit(result);
  }

  async function createAdmin(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true); setError(''); setNotice(''); setNewCredential('');
    try {
      const result = await api('/api/owner/admins', token.trim(), {
        method: 'POST', body: JSON.stringify(form),
      });
      setAdmins(current => [result.admin, ...current.filter(item => item.id !== result.admin.id)]);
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
      await api('/api/owner/admins/' + encodeURIComponent(admin.id), token.trim(), {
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

    {!owner ? (!securityStatus ? <div className="panel ownerLogin"><h2>Préparation de BAYE OWNER…</h2><p>Vérification de l’état sécurisé.</p></div> : securityStatus.unavailable ? <div className="panel ownerLogin"><h2>Accès indisponible</h2><p>La base de sécurité OWNER n’est pas joignable ou la migration requise n’est pas appliquée.</p></div> : !securityStatus.initialized ? <form className="panel ownerLogin" onSubmit={enroll}>
      <p className="eyebrow">PREMIÈRE ACTIVATION / PROPRIÉTAIRE</p>
      <h2>Enregistrer ton appareil</h2>
      <p>Confirme une seule fois l’accès OWNER existant, choisis ton nouveau code personnel, puis enregistre la passkey sécurisée de ton téléphone Samsung. Le code ne sera pas conservé en clair.</p>
      <label htmlFor="owner-legacy-phrase">Phrase actuelle de validation OWNER</label>
      <input id="owner-legacy-phrase" type="password" autoComplete="current-password" value={legacyPhrase}
        onChange={event => setLegacyPhrase(event.target.value)} placeholder="Saisir la phrase OWNER actuelle" minLength={32} maxLength={1024} required />
      <label htmlFor="owner-enrollment-code">Choisir ton code secret personnel</label>
      <input id="owner-enrollment-code" type="password" autoComplete="new-password" value={enrollmentCode}
        onChange={event => setEnrollmentCode(event.target.value)} placeholder="8 caractères minimum" minLength={8} maxLength={128} required />
      <label htmlFor="owner-enrollment-confirm">Confirmer le code secret</label>
      <input id="owner-enrollment-confirm" type="password" autoComplete="new-password" value={enrollmentConfirmation}
        onChange={event => setEnrollmentConfirmation(event.target.value)} minLength={8} maxLength={128} required />
      <label htmlFor="owner-device-label">Nom de cet appareil</label>
      <input id="owner-device-label" value={deviceLabel} maxLength={80} onChange={event => setDeviceLabel(event.target.value)} required />
      <button className="primary wide" type="submit" disabled={loading || legacyPhrase.length < 32 || enrollmentCode.length < 8 || enrollmentCode !== enrollmentConfirmation}>{loading ? 'Enregistrement…' : 'Enregistrer mon empreinte / passkey ↗'}</button>
      <small className="ownerHint">La vérification utilisateur est obligatoire. Android/Samsung peut demander l’empreinte ou, selon les réglages du téléphone, le code/PIN de verrouillage sécurisé.</small>
    </form> : <form className="panel ownerLogin" onSubmit={connect}>
      <p className="eyebrow">AUTHENTIFICATION PROPRIÉTAIRE / 2 FACTEURS</p>
      <h2>Accès sécurisé</h2>
      <p>Entre ton code secret personnel. BAYE demandera ensuite une vérification WebAuthn sur ton appareil avant d’ouvrir une session.</p>
      <label htmlFor="owner-code">Code secret personnel</label>
      <input id="owner-code" type="password" autoComplete="current-password" value={code}
        onChange={event => setCode(event.target.value)} placeholder="Ton code secret" minLength={8} maxLength={128} required />
      <button className="primary wide" type="submit" disabled={loading || code.length < 8}>{loading ? 'Vérification en cours…' : 'Continuer avec mon appareil ↗'}</button>
      <small className="ownerHint">Une session OWNER n’est créée qu’après validation du code et de la passkey avec user verification obligatoire. Durée : 15 minutes.</small>
    </form>) : <>
      <div className="ownerToolbar">
        <div><span className="ownerOnline"/> <b>Session OWNER authentifiée</b><small>{owner.principal?.id || 'Propriétaire'}</small></div>
        <button className="secondary" onClick={disconnect}>Fermer la session</button>
      </div>
      <div className="panel ownerSecurityPanel">
        <div className="ownerSectionHead"><div><p className="eyebrow">SÉCURITÉ / PROPRIÉTAIRE</p><h2>Appareils et code personnel</h2></div><button className="secondary" onClick={() => refreshPasskeys().catch(err => setError(err.message))}>Actualiser ↻</button></div>
        <p className="ownerHint">Les clés publiques sont conservées par BAYE. Les données biométriques restent dans le composant sécurisé du téléphone.</p>
        <form className="ownerCreate" onSubmit={addPasskey}>
          <label htmlFor="owner-new-device">Ajouter un appareil de secours</label>
          <input id="owner-new-device" value={deviceLabel} maxLength={80} onChange={event => setDeviceLabel(event.target.value)} required />
          <button className="secondary" type="submit" disabled={loading}>Enregistrer un autre appareil ↗</button>
        </form>
        {passkeys.map(passkey => <article className="ownerAdmin" key={passkey.id}>
          <div className="ownerAdminTop"><div><b>{passkey.label}</b><small>{passkey.deviceType} · {passkey.backedUp ? 'sauvegarde passkey détectée' : 'appareil non sauvegardé'}</small></div><span className={'ownerState ' + (passkey.status === 'active' ? 'active' : 'revoked')}>{passkey.status === 'active' ? 'ACTIF' : 'RÉVOQUÉ'}</span></div>
          <div className="ownerAdminFoot"><small>Dernière utilisation : {passkey.lastUsedAt ? new Date(passkey.lastUsedAt).toLocaleString('fr-FR') : 'Jamais'}</small>{passkey.status === 'active' && <button className="ownerRevoke" onClick={() => revokePasskey(passkey)} disabled={loading || passkeys.filter(item => item.status === 'active').length <= 1}>Révoquer l’appareil</button>}</div>
        </article>)}
        <form className="ownerCreate" onSubmit={changeOwnerCode}>
          <p className="eyebrow">ROTATION DU CODE SECRET</p>
          <label htmlFor="owner-current-code">Code secret actuel</label>
          <input id="owner-current-code" type="password" autoComplete="current-password" value={currentCode} onChange={event => setCurrentCode(event.target.value)} minLength={8} maxLength={128} required />
          <label htmlFor="owner-new-code">Nouveau code secret</label>
          <input id="owner-new-code" type="password" autoComplete="new-password" value={replacementCode} onChange={event => setReplacementCode(event.target.value)} minLength={8} maxLength={128} required />
          <label htmlFor="owner-confirm-code">Confirmer le nouveau code</label>
          <input id="owner-confirm-code" type="password" autoComplete="new-password" value={replacementConfirmation} onChange={event => setReplacementConfirmation(event.target.value)} minLength={8} maxLength={128} required />
          <button className="secondary" type="submit" disabled={loading || replacementCode.length < 8 || replacementCode !== replacementConfirmation}>Changer mon code et fermer les sessions ↗</button>
        </form>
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
          {admins.length === 0 ? <p className="ownerEmpty">Aucun administrateur enregistré.</p> : admins.map(admin => <article className="ownerAdmin" key={admin.id}>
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
        {audit.items.length === 0 ? <p className="ownerEmpty">Aucun événement d’audit enregistré.</p> : audit.items.map(item => <article className="ownerAdmin" key={item.id}>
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
