// Spells known: starting cantrips and spells, free level-up picks, and whether a spell can be
// learned (written into a book). Pages and costs are in books.ts.

import type { Spell } from '../data/spell-schema'
import { alignmentBar, alignmentNotes } from './alignment'
import { learnCost, pagesFor, pagesLeft, type Spellbook } from './books'
import { casterLevel, castingScoreName, isProhibited, meetsCastingMinimum } from './character'
import { classRules } from './classes'
import { maxSpellLevel, minIntForSpellLevel } from './tables'
import { check, type AcquisitionMethod, type KnownSpell, type RuleCheck, type Character, type School } from './types'

/**
 * Free picks granted at each caster level: 3 + Int mod (at 1st) at level 1, then 2 per level.
 * Prestige class levels that add wizard spellcasting count too (the "as if you had also gained a
 * level in an arcane spellcasting class" wording), so this runs to caster level, not wizard level.
 */
export function freePicksGranted(c: Character): Map<number, number> {
  const granted = new Map<number, number>()
  granted.set(1, Math.max(0, 3 + c.intModAtLevel1))
  for (let lvl = 2; lvl <= casterLevel(c); lvl++) granted.set(lvl, 2)
  return granted
}

export interface FreePickStatus {
  grantedAt: number
  granted: number
  used: number
  remaining: number
  /** Highest spell level a pick from this caster level may take. */
  maxSpellLevel: number
  /** Set when what's left must be from the specialty school (the other pick went to another school). */
  onlySchool?: School
}

/** The school of a spell in the book; undefined if the spell is no longer in the app. */
export type SchoolOf = (spellId: string) => School | undefined

/**
 * Free picks per granting level, counting starting-free and levelup-free spells.
 *
 * A specialist's level-up picks: "one of the two free spells must be from her specialty school"
 * (PH p. 179). Starting picks have no such rule (PH p. 57). Book entries don't hold a school, so
 * this needs `schoolOf`; a spell whose school is unknown never counts against the wizard.
 */
export function freePickStatus(c: Character, known: KnownSpell[], schoolOf?: SchoolOf): FreePickStatus[] {
  const specialty = classRules(c).specialty ? c.specialty : undefined
  const used = new Map<number, number>()
  const offSpecialty = new Map<number, number>()
  for (const k of known) {
    if ((k.method === 'starting-free' || k.method === 'levelup-free') && k.freePickLevel) {
      used.set(k.freePickLevel, (used.get(k.freePickLevel) ?? 0) + 1)
      const school = schoolOf?.(k.spellId)
      if (school && school !== specialty) offSpecialty.set(k.freePickLevel, (offSpecialty.get(k.freePickLevel) ?? 0) + 1)
    }
  }
  return [...freePicksGranted(c)].map(([grantedAt, granted]) => {
    const u = used.get(grantedAt) ?? 0
    const owed = specialty && grantedAt > 1 && u < granted && (offSpecialty.get(grantedAt) ?? 0) >= granted - 1
    return {
      grantedAt,
      granted,
      used: u,
      remaining: Math.max(0, granted - u),
      // Starting picks must be 1st level; level-up picks any level castable at that level.
      maxSpellLevel: grantedAt === 1 ? 1 : maxSpellLevel(grantedAt),
      ...(owed ? { onlySchool: specialty } : {}),
    }
  })
}

/**
 * Cantrips a new wizard starts with: "all 0-level wizard spells" (PH p. 57) except prohibited
 * schools. That covers every book in the spell list, not only the Player's Handbook.
 */
export function startingCantrips(c: Character, spells: Spell[]): Spell[] {
  return spells.filter((s) => s.level === 0 && !isProhibited(c, s.school))
}

export interface LearnRequest {
  method: AcquisitionMethod
  /** Required for free picks: which caster level's pick this uses. */
  freePickLevel?: number
  /** Required for a specialist's level-up picks: the schools of the spells already picked. */
  schoolOf?: SchoolOf
  /**
   * The spellbook to write it in: the spell must fit in its pages, and a Boccob's costs
   * nothing. Without one, entries count as one book (no page check).
   */
  book?: Spellbook
}

