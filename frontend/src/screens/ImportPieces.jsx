// Load the pieces the shop already has from a spreadsheet. Nothing is saved
// until she has seen what will be added.
import { useMemo, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { FIELDS, guessColumns, readPieces } from '../lib/importer.js'
import { settings } from '../lib/local.js'
import { money } from '../lib/money.js'
import { giveFile } from '../lib/native.js'
import { go } from '../lib/router.js'
import { useShop } from '../shop.js'
import { say } from '../components/Toast.jsx'
import { Notice } from '../components/Notice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { Page } from '../components/Page.jsx'

const SHOWN = 8
const pieces = (n) => (n === 1 ? '1 piece' : `${n} pieces`)

export default function ImportPieces() {
  const { api, isOwner, loading, sync } = useShop()
  const [sheet, setSheet] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(null)

  const empty = async () => {
    try {
      const file = await api.files.emptySheet()
      const saved = await giveFile(file, 'pieces.xlsx')
      if (saved) say(saved)
    } catch (problem) {
      say(problem.status === 0 ? 'This needs a connection' : problem.message)
    }
  }
  const read = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError(null)
    setAdded(null)
    try {
      // Up to date first, so pieces that are here already are found.
      if (!(await sync.run())) throw Object.assign(new Error(), { status: 0 })
      const { headings, rows } = await api.files.readSheet(file)
      setSheet({ headings, rows, columns: guessColumns(headings), file: file.name })
    } catch (problem) {
      setSheet(null)
      setError(problem.status === 0 ? 'This needs a connection' : problem.message)
    }
    setBusy(false)
  }

  if (!isOwner) return <Page title="Load from a spreadsheet" backTo="/more"><p>Only the owner can do this.</p></Page>
  if (added) {
    return (
      <Page title="Load from a spreadsheet" backTo="/more">
        <div className="saved">
          <h2>{pieces(added)} added</h2>
          <p>Now give each one a photo, so you can find it by looking. Under Items, tap “No photo” to see what is left.</p>
          <button className="button button-wide" onClick={() => go('/items')}>See the items</button>
        </div>
      </Page>
    )
  }
  return (
    <Page title="Load from a spreadsheet" backTo="/more">
      <p>Add everything you already have in one go. Use your own Excel or CSV file, or start with our empty one.</p>
      <div className="photo-buttons" aria-busy={busy || loading}>
        <label className="button">
          <FileSpreadsheet size={20} aria-hidden /> {busy ? 'Reading it' : sheet ? 'Pick another file' : 'Pick your file'}
          <input type="file" accept=".xlsx,.csv" disabled={busy || loading} onChange={read} />
        </label>
        <button className="button button-quiet" onClick={empty}>Get the empty file</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {sheet && <Check sheet={sheet} onColumns={(columns) => setSheet({ ...sheet, columns })} onAdded={setAdded} />}
    </Page>
  )
}

function Check({ sheet, onColumns, onAdded }) {
  const { actions, categories, items, here } = useShop()
  const [placeId, setPlaceId] = useState(here?.id ?? null)
  const [busy, setBusy] = useState(false)
  const { headings, rows, columns, file } = sheet
  const found = useMemo(
    () => readPieces({ rows, columns, categories, items: items.values(), lowLevel: settings.get().lowLevel }),
    [rows, columns, categories, items],
  )
  const nameOf = (id) => categories.find((c) => c.id === id)?.name

  const add = async () => {
    setBusy(true)
    await actions.addProducts(found.pieces.map((piece) => ({ ...piece, place_id: placeId })))
    onAdded(found.pieces.length)
  }

  return (
    <>
      <section>
        <h2>Which column is which</h2>
        <p className="hint">Guessed from {file}. Change what is wrong.</p>
        <div className="columns">
          {FIELDS.map(([key, name]) => (
            <label key={key}>
              <span>{name}</span>
              <select
                value={columns[key] ?? ''}
                onChange={(event) => onColumns({ ...columns, [key]: event.target.value === '' ? undefined : Number(event.target.value) })}
              >
                <option value="">Not in my file</option>
                {headings.map((heading, i) => <option key={i} value={i}>{heading || `Column ${i + 1}`}</option>)}
              </select>
            </label>
          ))}
        </div>
      </section>
      <section>
        <h2>What will be added</h2>
        <dl className="summary">
          <div><dt>Pieces</dt><dd>{found.pieces.length}</dd></div>
          <div><dt>Sizes and colours</dt><dd>{found.sizes}</dd></div>
          <div><dt>In stock</dt><dd>{found.stock}</dd></div>
        </dl>
        {found.already > 0 && <p className="hint">{pieces(found.already)} already in the app will be left alone.</p>}
        {found.other > 0 && <Notice>{found.other === 1 ? '1 row has' : `${found.other} rows have`} a category we don’t know. They go under {found.fallback}. You can add categories in Settings first.</Notice>}
        {found.wrong.length > 0 && (
          <div className="notice">
            <strong>{found.wrong.length === 1 ? '1 row can not be added' : `${found.wrong.length} rows can not be added`}</strong>
            <ul>
              {found.wrong.slice(0, SHOWN).map(({ row, why }) => <li key={row}>Row {row}: {why}</li>)}
              {found.wrong.length > SHOWN && <li>and {found.wrong.length - SHOWN} more</li>}
            </ul>
          </div>
        )}
        <ul className="plain">
          {found.pieces.slice(0, SHOWN).map((piece, i) => (
            <li key={i}>
              <span>{piece.name}<small className="block">{nameOf(piece.category_id)}{piece.variants.length > 1 && `, ${piece.variants.length} sizes and colours`}</small></span>
              <span>{money(piece.price_cents)}, {piece.variants.reduce((sum, v) => sum + v.opening_count, 0)} in stock</span>
            </li>
          ))}
          {found.pieces.length > SHOWN && <li>and {found.pieces.length - SHOWN} more</li>}
        </ul>
      </section>
      <PlaceChoice label="Where they are" value={placeId} onChange={setPlaceId} />
      <button className="button button-wide" disabled={busy || !found.pieces.length} onClick={add}>
        {found.pieces.length ? `Add ${pieces(found.pieces.length)}` : 'Nothing to add'}
      </button>
    </>
  )
}
