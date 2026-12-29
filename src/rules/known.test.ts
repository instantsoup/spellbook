import { describe, expect, it } from 'vitest'
import { evoker5, generalist1, S } from './fixtures'
import {
  bookCapacity,
  canLearn,
  pagesLeft,
  freePicksGranted,
  freePickStatus,
  learnCost,
  makeKnownSpell,
  startingCantrips,
  scrollPrice,
  entryCost,
  copyFee,
} from '.'
import type { KnownSpell } from './types'

const k = (spellId: string, spellLevel: number, extra: Partial<KnownSpell> = {}): KnownSpell => ({
  spellId,
  spellLevel,
  method: 'scroll',
  costGp: 0,
  ...extra,
})

describe('free picks', () => {
  it('starts with 3 + Int mod, then 2 per level', () => {
    expect([...freePicksGranted(generalist1)]).toEqual([[1, 6]])
    const g = freePicksGranted(evoker5)
    expect(g.get(1)).toBe(7)
    expect(g.get(5)).toBe(2)
    expect([...g.values()].reduce((a, b) => a + b)).toBe(7 + 2 * 4)
  })
  it('uses the Int mod from 1st level, not current Int', () => {
    const smarter = { ...evoker5, int: { base: 22, enhancement: 0, inherent: 0 } }
    expect(freePicksGranted(smarter).get(1)).toBe(7)
  })
  it('counts used picks per granting level', () => {
    const known = [
      k('magic-missile', 1, { method: 'starting-free', freePickLevel: 1 }),
      k('scorching-ray', 2, { method: 'levelup-free', freePickLevel: 3 }),
      k('fireball', 3, { method: 'scroll' }), // paid, doesn't use a pick
    ]
    const status = freePickStatus(evoker5, known)
    expect(status.find((s) => s.grantedAt === 1)).toMatchObject({ used: 1, remaining: 6, maxSpellLevel: 1 })
    expect(status.find((s) => s.grantedAt === 3)).toMatchObject({ used: 1, remaining: 1, maxSpellLevel: 2 })
    expect(status.reduce((n, s) => n + s.remaining, 0)).toBe(15 - 2)
  })
})

