export function detent(enabled: boolean): void {
  if (enabled && 'vibrate' in navigator) navigator.vibrate(4);
}
