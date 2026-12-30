import { formatMoney, formatOrig } from '../lib/format'
import { StashMove } from '../lib/types'

export function StashHistory({ moves, currency }: { moves: StashMove[]; currency: string }) {
  return (
    <section className="card">
      <h3>История движений</h3>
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
            </div>
          )
        })}
      </div>
    </section>
  )
}
