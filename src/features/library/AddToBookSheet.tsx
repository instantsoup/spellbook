import { useMemo, useState } from 'react'
import { ordinal } from '../../components/schools'
import { Sheet } from '../../components/Sheet'
import { Button, Field, inputClass, Messages } from '../../components/ui'
import { learnSpells } from '../../data/characters'
import type { CharacterRecord, KnownSpellRecord } from '../../data/db'
import { useBooks } from '../../data/hooks'
import { loadSelectedBook, pickBook } from '../../data/selectedBook'
import type { Spell } from '../../data/spell-schema'
import { canLearn, casterLevel, copyFee, freePickStatus, learnCost, maxSpellLevel, scrollPrice, type AcquisitionMethod, type LearnRequest, type SchoolOf } from '../../rules'

type Choice = 'free' | Extract<AcquisitionMethod, 'scroll' | 'other-book' | 'copy' | 'found'>

const PAID: { value: Choice; label: string }[] = [
  { value: 'scroll', label: 'From a scroll' },
  { value: 'other-book', label: "From another wizard's book" },
]

export function AddToBookSheet({
  character,
  spell,
  known,
  schoolOf,
  onClose,
  onAdded,
}: {
  character: CharacterRecord
  spell: Spell
  known: KnownSpellRecord[]
  schoolOf: SchoolOf
  onClose: () => void
  onAdded: (message: string) => void
}) {
  // Free picks this spell could use. Prefer the lowest granting level that fits,
  // keeping higher-level picks for higher-level spells.
  const freeOptions = useMemo(
    () =>
      freePickStatus(character, known, schoolOf).filter(
        (s) => s.remaining > 0 && (s.grantedAt === 1 ? spell.level === 1 : spell.level <= s.maxSpellLevel),
      ),
    [character, known, schoolOf, spell.level],
  )
  const canUseFree = spell.level > 0 && freeOptions.length > 0
  // A specialist's last pick from a level may have to be from the specialty school.
  const usable = freeOptions.find((s) => !s.onlySchool || s.onlySchool === spell.school)
  const books = useBooks(character.id) ?? []
  // Default to the book open on the Book page, but never one that already has this spell.
  // A spell too high to learn yet can only be one that came in a found book.
  const tooHigh = spell.level > maxSpellLevel(casterLevel(character))
  const freeBooks = books.filter((b) => (!tooHigh || b.found) && !known.some((k) => k.spellId === spell.id && k.bookId === b.id))
  const [bookId, setBookId] = useState<string>()
  const book = pickBook(freeBooks, bookId ?? loadSelectedBook(character.id))
  const inOtherBook = known.some((k) => k.spellId === spell.id)
  // Until the player picks, a found book's spells are taken to be the ones it came with.
  const [picked, setChoice] = useState<Choice>()
  const choice: Choice = picked ?? (book?.found ? 'found' : canUseFree && usable ? 'free' : 'scroll')
  const [freeLevel, setFreeLevel] = useState((usable ?? freeOptions[0])?.grantedAt)
  // What the scroll or the other wizard's fee cost, as typed. Each starts at the usual price;
  // 0 for a scroll found as loot or a friendly trade.
  const [prices, setPrices] = useState({ scroll: String(scrollPrice(spell.level)), 'other-book': String(copyFee(spell.level)) })
  const priced = choice === 'scroll' || choice === 'other-book' ? choice : undefined
  const [busy, setBusy] = useState(false)
  const [saveErrors, setSaveErrors] = useState<string[]>([])

  const req: LearnRequest = {
    ...(choice === 'free' ? { method: freeLevel === 1 ? 'starting-free' : 'levelup-free', freePickLevel: freeLevel, schoolOf } : { method: choice }),
    book,
  }
  const cost = learnCost(spell.level, req.method, book)
  const typed = priced ? prices[priced] : '0'
  const price = Number(typed)
  const priceValid = typed.trim() !== '' && Number.isFinite(price) && price >= 0
  const total = cost + (priceValid ? price : 0)
  const result = canLearn(character, spell, known, req)
  const priceErrors = priceValid
    ? []
    : [priced === 'scroll' ? 'Enter what the scroll cost (0 if you found it).' : 'Enter the fee (0 if they let you copy for free).']

  const add = async () => {
    setBusy(true)
    const r = await learnSpells(character, [
      { spell, req, ...(priced === 'scroll' ? { scrollCostGp: price } : priced ? { copyFeeGp: price } : {}) },
    ])
    setBusy(false)
    if (!r.ok) return setSaveErrors(r.errors)
    onAdded(`${spell.name} added${total ? ` · ${total.toLocaleString()} gp` : ' · free'}`)
  }

  return (
    <Sheet title={`Add ${spell.name}`} onClose={onClose}>
      <p className="-mt-2 mb-4 text-sm text-ink/70">
        {spell.school} · {spell.level === 0 ? '0-level' : `${ordinal(spell.level)}-level`}
      </p>

      {books.length > 1 && (
        <div className="mb-4">
          <Field label="Which book">
            <select className={inputClass} value={book?.id} onChange={(e) => {
                setBookId(e.target.value)
                if (freeBooks.find((b) => b.id === e.target.value)?.found !== book?.found) setChoice(undefined)
              }}
            >
              {freeBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.boccobs ? " (Boccob's: no scribing cost)" : ''}
                  {b.found ? ' (found)' : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <fieldset className="mb-4 space-y-2">
        <legend className="mb-2 text-sm font-semibold text-ink/80">How did you learn it?</legend>
        {book?.found && <Option checked={choice === 'found'} onSelect={() => setChoice('found')} label="It was already in this book (free)" />}
        {!tooHigh && inOtherBook && <Option checked={choice === 'copy'} onSelect={() => setChoice('copy')} label="Copy from your other book (half cost)" />}
        {canUseFree && (
          <Option checked={choice === 'free'} onSelect={() => setChoice('free')} label={`Free spell from leveling up${usable ? '' : ` (${character.specialty} only)`}`}>
            {choice === 'free' && (
              <select
                aria-label="Which level's free pick"
                className={`${inputClass} mt-2`}
                value={freeLevel}
                onChange={(e) => setFreeLevel(Number(e.target.value))}
              >
                {freeOptions.map((s) => (
                  <option key={s.grantedAt} value={s.grantedAt}>
                    {s.grantedAt === 1 ? 'Starting spell (1st level)' : `Level ${s.grantedAt} pick`} · {s.remaining} left{s.onlySchool ? ` · ${s.onlySchool} only` : ''}
                  </option>
                ))}
              </select>
            )}
          </Option>
        )}
        {!tooHigh && PAID.map((p) => (
          <Option key={p.value} checked={choice === p.value} onSelect={() => setChoice(p.value)} label={p.label} />
        ))}
      </fieldset>

      {choice !== 'free' && choice !== 'found' && (
        <p className="mb-4 text-sm">
          <span className="font-semibold text-ink/80">Scribing cost: </span>
          <span className="font-display text-lg text-leather">{cost.toLocaleString()} gp</span>
          <span className="text-ink/60">
            {book?.boccobs ? " (Boccob's blessed book)" : choice === 'copy' ? ' (50 gp × spell level)' : ' (100 gp × spell level)'}
          </span>
        </p>
      )}
      {priced && (
        <div className="mb-4">
          <Field label={priced === 'scroll' ? 'What the scroll cost (gp)' : "The other wizard's fee (gp)"}>
            <input
              className={inputClass}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={prices[priced]}
              onChange={(e) => setPrices({ ...prices, [priced]: e.target.value })}
            />
          </Field>
          <p className="mt-1 text-xs text-ink/60">
            {priced === 'scroll'
              ? `Standard price ${scrollPrice(spell.level).toLocaleString()} gp (25 gp × spell level × caster level). Copying uses the scroll up. Enter 0 if you found it.`
              : `Usually ${copyFee(spell.level).toLocaleString()} gp (50 gp × spell level). Some wizards charge more. Enter 0 if they let you copy for free.`}
          </p>
          <p className="mt-2 text-sm">
            <span className="font-semibold text-ink/80">Total: </span>
            <span className="font-display text-lg text-leather">{total.toLocaleString()} gp</span>
          </p>
        </div>
      )}
      <div className="mt-4 space-y-3">
        <Messages errors={[...result.errors, ...priceErrors, ...saveErrors]} warnings={result.warnings} />
        <Button className="w-full" disabled={!result.ok || priceErrors.length > 0 || busy} onClick={add}>
          Add to book{choice === 'free' || choice === 'found' ? ' · free' : ` · ${total.toLocaleString()} gp`}
        </Button>
      </div>
    </Sheet>
  )
}

function Option({ checked, onSelect, label, children }: { checked: boolean; onSelect: () => void; label: string; children?: React.ReactNode }) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${checked ? 'border-leather bg-surface/60' : 'border-ink/20'}`}>
      <label className="flex min-h-9 items-center gap-3">
        <input type="radio" name="method" checked={checked} onChange={onSelect} className="size-5 accent-[var(--color-leather)]" />
        <span>{label}</span>
      </label>
      {children}
    </div>
  )
}
