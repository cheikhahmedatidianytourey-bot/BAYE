export function resolveChatQuotaType({ messages, mediaKind } = {}) {
  const hasAttachments = Array.isArray(messages) && messages.some(message =>
    message?.role === 'user'
    && Array.isArray(message.content)
    && message.content.some(part => part?.type === 'image_url'),
  );

  if (!hasAttachments) return 'text';
  if (mediaKind === 'video') return 'video';
  return 'image';
}
