import type { PilotView } from '../../shared/protocol.ts';
import { JACKETS } from '../palette.ts';

/* Small helpers for everything on the page above the picture. */

export function find<Type extends HTMLElement>(selector: string): Type {
  return document.querySelector<Type>(selector)!;
}

/** Only touches the page if something is different, because most of it stays the same for many frames. */
export function setText(selector: string, text: string): void {
  const element = find(selector);
  if (element.textContent !== text) element.textContent = text;
}

/** The space bar must not press a button again during the flight, so nothing keeps the focus. */
export function onPress(selector: string, react: () => void): void {
  find(selector).addEventListener('click', (event) => {
    react();
    if (find('#menu').hidden && find('#ceremony').hidden) (event.currentTarget as HTMLElement).blur();
  });
}

/** A little head with flying goggles in the color of the jacket. */
export function createHead(pilot: PilotView, classes: readonly string[] = []): HTMLElement {
  const head = document.createElement('i');
  head.className = ['head', ...classes].filter(Boolean).join(' ');
  head.style.setProperty('--jacket', JACKETS[pilot.look.color]!);
  return head;
}

/** Names come from other people, so they only ever get into the page as text. */
export function createEntry(pilot: PilotView, facts: readonly string[], classes: readonly string[]): HTMLLIElement {
  const entry = document.createElement('li');
  entry.className = classes.filter(Boolean).join(' ');
  const name = document.createElement('span');
  name.textContent = pilot.name;
  entry.append(createHead(pilot), name, ...facts.map((fact) => {
    const element = document.createElement('em');
    element.textContent = fact;
    return element;
  }));
  return entry;
}
