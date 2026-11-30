import React from 'react';
const nav=[['Accueil','⌂'],['Studio','✦'],['Chat','◉'],['Agent','✧'],['Academy','A'],['Motion','◈'],['Builder','⌘'],['Outils','▦'],['Profil','○']];
export default function MobileNav({tab,setTab}){return <nav className="mobileNav" aria-label="Navigation mobile">{nav.map(([name,icon])=><button key={name} type="button" className={tab===name?'active':''} aria-current={tab===name?'page':undefined} onClick={()=>setTab(name)}><span aria-hidden="true">{icon}</span><small>{name}</small></button>)}</nav>}
