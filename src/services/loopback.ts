const LOOPBACK_HEALTH = 'http://127.0.0.1:35327/health';

export async function checkWindowsConnection(): Promise<string | null> {
  try {
    const permission = await navigator.permissions.query({ name: 'loopback-network' as PermissionName });
    if (permission.state === 'denied') return 'Chrome has blocked local access. Allow Loopback network in this extension’s site settings, then retry.';
  } catch { /* Earlier supported Chrome versions may not expose this permission name. */ }
  try {
    const request = new Request(LOOPBACK_HEALTH, {
      mode: 'cors',
      targetAddressSpace: 'loopback',
    } as RequestInit);
    const response = await fetch(request, { signal: AbortSignal.timeout(4000) });
    if (response.ok) return null;
    if (response.status === 403) return 'The app refused this Chrome extension. Restart Strongroom, reload the extension in Chrome, then reconnect.';
    return `The local bridge answered with HTTP ${response.status}. Close and reopen Strongroom, then retry.`;
  } catch {
    return 'Chrome cannot reach Strongroom on this PC. Open the Windows app and allow local access if Chrome asks.';
  }
}
