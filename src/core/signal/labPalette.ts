export interface LabCurveColor {
  id: string;
  name: string;
  light: string;
  lightText: string;
  dark: string;
}

/**
 * 6-colour Okabe-Ito-derived categorical palette tuned for WCAG AA contrast
 * on neutral light paper (#f8f7f3) and neutral dark graphite (#181a1c).
 */
export const LAB_CURVE_PALETTE: LabCurveColor[] = [
  { id: 'cobalt', name: 'Cobalt', light: '#1d4e89', lightText: '#1d4e89', dark: '#6cb4ff' },
  { id: 'vermilion', name: 'Vermilion', light: '#d94126', lightText: '#b82c14', dark: '#ff7356' },
  { id: 'teal', name: 'Teal', light: '#00705e', lightText: '#006151', dark: '#2dd4bf' },
  { id: 'violet', name: 'Violet', light: '#7e32b0', lightText: '#7228a3', dark: '#c48ffa' },
  { id: 'ochre', name: 'Ochre', light: '#9a4d00', lightText: '#8a4400', dark: '#fbbf24' },
  { id: 'rose', name: 'Rose', light: '#b5175b', lightText: '#9e114e', dark: '#f472b6' },
];

export function getLabCurveColor(colorIndex: number, theme: 'light' | 'dark'): string {
  const idx = ((colorIndex % LAB_CURVE_PALETTE.length) + LAB_CURVE_PALETTE.length) % LAB_CURVE_PALETTE.length;
  const entry = LAB_CURVE_PALETTE[idx];
  return theme === 'dark' ? entry.dark : entry.light;
}

export function getLabCurveTextColor(colorIndex: number, theme: 'light' | 'dark'): string {
  const idx = ((colorIndex % LAB_CURVE_PALETTE.length) + LAB_CURVE_PALETTE.length) % LAB_CURVE_PALETTE.length;
  const entry = LAB_CURVE_PALETTE[idx];
  return theme === 'dark' ? entry.dark : entry.lightText;
}