describe('canLearn', () => {
  it('checks the named book: its own duplicates and the pages it has left', () => {
    const start = { id: 'start' }
    const full = { id: 'full' }
    const known = [k('fireball', 3, { bookId: 'start' }), ...Array.from({ length: 33 }, (_, i) => k(`f${i}`, 3, { bookId: 'full' }))]
    expect(pagesLeft(full, known)).toBe(1)
    expect(pagesLeft({ id: 'full', boccobs: true }, known)).toBe(901)
    expect(canLearn(evoker5, S.fireball, known, { method: 'scroll', book: start }).errors).toContain('Fireball is already in this book.')
    expect(canLearn(evoker5, S.haste, known, { method: 'scroll', book: full }).errors).toContain('Not enough pages: Haste needs 3, and this book has 1 left.')
    expect(canLearn(evoker5, S.haste, known, { method: 'scroll', book: { id: 'empty' } }).ok).toBe(true)
    expect(makeKnownSpell(S.haste, { method: 'scroll', book: { id: 'b', boccobs: true } })).toMatchObject({ bookId: 'b', costGp: 0 })
  })
  it('allows a paid spell from a scroll', () => {
    expect(canLearn(evoker5, S.fireball, [], { method: 'scroll' })).toMatchObject({ ok: true, warnings: [] })
  })
  it('blocks prohibited schools and duplicates', () => {
    expect(canLearn(evoker5, S.sleep, [], { method: 'scroll' }).ok).toBe(false)
    expect(canLearn(evoker5, S.fireball, [k('fireball', 3)], { method: 'scroll' }).ok).toBe(false)
  })
  it('cannot learn spells above the castable level', () => {
    const r = canLearn(evoker5, S.coneOfCold, [], { method: 'scroll' })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toMatch(/up to level 3/)
  })
  it('a found book comes with spells of any level, free; other books do not', () => {
    const found = { id: 'loot', found: true }
    expect(canLearn(evoker5, S.coneOfCold, [], { method: 'found', book: found }).ok).toBe(true)
    expect(makeKnownSpell(S.coneOfCold, { method: 'found', book: found })).toMatchObject({ bookId: 'loot', method: 'found', costGp: 0 })
    expect(canLearn(evoker5, S.fireball, [], { method: 'found', book: { id: 'b' } }).errors).toEqual(['Only a found spellbook comes with spells already in it.'])
    expect(canLearn(evoker5, S.fireball, [], { method: 'found' }).ok).toBe(false)
    // Writing something new in it is ordinary scribing.
    expect(canLearn(evoker5, S.coneOfCold, [], { method: 'scroll', book: found }).ok).toBe(false)
    expect(makeKnownSpell(S.fireball, { method: 'scroll', book: found }).costGp).toBe(300)
  })
  it('copies out of a found book like any of your own, but only spells you can learn', () => {
    const known = [k('fireball', 3, { bookId: 'loot', method: 'found' }), k('cone-of-cold', 5, { bookId: 'loot', method: 'found' })]
    expect(canLearn(evoker5, S.fireball, known, { method: 'copy', book: { id: 'b' } }).ok).toBe(true)
    expect(canLearn(evoker5, S.coneOfCold, known, { method: 'copy', book: { id: 'b' } }).errors[0]).toMatch(/up to level 3/)
  })
  it('starting free picks must be 1st level', () => {
    expect(canLearn(generalist1, S.magicMissile, [], { method: 'starting-free' }).ok).toBe(true)
    expect(canLearn(generalist1, S.scorchingRay, [], { method: 'starting-free' }).ok).toBe(false)
  })
  it('level-up picks are limited to what that wizard level can cast', () => {
    expect(canLearn(evoker5, S.fireball, [], { method: 'levelup-free', freePickLevel: 5 }).ok).toBe(true)
    expect(canLearn(evoker5, S.fireball, [], { method: 'levelup-free', freePickLevel: 4 }).ok).toBe(false)
    expect(canLearn(evoker5, S.scorchingRay, [], { method: 'levelup-free', freePickLevel: 3 }).ok).toBe(true)
  })
  it('level-up picks need a reached level with picks remaining', () => {
    expect(canLearn(evoker5, S.haste, [], { method: 'levelup-free' }).ok).toBe(false)
    expect(canLearn(evoker5, S.haste, [], { method: 'levelup-free', freePickLevel: 6 }).ok).toBe(false)
    const used = [
      k('magic-missile', 1, { method: 'levelup-free', freePickLevel: 5 }),
      k('mage-armor', 1, { method: 'levelup-free', freePickLevel: 5 }),
    ]
    expect(canLearn(evoker5, S.haste, used, { method: 'levelup-free', freePickLevel: 5 }).ok).toBe(false)
  })
  describe("a specialist's level-up picks", () => {
    const schoolOf = (id: string) => Object.values(S).find((s) => s.id === id)?.school
    const pick = (id: string, freePickLevel = 5) => k(id, 1, { method: 'levelup-free', freePickLevel })
    const req = { method: 'levelup-free' as const, freePickLevel: 5, schoolOf }

    it('needs one of the two from the specialty school (PH p. 179)', () => {
      expect(canLearn(evoker5, S.haste, [], req).ok).toBe(true)
      const r = canLearn(evoker5, S.haste, [pick('mage-armor')], req)
      expect(r.errors).toEqual(['One of the two free spells from level 5 must be Evocation, your specialty.'])
      expect(canLearn(evoker5, S.fireball, [pick('mage-armor')], req).ok).toBe(true)
      expect(canLearn(evoker5, S.haste, [pick('magic-missile')], req).ok).toBe(true)
      expect(canLearn(evoker5, S.fireball, [pick('magic-missile')], req).ok).toBe(true)
    })
    it('counts each level on its own, and only free picks', () => {
      expect(canLearn(evoker5, S.haste, [pick('mage-armor', 4), k('identify', 1)], req).ok).toBe(true)
    })
    it('leaves starting picks, generalists and spells no longer in the app alone', () => {
      const starting = ['identify', 'a', 'b', 'c', 'd', 'e'].map((id) => k(id, 1, { method: 'starting-free', freePickLevel: 1 }))
      expect(canLearn(evoker5, S.mageArmor, starting, { method: 'starting-free', schoolOf: () => 'Divination' }).ok).toBe(true)
      expect(canLearn({ ...evoker5, specialty: undefined, prohibited: [] }, S.haste, [pick('mage-armor')], req).ok).toBe(true)
      expect(canLearn(evoker5, S.haste, [pick('gone')], req).ok).toBe(true)
    })
    it('reports the school still owed, and none once both picks are used', () => {
      const at5 = (known: KnownSpell[]) => freePickStatus(evoker5, known, schoolOf).find((s) => s.grantedAt === 5)
      expect(at5([])?.onlySchool).toBeUndefined()
      expect(at5([pick('mage-armor')])).toMatchObject({ remaining: 1, onlySchool: 'Evocation' })
      expect(at5([pick('mage-armor'), pick('identify')])?.onlySchool).toBeUndefined() // from before the rule
    })
  })
  it('warns when Int is too low to ever prepare the spell', () => {
    const lowInt = { ...evoker5, int: { base: 12, enhancement: 0, inherent: 0 } }
    const r = canLearn(lowInt, S.fireball, [], { method: 'scroll' })
    expect(r.ok).toBe(true)
    expect(r.warnings).toEqual(['You need Int 13 to prepare this spell.'])
  })
})

