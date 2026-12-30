import type { Plan } from '../../shared/protocol.ts';

/* Every game has a badge like a sticker on a suitcase: a color, a sign and one line about what to do. */

export interface Emblem {
  name: string;
  text: string;
  color: string;
  svg: string;
}

const INK = '#16323d';
const draw = (inside: string): string =>
  `<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" fill="none">${inside}</g></svg>`;

export const EMBLEMS: Record<Plan, Emblem> = {
  day: {
    name: 'Flugtag', text: 'Vier Runden, eine gewinnt', color: '#ffc22e',
    svg: draw('<path d="M20 10h24v14a12 12 0 0 1-24 0Z" fill="#fff3dc"/><path d="M20 14H9c0 10 4 15 12 15M44 14h11c0 10-4 15-12 15"/><path d="M32 36v9M22 54h20l-3-9H25Z" fill="#ff6b4a"/><path d="m32 14 2.4 5 5.4.6-4 3.8 1 5.4-4.8-2.6-4.8 2.6 1-5.4-4-3.8 5.4-.6Z" fill="#ff6b4a" stroke-width="2.5"/>'),
  },
  morning: {
    name: 'Morgenflug', text: 'Rechtzeitig ins Ziel', color: '#ff8a5c',
    svg: draw('<path d="M16 8v48"/><path d="M16 11c12-6 20 6 36 0v24c-16 6-24-6-36 0Z" fill="#fff3dc"/><path d="M28 9.5v12h12v13M16 23h12v10M40 21.5h12" stroke-width="3"/><path d="M16 11q6-3 12-1.5v13H16ZM40 23h12v12q-6 2-12 1ZM28 22.5h12v12q-6-1-12-2Z" fill="#16323d" stroke="none"/>'),
  },
  rotor: {
    name: 'Luftschraube', text: 'Über die Blätter springen', color: '#8fd4ff',
    svg: draw('<path d="M32 32C24 22 24 10 32 5c8 5 8 17 0 27ZM32 32c12-3 23 3 23 12-9 5-19-2-23-12ZM32 32C28 42 18 49 9 44c0-9 11-15 23-12Z" fill="#ff6b4a"/><circle cx="32" cy="32" r="7" fill="#ffc22e"/>'),
  },
  rollers: {
    name: 'Rollfeld', text: 'Gegen die Walzen anlaufen', color: '#6fe0b6',
    svg: draw('<path d="M14 20h36v26H14Z" fill="#2d5bff"/><ellipse cx="14" cy="33" rx="7" ry="13" fill="#fff3dc"/><path d="M50 20c4 0 7 6 7 13s-3 13-7 13" fill="#2d5bff"/><path d="M27 20v26M38 20v26" stroke="#fff3dc" stroke-width="5"/><path d="M14 20h36M14 46h36"/><path d="M22 10h20l-5-5M42 56H22l5 5" />'),
  },
  signal: {
    name: 'Funkzeichen', text: 'Aufs richtige Feld', color: '#b9a4ff',
    svg: draw('<path d="M9 34h21v21H9Z" fill="#ff6b4a"/><path d="M34 34h21v21H34Z" fill="#ffc22e"/><path d="M14.5 39.5l10 10M24.5 39.5l-10 10"/><circle cx="44.5" cy="44.5" r="5.5"/><path d="M32 26v-6M25 14a10 10 0 0 1 14 0M19 8a18 18 0 0 1 26 0"/>'),
  },
  luggage: {
    name: 'Sperrgepäck', text: 'Durch die Lücken schlüpfen', color: '#ffb45c',
    svg: draw('<path d="M24 18v-7h16v7"/><rect x="8" y="18" width="48" height="36" rx="6" fill="#e8365d"/><path d="M19 18v36M45 18v36" stroke="#c98650" stroke-width="6"/><path d="M8 18h48M8 54h48"/><circle cx="32" cy="36" r="6.5" fill="#fff3dc"/>'),
  },
  storm: {
    name: 'Gewitternacht', text: 'Als Letzte auf dem Floß', color: '#7f8cf0',
    svg: draw('<path d="M18 38a11 11 0 0 1 0-22 15 15 0 0 1 28-2 12 12 0 0 1 1 24Z" fill="#fff3dc"/><path d="m34 30-10 15h8l-4 14 14-18h-8l5-11Z" fill="#ffc22e"/>'),
  },
};
