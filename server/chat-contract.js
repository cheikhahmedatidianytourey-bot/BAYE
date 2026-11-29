const MAX_MESSAGES=15;
const MAX_MESSAGE_CHARS=6000;
const MAX_TOTAL_CHARS=14000;

export function validateChatMessages(input){
  if(!Array.isArray(input)||input.length<1||input.length>MAX_MESSAGES)return {valid:false,reason:'La conversation doit contenir entre 1 et 15 messages récents.'};
  let total=0;
  const messages=[];
  for(let index=0;index<input.length;index++){
    const item=input[index];
    const expectedRole=index%2===0?'user':'assistant';
    if(!item||typeof item!=='object'||Array.isArray(item)||item.role!==expectedRole||typeof item.content!=='string')return {valid:false,reason:'Historique de conversation invalide.'};
    const content=item.content.trim();
    if(!content||content.length>MAX_MESSAGE_CHARS)return {valid:false,reason:'Chaque message doit contenir entre 1 et 6 000 caractères.'};
    total+=content.length;
    if(total>MAX_TOTAL_CHARS)return {valid:false,reason:'Historique trop volumineux. Démarre une nouvelle conversation.'};
    messages.push({role:expectedRole,content});
  }
  if(messages.at(-1)?.role!=='user')return {valid:false,reason:'Le dernier message doit être une demande utilisateur.'};
  return {valid:true,messages};
}
