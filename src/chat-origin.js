export function describeChatOrigin(response={}) {
  if(response.kind==='global_module_handoff' || response.provider==='baye-global-router') {
    return {label:'BAYE CORE · orientation de module',detail:'BAYE a identifié un espace spécialisé. Aucune action ni génération n’a été lancée.',tone:'local'};
  }
  if(response.fallback || response.kind==='provider_unavailable_fallback') {
    return {
      label:'BAYE CORE · continuité locale',
      detail:'Le fournisseur génératif est indisponible. Aucune réponse complexe n’a été simulée.',
      tone:'warning'
    };
  }
  if(response.provider==='baye-local-core' || response.conversation?.handledLocally===true) {
    const localLabel = response.capability?.label;
    return {
      label:localLabel ? 'BAYE CORE · '+localLabel : 'BAYE CORE · traitement local',
      detail:response.localExecution?.externalProviderCalled===false
        ? (localLabel ? 'Traitement local : '+localLabel+'. Aucun fournisseur externe appelé.' : 'Réponse déterministe sur les ressources locales BAYE, sans appel fournisseur.')
        : 'Réponse traitée par le parcours local BAYE.',
      tone:'local'
    };
  }
  if(typeof response.provider==='string' && response.provider.length) {
    return {
      label:'Moteur génératif externe',
      detail:'Cette réponse a nécessité un fournisseur externe : '+response.provider+'.',
      tone:'external'
    };
  }
  return {
    label:'Origine non précisée',
    detail:'Le serveur n’a pas fourni de métadonnées de provenance pour cette réponse.',
    tone:'warning'
  };
}
