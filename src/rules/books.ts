// Spellbooks: pages, and what writing a spell into one costs (PH p. 179, DMG).

import { FREE_METHODS, type AcquisitionMethod, type KnownSpell } from './types'

/** The parts of a spellbook the rules need. */
export interface Spellbook {
  id: string
  /** A Boccob's blessed book: 1000 pages, and writing in it costs nothing (DMG). */
  boccobs?: boolean
  /**
   * Another wizard's book, found and mastered (Complete Arcane p. 140): used as your own, and
   * the spells already in it cost nothing and can be any level.
   */
  found?: boolean
}

/** 100 gp per spell level (cantrips count as 1st). */
export const GP_PER_SPELL_LEVEL = 100

/** Pages a spell takes in a spellbook: one per spell level, one for a cantrip (PH p. 179). */
export const pagesFor = (spellLevel: number) => Math.max(1, spellLevel)

/** Pages in a standard spellbook, and in a Boccob's blessed book (DMG). */
export const BOOK_PAGES = 100
export const BOCCOBS_PAGES = 1000

/**
 * Gold cost to write a spell into a book. Free methods cost nothing; copying from your own
 * book costs half (PH p. 179); a Boccob's blessed book needs no costly inks (DMG).
 */
export function learnCost(spellLevel: number, method: AcquisitionMethod, book?: Pick<Spellbook, 'boccobs'>): number {
  if (FREE_METHODS.includes(method) || book?.boccobs) return 0
  const full = GP_PER_SPELL_LEVEL * pagesFor(spellLevel)
  return method === 'copy' ? full / 2 : full
}

/**
 * Market price of an arcane scroll of a spell, at the lowest caster level that can cast it
 * (DMG: 25 gp x spell level x caster level; a 0-level spell counts as 1/2).
 */
export function scrollPrice(spellLevel: number): number {
  if (spellLevel <= 0) return 12.5
  return 25 * spellLevel * Math.max(1, spellLevel * 2 - 1)
}

/**
 * What another wizard usually charges to let you copy a spell: "the spell's level x 50 gp"
 * (PH p. 179), so nothing for a cantrip. They may charge more, and friends often trade for free.
 */
export const copyFee = (spellLevel: number) => 50 * spellLevel

/** Everything this book entry cost: scribing plus the scroll or the other wizard's fee. */
export function entryCost(k: KnownSpell): number {
  return k.costGp + (k.scrollCostGp ?? 0) + (k.copyFeeGp ?? 0)
}

/** How many pages a spellbook holds: 100, or 1000 for a Boccob's blessed book. */
export function bookCapacity(book: Pick<Spellbook, 'boccobs'>): number {
  return book.boccobs ? BOCCOBS_PAGES : BOOK_PAGES
}

/** Pages already used in a book by these entries. */
export function pagesUsed(known: KnownSpell[], bookId: string): number {
  return known.filter((k) => k.bookId === bookId).reduce((n, k) => n + pagesFor(k.spellLevel), 0)
}

/** Pages still free in a book (never below 0). */
export function pagesLeft(book: Spellbook, known: KnownSpell[]): number {
  return Math.max(0, bookCapacity(book) - pagesUsed(known, book.id))
}
