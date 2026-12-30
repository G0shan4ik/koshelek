import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../context/AppContext'
import { formatMoney } from '../lib/format'
import { groupByCategory, movesNet, sumByType, totalBalance } from '../lib/stats'
import { Operation } from '../lib/types'
import { CategoryLegend, DonutChart } from './DonutChart'
import { PeriodPicker } from './PeriodPicker'
import { OperationRow } from './OperationRow'
import { Tab } from './BottomNav'
import { currentPeriod, Period } from '../lib/period'

interface Props {
  onAdd: () => void
  onEdit: (op: Operation) => void
  onNavigate: (tab: Tab) => void
}

function greeting(): string {
  const h = new Date().getHours()
  if (h < 6) return 'Доброй ночи'
  if (h < 12) return 'Доброе утро'
  if (h < 18) return 'Добрый день'
  return 'Добрый вечер'
}

export function Dashboard({ onAdd, onEdit, onNavigate }: Props) {
  const { operations, settings, stashMoves } = useApp()
  const [selected, setSelected] = useState<Period | null>(null)
  const [current, setCurrent] = useState(() => currentPeriod('month'))
  useEffect(() => {
    const refresh = () => {
      const now = currentPeriod('month')
      setCurrent(prev => now.value === prev.value ? prev : now)
    }
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const period = selected ?? current
  const month = period.value
  const cur = settings.currency

  const monthOps = useMemo(() => operations.filter(o => o.date.startsWith(month)), [operations, month])
  const income = sumByType(monthOps, 'income')
  const expense = sumByType(monthOps, 'expense')
  const available = useMemo(
    () => totalBalance(operations) - movesNet(stashMoves),
    [operations, stashMoves]
  )
  const expenseByCat = useMemo(
    () => groupByCategory(monthOps.filter(o => o.type === 'expense')),
    [monthOps]
  )
  const recent = operations.slice(0, 6)

  return (
    <div className="page">
      <header className="page-head">
        <div className="logo logo-small">₽</div>
        <div>
          <h1>Кошелёк</h1>
          <span className="sub">{greeting()}</span>
        </div>
      </header>

      <section className="card balance-card">
        <span className="balance-label">Доступный баланс</span>
        <span className="balance-value">{formatMoney(available, cur)}</span>
      </section>

      <PeriodPicker period={period} onChange={p => setSelected(p?.value === current.value ? null : p)} showKind={false} />

      <div className="stat-row">
        <div className="card stat-card">
          <span className="stat-label">Доходы</span>
          <span className="stat-value green">+{formatMoney(income, cur)}</span>
        </div>
        <div className="card stat-card">
          <span className="stat-label">Расходы</span>
          <span className="stat-value red">−{formatMoney(expense, cur)}</span>
        </div>
      </div>

      <section className="card">
        <h3>Расходы по категориям</h3>
        {expense > 0 ? (
          <>
            <DonutChart items={expenseByCat} centerLabel="расходы" centerValue={formatMoney(expense, cur)} />
            <CategoryLegend items={expenseByCat.slice(0, 5)} total={expense} currency={cur} />
          </>
        ) : (
          <div className="empty">
            <span>🌿</span>
            <p>В этом месяце расходов нет</p>
            <button className="btn btn-primary" onClick={onAdd}>
              Добавить операцию
            </button>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Последние операции</h3>
          <button className="link-btn" onClick={() => onNavigate('history')}>
            Все →
          </button>
        </div>
        {recent.length > 0 ? (
          <div className="op-list">
            {recent.map(op => (
              <OperationRow key={op.id} op={op} onClick={() => onEdit(op)} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <span>👋</span>
            <p>Пока пусто. Добавь первую операцию!</p>
          </div>
        )}
      </section>
    </div>
  )
}
