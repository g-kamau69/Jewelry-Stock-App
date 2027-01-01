// How the shop is doing. Worked out on the server, so it needs a connection.
import { useEffect, useState } from 'react'
import { dayName, kenyaDay } from '../lib/dates.js'
import { money } from '../lib/money.js'
import { useWide } from '../hooks/useWide.js'
import { go } from '../lib/router.js'
import { useShop } from '../shop.js'
import { Thumb } from '../components/Photos.jsx'
import { Choice } from '../components/Choice.jsx'
import { Notice } from '../components/Notice.jsx'
import { Page } from '../components/Page.jsx'
import { PAYMENTS } from './SellForm.jsx'

const PERIODS = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']]

export default function Sales() {
  const { api, isOwner, sync, lastSync } = useShop()
  const wide = useWide()
  const [days, setDays] = useState(7)
  const [report, setReport] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isOwner) return
    let gone = false
    api.reports.sales(kenyaDay(days - 1), kenyaDay()).then(
      (answer) => !gone && (setReport(answer), setError(null)),
      (problem) => !gone && setError(problem),
    )
    return () => {
      gone = true
    }
  }, [api, days, isOwner, lastSync])

  const title = { title: 'Sales', backTo: wide ? undefined : '/more' }
  if (!isOwner) return <Page {...title}><p>Only the owner can see this.</p></Page>
  return (
    <div className="sales">
      <Page {...title}>
        <Choice label="Show" options={PERIODS} value={days} onChange={setDays} />
        {error && (
          <Notice>
            {error.status === 0 ? 'The sales page needs a connection. ' : `${error.message}. `}
            <button className="text-button" onClick={() => sync.run()}>Try again</button>
          </Notice>
        )}
        {report && <Report report={report} />}
        {!report && !error && <span className="skeleton sales-wait" aria-label="Adding it up" />}
      </Page>
    </div>
  )
}

function Report({ report }) {
  const { stock } = report
  return (
    <>
      <dl className="tiles">
        <Tile name="Sold for" value={money(report.total_cents)} note={count(report.pieces)} />
        <Tile
          name="Profit"
          value={money(report.profit_cents)}
          note={report.pieces_without_cost ? `Leaves out ${count(report.pieces_without_cost)} with no buying price` : 'After the buying price'}
        />
        <Tile
          name="Stock you hold"
          value={money(stock.price_cents)}
          note={stock.without_price ? `${count(stock.pieces)}, ${stock.without_price} with no price` : `${count(stock.pieces)}, at selling price`}
        />
        <Tile
          name="Paid for that stock"
          value={money(stock.cost_cents)}
          note={stock.without_cost ? `Leaves out ${count(stock.without_cost)} with no buying price` : 'At buying price'}
        />
      </dl>
      {report.days.length > 1 && <Days days={report.days} />}
      <div className="sales-lists">
        <Best best={report.best} />
        <Totals title="How they paid" rows={report.payments.map((row) => ({ ...row, name: PAYMENTS[row.name] ?? row.name }))} />
        <Totals title="Where it sold" rows={report.channels} />
        {report.places?.length > 1 && <Totals title="Taken from" rows={report.places} />}
      </div>
    </>
  )
}

const count = (n) => (n === 1 ? '1 piece' : `${n} pieces`)

function Tile({ name, value, note }) {
  return <div><dt>{name}</dt><dd>{value}</dd><dd className="hint">{note}</dd></div>
}

function niceTop(cents) {
  const step = 10 ** Math.floor(Math.log10(Math.max(cents, 100)))
  return [1, 2, 5, 10].map((n) => n * step).find((n) => n >= cents)
}

function Days({ days }) {
  const [at, setAt] = useState(null)
  const top = niceTop(Math.max(...days.map((d) => d.total_cents)))
  const seen = days[at]
  const labels = days.length <= 7 ? 1 : Math.ceil(days.length / 6)
  return (
    <section>
      <h2>Sales by day</h2>
      <p className="chart-says" aria-live="polite">
        {seen ? <>{dayName(seen.day)}: <strong>{money(seen.total_cents)}</strong>, {count(seen.pieces)}</> : 'Point at or tap a day to see it'}
      </p>
      <div className="chart" onMouseLeave={() => setAt(null)}>
        <span className="chart-top">{money(top)}</span>
        <span className="chart-half">{money(top / 2)}</span>
        <ul style={{ '--gap': days.length > 40 ? '1px' : '2px' }}>
          {days.map((d, i) => (
            <li key={d.day}>
              <button
                aria-label={`${dayName(d.day)}, ${money(d.total_cents)}, ${count(d.pieces)}`}
                onMouseEnter={() => setAt(i)}
                onFocus={() => setAt(i)}
                onClick={() => setAt(i)}
                data-on={at === i || undefined}
              >
                <span style={{ height: `${(d.total_cents / top) * 100}%` }} />
              </button>
              {(days.length - 1 - i) % labels === 0 && <small aria-hidden>{dayName(d.day).replace(/^\w+,? /, '')}</small>}
            </li>
          ))}
        </ul>
      </div>
      <details>
        <summary>See it as a table</summary>
        <table className="plain-table">
          <thead><tr><th scope="col">Day</th><th scope="col">Pieces</th><th scope="col">Sold for</th><th scope="col">Profit</th></tr></thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.day}><td>{dayName(d.day)}</td><td>{d.pieces}</td><td>{money(d.total_cents)}</td><td>{money(d.profit_cents)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}

function Best({ best }) {
  const { items } = useShop()
  const rows = best.map((row) => ({ ...row, item: items.get(row.product_id) })).filter((row) => row.item)
  return (
    <section>
      <h2>Best sellers</h2>
      {!rows.length && <p className="hint">Nothing sold in this time.</p>}
      <ol className="best">
        {rows.map(({ item, pieces, total_cents }) => (
          <li key={item.id}>
            <button onClick={() => go(`/items/${item.id}`)}>
              <Thumb photo={item.photos[0]} code={item.code} />
              <span><strong>{item.name}</strong><small>{count(pieces)}, {item.total} left</small></span>
              <span>{money(total_cents)}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Totals({ title, rows }) {
  if (!rows.length) return null
  return (
    <section>
      <h2>{title}</h2>
      <ul className="plain">
        {rows.map((row) => <li key={row.name}><span>{row.name}</span><strong>{money(row.total_cents)}</strong></li>)}
      </ul>
    </section>
  )
}
