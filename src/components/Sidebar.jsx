import React from 'react';
const nav=[['Accueil','⌂'],['Studio','✦'],['Chat','◉'],['Agent','✧'],['Academy','A'],['Motion','◈'],['Builder','⌘'],['Outils','▦'],['Profil','○']];
export function Brand(){return <div className="brand"><div className="brandMark">B</div><div><b>BAYE</b><small>BY WEMAD</small></div></div>}
export default function Sidebar({tab,setTab}){return <aside className="sidebar"><Brand/><p className="navLabel">ESPACE DE TRAVAIL</p><nav>{nav.map(([n,ic])=><button key={n} className={tab===n?'navLink active':''} onClick={()=>setTab(n)}><span>{ic}</span>{n}</button>)}</nav><div className="sideBottom"><div>✧ <span>Créer avec intention.<br/>Construire avec exigence.</span></div><small>WEMAD · TECHNOLOGY</small></div></aside>}
