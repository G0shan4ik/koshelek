import { chromium } from 'playwright'
import { spawn, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const PORT = 5199
const BASE = `http://localhost:${PORT}/`
const results = []
let failed = 0

function check(name, cond) {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
  if (!cond) failed++
}

const norm = s => (s ?? '').replace(/\u00A0/g, ' ').trim()

const envPath = path.resolve('.env.local')
const bakPath = envPath + '.e2ebak'
let envMoved = false
if (fs.existsSync(envPath)) {
  fs.renameSync(envPath, bakPath)
  envMoved = true
}

const server = spawn('npm', ['run', 'dev', '--', '--port', String(PORT), '--strictPort'], {
  shell: true,
  stdio: 'ignore'
})

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(BASE)
      if (r.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error('dev server did not start')
}

function stopServer() {
  try {
    execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' })
  } catch {}
}

async function launchBrowser() {
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true })
    } catch {}
  }
  return await chromium.launch({ headless: true })
}

const pageErrors = []

try {
  await waitForServer()
  const browser = await launchBrowser()
  const page = await browser.newPage({ viewport: { width: 400, height: 850 } })
  page.on('pageerror', e => pageErrors.push(e.message))
  page.on('dialog', d => d.accept())

  await page.goto(BASE)
  await page.waitForSelector('.balance-card', { timeout: 20000 })
  check('главная_render', true)

  await page.click('.nav-item:has-text("Копилка")')
  await page.click('.card.empty button')
  await page.fill('.modal-sheet input.input', 'Отпуск')
  await page.fill('.modal-sheet input.input[inputmode="decimal"]', '100')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.piggy-card')
  check('копилка_создана_с_потолком', norm(await page.textContent('.piggy-card')).includes('Отпуск'))

  await page.click('.nav-item:has-text("Копилка")')
  await page.click('button:has-text("+ Новая копилка")')
  await page.fill('.modal-sheet input.input', 'Ноутбук')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.piggy-card >> nth=1')
  check('вторая_копилка_без_потолка', norm(await page.textContent('.page')).includes('Ноутбук'))

  await page.click('.nav-item:has-text("Обзор")')
  await page.click('.fab')
  await page.click('.type-toggle button:has-text("Доход")')
  await page.fill('.amount-input', '200')
  const sideInputs = page.locator('.setaside .setaside-input')
  check('отложения_сейф_плюс_две_копилки', (await sideInputs.count()) === 3)
  await sideInputs.nth(0).fill('30')
  await sideInputs.nth(1).fill('40')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  check('доступный_баланс_130', norm(await page.textContent('.balance-value')).includes('130'))

  await page.click('.nav-item:has-text("История")')
  const firstNote = norm(await page.textContent('.op-row .op-note'))
  check('доход_200_с_пометкой_отложений', firstNote.includes('из них 30 в сейф') && firstNote.includes('40 в копилку «Отпуск»'))

  await page.click('.op-row >> nth=0')
  await page.click('.modal-sheet .btn-danger:has-text("Удалить")')
  await page.waitForSelector('.snackbar')
  check('снэкбар_после_удаления', true)

  await page.click('.nav-item:has-text("Копилка")')
  check('движения_удалились_вместе_с_операцией', norm(await page.textContent('.piggy-card >> nth=0')).includes('0 ₽ из 100 ₽'))

  await page.click('.snackbar-action')
  await page.waitForSelector('.snackbar', { state: 'detached' })
  check('отмена_удаления_вернула_снэкбар', true)
  await page.click('.nav-item:has-text("Копилка")')
  check('отмена_вернула_движения_копилки', norm(await page.textContent('.piggy-card >> nth=0')).includes('40 ₽ из 100 ₽'))

  await page.click('.nav-item:has-text("История")')
  await page.click('.op-row >> nth=0')
  await page.click('.modal-sheet .btn-danger:has-text("Удалить")')
  await page.waitForSelector('.snackbar')
  await page.waitForSelector('.snackbar', { state: 'detached', timeout: 12000 })
  check('снэкбар_исчез_через_8_секунд', true)
  check('операция_не_вернулась_после_истечения', (await page.locator('.op-row').count()) === 0)

  await page.click('.nav-item:has-text("Обзор")')
  await page.click('.fab')
  await page.click('.type-toggle button:has-text("Доход")')
  await page.fill('.amount-input', '200')
  const side2 = page.locator('.setaside .setaside-input')
  await side2.nth(0).fill('30')
  await side2.nth(1).fill('40')
  await page.click('.modal-sheet button[type="submit"]')
  if (await page.locator('.modal-sheet .error').count()) {
  }
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  await page.click('.nav-item:has-text("История")')
  if (await page.locator('.op-row').count()) {
  }

  await page.click('.nav-item:has-text("Копилка")')
  await page.locator('.piggy-card', { hasText: 'Отпуск' }).getByRole('button', { name: 'Пополнить' }).click()
  await page.fill('.amount-input', '60')
  await page.click('.modal-sheet button[type="submit"]')
  if (await page.locator('.modal-sheet .error').count()) {
  }
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  const piggyText = norm(await page.locator('.piggy-card', { hasText: 'Отпуск' }).textContent())
  check('копилка_100_из_100_и_100_процентов', piggyText.includes('100 ₽ из 100 ₽') && piggyText.includes('100%'))

  await page.locator('.piggy-card', { hasText: 'Отпуск' }).getByLabel('Изменить копилку').click()
  await page.click('.modal-sheet button:has-text("Разбить копилку")')
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  check('копилка_в_архиве_разбита', norm(await page.textContent('.closed-row')).includes('Отпуск') && norm(await page.textContent('.closed-row')).includes('разбита'))

  await page.click('.nav-item:has-text("История")')
  const breakRow = page.locator('.op-row', { hasText: 'Копилка: Отпуск' })
  check('расход_при_разбиве_100', norm(await breakRow.first().textContent()).includes('−100'))

  await page.click('.nav-item:has-text("Обзор")')
  check('баланс_после_разбива_70', norm(await page.textContent('.balance-value')).includes('70'))

  await page.click('.nav-item:has-text("Настройки")')
  await page.click('.segmented button:has-text("Сейф")')
  check('сейф_30', norm(await page.textContent('.balance-value')).includes('30'))
  await page.click('button:has-text("Достать")')
  await page.fill('.amount-input', '10')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  check('сейф_20_после_снятия', norm(await page.textContent('.balance-value')).includes('20'))

  await page.click('.segmented button:has-text("Профиль")')
  await page.fill('input[placeholder="Добавить валюту (USD, EUR…)"]', 'USD')
  await page.click('.rate-add .btn')
  await page.click('.nav-item:has-text("Обзор")')
  await page.click('.fab')
  await page.click('.type-toggle button:has-text("Доход")')
  await page.selectOption('.modal-sheet select.input', 'USD')
  const rateInput = page.locator('.rate-block input')
  await rateInput.waitFor()
  let rateVal = ''
  for (let i = 0; i < 20 && !rateVal; i++) {
    rateVal = await rateInput.inputValue()
    if (!rateVal) await new Promise(r => setTimeout(r, 500))
  }
  check('автокурс_нбрб_подставился', rateVal !== '')
  await page.fill('.amount-input', '10')
  await page.waitForSelector('.rate-preview')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  await page.click('.nav-item:has-text("История")')
  const usdRow = norm(await page.locator('.op-row').first().textContent())
  check('строка_usd_с_эквивалентом_в_истории', usdRow.includes('$') && usdRow.includes('≈'))

  await page.click('.nav-item:has-text("Настройки")')
  await page.click('.segmented button:has-text("Сейф")')
  await page.click('.piggy-actions button:has-text("Пополнить")')
  await page.selectOption('.modal-sheet select.input', 'USD')
  await page.fill('.amount-input', '10')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.modal-sheet', { state: 'detached' })
  const holdings = norm(await page.textContent('.safe-holdings'))
  check('сейф_мультивалютные_остатки', holdings.includes('$') && holdings.includes('₽'))

  await page.click('.nav-item:has-text("Обзор")')
  await page.click('.fab')
  await page.fill('.amount-input', '50')
  await page.fill('.modal-sheet input[type="date"]', '2025-03-10')
  await page.click('.modal-sheet button[type="submit"]')
  await page.waitForSelector('.modal-sheet', { state: 'detached' })

  await page.click('.nav-item:has-text("Отчёты")')
  await page.click('.period-seg button:has-text("Год")')
  const reportsText = norm(await page.textContent('.page'))
  check(
    'отчеты_год_месяцы_и_годы',
    reportsText.includes('Динамика по месяцам') && reportsText.includes('Динамика по годам')
  )
  check('отчет_по_валютам', reportsText.includes('По валютам'))

  await page.click('.nav-item:has-text("Настройки")')
  await page.fill('input[placeholder="Добавить валюту (USD, EUR…)"]', 'EUR')
  await page.click('.rate-add .btn')
  await page.clock.setFixedTime(new Date(2031, 11, 31, 12))
  await page.click('.nav-item:has-text("Обзор")')
  const balance = () => page.textContent('.balance-value')
  const before = await balance()
  const submit = () => page.click('.modal-sheet button[type="submit"]')
  const saved = () => page.waitForSelector('.modal-sheet', { state: 'detached' })
  await page.click('.fab')
  await page.click('.type-toggle button:has-text("Доход")')
  await page.selectOption('.modal-sheet select', 'EUR')
  await rateInput.fill('3,5')
  await page.fill('.amount-input', '60')
  await sideInputs.first().fill('60')
  await sideInputs.nth(1).fill('20')
  await submit()
  check('лимит_в_евро', (await page.textContent('.modal-sheet .error')).includes('не больше'))
  await sideInputs.first().fill('40')
  await submit()
  await saved()
  check('весь_доход_отложен', await balance() === before)
  check('доход_декабря', norm(await page.textContent('.stat-value.green')) === '+210 ₽')
  await page.clock.setFixedTime(new Date(2032, 0, 1, 12))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.getByText('Январь 2032', { exact: true }).waitFor()
  check('баланс_перенесён_в_январь', await balance() === before)
  check('новый_месяц', norm(await page.textContent('.stat-value.green')) === '+0 ₽' &&
    norm(await page.textContent('.stat-value.red')) === '−0 ₽')
  await page.click('.nav-item:has-text("Копилка")')
  check('нет_общей_истории', await page.locator('.move-row').count() === 0)
  await page.click('.history-link:has-text("Ноутбук")')
  const moveText = async () => norm(await page.locator('.move-row').first().textContent())
  check('отдельная_история_копилки', await page.locator('.move-row').count() === 1 &&
    (await moveText()).includes('+20 €') && norm(await balance()) === '70 ₽')
  await page.click('.piggy-actions button:has-text("Снять")')
  await page.selectOption('.modal-sheet select', 'EUR')
  await rateInput.fill('3,5')
  await page.fill('.amount-input', '5')
  await submit()
  await saved()
  check('снятие_евро', (await moveText()).includes('−5 €') && norm(await balance()) === '52,5 ₽')
  await page.getByLabel('Назад к копилкам').click()
  await page.click('.closed-row .history-link')
  check('архив_без_чужих_движений', !(await page.textContent('.op-list')).includes('€') &&
    await page.locator('.move-row').count() === 3)
  await page.click('.nav-item:has-text("Настройки")')
  await page.click('.segmented button:has-text("Сейф")')
  check('сейф_в_евро', (await moveText()).includes('+40 €') && (await moveText()).includes('140 ₽'))

  await page.click('.nav-item:has-text("Копилка")')
  await page.click('.history-link:has-text("Ноутбук")')
  await page.getByLabel('Удалить пополнение').click()
  check('нельзя_увести_копилку_в_минус', await page.locator('.move-row').count() === 2 &&
    norm(await balance()) === '52,5 ₽' && await page.getByRole('alert').isVisible())
  await page.getByLabel('Удалить снятие').click()
  check('откат_снятия_копилки', norm(await balance()) === '70 ₽' && await page.locator('.move-row').count() === 1)
  await page.click('.nav-item:has-text("Обзор")')
  check('откат_снятия_уменьшил_баланс', await balance() === before)
  await page.click('.nav-item:has-text("Копилка")')
  await page.click('.history-link:has-text("Ноутбук")')
  await page.getByLabel('Удалить пополнение').click()
  check('откат_пополнения_копилки', norm(await balance()) === '0 ₽' && await page.locator('.move-row').count() === 0)
  await page.click('.nav-item:has-text("Обзор")')
  const numeric = text => Number(text.replace(/[^0-9,−-]/g, '').replace(',', '.').replace('−', '-'))
  check('возврат_в_кошелёк_по_исходному_курсу', Math.abs(numeric(await balance()) - numeric(before) - 70) < 0.001)
  const linkedNote = norm(await page.locator('.op-row', { hasText: 'в сейф' }).first().textContent())
  check('доход_и_другое_отложение_сохранены', linkedNote.includes('40 € в сейф') && !linkedNote.includes('Ноутбук'))
  await page.click('.nav-item:has-text("Настройки")')
  await page.click('.segmented button:has-text("Сейф")')
  check('сейф_не_затронут', (await moveText()).includes('+40 €'))
  await page.click('.nav-item:has-text("Копилка")')
  await page.click('.closed-row .history-link')
  await page.getByLabel('Удалить снятие').click()
  check('возврат_в_архивную_копилку', norm(await balance()) === '100 ₽' &&
    await page.getByRole('button', { name: 'Снять' }).isVisible())

  // Сценарий редактирования 60 EUR при базовой валюте BYN в чистом профиле.
  const byn = await browser.newPage({ viewport: { width: 375, height: 812 } })
  byn.on('pageerror', e => pageErrors.push(e.message))
  await byn.goto(BASE)
  await byn.click('.nav-item:has-text("Настройки")')
  await byn.selectOption('.page select', 'BYN')
  await byn.fill('.rate-add input', 'EUR')
  await byn.click('.rate-add .btn')
  await byn.click('.nav-item:has-text("Копилка")')
  await byn.click('.card.empty button')
  await byn.fill('.modal-sheet input.input', 'Отложенные')
  const saveByn = async () => {
    await byn.click('.modal-sheet button[type="submit"]')
    await byn.waitForSelector('.modal-sheet', { state: 'detached' })
  }
  await saveByn()
  await byn.click('.nav-item:has-text("Обзор")')
  await byn.click('.fab')
  await byn.click('.type-toggle button:has-text("Доход")')
  await byn.selectOption('.modal-sheet select', 'EUR')
  await byn.fill('.rate-block input', '3,2117')
  await byn.fill('.amount-input', '50')
  const safeAll = byn.getByLabel('Весь доход · В сейф')
  const piggyAll = byn.getByLabel('Весь доход · Отложенные')
  const side = byn.locator('.setaside-input')
  await side.last().fill('12')
  await piggyAll.check()
  await byn.fill('.amount-input', '60')
  check('вся_сумма_следует_за_доходом', await side.last().inputValue() === '60')
  await safeAll.check()
  check('одна_цель_для_всего_дохода', !(await piggyAll.isChecked()) &&
    await side.first().inputValue() === '60' && await side.last().inputValue() === '')
  await safeAll.uncheck()
  check('возврат_к_ручному_распределению', await side.last().inputValue() === '12')
  await safeAll.check()
  await saveByn()
  await byn.reload()
  const openIncome = async () => {
    await byn.click('.nav-item:has-text("История")')
    await byn.click('.op-row')
    await byn.waitForSelector('.rate-preview')
  }
  await openIncome()
  const correctAmount = async () => (await byn.inputValue('.amount-input')) === '60' &&
    (await byn.inputValue('.modal-sheet select')) === 'EUR' &&
    (await byn.inputValue('.rate-block input')) === '3,2117' &&
    norm(await byn.textContent('.rate-preview')).includes('192,7 BYN')
  check('редактирование_60_EUR', await correctAmount())
  await byn.fill('input[placeholder="Например: продукты на неделю"]', 'Новое название')
  await saveByn()
  await byn.reload()
  await openIncome()
  check('переименование_без_повторной_конвертации', await correctAmount() &&
    await byn.inputValue('input[placeholder="Например: продукты на неделю"]') === 'Новое название')
  await byn.getByLabel('Закрыть', { exact: true }).click()
  await byn.click('.nav-item:has-text("Настройки")')
  await byn.click('.segmented button:has-text("Сейф")')
  check('одно_пополнение_на_60_евро', await byn.locator('.move-row').count() === 1 &&
    norm(await byn.textContent('.move-row')).includes('+60 €'))
  byn.once('dialog', d => d.dismiss())
  await byn.getByLabel('Удалить пополнение').click()
  check('отказ_от_удаления', await byn.locator('.move-row').count() === 1)
  byn.on('dialog', d => d.accept())
  await byn.click('button:has-text("Достать")')
  await byn.selectOption('.modal-sheet select', 'EUR')
  await byn.fill('.rate-block input', '4')
  await byn.fill('.amount-input', '10')
  await saveByn()
  await byn.getByLabel('Удалить пополнение').click()
  check('защита_остатка_сейфа', await byn.getByRole('alert').isVisible() &&
    await byn.locator('.move-row').count() === 2)
  await byn.getByLabel('Удалить снятие').click()
  check('снятие_отменено_в_евро', norm(await byn.textContent('.safe-holdings')).includes('60 €'))
  await byn.click('.nav-item:has-text("Обзор")')
  check('откат_снятия_по_сохранённому_курсу', norm(await byn.textContent('.balance-value')) === '0 BYN')
  await byn.click('.nav-item:has-text("Настройки")')
  await byn.click('.segmented button:has-text("Сейф")')
  await byn.getByLabel('Удалить пополнение').click()
  await byn.reload()
  await byn.waitForSelector('.op-row')
  check('откат_после_перезагрузки', norm(await byn.textContent('.balance-value')) === '192,7 BYN' &&
    await byn.textContent('.op-note') === 'Новое название')
  await byn.click('.nav-item:has-text("Настройки")')
  await byn.click('.segmented button:has-text("Сейф")')
  check('сейф_пуст_после_отката', await byn.locator('.move-row').count() === 0 &&
    norm(await byn.textContent('.balance-value')) === '0 BYN')
  // 192,70 BYN в кошельке, 40 EUR переводим в сейф по 3 BYN.
  const button = name => byn.getByRole('button', { name, exact: true })
  const debtTab = () => byn.click('.segmented button:has-text("Долги")')
  const goSettings = () => byn.click('.nav-item:has-text("Настройки")')
  const goHome = () => byn.click('.nav-item:has-text("Обзор")')
  const wallet = async () => numeric(await byn.textContent('.balance-value'))
  const debtFields = async (label, cur, value, rate) => {
    await byn.selectOption('#account', { label })
    await byn.selectOption('#debt-cur', cur)
    await byn.fill('#debt-sum', value)
    if (rate) await byn.fill('#debt-rate', rate)
  }
  await button('Пополнить').click()
  await byn.selectOption('.modal-sheet select', 'EUR')
  await byn.fill('.rate-block input', '3')
  await byn.fill('.amount-input', '40')
  await saveByn()
  await debtTab()
  await button('+ Новый долг').click()
  await byn.fill('#person', 'Иван')
  await debtFields('Сейф', 'USD', '1', '3')
  await button('Сохранить долг').click()
  check('нельзя_дать_из_сейфа_чужую_валюту', await byn.getByRole('alert').isVisible())
  await debtFields('Сейф', 'EUR', '30', '3')
  await saveByn()
  await byn.reload()
  await goHome()
  check('долг_из_сейфа_не_меняет_кошелёк', await wallet() === 72.7 &&
    numeric(await byn.textContent('.stat-value.red')) === 0)
  await goSettings()
  await button('Сейф').click()
  check('долг_уменьшил_сейф', norm(await byn.textContent('.safe-holdings')).includes('10 €') &&
    (await byn.textContent('.move-row')).includes('Иван'))
  await debtTab()
  await button('Мне вернули').click()
  await debtFields('Текущий баланс', 'BYN', '32')
  await byn.fill('#credit', '31')
  await button('Записать возврат').click()
  check('запрет_переплаты', await byn.getByRole('alert').isVisible())
  await byn.fill('#credit', '10')
  await saveByn()
  check('частичный_возврат_в_другой_валюте', norm(await byn.textContent('.debt-card')).includes('20 €'))
  await button('Мне вернули').click()
  await button('Погасить всё').click()
  await byn.fill('#debt-rate', '3,5')
  await saveByn()
  check('долг_закрыт', await byn.locator('.debt-card').count() === 0)
  await button('Сейф').click()
  check('остаток_сейфа_после_возврата', norm(await byn.textContent('.safe-holdings')).includes('30 €'))
  await goHome()
  check('возврат_не_доход', await wallet() === 104.7 && numeric(await byn.textContent('.stat-value.green')) === 192.7)
  await goSettings()
  await debtTab()
  await button('+ Новый долг').click()
  await button('Взял в долг').click()
  await byn.fill('#person', 'Анна')
  await debtFields('Отложенные', 'USD', '10', '3')
  await saveByn()
  await byn.click('.nav-item:has-text("Копилка")')
  check('заём_зачислен_в_копилку', await wallet() === 30)
  await goSettings()
  await debtTab()
  await button('Вернуть долг').click()
  await debtFields('Текущий баланс', 'USD', '10', '3,1')
  await saveByn()
  await goHome()
  check('погашение_с_баланса_без_расхода', await wallet() === 73.7 &&
    numeric(await byn.textContent('.stat-value.red')) === 0)
  await goSettings()
  await debtTab()
  await byn.click('button:has-text("Закрытые")')
  const anna = byn.locator('.debt-card', { hasText: 'Анна' })
  await anna.locator('summary').click()
  await anna.getByText('Отменить возврат').click()
  check('отмена_возврата_открыла_долг', await button('Вернуть долг').isVisible())
  await goHome()
  check('откат_суммы_возврата', await wallet() === 104.7)
  await goSettings()
  await debtTab()
  await button('+ Новый долг').click()
  await byn.fill('#person', 'Миша')
  await debtFields('Отложенные', 'BYN', '31')
  await button('Сохранить долг').click()
  check('проверка_средств_копилки', await byn.getByRole('alert').isVisible())
  await debtFields('Текущий баланс', 'BYN', '104,71')
  await button('Сохранить долг').click()
  check('проверка_средств_кошелька', await byn.getByRole('alert').isVisible())
  await byn.fill('#debt-sum', '10,01')
  await saveByn()
  await goHome()
  check('выдача_с_копейками', await wallet() === 94.69)
  await goSettings()
  await debtTab()
  const misha = byn.locator('.debt-card', { hasText: 'Миша' })
  await misha.locator('summary').click()
  check('ширина_экрана_375', await byn.evaluate(() => document.querySelector('.page').scrollWidth <= 375))
  await misha.getByText('Удалить долг').click()
  await goHome()
  check('отмена_выдачи_с_баланса', await wallet() === 104.7)
  await byn.close()

  check('нет_ошибок_в_консоли', pageErrors.length === 0)
  if (pageErrors.length > 0) results.push('pageerrors: ' + pageErrors.join(' | '))

  await browser.close()
} catch (e) {
  failed++
  results.push('CRASH  ' + e.message)
  if (pageErrors.length > 0) console.log('PAGE ERRORS:\n' + pageErrors.join('\n'))
} finally {
  stopServer()
  if (envMoved && fs.existsSync(bakPath)) fs.renameSync(bakPath, envPath)
}

console.log(results.join('\n'))
console.log(failed === 0 ? 'ALL TESTS PASSED' : `FAILURES: ${failed}`)
process.exit(failed === 0 ? 0 : 1)
