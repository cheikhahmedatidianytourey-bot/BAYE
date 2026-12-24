import React, { useEffect, useState } from 'react';

const API = 'https://baye-ai-gateway.onrender.com';
const kinds = ['Texte', 'Idée de projet', 'Plan', 'Code', 'Message'];

export default function Agent({ initialPrompt = '' }) {
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState('Texte');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [output, setOutput] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof initialPrompt === 'string' && initialPrompt.trim()) {
      setPrompt(initialPrompt);
      setOutput(null);
      setError('');
    }
  }, [initialPrompt]);

  async function runAgent() {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError('');
    setOutput(null);
    setCopied(false);
    try {
      const response = await fetch(API + '/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim(), kind })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Erreur HTTP ' + response.status);
      if (typeof data.result !== 'string' || !data.result.trim() ||
          typeof data.plan !== 'string' || !data.plan.trim()) {
        throw new Error('BAYE Agent a retourné un résultat incomplet.');
      }
      setOutput({ plan: data.plan, result: data.result, verification: data.verification, qualityEvaluation: data.qualityEvaluation || null });
    } catch (err) {
      setError(err.message || 'BAYE Agent est momentanément indisponible.');
    } finally {
      setBusy(false);
    }
  }

  async function copyResult() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output.result);
      setCopied(true);
    } catch {
      setError('La copie automatique est indisponible sur cet appareil. Sélectionnez le texte pour le copier.');
    }
  }

  return (
    <section className="workspace">
      <div className="pageHead">
        <p className="eyebrow">ORCHESTRATION INTELLIGENTE / 01</p>
        <h1>BAYE <em>Agent</em></h1>
        <p>Confiez un objectif à BAYE. L’Agent prépare un plan, réalise le travail demandé et effectue une vérification structurelle de sa réponse.</p>
      </div>
      <div className="workGrid">
        <div className="panel">
          <div className="panelHead">
            <div><small>MISSION</small><h2>Quel résultat souhaitez-vous obtenir ?</h2></div>
            <span>01 / 02</span>
          </div>
          <label htmlFor="agent-kind">Type de résultat</label>
          <select className="agentSelect" id="agent-kind" value={kind} onChange={event => setKind(event.target.value)}>
            {kinds.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
          <label htmlFor="agent-prompt">Votre mission</label>
          <textarea id="agent-prompt" rows="8" maxLength={4000} value={prompt}
            onChange={event => setPrompt(event.target.value)}
            placeholder="Décrivez le résultat attendu, le contexte, les contraintes et le format souhaité…"
          />
          <div className="inputFoot"><span>{prompt.length} / 4 000 caractères</span><span>Ne saisissez aucune donnée sensible.</span></div>
          <button className="primary wide" disabled={!prompt.trim() || busy} onClick={runAgent}>
            {busy ? 'BAYE Agent travaille…' : 'Lancer la mission ↗'}
          </button>
          <p className="directionNote">Cette fonction effectue deux appels au fournisseur IA configuré (plan puis réponse). Elle peut donc consommer le quota Agent. Elle ne publie rien, n’effectue aucun achat et ne modifie aucun compte.</p>
          {error && <div className="error" role="alert"><b>Mission non terminée</b><p>{error}</p></div>}
        </div>
        <aside className="aside">
          <div className="hint"><span>✧</span><p className="eyebrow">MÉTHODE BAYE</p><h3>Un objectif. Un plan. Un résultat.</h3><p>L’Agent décompose votre demande, puis produit une réponse à partir du plan établi.</p></div>
          <div className="hint quiet"><p className="eyebrow">LIMITE ACTUELLE</p><p>L’Agent utilise le modèle externe configuré. Sa vérification actuelle contrôle la structure de la sortie, pas la vérité de chaque affirmation. Il n’exécute pas d’actions externes.</p></div>
        </aside>
      </div>
      {output && <div className="panel answer">
        <div className="answerHead"><div><p className="eyebrow">MISSION TERMINÉE</p><h2>Résultat de BAYE Agent</h2></div><button className="secondary" onClick={copyResult}>{copied ? 'Copié ✓' : 'Copier le résultat'}</button></div>
        <div className="hint quiet"><p className="eyebrow">PLAN PRÉPARÉ</p><div className="answerText">{output.plan}</div></div>
        <div className="answerText">{output.result}</div>{output.qualityEvaluation && <div className="hint quiet"><p className="eyebrow">SCREENING QUALITÉ BAYE</p><p>Rapport heuristique indicatif : il ne constitue pas une vérification factuelle indépendante.</p>{output.qualityEvaluation.dimensions && Object.entries(output.qualityEvaluation.dimensions).map(([name,value]) => <p key={name}><b>{name} :</b> {typeof value === 'object' ? (value.passed===true?'Aucun signal détecté (heuristique)':value.passed===false?'Signal détecté (heuristique)':'Résultat indicatif') : String(value)}</p>)}{output.qualityEvaluation.findings?.length > 0 && <ul>{output.qualityEvaluation.findings.map((item,index)=><li key={index}>{typeof item === 'string' ? item : JSON.stringify(item)}</li>)}</ul>}</div>}
        <div className="answerFoot">Réponse reçue du backend BAYE. Vérification : {output.verification?.passed === true ? 'contrôle structurel réussi' : 'non confirmée'} — cela ne constitue pas une validation factuelle indépendante.</div>
      </div>}
    </section>
  );
}