/** Can this spell be added to the book this way? */
export function canLearn(c: Character, spell: Spell, known: KnownSpell[], req: LearnRequest): RuleCheck {
  const errors: string[] = []
  const warnings: string[] = []

  const inThisBook = (k: KnownSpell) => req.book === undefined || k.bookId === undefined || k.bookId === req.book.id
  if (known.some((k) => k.spellId === spell.id && inThisBook(k))) errors.push(`${spell.name} is already in this book.`)
  if (isProhibited(c, spell.school)) errors.push(`${spell.school} is a prohibited school.`)
  const barred = alignmentBar(c, spell)
  if (barred) errors.push(barred)
  warnings.push(...alignmentNotes(c, spell))
  if (req.book) {
    const left = pagesLeft(req.book, known)
    const need = pagesFor(spell.level)
    if (need > left) errors.push(`Not enough pages: ${spell.name} needs ${need}, and this book has ${left} left.`)
  }

  const castable = maxSpellLevel(casterLevel(c))
  const tooHigh = `${spell.name} is level ${spell.level}; you can only learn spells up to level ${castable}.`
  switch (req.method) {
    case 'starting-cantrip':
      if (spell.level !== 0) errors.push('Only 0-level spells can be starting cantrips.')
      break
    case 'starting-free':
    case 'levelup-free': {
      const lvl = req.method === 'starting-free' ? 1 : req.freePickLevel
      if (!lvl) {
        errors.push('Choose which level-up this free spell comes from.')
        break
      }
      if (req.method === 'levelup-free' && lvl < 2) errors.push('Level-up picks start at level 2.')
      const status = freePickStatus(c, known, req.schoolOf).find((s) => s.grantedAt === lvl)
      if (!status) {
        errors.push(`You haven't reached caster level ${lvl}.`)
        break
      }
      if (status.remaining <= 0) errors.push(`No free picks left from level ${lvl}.`)
      else if (status.onlySchool && spell.school !== status.onlySchool) {
        errors.push(`One of the two free spells from level ${lvl} must be ${status.onlySchool}, your specialty.`)
      }
      if (lvl === 1 && spell.level !== 1) errors.push('Starting free spells must be 1st level.')
      else if (spell.level > status.maxSpellLevel) {
        errors.push(`A free pick from level ${lvl} can be at most spell level ${status.maxSpellLevel}.`)
      }
      if (spell.level === 0) warnings.push('Cantrips are already in your book for free.')
      break
    }
    case 'found':
      // The spell is in the book whether or not it can be cast yet, so there is no level limit.
      if (!req.book?.found) errors.push('Only a found spellbook comes with spells already in it.')
      break
    case 'copy':
      if (!known.some((k) => k.spellId === spell.id && !inThisBook(k))) errors.push(`${spell.name} isn't in another of your books to copy from.`)
      // A found book can hold spells that are still too high to learn.
      if (spell.level > castable) errors.push(tooHigh)
      break
    default:
      if (spell.level > castable) errors.push(tooHigh)
  }

  if (!meetsCastingMinimum(c, spell.level)) {
    warnings.push(`You need ${castingScoreName(c)} ${minIntForSpellLevel(spell.level)} to prepare this spell.`)
  }
  return check(errors, warnings)
}

/** Builds the book entry for a successful learn, with the default cost filled in. */
export function makeKnownSpell(
  spell: Spell,
  req: LearnRequest,
  extra?: { scrollCostGp?: number; copyFeeGp?: number },
): KnownSpell {
  const freePickLevel = req.method === 'starting-free' ? 1 : req.method === 'levelup-free' ? req.freePickLevel : undefined
  return {
    spellId: spell.id,
    spellLevel: spell.level,
    method: req.method,
    ...(freePickLevel ? { freePickLevel } : {}),
    ...(req.book ? { bookId: req.book.id } : {}),
    costGp: learnCost(spell.level, req.method, req.book),
    ...(req.method === 'scroll' && extra?.scrollCostGp !== undefined ? { scrollCostGp: Math.max(0, extra.scrollCostGp) } : {}),
    ...(req.method === 'other-book' && extra?.copyFeeGp !== undefined ? { copyFeeGp: Math.max(0, extra.copyFeeGp) } : {}),
  }
}
