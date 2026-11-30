# G64-D — Extraction du panneau latéral

Première extraction ciblée du shell : le panneau latéral desktop et la marque BAYE sont déplacés dans `src/components/Sidebar.jsx`, avec les propriétés tab/setTab explicites. Le composant reste contrôlé par App.jsx; aucune navigation, logique métier, API ou état global n'est déplacé.

## Limites
- Extraction limitée au sidebar, pas au shell complet.
- Le composant utilise encore les styles globaux existants.
- Validation CI et test visuel mobile/desktop requis.
- Aucun merge ni déploiement effectué.
