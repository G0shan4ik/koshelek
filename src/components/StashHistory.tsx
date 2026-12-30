import { useState } from 'react'
import { useApp } from '../context/AppContext'
import { formatMoney, formatOrig } from '../lib/format'
import { StashMove } from '../lib/types'

export function StashHistory({ moves, currency }: { moves: StashMove[]; currency: string }) {
  const { deleteStashMove, cancelDebtEntry, stashes } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const remove = async (m: StashMove) => {
    const stash = stashes.find(s => s.id === m.stash_id)
    if (!stash || busy) return
    const deposit = m.type === 'in'
    const target = stash.kind === 'safe' ? 'сейф' : `копилку «${stash.name}»`
    const original = formatOrig(m.amount_orig ?? m.amount, m.currency || currency)
    const base = formatMoney(m.amount, currency)
    const question = deposit
      ? `Удалить пополнение на ${original}? В доступный баланс вернётся ${base}.`
      : `Удалить снятие на ${original}? Деньги вернутся в ${target}. Доступный баланс уменьшится на ${base}.`
    const details = [
      m.debt ? 'Отменить запись в разделе «Долги» и вернуть прежний остаток счёта?' : question,
      m.operation_id && deposit && 'Сам доход сохранится.',
      stash.status === 'closed' && 'Копилка снова откроется.',
      m.note === 'Копилка разбита' && 'Отдельный расход за разбитую копилку останется в истории расходов.'
    ].filter(Boolean).join('\n')
    if (!window.confirm(details)) return
    setBusy(true)
    setError('')
    try {
      if (m.debt) await cancelDebtEntry(m.id)
      else await deleteStashMove(m.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось удалить движение.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h3>История движений</h3>
      {error && <div role="alert" className="error">{error}</div>}
      {!moves.length && <p className="muted small">Пополнений и снятий пока нет.</p>}
      <div className="op-list">
        {moves.map(m => {
          const deposit = m.type === 'in'
          const code = m.currency || currency
          return (
            <div className="move-row" key={m.id}>
              <div className="piggy-title">
                <strong>{deposit ? 'Пополнение' : 'Снятие'}</strong>
                <span className="move-note">
                  <time dateTime={m.date}>{m.date.split('-').reverse().join('.')}</time>
                  {m.note && ` · ${m.note}`}
                </span>
              </div>
              <span className="op-amount-col">
                <span className={deposit ? 'green' : 'red'}>
                  {deposit ? '+' : '−'}{formatOrig(m.amount_orig ?? m.amount, code)}
                </span>
                {code !== currency && <span className="op-sub">≈ {formatMoney(m.amount, currency)}</span>}
              </span>
              <button
                type="button"
                className="move-delete"
                disabled={busy}
                aria-label={deposit ? 'Удалить пополнение' : 'Удалить снятие'}
                onClick={() => remove(m)}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
                </svg>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
