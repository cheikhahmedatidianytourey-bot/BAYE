import React, { useEffect, useRef, useState } from 'react';
import {
  WATERMARK_LIMITS,
  applyWatermarkSelections,
  getWatermarkVideoSupport,
  normalizeWatermarkSelections,
  removeWatermarkFromVideo,
  validateWatermarkImage
} from '../watermark-removal.js';
import './watermark-removal.css';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(1) + ' Mo'
    : Math.max(1, Math.round(bytes / 1024)) + ' Ko';
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export default function WatermarkRemovalTool() {
  const [file, setFile] = useState(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [selections, setSelections] = useState([]);
  const [draft, setDraft] = useState(null);
  const [selectMode, setSelectMode] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [removalRequest, setRemovalRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [videoDuration, setVideoDuration] = useState(null);
  const [mediaAspect, setMediaAspect] = useState(null);
  const pointerRef = useRef(null);
  const controllerRef = useRef(null);
  const resultUrlRef = useRef(null);
  const mediaRef = useRef(null);

  useEffect(() => {
    if (!file) {
      setMediaUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setMediaUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
  }, []);

  function clearResult() {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = null;
    setResult(null);
    setStatus('');
    setProgress(0);
  }

  function chooseFile(event) {
    const selected = event.target.files?.[0] || null;
    event.target.value = '';
    setError('');
    clearResult();
    setSelections([]);
    setDraft(null);
    setVideoDuration(null);
    setMediaAspect(null);
    setAuthorized(false);
    setRemovalRequest('');
    setFile(null);
    if (!selected) return;

    try {
      if (selected.type.startsWith('image/')) {
        validateWatermarkImage(selected);
        setSelectMode(true);
      } else if (selected.type.startsWith('video/')) {
        if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(selected.type)) {
          throw new Error('Choisis une vidéo MP4, WebM ou MOV.');
        }
        if (selected.size <= 0 || selected.size > WATERMARK_LIMITS.maximumInputBytes) {
          throw new Error('La vidéo doit peser au maximum 20 Mo.');
        }
        const support = getWatermarkVideoSupport();
        if (!support.supported) throw new Error(support.reason);
        setSelectMode(false);
      } else {
        throw new Error('Choisis une image JPG, PNG, WebP ou une vidéo MP4, WebM, MOV.');
      }
      setFile(selected);
    } catch (selectionError) {
      setError(selectionError.message || 'Ce fichier ne peut pas être traité.');
    }
  }

  function rectangleFromPointer(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    const y = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
    return { x, y };
  }

  function setLoadedImageAspect(event) {
    const image = event.currentTarget;
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      setMediaAspect(image.naturalWidth / image.naturalHeight);
    }
  }

  function setLoadedVideoAspect(event) {
    const video = event.currentTarget;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      setMediaAspect(video.videoWidth / video.videoHeight);
    }
    setVideoDuration(video.duration);
  }

  function beginSelection(event) {
    if (!selectMode || !file || busy || selections.length >= 4) return;
    event.preventDefault();
    const point = rectangleFromPointer(event);
    pointerRef.current = point;
    setDraft({ x: point.x, y: point.y, width: 0, height: 0 });
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
  }

  function moveSelection(event) {
    if (!pointerRef.current) return;
    const point = rectangleFromPointer(event);
    const start = pointerRef.current;
    setDraft({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      width: Math.abs(point.x - start.x),
      height: Math.abs(point.y - start.y)
    });
  }

  function endSelection(event) {
    if (!pointerRef.current) return;
    const point = rectangleFromPointer(event);
    const start = pointerRef.current;
    pointerRef.current = null;
    const next = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      width: Math.abs(point.x - start.x),
      height: Math.abs(point.y - start.y)
    };
    setDraft(null);
    if (next.width < 0.008 || next.height < 0.008) return;
    setSelections(current => {
      if (current.length >= 4) return current;
      return [...current, next];
    });
    clearResult();
  }

  function removeSelection(index) {
    setSelections(current => current.filter((_, itemIndex) => itemIndex !== index));
    clearResult();
  }

  async function processImage() {
    const image = mediaRef.current;
    if (!image || !image.complete || !image.naturalWidth || !image.naturalHeight) {
      throw new Error('L’image source n’est pas encore prête.');
    }
    const pixelCount = image.naturalWidth * image.naturalHeight;
    if (pixelCount > WATERMARK_LIMITS.maximumImagePixels) {
      throw new Error('Cette image dépasse la limite de 12 mégapixels de cette première version.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Le navigateur ne peut pas préparer cette image.');
    context.drawImage(image, 0, 0);
    applyWatermarkSelections(context, canvas.width, canvas.height, selections);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob || !blob.size) throw new Error('BAYE n’a pas pu créer l’image reconstruite.');
    return { blob, extension: 'png', label: 'Image reconstruite localement' };
  }

  async function startRemoval() {
    if (!file || busy || !authorized || !selections.length || !removalRequest.trim()) return;
    let normalized;
    if (!removalRequest.trim()) {
      setError('Décris d’abord les éléments que tu souhaites supprimer.');
      return;
    }
    try {
      normalized = normalizeWatermarkSelections(selections);
    } catch (validationError) {
      setError(validationError.message);
      return;
    }

    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError('');
    clearResult();
    setProgress(0);
    setStatus('Préparation du traitement local…');

    try {
      const processed = file.type.startsWith('image/')
        ? await processImage()
        : await removeWatermarkFromVideo(file, normalized, {
          signal: controller.signal,
          onProgress: value => {
            setProgress(Math.round(value.progress * 100));
            setStatus('Reconstruction locale des zones sélectionnées…');
          }
        });
      const blob = processed.blob || processed;
      const extension = processed.extension
        || ((blob.type || '').includes('mp4') ? 'mp4' : 'webm');
      const url = URL.createObjectURL(blob);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = url;
      setResult({
        url,
        type: blob.type,
        size: blob.size,
        extension,
        kind: file.type.startsWith('image/') ? 'image' : 'video',
        request: removalRequest.trim()
      });
      setStatus('Fichier reconstruit créé sur cet appareil.');
      setProgress(100);
    } catch (processingError) {
      setError(processingError?.message || 'La reconstruction du média a échoué.');
      setStatus('');
    } finally {
      controllerRef.current = null;
      setBusy(false);
    }
  }

  function cancelRemoval() {
    controllerRef.current?.abort();
  }

  const isImage = Boolean(file?.type.startsWith('image/'));
  const videoSupport = getWatermarkVideoSupport();

  return <section className="watermarkRemoval" aria-labelledby="watermarkRemovalTitle">
    <div className="watermarkRemovalHeading">
      <div>
        <p className="eyebrow">BAYE MOTION · TRAITEMENT LOCAL</p>
        <h2 id="watermarkRemovalTitle">Supprimer un filigrane fixe</h2>
        <p>Décris ce que tu veux retirer, puis indique les zones correspondantes. Le média reste sur cet appareil.</p>
      </div>
      <span className="watermarkRemovalMark" aria-hidden="true">⌁</span>
    </div>

    <label className="watermarkRemovalFile">
      <span>Choisir une image ou une vidéo</span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
        onChange={chooseFile}
        disabled={busy}
      />
    </label>

    {file && <div className="watermarkRemovalFileInfo">
      <b>{file.name}</b>
      <span>{formatBytes(file.size)} · {isImage ? 'Image' : 'Vidéo'}</span>
    </div>}

    {file && <label className="watermarkRemovalRequest">
      <span>Que veux-tu que BAYE supprime ?</span>
      <textarea
        value={removalRequest}
        onChange={event => { setRemovalRequest(event.target.value); clearResult(); }}
        maxLength={600}
        rows={3}
        placeholder="Ex. : supprimer le logo TikTok et le nom du compte en bas à gauche. Conserver les sous-titres, les paroles et les autres éléments."
        disabled={busy}
        aria-label="Description des éléments à supprimer et à conserver"
      />
      <small>Précise les éléments à supprimer et ceux à conserver. Ensuite, encadre manuellement chaque zone dans l’aperçu pour confirmer leur emplacement.</small>
    </label>}

    {file && <div className="watermarkRemovalInstruction">
      {isImage
        ? 'Trace un rectangle autour du filigrane. Tu peux sélectionner jusqu’à quatre zones.'
        : 'La vidéo est traitée en temps réel. Active la sélection, puis trace jusqu’à quatre zones fixes autour du filigrane.'}
    </div>}

    {file && <div className="watermarkRemovalPreview">
      <div
        className={'watermarkStage' + (selectMode ? ' selecting' : '')}
        style={mediaAspect ? { aspectRatio: String(mediaAspect) } : undefined}
        onPointerDown={beginSelection}
        onPointerMove={moveSelection}
        onPointerUp={endSelection}
        onPointerCancel={endSelection}
        role="group"
        aria-label="Aperçu du média et sélection des zones à reconstruire"
      >
        {isImage
          ? <img ref={mediaRef} src={mediaUrl} alt="Média source à modifier" onLoad={setLoadedImageAspect}/>
          : <video
              ref={mediaRef}
              src={mediaUrl}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={setLoadedVideoAspect}
              aria-label="Aperçu de la vidéo source"
            />}
        {selections.map((selection, index) => <span
          key={index}
          className="watermarkSelection"
          style={{
            left: (selection.x * 100) + '%',
            top: (selection.y * 100) + '%',
            width: (selection.width * 100) + '%',
            height: (selection.height * 100) + '%'
          }}
        ><b>{index + 1}</b></span>)}
        {draft && <span
          className="watermarkSelection draft"
          style={{
            left: (draft.x * 100) + '%',
            top: (draft.y * 100) + '%',
            width: (draft.width * 100) + '%',
            height: (draft.height * 100) + '%'
          }}
        />}
      </div>
      {!isImage && <div className="watermarkVideoControls">
        <button type="button" className={selectMode ? 'active' : ''} onClick={() => setSelectMode(value => !value)} disabled={busy}>
          {selectMode ? 'Sélection active' : 'Sélectionner les zones'}
        </button>
        <span>{videoDuration && Number.isFinite(videoDuration)
          ? 'Durée : ' + Math.floor(videoDuration / 60) + ' min ' + Math.round(videoDuration % 60) + ' s'
          : 'Durée maximale : 90 secondes'}</span>
      </div>}
    </div>}

    {selections.length > 0 && <div className="watermarkSelectionList">
      <b>Zones à reconstruire</b>
      {selections.map((selection, index) => <div key={index}>
        <span>Zone {index + 1} · {Math.round(selection.width * 100)} % × {Math.round(selection.height * 100)} % de l’aperçu</span>
        <button type="button" onClick={() => removeSelection(index)} disabled={busy}>Retirer</button>
      </div>)}
      <button type="button" className="watermarkClearZones" onClick={() => { setSelections([]); clearResult(); }} disabled={busy}>Effacer toutes les zones</button>
    </div>}

    <label className="watermarkAuthorization">
      <input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} disabled={busy}/>
      <span>Je possède ce média ou j’ai l’autorisation de le modifier.</span>
    </label>

    <div className="watermarkRemovalLimits">
      Images : 20 Mo et 12 mégapixels maximum. Vidéos : 20 Mo, 90 secondes maximum, sortie WebM/MP4 selon le navigateur. Le traitement vidéo se déroule en temps réel et peut prendre la durée du clip.
    </div>

    <div className="watermarkRemovalActions">
      <button
        type="button"
        className="primary"
        onClick={startRemoval}
        disabled={!file || !removalRequest.trim() || !selections.length || !authorized || busy || (!isImage && !videoSupport.supported)}
      >{busy ? 'Reconstruction en cours…' : 'Reconstruire les zones ↗'}</button>
      {busy && <button type="button" className="secondary" onClick={cancelRemoval}>Annuler</button>}
    </div>

    {busy && <div className="watermarkRemovalProgress" role="status" aria-live="polite">
      <div><span>{status}</span><b>{progress} %</b></div>
      <progress max="100" value={progress}/>
    </div>}

    {error && <div className="watermarkRemovalError" role="alert">{error}</div>}
    {status && !busy && <div className="watermarkRemovalNotice" role="status">{status}</div>}

    {result && <div className="watermarkRemovalResult">
      {result.kind === 'image'
        ? <img src={result.url} alt="Image reconstruite par BAYE"/>
        : <video src={result.url} controls playsInline preload="metadata" aria-label="Vidéo reconstruite par BAYE"/>}
      <div className="watermarkRemovalResultFoot">
        <span>{result.extension.toUpperCase()} · {formatBytes(result.size)}</span>
        <a href={result.url} download={'baye-media-reconstruit.' + result.extension}>Enregistrer le résultat ↧</a>
      </div>
    </div>}

    <p className="watermarkRemovalDisclosure">
      La description textuelle sert de consigne et de trace de la demande ; elle ne détecte pas encore automatiquement les objets. Les zones doivent être confirmées manuellement. Cette première étape traite les filigranes fixes sélectionnés manuellement. Elle reconstruit les pixels par interpolation des bords : les détails cachés ne peuvent pas être retrouvés exactement. Un filigrane mobile, animé ou superposé à un fond très détaillé peut laisser des traces. La suppression automatique par IA et le suivi de filigranes mobiles ne sont pas encore intégrés. N’utilise cet outil que sur des médias que tu possèdes ou que tu es autorisé à modifier.
    </p>
  </section>;
}
