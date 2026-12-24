export function getVisionCapabilityStatus(env = process.env) {
  const model = String(env.AI_VISION_MODEL || env.AI_MODEL || '').trim();
  const explicitlyEnabled = env.AI_VISION_ENABLED === 'true';
  const providerConfigured = Boolean(env.AI_API_KEY && model);
  const configured = explicitlyEnabled && providerConfigured;

  return {
    configured,
    status: configured ? 'provider-dependent' : 'not-configured',
    provider: configured ? 'configured-ai-provider' : null,
    model: configured ? model : null,
    imageAnalysis: configured,
    sampledVideoAnalysis: configured,
    fullVideoUnderstanding: false,
    audioTrackAnalysis: false,
    requiresExplicitOptIn: true,
    acceptedImageFormats: ['image/jpeg', 'image/png', 'image/webp'],
    note: configured
      ? 'Vision is enabled by explicit operator configuration; provider limits and costs still apply.'
      : 'Set AI_VISION_ENABLED=true only after verifying that the configured provider and model accept image inputs.'
  };
}
