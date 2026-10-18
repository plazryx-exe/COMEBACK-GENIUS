export const ranks = [
  { name: 'Bronze', minutes: 0 },
  { name: 'Copper', minutes: 300 },
  { name: 'Iron', minutes: 900 },
  { name: 'Steel', minutes: 1800 },
  { name: 'Titanium', minutes: 3600 },
  { name: 'Vanadium', minutes: 6000 },
  { name: 'Tungsten', minutes: 9600 },
  { name: 'Chromium', minutes: 14400 },
] as const;

export function rankForMinutes(minutes: number) {
  return [...ranks].reverse().find(rank => minutes >= rank.minutes) ?? ranks[0];
}