describe('costs', () => {
  it('100 gp per spell level, cantrips count as 1, free methods cost 0', () => {
    expect(learnCost(3, 'scroll')).toBe(300)
    expect(learnCost(0, 'other-book')).toBe(100)
    expect(learnCost(4, 'research')).toBe(400)
    expect(learnCost(5, 'levelup-free')).toBe(0)
    expect(learnCost(1, 'starting-free')).toBe(0)
  })
  it('makeKnownSpell fills in the fixed cost', () => {
    expect(makeKnownSpell(S.fireball, { method: 'scroll' })).toEqual({
      spellId: 'fireball',
      spellLevel: 3,
      method: 'scroll',
      costGp: 300,
    })
    expect(makeKnownSpell(S.haste, { method: 'levelup-free', freePickLevel: 5 })).toMatchObject({
      costGp: 0,
      freePickLevel: 5,
    })
  })
  it('counts a scroll in what an entry cost', () => {
    expect(entryCost(k('a', 3, { costGp: 300 }))).toBe(300)
    expect(entryCost(k('a', 3, { method: 'scroll', costGp: 300, scrollCostGp: 375 }))).toBe(675)
  })
  it("adds another wizard's copying fee: usually 50 gp x spell level (PH p. 179)", () => {
    expect([0, 1, 3, 9].map(copyFee)).toEqual([0, 50, 150, 450])
    const paid = makeKnownSpell(S.fireball, { method: 'other-book' }, { copyFeeGp: 150 })
    expect(paid).toMatchObject({ costGp: 300, copyFeeGp: 150 })
    expect(entryCost(paid)).toBe(450)
    expect(makeKnownSpell(S.fireball, { method: 'copy' }, { copyFeeGp: 150 })).not.toHaveProperty('copyFeeGp')
    // A Boccob's blessed book saves the writing, not the fee.
    expect(entryCost(makeKnownSpell(S.fireball, { method: 'other-book', book: { id: 'b', boccobs: true } }, { copyFeeGp: 150 }))).toBe(150)
  })
  it("gives a Boccob's blessed book 1000 pages", () => {
    expect(bookCapacity({})).toBe(100)
    expect(bookCapacity({ boccobs: true })).toBe(1000)
  })
  it('prices scrolls at the lowest caster level (DMG)', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(scrollPrice)).toEqual([12.5, 25, 150, 375, 700, 1125, 1650, 2275, 3000, 3825])
  })
  it('records a scroll price only for spells copied from a scroll', () => {
    expect(makeKnownSpell(S.fireball, { method: 'scroll' }, { scrollCostGp: 375 })).toMatchObject({ costGp: 300, scrollCostGp: 375 })
    expect(makeKnownSpell(S.fireball, { method: 'research' }, { scrollCostGp: 375 })).not.toHaveProperty('scrollCostGp')
    expect(entryCost(makeKnownSpell(S.fireball, { method: 'scroll' }, { scrollCostGp: 0 }))).toBe(300)
  })
})

describe('startingCantrips', () => {
  it('includes cantrips from every book ("all 0-level wizard spells")', () => {
    const other = { ...S.rayOfFrost, id: 'other-cantrip', source: 'Spell Compendium' }
    expect(startingCantrips(generalist1, [...Object.values(S), other]).map((s) => s.id)).toContain('other-cantrip')
  })
  it('includes every core cantrip except prohibited schools', () => {
    const all = Object.values(S)
    expect(startingCantrips(generalist1, all).map((s) => s.id)).toEqual(['detect-magic', 'daze', 'ray-of-frost'])
    expect(startingCantrips(evoker5, all).map((s) => s.id)).toEqual(['detect-magic', 'ray-of-frost'])
  })
})

describe('spellbook costs', () => {
  it('copying from your own book costs half; a Boccob\'s blessed book costs nothing', () => {
    expect(learnCost(3, 'copy')).toBe(150)
    expect(learnCost(0, 'copy')).toBe(50)
    expect(learnCost(3, 'scroll', { boccobs: true })).toBe(0)
    expect(learnCost(3, 'copy', { boccobs: true })).toBe(0)
  })
})
