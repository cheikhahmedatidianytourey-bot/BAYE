import React, { useEffect, useRef, useState } from 'react';
import { correctVideoFlicker, getVideoDeflickerSupport, VIDEO_DEFLICKER_LIMITS } from '../video-deflicker.js';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(1) + ' Mo'
    : Math.max(1, Math.round(bytes / 1024)) + ' Ko';
}

export default function VideoDeflickerTool() {
  const [support] = useState(() => getVideoDeflickerSupport());
  const [file, setFile] = useState(null);
  const [strength, setStrength] = useState(0.75);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const controllerRef = useRef(null);
  const resultUrlRef = useRef(null);

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
  }, []);

  function clearResult() {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = null;
    setResult(null);
  }

  function selectFile(event) {
    const selected = event.target.files?.[0] || null;
    event.target.value = '';
    setError('');
    setStatus('');
    setProgress(0);
    clearResult();
    if (!selected) return;
    if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(selected.type)) {
      setFile(null);
      setError('Choisis une vidéo MP4, WebM ou MOV.');
      return;
    }
    if (selected.size > VIDEO_DEFLICKER_LIMITS.maximumInputBytes) {
      setFile(null);
      setError('La vidéo doit peser au maximum 20 Mo.');
      return;
    }
    setFile(selected);
  }

  async function startCorrection() {
    if (!file || busy || !support.supported) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError('');
    clearResult();
    setProgress(0);
    setStatus('Préparation du traitement local…');
    try {
      const blob = await correctVideoFlicker(file, {
        strength,
        signal: controller.signal,
        onProgress: value => {
          setProgress(Math.round(value.progress * 100));
          setStatus('Correction locale en cours…');
        }
      });
      const url = URL.createObjectURL(blob);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = url;
      setResult({ url, size: blob.size, type: blob.type });
      setStatus('Fichier WebM corrigé créé sur cet appareil.');
      setProgress(100);
    } catch (processingError) {
      setError(processingError?.message || 'La correction vidéo a échoué.');
      setStatus('');
    } finally {
      controllerRef.current = null;
      setBusy(false);
    }
  }

  function cancelCorrection() {
    controllerRef.current?.abort();
  }

  return <section className="videoDeflicker" aria-labelledby="videoDeflickerTitle">
    <div className="videoDeflickerHeading">
      <div>
        <p className="eyebrow">TRAITEMENT LOCAL · SANS FOURNISSEUR</p>
        <h2 id="videoDeflickerTitle">Corriger le scintillement</h2>
        <p>Réduis les variations globales de luminosité d’une vidéo directement dans ton navigateur.</p>
      </div>
      <span className="videoDeflickerMark" aria-hidden="true">◌</span>
    </div>

    {!support.supported && <div className="videoDeflickerNotice" role="status">{support.reason}</div>}

    <label className="videoDeflickerFile">
      <span>Choisir une vidéo depuis cet appareil</span>
      <input
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={selectFile}
        disabled={busy || !support.supported}
      />
    </label>

    {file && <div className="videoDeflickerFileInfo">
      <b>{file.name}</b>
      <span>{formatBytes(file.size)} · MP4 / WebM / MOV</span>
    </div>}

    <label className="videoDeflickerStrength">
      <span>Intensité de correction</span>
      <b>{Math.round(strength * 100)} %</b>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={strength}
        onChange={event => setStrength(Number(event.target.value))}
        disabled={busy}
      />
      <small>Commence à 75 %. Une intensité plus faible préserve davantage les variations naturelles de lumière.</small>
    </label>

    <div className="videoDeflickerLimits">
      Maximum 20 Mo · 90 secondes · sortie WebM jusqu’à 30 images/s · audio conservé lorsque le navigateur le permet.
    </div>

    <div className="videoDeflickerActions">
      <button type="button" className="primary" onClick={startCorrection} disabled={!file || busy || !support.supported}>
        {busy ? 'Traitement en cours…' : 'Corriger la vidéo ↗'}
      </button>
      {busy && <button type="button" className="secondary" onClick={cancelCorrection}>Annuler</button>}
    </div>

    {busy && <div className="videoDeflickerProgress" role="status" aria-live="polite">
      <div><span>{status}</span><b>{progress} %</b></div>
      <progress max="100" value={progress}/>
    </div>}

    {error && <div className="videoDeflickerError" role="alert">{error}</div>}
    {status && !busy && <div className="videoDeflickerNotice" role="status">{status}</div>}

    {result && <div className="videoDeflickerResult">
      <video src={result.url} controls playsInline preload="metadata"/>
      <div className="videoDeflickerResultFoot">
        <span>Fichier corrigé · {formatBytes(result.size)}</span>
        <a href={result.url} download="baye-video-corrigee.webm">Enregistrer la vidéo ↧</a>
      </div>
    </div>}

    <p className="videoDeflickerDisclosure">
      Première version : correction de la luminosité globale, pas des scintillements localisés, des bandes de rolling-shutter ou des défauts dus à toutes les sources LED. La vidéo n’est pas envoyée à BAYE ou à un fournisseur pendant ce traitement.
    </p>
  </section>;
}
