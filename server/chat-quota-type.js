// The chat API receives images, including locally sampled video contact sheets.
// Do not trust a browser-supplied mediaKind to select a different entitlement.
export function resolveChatQuotaType({ messages } = {}) {
  const hasImagePayload = Array.isArray(messages) && messages.some(message =>
    message?.role === 'user'
    && Array.isArray(message.content)
    && message.content.some(part => part?.type === 'image_url'),
  );

  return hasImagePayload ? 'image' : 'text';
}
