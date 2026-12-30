import { FormEvent, useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { formatMoney, formatOrig, todayISO } from '../lib/format'
import { Operation, OperationType } from '../lib/types'

export function OperationModal({ operation, onClose }: { operation: Operation | null; onClose: () => void }) {
  const { categories, addOperation, updateOperation, deleteOperation, stashes, addStashMove, settings, rateFor } =
    useApp()
  const [type, setType] = useState<OperationType>(operation?.type ?? 'expense')
  const [currency, setCurrency] = useState(operation?.currency ?? settings.currency)
  const [rateStr, setRateStr] = useState('')
  const [amount, setAmount] = useState(operation ? String(operation.amount_orig ?? operation.amount).replace('.', ',') : '')
  const [categoryId, setCategoryId] = useState<string | null>(operation?.category_id ?? null)
  const [date, setDate] = useState(operation?.date ?? todayISO())
  const [note, setNote] = useState(operation?.note ?? '')
  const [fullTarget, setFullTarget] = useState<string | null>(null)
  const [sideAmounts, setSideAmounts] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const cats = categories.filter(c => c.type === type)
  const safe = stashes.find(s => s.kind === 'safe')
  const piggies = stashes.filter(s => s.kind === 'piggy' && (s.status ?? 'open') === 'open')
  const targets = safe ? [safe, ...piggies] : piggies
  const sideValue = (id: string) => {
    if (fullTarget) return id === fullTarget ? amount : ''
    return sideAmounts[id] ?? ''
  }
  const isForeign = currency !== settings.currency
  const currencyOptions = [...new Set([settings.currency, ...settings.currencies, currency])]

  useEffect(() => {
    if (currency === settings.currency) {
      setRateStr('')
      return
    }
    if (operation && operation.currency === currency) {
      setRateStr(String(operation.rate).replace('.', ','))
      return
    }
    const auto = rateFor(currency)
    setRateStr(auto !== null ? String(auto).replace('.', ',') : '')
  }, [currency, settings.currency, rateFor, operation])

  const parsedRate = (): number => {
    if (!isForeign) return 1
    const r = Number(rateStr.replace(',', '.'))
    return Number.isFinite(r) && r > 0 ? r : NaN
  }

  const fxHint = (code: string): string => {
    const r = rateFor(code)
    return r !== null ? String(r).replace('.', ',') : 'курс'
  }

  useEffect(() => {
    if (categoryId && !categories.some(c => c.id === categoryId && c.type === type)) {
      setCategoryId(null)
    }
  }, [type, categoryId, categories])

  const parseSide = (s: string): number => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const value = Number(amount.replace(',', '.'))
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введи сумму больше нуля')
      return
    }
    const rate = parsedRate()
    if (isForeign && !Number.isFinite(rate)) {
      setError('Укажи курс больше нуля')
      return
    }
    const allocations = !operation && type === 'income'
      ? targets.map(stash => ({
          stash,
          cents: Math.round(parseSide(sideValue(stash.id)) * 100)
        }))
      : []
    if (allocations.some(a => !Number.isFinite(a.cents) || a.cents < 0)) {
      setError('Некорректная сумма отложения')
      return
    }
    const valueCents = Math.round(value * 100)
    const total = allocations.reduce((sum, a) => sum + a.cents, 0)
    if (total > valueCents) {
      setError('Отложить можно не больше суммы дохода')
      return
    }
    // Округляем накопительный итог, чтобы при полном распределении не терять копейки.
    let allocated = 0
    const transfers = allocations.filter(a => a.cents > 0).map(({ stash, cents }) => {
      const before = Math.round(allocated * rate)
      allocated += cents
      return { stash, amount_orig: cents / 100, amount: (Math.round(allocated * rate) - before) / 100 }
    })
    if (Math.round(valueCents * rate) <= 0 || transfers.some(t => t.amount <= 0)) {
      setError('Слишком маленькая сумма после округления')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const parts = transfers.map(({ stash, amount_orig }) => {
        const sum = isForeign ? formatOrig(amount_orig, currency) : String(amount_orig)
        return stash.kind === 'safe' ? `${sum} в сейф` : `${sum} в копилку «${stash.name}»`
      })
      const fullNote = [note.trim(), parts.length > 0 ? `из них ${parts.join(', ')}` : '']
        .filter(Boolean)
        .join(' · ')
      const keepAmount = operation && operation.currency === currency &&
        operation.amount_orig === value && operation.rate === rate
      const input = {
        type,
        amount: keepAmount ? operation.amount : Math.round(valueCents * rate) / 100,
        category_id: categoryId,
        note: fullNote || null,
        date,
        currency,
        amount_orig: valueCents / 100,
        rate
      }
      if (operation) {
        await updateOperation(operation.id, input)
      } else {
        const created = await addOperation(input)
        for (const { stash, amount, amount_orig } of transfers) {
          await addStashMove({
            stash_id: stash.id,
            type: 'in',
            amount,
            note: 'С дохода',
            date,
            operation_id: created.id,
            currency,
            amount_orig,
            rate
          })
        }
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить')
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!operation) return
    setBusy(true)
    try {
      await deleteOperation(operation.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить')
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{operation ? 'Редактирование' : 'Новая операция'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="type-toggle">
            <button
              type="button"
              className={type === 'expense' ? 'active expense-active' : ''}
              onClick={() => setType('expense')}
            >
              Расход
            </button>
            <button
              type="button"
              className={type === 'income' ? 'active income-active' : ''}
              onClick={() => setType('income')}
            >
              Доход
            </button>
          </div>

          {currencyOptions.length > 1 && (
            <>
              <label className="field-label">Валюта</label>
              <select className="input" value={currency} onChange={e => setCurrency(e.target.value)}>
                {currencyOptions.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </>
          )}

          <div className="amount-field">
            <input
              className="amount-input"
              inputMode="decimal"
              placeholder="0"
              value={amount}
              onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, '').slice(0, 15))}
              autoFocus={!operation}
            />
          </div>

          {isForeign && (
            <div className="rate-block">
              <label className="field-label">Курс, {settings.currency} за 1 {currency}</label>
              <input
                className="input"
                inputMode="decimal"
                placeholder={fxHint(currency)}
                value={rateStr}
                onChange={e => setRateStr(e.target.value.replace(/[^\d.,]/g, '').slice(0, 15))}
              />
              {Number(amount.replace(',', '.')) > 0 && Number.isFinite(parsedRate()) && (
                <p className="muted small rate-preview">
                  ≈ {formatMoney(Math.round(Number(amount.replace(',', '.')) * parsedRate() * 100) / 100, settings.currency)}
                </p>
              )}
            </div>
          )}

          {type === 'income' && !operation && (
            <>
              <label className="field-label">
                Отложить с дохода, {currency}
              </label>
              <div className="setaside">
                {targets.map(p => {
                  const name = p.kind === 'safe' ? 'В сейф' : p.name
                  return (
                    <div className="setaside-col" key={p.id}>
                      <div className="setaside-label">
                        <span className="op-icon" style={{ background: p.color + '26' }}>{p.icon}</span>
                        <span className="setaside-name">{name}</span>
                        <label className="setaside-all">
                          <input
                            type="checkbox"
                            aria-label={`Весь доход · ${name}`}
                            checked={fullTarget === p.id}
                            onChange={e => setFullTarget(e.target.checked ? p.id : null)}
                          />
                          Весь доход
                        </label>
                      </div>
                      <input
                        className="input setaside-input"
                        aria-label={`${name}, ${currency}`}
                        inputMode="decimal"
                        placeholder="0"
                        disabled={fullTarget !== null}
                        value={sideValue(p.id)}
                        onChange={e => {
                          const next = e.target.value.replace(/[^\d.,]/g, '').slice(0, 15)
                          setSideAmounts(prev => ({ ...prev, [p.id]: next }))
                        }}
                      />
                    </div>
                  )
                })}
                {piggies.length === 0 && (
                  <span className="setaside-hint muted small">
                    копилок пока нет — создать можно во вкладке «Копилка»
                  </span>
                )}
              </div>
            </>
          )}

          <label className="field-label">Категория</label>
          <div className="cat-grid">
            <button
              type="button"
              className={'cat-chip' + (categoryId === null ? ' active' : '')}
              onClick={() => setCategoryId(null)}
            >
              <span className="cat-emoji">❔</span>
              <span>Без категории</span>
            </button>
            {cats.map(c => (
              <button
                type="button"
                key={c.id}
                className={'cat-chip' + (categoryId === c.id ? ' active' : '')}
                style={categoryId === c.id ? { borderColor: c.color, background: c.color + '1f' } : undefined}
                onClick={() => setCategoryId(c.id)}
              >
                <span className="cat-emoji">{c.icon}</span>
                <span>{c.name}</span>
              </button>
            ))}
          </div>

          <label className="field-label">Дата</label>
          <input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} required />

          <label className="field-label">Заметка</label>
          <input
            className="input"
            placeholder="Например: продукты на неделю"
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={200}
          />

          {error && <div className="error">{error}</div>}

          <div className="sheet-actions">
            {operation && (
              <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>
                Удалить
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Сохраняю…' : 'Сохранить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
