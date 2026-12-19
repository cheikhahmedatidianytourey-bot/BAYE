import React,{useEffect,useRef,useState} from 'react';

export default function BayePlusMenu({onCreateImage}){
  const [open,setOpen]=useState(false);
  const root=useRef(null);
  useEffect(()=>{
    if(!open)return;
    const close=event=>{if(!root.current?.contains(event.target))setOpen(false);};
    const key=event=>{if(event.key==='Escape')setOpen(false);};
    document.addEventListener('pointerdown',close);
    document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key);};
  },[open]);
  return <div className="bayePlus" ref={root}>
    <button type="button" className="bayePlusTrigger" aria-label="Ouvrir BAYE Plus" aria-expanded={open} aria-haspopup="menu" onClick={()=>setOpen(value=>!value)}>＋</button>
    {open&&<div className="bayePlusMenu" role="menu" aria-label="BAYE Plus">
      <div className="bayePlusHeading"><span>BAYE <b>+</b></span><small>CRÉATION</small></div>
      <button type="button" role="menuitem" onClick={()=>{setOpen(false);onCreateImage?.();}}>
        <span className="bayePlusIcon">✧</span><span><b>Créer une image</b><small>Ouvrir l’atelier BAYE Motion</small></span><i>↗</i>
      </button>
      <div className="bayePlusSoon"><span>＋</span><span><b>Importer un fichier</b><small>En préparation — réception sécurisée à intégrer</small></span></div>
      <p>Les fonctions affichées comme « en préparation » ne sont pas encore disponibles.</p>
    </div>}
  </div>;
}
