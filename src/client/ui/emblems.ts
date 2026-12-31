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
  climb: {
    name: 'Wolkenflucht', text: 'Klettern, bevor die Wolke kommt', color: '#ff9d8a',
    svg: draw('<path d="M10 40h14V28h14V16h16v28H10Z" fill="#e8365d"/><path d="M24 28v16M38 16v28" stroke-width="3"/><path d="M29 6l-9 9M29 6v8M29 6h-8" /><path d="M14 58a8 8 0 0 1 1-15 11 11 0 0 1 20-2 9 9 0 0 1 14 5 6 6 0 0 1 1 12Z" fill="#7f8cf0"/>'),
  },
  wash: {
    name: 'Waschstraße', text: 'Seife, Bürsten und Enten', color: '#7fdcf5',
    svg: draw('<path d="M12 44c0-9 8-14 17-14 5 0 8 2 11 2 6 0 10-5 14-3 4 3-1 9-1 14 0 8-7 13-19 13S12 53 12 44Z" fill="#ffc22e"/><path d="M12 42c-5-1-6-5-4-9 3 1 6 2 8 4"/><circle cx="24" cy="20" r="10" fill="#ffc22e"/><path d="M14 20H5l2 5 8 1" fill="#ff6b4a"/><circle cx="22" cy="18" r="2" fill="#16323d"/><circle cx="47" cy="14" r="6" fill="#fff3dc"/><circle cx="56" cy="24" r="3.5" fill="#fff3dc"/>'),
  },
  rotor: {
    name: 'Luftschraube', text: 'Über die Blätter springen', color: '#8fd4ff',
    svg: draw('<path d="M32 32C24 22 24 10 32 5c8 5 8 17 0 27ZM32 32c12-3 23 3 23 12-9 5-19-2-23-12ZM32 32C28 42 18 49 9 44c0-9 11-15 23-12Z" fill="#ff6b4a"/><circle cx="32" cy="32" r="7" fill="#ffc22e"/>'),
  },
  rollers: {
    name: 'Rollfeld', text: 'Gegen die Walzen anlaufen', color: '#6fe0b6',
    svg: draw('<path d="M14 20h36v26H14Z" fill="#2d5bff"/><ellipse cx="14" cy="33" rx="7" ry="13" fill="#fff3dc"/><path d="M50 20c4 0 7 6 7 13s-3 13-7 13" fill="#2d5bff"/><path d="M27 20v26M38 20v26" stroke="#fff3dc" stroke-width="5"/><path d="M14 20h36M14 46h36"/><path d="M22 10h20l-5-5M42 56H22l5 5" />'),
  },
  scarf: {
    name: 'Schaljagd', text: 'Schubsen und Schal klauen', color: '#ff8fc0',
    svg: draw('<path d="M14 14c10 8 26 8 36 0l3 11c-12 9-30 9-42 0Z" fill="#ffc22e"/><path d="M38 28l13 23-7 1-2 6-14-26Z" fill="#ffc22e"/><path d="M46 44l-9 4M49 50l-9 4" stroke="#fff3dc" stroke-width="3"/>'),
  },
  pinball: {
    name: 'Flipper', text: 'Kugeln ausweichen, oben bleiben', color: '#ff7fae',
    svg: draw('<circle cx="40" cy="18" r="11" fill="#dfe8f2"/><path d="M35 14q3-4 7-3" stroke="#ffffff" stroke-width="3"/><path d="M9 36a5 5 0 0 1 7-3l15 13a3.5 3.5 0 0 1-4 5L11 43a5 5 0 0 1-2-7Z" fill="#ff4f5e"/><path d="M55 36a5 5 0 0 0-7-3L33 46" fill="none"/><path d="M55 36a5 5 0 0 0-7-3L35 45a3.5 3.5 0 0 0 4 5l14-7a5 5 0 0 0 2-7Z" fill="#ff4f5e"/><path d="M14 14l6 6M12 24h7M24 8l1 7" stroke="#ffc22e"/>'),
  },
  signal: {
    name: 'Funkzeichen', text: 'Aufs richtige Feld', color: '#b9a4ff',
    svg: draw('<path d="M9 34h21v21H9Z" fill="#ff6b4a"/><path d="M34 34h21v21H34Z" fill="#ffc22e"/><path d="M14.5 39.5l10 10M24.5 39.5l-10 10"/><circle cx="44.5" cy="44.5" r="5.5"/><path d="M32 26v-6M25 14a10 10 0 0 1 14 0M19 8a18 18 0 0 1 26 0"/>'),
  },
  luggage: {
    name: 'Sperrgepäck', text: 'Durch die Lücken schlüpfen', color: '#ffb45c',
    svg: draw('<path d="M24 18v-7h16v7"/><rect x="8" y="18" width="48" height="36" rx="6" fill="#e8365d"/><path d="M19 18v36M45 18v36" stroke="#c98650" stroke-width="6"/><path d="M8 18h48M8 54h48"/><circle cx="32" cy="36" r="6.5" fill="#fff3dc"/>'),
  },
  rings: {
    name: 'Ringflug', text: 'Sieben goldene Ringe holen', color: '#9fb4ff',
    svg: draw('<ellipse cx="38" cy="30" rx="15" ry="21" fill="#ffc22e"/><ellipse cx="38" cy="30" rx="7.5" ry="13" fill="#9fb4ff"/><path d="M6 44c8-1 14-5 19-12M8 54c10-1 18-6 24-14" stroke="#fff3dc"/><circle cx="29" cy="27" r="5" fill="#ff6b4a"/>'),
  },
  alarm: {
    name: 'Weckeralarm', text: 'Den Wecker loswerden', color: '#ff9f7a',
    svg: draw('<path d="M18 52l-5 6M46 52l5 6"/><circle cx="32" cy="37" r="19" fill="#ff3b30"/><circle cx="32" cy="37" r="12" fill="#fff3dc"/><path d="M32 30v8l6 3"/><path d="M8 23a10 10 0 0 1 15-9Z" fill="#ffc22e"/><path d="M56 23a10 10 0 0 0-15-9Z" fill="#ffc22e"/><path d="M32 18V9M27 8h10"/>'),
  },
  storm: {
    name: 'Gewitternacht', text: 'Als Letzte auf dem Floß', color: '#7f8cf0',
    svg: draw('<path d="M18 38a11 11 0 0 1 0-22 15 15 0 0 1 28-2 12 12 0 0 1 1 24Z" fill="#fff3dc"/><path d="m34 30-10 15h8l-4 14 14-18h-8l5-11Z" fill="#ffc22e"/>'),
  },
  lanterns: {
    name: 'Lampionnacht', text: 'Jeder Lampion trägt nur einmal', color: '#c58af0',
    svg: draw('<path d="M32 4v8M32 50v10M26 60h12"/><path d="M20 14h24l9 17-9 17H20l-9-17Z" fill="#ff8a5c"/><path d="M32 14v34M23 14l-3 17 3 17M41 14l3 17-3 17" stroke-width="3"/><path d="M20 14h24M20 48h24"/><path d="M11 31h42" stroke="#ffc22e"/>'),
  },
  snake: {
    name: 'Luftschlange', text: 'Sie frisst den Boden auf', color: '#a6e86a',
    svg: draw('<path d="M12 52c10 5 16-1 14-8s4-12 13-10" stroke-width="15"/><path d="M12 52c10 5 16-1 14-8s4-12 13-10" stroke="#3ecf9b" stroke-width="8"/><path d="M16 53l2-5M25 45l6 1M31 36l3 5" stroke="#fff3dc" stroke-width="3"/><path d="M36 22c5-8 20-6 21 4s-9 15-19 12c-6-2-6-10-2-16Z" fill="#3ecf9b"/><circle cx="47" cy="22" r="3.5" fill="#fff3dc" stroke-width="3"/><path d="M57 30l6 2" stroke="#ff4f8b"/><path d="M41 15l5-11 6 10Z" fill="#ffc22e"/>'),
  },
};
