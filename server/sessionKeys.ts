/**
 * Strictly in-memory store for optional session-only API keys.
 * Keys placed here are NEVER persisted to disk, NEVER written to Git,
 * and NEVER echoed back in any API response. They clear automatically
 * when the server restarts or when the user clicks Clear.
 */
const sessionKeyMap = new Map<string, string>();

export function setSessionKey(providerId: string, apiKey: string): void {
  const cleaned = apiKey.trim();
  if (!cleaned) {
    sessionKeyMap.delete(providerId);
    return;
  }
  sessionKeyMap.set(providerId, cleaned);
}

export function getSessionKey(providerId: string): string | undefined {
  return sessionKeyMap.get(providerId);
}

export function clearSessionKey(providerId: string): void {
  sessionKeyMap.delete(providerId);
}

export function hasSessionKey(providerId: string): boolean {
  const val = sessionKeyMap.get(providerId);
  return Boolean(val && val.trim().length > 0);
}
