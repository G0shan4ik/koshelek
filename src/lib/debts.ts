import { Operation, Stash, StashMove } from './types'
import { movesNet, sortByDateDesc, totalBalance } from './stats'

// Один платёж — одна запись operations. Движение счёта вычисляется из неё,
// чтобы долг и остаток не разошлись при обрыве связи между двумя запросами.
const prefix = 'koshelek:debt:v1:'
export interface DebtMeta {
  person: string
  account: string
  label: string
  base: string
  parent: string | null
  credit: number // погашено в сотых долях валюты первоначального займа
  comment: string
}

export type DebtEntry = Operation & { meta: DebtMeta }
export interface Debt {
  first: DebtEntry
  payments: DebtEntry[]
  left: number
}

export function debtNote(meta: DebtMeta) {
  return prefix + JSON.stringify(meta)
}

function readMeta(op: Operation): DebtMeta | null {
  if (!op.note?.startsWith(prefix) || op.category_id) return null
  try {
    const m = JSON.parse(op.note.slice(prefix.length))
    if (['person', 'account', 'label', 'base', 'comment'].every(k => typeof m[k] === 'string') &&
        (m.parent === null || typeof m.parent === 'string') &&
        Number.isSafeInteger(m.credit) && m.credit > 0) return m
  } catch { /* Обычную заметку оставляем в истории. */ }
  return null
}

export function ledger(rows: Operation[], moves: StashMove[], stashes: Stash[]) {
  const operations: Operation[] = []
  const entries: DebtEntry[] = []
  const linked: StashMove[] = []
  const payments = new Map<string, DebtEntry[]>()
  for (const op of rows) {
    const meta = readMeta(op)
    if (!meta) {
      operations.push(op)
      continue
    }
    const entry = { ...op, meta }
    entries.push(entry)
    if (meta.parent) {
      const list = payments.get(meta.parent) ?? []
      list.push(entry)
      payments.set(meta.parent, list)
    }
    if (meta.account && stashes.some(s => s.id === meta.account)) {
      const incoming = op.type === 'income'
      const action = meta.parent ? (incoming ? 'Мне вернули' : 'Я вернул') : (incoming ? 'Взял в долг' : 'Дал в долг')
      linked.push({
        ...op, type: incoming ? 'in' : 'out', stash_id: meta.account,
        operation_id: null, debt: true, note: action + ' · ' + meta.person
      })
    }
  }
  const debts = entries.filter(e => !e.meta.parent).map(first => {
    const list = payments.get(first.id) ?? []
    return { first, payments: list, left: first.meta.credit - list.reduce((sum, e) => sum + e.meta.credit, 0) }
  })
  const stashMoves = sortByDateDesc([...moves, ...linked])
  const available = Math.round((totalBalance(rows) - movesNet(stashMoves)) * 100) / 100
  return { operations, debts, stashMoves, available }
}

export function accountCents(stash: Stash | undefined, currency: string, moves: StashMove[], available: number) {
  if (!stash) return Math.round(available * 100)
  return moves.reduce((sum, m) => {
    if (m.stash_id !== stash.id || (stash.kind === 'safe' && m.currency !== currency)) return sum
    const amount = stash.kind === 'safe' ? m.amount_orig : m.amount
    return sum + (m.type === 'in' ? 1 : -1) * Math.round(amount * 100)
  }, 0)
}
