import { FormEvent, useState } from 'react'
import { useApp } from '../context/AppContext'
import { accountCents, Debt, DebtEntry, debtNote } from '../lib/debts'
import { CURRENCIES, formatMoney, formatOrig, todayISO } from '../lib/format'

const money = (cents: number, currency: string) => formatOrig(cents / 100, currency)
const dateText = (date: string) => date.split('-').reverse().join('.')
const decimal = (n: number) => String(n).replace('.', ',')
const cents = (text: string) => /^\d+([.,]\d{1,2})?$/.test(text.trim())
  ? Math.round(Number(text.replace(',', '.')) * 100) : 0

export function Debts() {
  const { debts, settings, rateFor, cancelDebtEntry } = useApp()
  const [dialog, setDialog] = useState<Debt | 'new' | null>(null)
  const [archive, setArchive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = debts.filter(d => d.left !== 0)
  const list = archive ? debts.filter(d => d.left === 0) : active
  const base = settings.currency
  const summary = (lent: boolean) => {
    const group = active.filter(d => (d.first.type === 'expense') === lent)
    const totals = new Map<string, number>()
    for (const { first, left } of group) {
      totals.set(first.currency, (totals.get(first.currency) ?? 0) + left)
    }
    const rates = group.map(({ first }) => rateFor(first.currency) ??
      (first.meta.base === base ? first.rate : null))
    const estimate = group.reduce((n, d, i) => n + d.left * (rates[i] ?? 0), 0) / 100
    const foreign = group.some(d => d.first.currency !== base)
    return (
      <div className="card stat-card debt-total">
        <span className="stat-label">{lent ? 'Мне должны' : 'Я должен'}</span>
        <span className={'stat-value ' + (lent ? 'green' : 'red')}>
          {rates.includes(null) ? 'Нет курса' : (foreign ? '≈ ' : '') + formatMoney(estimate, base)}
        </span>
        {foreign && <span className="small muted">{[...totals].map(([c, v]) => money(v, c)).join(' · ')}</span>}
      </div>
    )
  }
  const cancel = async (e: DebtEntry) => {
    if (busy || !window.confirm(`Отменить ${e.meta.parent ? 'возврат' : 'долг'} на ${formatOrig(e.amount_orig, e.currency)}? Остаток счёта «${e.meta.label}» будет пересчитан.`)) return
    setBusy(true)
    setError('')
    try {
      await cancelDebtEntry(e.id)
      setArchive(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отменить запись.')
    } finally { setBusy(false) }
  }
  return (
    <>
      <div className="stat-row">{summary(true)}{summary(false)}</div>
      <button className="btn btn-primary wide" onClick={() => setDialog('new')}>+ Новый долг</button>
      <div className="segmented period-seg">
        <button className={!archive ? 'active' : ''} onClick={() => setArchive(false)}>Активные · {active.length}</button>
        <button className={archive ? 'active' : ''} onClick={() => setArchive(true)}>Закрытые · {debts.length - active.length}</button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {!list.length && <div className="card empty">
        <span>{archive ? '✓' : '🤝'}</span>
        <p>{archive ? 'Здесь появятся погашенные долги.' : 'Активных долгов нет. Запиши, кому ты дал деньги или у кого занял.'}</p>
      </div>}
      {list.map(d => {
        const { first, payments, left } = d
        const lent = first.type === 'expense'
        const cur = first.currency
        return (
          <section className="card debt-card" key={first.id}>
            <div className="debt-head">
              <div>
                <span className="muted small">{lent ? 'Мне должен' : 'Я должен'}</span>
                <strong>{first.meta.person}</strong>
              </div>
              <strong className={lent ? 'green' : 'red'}>{archive ? 'Погашен' : money(left, cur)}</strong>
            </div>
            <div className="small muted">{dateText(first.date)} · {first.meta.label} · {money(first.meta.credit, cur)}</div>
            {first.meta.comment && <p className="small">{first.meta.comment}</p>}
            {payments.length > 0 && <div className="goal-bar">
              <div className="goal-fill" style={{ width: Math.min(100, 100 * (1 - left / first.meta.credit)) + '%', background: 'var(--accent2)' }} />
            </div>}
            <details>
              <summary>История · {payments.length + 1}</summary>
              {[...payments, first].map(e => (
                <div className="debt-event" key={e.id}>
                  <div className="debt-head">
                    <strong>{e.meta.parent ? 'Возврат' : lent ? 'Дал в долг' : 'Взял в долг'}</strong>
                    <b>{formatOrig(e.amount_orig, e.currency)}</b>
                  </div>
                  <div className="muted small">{dateText(e.date)} · {e.meta.label}</div>
                  {e.currency !== e.meta.base && <div className="muted small">
                    {formatMoney(e.amount, e.meta.base)} · курс {decimal(e.rate)}
                  </div>}
                  {e.currency !== cur && <div className="small">В счёт долга {money(e.meta.credit, cur)}</div>}
                  {e.meta.parent && e.meta.comment && <div className="small">{e.meta.comment}</div>}
                  {(e.meta.parent || !payments.length) && <button className="link-btn" disabled={busy}
                    onClick={() => cancel(e)}>{e.meta.parent ? 'Отменить возврат' : 'Удалить долг'}</button>}
                </div>
              ))}
            </details>
            {left > 0 && <button className="btn btn-secondary wide" onClick={() => setDialog(d)}>
              {lent ? 'Мне вернули' : 'Вернуть долг'}
            </button>}
          </section>
        )
      })}
      {dialog && <DebtForm debt={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)}
        onSaved={() => { setDialog(null); setArchive(false); setError('') }} />}
    </>
  )
}

function DebtForm({ debt, onClose, onSaved }: { debt: Debt | null; onClose: () => void; onSaved: () => void }) {
  const { settings, stashes, stashMoves, available, rateFor, addOperation } = useApp()
  const base = settings.currency
  const accounts = stashes.filter(s => s.status !== 'closed')
  const first = debt?.first
  const [lent, setLent] = useState(first ? first.type === 'expense' : true)
  const [person, setPerson] = useState(first?.meta.person ?? '')
  const [account, setAccount] = useState(accounts.find(s => s.id === first?.meta.account)?.id ?? '')
  const [currency, setCurrency] = useState(first?.currency ?? base)
  const [amount, setAmount] = useState('')
  const [manual, setManual] = useState<string | null>(null)
  const [creditText, setCreditText] = useState('')
  const [date, setDate] = useState(todayISO())
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const outgoing = debt ? !lent : lent
  const target = accounts.find(s => s.id === account)
  const safe = target?.kind === 'safe'
  const have = accountCents(target, currency, stashMoves, available)
  const options = [...new Set([base, ...settings.currencies, ...CURRENCIES.map(c => c.code),
    ...stashMoves.filter(m => m.stash_id === account).map(m => m.currency), currency])]
  const auto = rateFor(currency)
  const rateText = manual ?? (auto ? decimal(auto) : '')
  const rate = currency === base ? 1 : Number(rateText.replace(',', '.'))
  const original = cents(amount)
  const converted = Math.round(original * rate)
  const cross = first && first.currency !== currency
  const credit = cross ? cents(creditText) : original
  const needed = safe ? original : converted
  const haveLabel = money(have, safe ? currency : base)
  const validRate = /^\d+([.,]\d{1,6})?$/.test(rateText) && rate > 0 && rate < 1e8
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!person.trim()) return setError('Укажи имя.')
    if (!original || original >= 1e14) return setError('Введи положительную сумму с точностью до сотых.')
    if (!validRate || converted < 1 || converted >= 1e14) return setError('Проверь сумму и курс (до 6 знаков после запятой).')
    if (debt && (!credit || credit > debt.left)) return setError('Возврат должен быть больше нуля и не превышать остаток долга.')
    if (account && !target) return setError('Выбери доступный счёт.')
    if (outgoing && needed > have) return setError('Недостаточно средств. Доступно ' + haveLabel)
    if (first && date < first.date) return setError('Возврат не может быть раньше займа.')
    setBusy(true)
    try {
      await addOperation({
        type: outgoing ? 'expense' : 'income', amount: converted / 100, amount_orig: original / 100,
        rate, currency, date, category_id: null,
        note: debtNote({ person: person.trim(), account, label: safe ? 'Сейф' : target?.name ?? 'Баланс',
          base, parent: first?.id ?? null, credit, comment: comment.trim() })
      })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить долг.')
      setBusy(false)
    }
  }
  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div className="modal-sheet debt-form" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{debt ? 'Возврат долга' : 'Новый долг'}</h2>
          <button className="icon-btn" disabled={busy} onClick={onClose} aria-label="Закрыть">✕</button>
        </div>
        <form onSubmit={save}>
          {debt ? <div className="debt-head"><strong>{person}</strong>
            <span>Осталось {money(debt.left, debt.first.currency)}</span></div> : <>
            <div className="type-toggle">
              <button type="button" className={lent ? 'active income-active' : ''} onClick={() => setLent(true)}>Дал в долг</button>
              <button type="button" className={!lent ? 'active expense-active' : ''} onClick={() => setLent(false)}>Взял в долг</button>
            </div>
            <label className="field-label" htmlFor="person">{lent ? 'Кому дал' : 'У кого взял'}</label>
            <input id="person" className="input" value={person} onChange={e => setPerson(e.target.value)}
              placeholder="Имя" maxLength={70} required />
          </>}
          <label className="field-label" htmlFor="account">{outgoing ? 'Откуда списать' : 'Куда зачислить'}</label>
          <select className="input" id="account" value={account} onChange={e => setAccount(e.target.value)}>
            <option value="">Текущий баланс</option>
            {accounts.map(s => <option key={s.id} value={s.id}>{s.kind === 'safe' ? 'Сейф' : s.name}</option>)}
          </select>
          <div className="debt-fields">
            <div>
              <label className="field-label" htmlFor="debt-sum">Сумма</label>
              <input id="debt-sum" className="input" inputMode="decimal" placeholder="0" required
                value={amount} onChange={e => setAmount(e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="debt-cur">Валюта</label>
              <select id="debt-cur" className="input" value={currency} onChange={e => {
                setCurrency(e.target.value); setManual(null); setCreditText(''); setAmount(''); setError('')
              }}>
                {options.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>
          {currency !== base && <>
            <label className="field-label" htmlFor="debt-rate">Курс, {base} за 1 {currency}</label>
            <input className="input" id="debt-rate" inputMode="decimal" required value={rateText}
              onChange={e => setManual(e.target.value)} placeholder="Укажи курс" />
            {validRate && original > 0 && <div className="muted small">≈ {money(converted, base)}</div>}
          </>}
          {outgoing && <div className="small muted debt-hint">Доступно {haveLabel}</div>}
          {cross && <><label className="field-label" htmlFor="credit">Сколько долга погашено, {first.currency}</label>
            <input className="input" id="credit" inputMode="decimal" required value={creditText}
              placeholder="По договорённости" onChange={e => setCreditText(e.target.value)} /></>}
          {debt && <div className="debt-head">
            <button type="button" className="link-btn" onClick={() => {
              if (cross) setCreditText(decimal(debt.left / 100))
              else setAmount(decimal(debt.left / 100))
            }}>Погасить всё</button>
            {credit > 0 && credit <= debt.left && <span className="muted small">Останется {money(debt.left - credit, debt.first.currency)}</span>}
          </div>}
          <label className="field-label" htmlFor="debt-date">Дата</label>
          <input className="input" id="debt-date" type="date" min={first?.date} max={todayISO()} required value={date}
            onChange={e => setDate(e.target.value)} />
          <label className="field-label" htmlFor="debt-comment">Заметка</label>
          <input className="input" id="debt-comment" placeholder="Необязательно" maxLength={200} value={comment}
            onChange={e => setComment(e.target.value)} />
          {error && <div className="error" role="alert">{error}</div>}
          <div className="sheet-actions"><button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Сохраняю…' : debt ? 'Записать возврат' : 'Сохранить долг'}
          </button></div>
        </form>
      </div>
    </div>
  )
}
