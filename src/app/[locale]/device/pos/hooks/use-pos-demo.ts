'use client';

import { createContext, useContext } from 'react';

/**
 * Läuft die Kasse in der Demo-Veranstaltung? Die steht immer im Testmodus
 * und wird nie aktiviert — Texte wie „wird beim Aktivieren gelöscht“
 * stimmen dort nicht. Von der Kassenseite gesetzt, damit jedes Zahlblatt
 * (Warenkorb, offene Bestellungen, Verlauf, Teilen) es ohne Durchreichen
 * kennt.
 */
const PosDemoContext = createContext(false);
export const PosDemoProvider = PosDemoContext.Provider;
export function usePosDemo(): boolean {
  return useContext(PosDemoContext);
}
