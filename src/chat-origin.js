export function describeChatOrigin(response={}) {
  if(response.fallback || response.kind==='provider_unavailable_fallback') {
    return {
      label:'BAYE CORE · continuité locale',
      detail:'Le fournisseur génératif est indisponible. Aucune réponse complexe n’a été simulée.',
      tone:'warning'
    };
  }
  if(response.provider==='baye-local-core' || response.conversation?.handledLocally===true) {
    return {
      label:'BAYE CORE · traitement local',
      detail:response.localExecution?.externalProviderCalled===false
        ? 'Réponse déterministe sur les ressources locales BAYE, sans appel fournisseur.'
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
