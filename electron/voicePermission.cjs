// Permiso de micrófono: solo audio, solo la página de la app y solo con la voz del ingeniero activada.
function micPermissionAllowed({ permission, mediaTypes, mediaType, voiceOn, fromApp }) {
  if (permission !== "media" || !voiceOn || !fromApp) return false;
  if (Array.isArray(mediaTypes) && mediaTypes.length && !mediaTypes.every((t) => t === "audio")) return false;
  if (mediaType === "video") return false;
  return true;
}
module.exports = { micPermissionAllowed };
