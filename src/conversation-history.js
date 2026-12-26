/**
 * Build a bounded API history for a new conversation turn.
 * An empty or malformed history must never cause an unbounded loop.
 */
export function buildConversationHistory(messages){
  let history=Array.isArray(messages)?messages.slice(-14):[];
  history=history.filter(message=>
    message&&typeof message==='object'&&
    (message.role==='user'||message.role==='assistant')
  );
  if(history.at(-1)?.role==='user')history=history.slice(0,-1);
  const firstUserIndex=history.findIndex(message=>message.role==='user');
  return firstUserIndex===-1?[]:history.slice(firstUserIndex);
}
