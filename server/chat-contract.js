const MAX_MESSAGES = 15;
const MAX_MESSAGE_CHARS = 6000;
const MAX_TOTAL_CHARS = 14000;
const MAX_IMAGES_PER_MESSAGE = 5;
const MAX_IMAGE_DATA_URL_CHARS = 1_400_000;
const MAX_TOTAL_IMAGE_DATA_URL_CHARS = 6_500_000;
const IMAGE_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

function validateMultimodalContent(content) {
  if (!Array.isArray(content) || content.length < 1 || content.length > MAX_IMAGES_PER_MESSAGE + 1) {
    return { valid: false, reason: 'Contenu multimodal invalide.' };
  }
  let text = '';
  let imageCount = 0;
  let imageChars = 0;
  const normalized = [];

  for (const part of content) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) {
      return { valid: false, reason: 'Une pièce jointe est invalide.' };
    }
    if (part.type === 'text') {
      if (typeof part.text !== 'string' || part.text.length > MAX_MESSAGE_CHARS || text) {
        return { valid: false, reason: 'Le texte associé aux médias est invalide ou trop long.' };
      }
      text = part.text.trim();
      if (text.length > 0) normalized.push({ type: 'text', text });
      continue;
    }
    if (part.type === 'image_url' && part.image_url && typeof part.image_url === 'object') {
      const url = part.image_url.url;
      const match = typeof url === 'string' ? IMAGE_DATA_URL.exec(url) : null;
      if (!match || url.length > MAX_IMAGE_DATA_URL_CHARS || match[1].length % 4 !== 0) {
        return { valid: false, reason: 'Image invalide : seuls les JPEG, PNG et WebP encodés en base64 sont acceptés.' };
      }
      imageCount++;
      imageChars += url.length;
      if (imageChars > MAX_TOTAL_IMAGE_DATA_URL_CHARS) {
        return { valid: false, reason: 'Les images jointes dépassent la limite totale autorisée.' };
      }
      normalized.push({ type: 'image_url', image_url: { url, detail: 'low' } });
      continue;
    }
    return { valid: false, reason: 'Type de pièce jointe non pris en charge.' };
  }

  if (imageCount < 1 || imageCount > MAX_IMAGES_PER_MESSAGE) {
    return { valid: false, reason: 'Joins entre 1 et 5 images ou images extraites de la vidéo.' };
  }
  return { valid: true, content: normalized, text, imageCount, imageChars };
}

export function validateChatMessages(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_MESSAGES) {
    return { valid: false, reason: 'La conversation doit contenir entre 1 et 15 messages récents.' };
  }

  let total = 0;
  let totalImageChars = 0;
  let hasAttachments = false;
  const messages = [];

  for (let index = 0; index < input.length; index++) {
    const item = input[index];
    const expectedRole = index % 2 === 0 ? 'user' : 'assistant';
    if (!item || typeof item !== 'object' || Array.isArray(item) || item.role !== expectedRole) {
      return { valid: false, reason: 'Historique de conversation invalide.' };
    }

    if (typeof item.content === 'string') {
      const content = item.content.trim();
      if (!content || content.length > MAX_MESSAGE_CHARS) {
        return { valid: false, reason: 'Chaque message doit contenir entre 1 et 6 000 caractères.' };
      }
      total += content.length;
      messages.push({ role: expectedRole, content });
    } else if (expectedRole === 'user' && Array.isArray(item.content)) {
      const checked = validateMultimodalContent(item.content);
      if (!checked.valid) return checked;
      totalImageChars += checked.imageChars;
      if (totalImageChars > MAX_TOTAL_IMAGE_DATA_URL_CHARS) {
        return { valid: false, reason: 'Les médias de la conversation dépassent la limite autorisée.' };
      }
      total += checked.text.length;
      hasAttachments = true;
      messages.push({ role: expectedRole, content: checked.content });
    } else {
      return { valid: false, reason: 'Historique de conversation invalide.' };
    }

    if (total > MAX_TOTAL_CHARS) {
      return { valid: false, reason: 'Historique trop volumineux. Démarre une nouvelle conversation.' };
    }
  }

  if (messages.at(-1)?.role !== 'user') {
    return { valid: false, reason: 'Le dernier message doit être une demande utilisateur.' };
  }

  const lastUser = messages.at(-1);
  const lastUserText = typeof lastUser.content === 'string'
    ? lastUser.content
    : lastUser.content.find(part => part.type === 'text')?.text || 'Analyse les médias joints et décris les éléments observables.';

  return { valid: true, messages, hasAttachments, lastUserText };
}
