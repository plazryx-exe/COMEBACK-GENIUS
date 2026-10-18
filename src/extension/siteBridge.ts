// The community page can read connection status and open the extension UI.
// Pairing tokens, browser rules, and local activity never cross this bridge.
const trustedOrigins = new Set([
  'https://strongroom-community.mr-sharmaji-personal.workers.dev',
  'http://127.0.0.1:8791',
]);

if (trustedOrigins.has(location.origin)) {
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const input = event.data;
    if (!input || input.channel !== 'strongroom-site-v1' || input.direction !== 'to-extension') return;
    if (typeof input.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(input.id)) return;
    if (!['status', 'open-extension', 'connect-profile'].includes(input.action)) return;
    try {
      if (input.action === 'connect-profile' && (typeof input.deviceKey !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(input.deviceKey))) return;
      const type = input.action === 'status' ? 'STRONGROOM_STATUS' : input.action === 'open-extension' ? 'STRONGROOM_OPEN' : 'STRONGROOM_CONNECT_PROFILE';
      const result = await chrome.runtime.sendMessage({ type, ...(input.action === 'connect-profile' ? { deviceKey: input.deviceKey, siteUrl: location.origin } : {}) });
      const status = input.action === 'status' ? {
        connected: result?.connected === true,
        paired: result?.paired === true,
        rules: Number.isInteger(result?.rules) ? result.rules : 0,
        active: result?.active === true,
      } : input.action === 'open-extension' ? { opened: result?.ok === true } : { connectedProfile: result?.ok === true, error: typeof result?.error === 'string' ? result.error : undefined };
      window.postMessage({ channel: 'strongroom-site-v1', direction: 'from-extension', id: input.id, status }, location.origin);
    } catch {
      window.postMessage({ channel: 'strongroom-site-v1', direction: 'from-extension', id: input.id, status: { connected: false, paired: false, rules: 0, error: 'Extension connection was interrupted.' } }, location.origin);
    }
  });
  window.postMessage({ channel: 'strongroom-site-v1', direction: 'from-extension', ready: true }, location.origin);
}
