import React, { useEffect, useState } from 'react';
import { detectPersistentOverlayCandidates } from '../motion-overlay-candidate-detector.js';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_DURATION_SECONDS = 90;
const SAMPLE_COUNT = 12;
const MAX_FRAME_WIDTH = 640;
const MAX_FRAME_HEIGHT = 360;

function waitForMediaEvent(element, eventName, errorMessage, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => finish(new Error(errorMessage)), timeoutMs);
    const onSuccess = () => finish(null);
    const onError = () => finish(new Error(errorMessage));
    function finish(error) {
      window.clearTimeout(timeout);
      element.removeEventListener(eventName, onSuccess);
      element.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    }
    element.addEventListener(eventName, onSuccess, { once: true });
    element.addEventListener('error', onError, { once: true });
  });
}

async function seekVideo(video, time) {
  if (Math.abs(video.currentTime - time) < 0.015 && video.readyState >= 2) return;
  const pending = waitForMediaEvent(video, 'seeked', 'Une image de la vidéo n’a pas pu être lue.');
  video.currentTime = time;
  await pending;
}

async function extractAnalysisFrames(videoUrl) {
  if (typeof document === 'undefined') throw new Error('L’analyse locale n’est pas disponible dans ce navigateur.');
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  try {
    const metadata = waitForMediaEvent(video, 'loadedmetadata', 'Format vidéo illisible ou non pris en charge.');
    video.src = videoUrl;
    video.load();
    if (video.readyState < 1) await metadata;
    if (!Number.isFinite(video.duration) || video.duration < 1) {
      throw new Error('La vidéo doit durer au moins une seconde.');
    }
    if (video.duration > MAX_DURATION_SECONDS) {
      throw new Error('Pour cette étape expérimentale, la vidéo doit durer au maximum 90 secondes.');
    }
    if (!video.videoWidth || !video.videoHeight) throw new Error('Dimensions vidéo invalides.');

    const scale = Math.min(
      1,
      MAX_FRAME_WIDTH / video.videoWidth,
      MAX_FRAME_HEIGHT / video.videoHeight,
    );
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!context) throw new Error('Le navigateur ne permet pas de lire les images vidéo localement.');

    const frames = [];
    for (let index = 0; index < SAMPLE_COUNT; index += 1) {
      const ratio = 0.05 + (0.9 * index / (SAMPLE_COUNT - 1));
      await seekVideo(video, video.duration * ratio);
      context.drawImage(video, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data;
      frames.push({
        frameIndex: index,
        width,
        height,
        data: new Uint8ClampedArray(pixels),
      });
    }
    return frames;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

function formatConfidence(score) {
  return `${Math.round(score * 100)} / 100 (indice heuristique)`;
}

export default function MotionOverlayReviewTool() {
  const [file, setFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  function chooseFile(event) {
    const selected = event.target.files?.[0] || null;
    setError('');
    setResult(null);
    setFile(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl('');
    if (!selected) return;
    const supportedExtension = /\.(mp4|webm|mov)$/i.test(selected.name || '');
    if (!(selected.type.startsWith('video/') || supportedExtension)) {
      setError('Choisis une vidéo MP4, WebM ou MOV.');
      return;
    }
    if (selected.size > MAX_FILE_BYTES) {
      setError('La vidéo dépasse la limite locale de 20 Mo.');
      return;
    }
    setFile(selected);
    setVideoUrl(URL.createObjectURL(selected));
  }

  async function analyseVideo() {
    if (!file || !videoUrl || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const frames = await extractAnalysisFrames(videoUrl);
      const analysis = detectPersistentOverlayCandidates(frames);
      setResult(analysis);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'L’analyse locale a échoué.');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setFile(null);
    setResult(null);
    setError('');
    setVideoUrl('');
  }

  return (
    <section className="panel motionOverlayReview" aria-labelledby="motionOverlayReviewTitle" style={{ marginTop: 22 }}>
      <div className="panelHead">
        <div>
          <small>ANALYSE LOCALE · PROTOTYPE EXPÉRIMENTAL</small>
          <h2 id="motionOverlayReviewTitle">Repérer les superpositions fixes</h2>
        </div>
        <span>TEST / 01</span>
      </div>
      <p>
        Sélectionne une vidéo pour rechercher des zones fixes qui varient moins que le décor en mouvement.
        L’analyse s’effectue dans ce navigateur, sans envoyer le fichier à un serveur.
      </p>
      <label htmlFor="motionOverlayVideo">Vidéo à analyser (MP4, WebM ou MOV)</label>
      <input
        id="motionOverlayVideo"
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
        onChange={chooseFile}
        disabled={busy}
      />
      <p className="videoDeflickerLimits">
        Limites de cette étape : 20 Mo · 90 secondes · 12 images échantillonnées · maximum 640 × 360.
      </p>

      {videoUrl && (
        <div style={{ position: 'relative', width: '100%', marginTop: 14 }}>
          <video
            controls
            playsInline
            preload="metadata"
            src={videoUrl}
            style={{ display: 'block', width: '100%', height: 'auto', maxHeight: 420, borderRadius: 12, background: '#080d16' }}
          />
          {result?.candidates?.map((candidate, index) => (
            <div
              key={`candidate-${index}`}
              title={`Zone candidate ${index + 1} — ${formatConfidence(candidate.confidence)}`}
              style={{
                position: 'absolute',
                left: `${candidate.box.x * 100}%`,
                top: `${candidate.box.y * 100}%`,
                width: `${candidate.box.width * 100}%`,
                height: `${candidate.box.height * 100}%`,
                border: '2px solid #e7c46a',
                background: 'rgba(231,196,106,0.12)',
                borderRadius: 3,
                pointerEvents: 'none',
                boxSizing: 'border-box',
              }}
            />
          ))}
        </div>
      )}

      {error && <div className="error" role="alert"><b>Analyse impossible</b><p>{error}</p></div>}
      {result && (
        <div className="info" role="status" style={{ marginTop: 14 }}>
          <b>
            {result.status === 'overlay_candidates_found'
              ? `${result.candidates.length} zone(s) candidate(s) à vérifier`
              : result.status === 'insufficient_scene_motion'
                ? 'Mouvement insuffisant pour une analyse fiable'
                : 'Aucune zone candidate suffisamment étayée'}
          </b>
          <p>{result.note}</p>
          {result.candidates?.map((candidate, index) => (
            <p key={`candidate-detail-${index}`}>
              Zone {index + 1} · {formatConfidence(candidate.confidence)} · examen humain obligatoire.
            </p>
          ))}
        </div>
      )}

      <div className="videoDeflickerActions" style={{ marginTop: 14 }}>
        <button type="button" className="primary" onClick={analyseVideo} disabled={!file || busy}>
          {busy ? 'Analyse locale en cours…' : 'Analyser les images ↗'}
        </button>
        <button type="button" className="secondary" onClick={reset} disabled={busy || (!file && !result && !error)}>
          Réinitialiser
        </button>
      </div>

      <p className="videoDeflickerDisclosure">
        Avertissement : un panneau ou un objet réel immobile peut aussi être signalé. Les filigranes mobiles,
        animés, peu contrastés ou semi-transparents peuvent être manqués. Cette fonction ne supprime aucun
        pixel et ne produit aucun fichier corrigé ; vérifie visuellement chaque zone.
      </p>
    </section>
  );
}
