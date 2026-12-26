import React,{useEffect,useRef,useState} from 'react';

export default function BayePlusMenu({onCreateImage,onPickMedia,disabled=false}){
  const [open,setOpen]=useState(false);
  const root=useRef(null);
  const fileInput=useRef(null);
  useEffect(()=>{
    if(disabled){setOpen(false);return;}
    if(!open)return;
    const close=event=>{if(!root.current?.contains(event.target))setOpen(false);};
    const key=event=>{if(event.key==='Escape')setOpen(false);};
    document.addEventListener('pointerdown',close);
    document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key);};
  },[open,disabled]);

  function pickMedia(){
    setOpen(false);
    fileInput.current?.click();
  }

  function handleFiles(event){
    const files=Array.from(event.target.files||[]);
    event.target.value='';
    if(files.length)onPickMedia?.(files);
  }

  return <div className="bayePlus" ref={root}>
    <button type="button" className="bayePlusTrigger" aria-label="Ouvrir BAYE Plus" aria-expanded={open} aria-haspopup="menu" disabled={disabled} onClick={()=>setOpen(value=>!value)}>＋</button>
    <input
      ref={fileInput}
      className="bayeMediaFileInput"
      type="file"
      disabled={disabled}
      accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
      multiple
      onChange={handleFiles}
      tabIndex={-1}
      aria-label="Importer des images ou des vidéos"
    />
    {open&&<div className="bayePlusMenu" role="menu" aria-label="BAYE Plus">
      <div className="bayePlusHeading"><span>BAYE <b>+</b></span><small>CAPACITÉS</small></div>
      <button type="button" role="menuitem" disabled={disabled} onClick={()=>{setOpen(false);onCreateImage?.();}}>
        <span className="bayePlusIcon">✧</span><span><b>Créer une image</b><small>Ouvrir l’atelier BAYE Motion</small></span><i>↗</i>
      </button>
      <button type="button" role="menuitem" disabled={disabled} onClick={pickMedia}>
        <span className="bayePlusIcon">＋</span><span><b>Importer un média</b><small>Image ou vidéo depuis cet appareil</small></span><i>↗</i>
      </button>
      <p>Les images et les images extraites d’une vidéo sont transmises uniquement si l’analyse visuelle est activée côté serveur.</p>
    </div>}
  </div>;
}
