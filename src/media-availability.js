// Keep image generation disabled until the gateway confirms its provider is configured.
export function isImageGenerationReady(capabilities) {
  return capabilities?.unavailable !== true
    && capabilities?.media?.image?.configured === true;
}
