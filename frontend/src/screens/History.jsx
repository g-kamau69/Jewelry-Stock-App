import { useEffect, useMemo, useState } from 'react'
import { history } from '../lib/stock.js'
import { useShop } from '../shop.js'
import { say } from '../components/Toast.jsx'
import { Choice } from '../components/Choice.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Tag } from '../components/Tag.jsx'

const NAMES = {
  opening: 'First count', intake: 'Restock', sale: 'Sold',
  void: 'Sale undone', return: 'Came back', fix: 'Count fixed',
  transfer: 'Moved',
}
const NONE = []

const when = (time) =>
  new Date(time).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function History({ item }) {
  const [id, setId] = useState(item.variants[0].id)
  const variant = item.variants.find((v) => v.id === id)
  return (
    <>
      <div className="item-title">
        <Tag code={variant.code} />
        <h2>History of {item.name}</h2>
      </div>
      {item.variants.length > 1 && (
        <Choice label="Size" options={item.variants.map((v) => [v.id, v.label])} value={id} onChange={setId} />
      )}
      <Lines key={id} item={item} variant={variant} />
    </>
  )
}

function Lines({ item, variant }) {
  const { api, outbox, actions, allPlaces } = useShop()
  const placeName = (line) => allPlaces.length > 1 && allPlaces.find((place) => place.id === line.place_id)?.name
  const [moves, setMoves] = useState(null)
  const [error, setError] = useState(null)
  const sent = outbox.filter((op) => op.state === 'waiting').length

  useEffect(() => {
    let gone = false
    api.products.moves(variant.id).then(
      (rows) => {
        if (gone) return
        setMoves(rows)
        setError(null)
      },
      (problem) => gone || setError(problem),
    )
    return () => {
      gone = true
    }
  }, [api, variant.id, sent])

  const lines = useMemo(() => history(moves ?? NONE, outbox, variant.id), [moves, outbox, variant.id])
  const name = variant.code ?? `${item.name} ${variant.label}`

  const undo = async (line) => {
    await actions.undoSale({ saleId: line.ref_id, variantId: variant.id, qty: line.still_out, name, placeId: line.place_id, reason: 'Made by mistake' })
    say('Sale undone')
  }
  const takeBack = async (line) => {
    await actions.takeBack({ saleId: line.ref_id, variantId: variant.id, qty: 1, name, placeId: line.place_id })
    say(`1 ${name} is back in stock`)
  }

  return (
    <>
      {error && <p className="notice">{error.status === 0 ? 'Offline. This shows only what this device has not sent yet.' : error.message}</p>}
      {!moves && !error && <div className="lines"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>}
      {(moves || error) && !lines.length && <p className="hint">Nothing has happened to this size yet.</p>}
      <ul className="lines">
        {lines.map((line) => (
          <li key={`${line.id} ${line.kind} ${line.place_id}`}>
            <span className="change">{line.change > 0 ? `+${line.change}` : `−${-line.change}`}</span>
            <div>
              <strong>{NAMES[line.kind]}{line.kind === 'transfer' && (line.change > 0 ? ' in' : ' out')}</strong>
              {placeName(line) && <small>{placeName(line)}</small>}
              <small>{when(line.happened_at)}{line.waiting ? ', not sent yet' : ''}</small>
              {line.reason && line.kind !== 'void' && <small>{line.reason}</small>}
              {line.kind === 'sale' && !line.undone && line.still_out > 0 && (
                <div className="line-actions">
                  <SureButton sure="Yes, 1 came back" onSure={() => takeBack(line)}>Take 1 back</SureButton>
                  <SureButton sure="Yes, undo it" onSure={() => undo(line)}>Undo sale</SureButton>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
