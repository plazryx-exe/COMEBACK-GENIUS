import type { ReceiptData } from '../state/types';

const CONFIG_KEY = 'strongroom-cloud-v1';
const SYNCED_KEY = 'strongroom-cloud-synced-v1';
export const defaultCloudUrl = 'https://strongroom-community.mr-sharmaji-personal.workers.dev';
export interface CloudConfig { url: string; deviceKey: string; enabled: boolean }
export const emptyCloudConfig: CloudConfig = { url: defaultCloudUrl, deviceKey: '', enabled: false };

export function loadCloudConfig(): CloudConfig {
  try {
    const value = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
    return value && typeof value.url === 'string' && typeof value.deviceKey === 'string'
      ? { url: value.url, deviceKey: value.deviceKey, enabled: value.enabled === true }
      : emptyCloudConfig;
  } catch { return emptyCloudConfig; }
}
export function saveCloudConfig(config: CloudConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}
export function cleanCloudUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url.origin : null;
  } catch { return null; }
}
export async function syncCloudReceipts(config: CloudConfig, receipts: ReceiptData[]): Promise<{ sent: number; remaining: number }> {
  const url = cleanCloudUrl(config.url);
  if (!config.enabled || !url || !/^[A-Za-z0-9_-]{40,50}$/.test(config.deviceKey)) throw new Error('Enter a valid website address and device key.');
  const syncKey = `${SYNCED_KEY}:${config.deviceKey.slice(-12)}`;
  let previous: string[] = [];
  try { const value = JSON.parse(localStorage.getItem(syncKey) || '[]'); if (Array.isArray(value)) previous = value.filter(item => typeof item === 'string'); }
  catch { /* Retry all receipts if sync history is damaged. */ }
  const synced = new Set<string>(previous);
  const pending = receipts.filter(receipt => receipt.outcome === 'COMPLETE' && receipt.verifiedMin > 0 && receipt.endedAt >= Date.now() - 30 * 86400000 && !synced.has(receipt.id));
  const batch = pending.slice(0, 20);
  const response = await fetch(`${url}/api/device/sync`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${config.deviceKey}` },
    body: JSON.stringify({ receipts: batch.map(receipt => ({
      id: receipt.id, startedAt: receipt.startedAt, endedAt: receipt.endedAt,
      plannedMin: receipt.plannedMin, verifiedMin: receipt.verifiedMin,
    })) }),
  });
  const data = await response.json() as { error?: string; accepted?: number; storedIds?: string[] };
  if (!response.ok) throw new Error(data.error || `Cloud connection failed (${response.status}).`);
  for (const id of data.storedIds || []) if (batch.some(receipt => receipt.id === id)) synced.add(id);
  localStorage.setItem(syncKey, JSON.stringify([...synced].slice(-1000)));
  return { sent: data.accepted ?? 0, remaining: pending.length - (data.storedIds?.length || 0) };
}
