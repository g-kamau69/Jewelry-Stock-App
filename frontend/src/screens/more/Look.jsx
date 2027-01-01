import { useEffect, useRef, useState } from 'react'
import { Images } from 'lucide-react'
import { PLAIN } from '../../brand/index.js'
import { useOnline } from '../../hooks/useOnline.js'
import { keepLook, look } from '../../lib/look.js'
import { paint } from '../../lib/palette.js'
import { isDarkLogo, shrinkLogo, shrinkWelcome } from '../../lib/photos.js'
import { useShop } from '../../shop.js'
import { say } from '../../components/Toast.jsx'
import { Choice } from '../../components/Choice.jsx'
import { TextField } from '../../components/fields.jsx'
import { Page } from '../../components/Page.jsx'
import { WelcomeArt } from '../../components/WelcomeArt.jsx'

const COLOURS = [
  [null, 'Charcoal', PLAIN.colour],
  ['#47593a', 'Sage'],
  ['#0f5c4a', 'Emerald'],
  ['#1f3a5f', 'Navy'],
  ['#5a2a55', 'Plum'],
  ['#7a2338', 'Wine'],
  ['#a8506a', 'Rose'],
  ['#9a4a2c', 'Terracotta'],
]
const Dot = ({ colour }) => <span className="swatch" style={{ background: colour }} aria-hidden />
const OPTIONS = COLOURS.map(([key, name, shown]) => [key, <span key={name} className="colour-name"><Dot colour={shown ?? key} />{name}</span>])

/** The owner changes the look here. It shows at once, and is saved at the end. */
export default function Look() {
  const { api } = useShop()
  const online = useOnline()
  const now = look.use()
  const [name, setName] = useState(now.name)
  const [colour, setColour] = useState(now.colour)
  // undefined: as it was. null: taken away. Otherwise { file, url, dark }.
  const [logo, setLogo] = usePicture()
  const [welcome, setWelcome] = usePicture()
  const [busy, setBusy] = useState(false)

  useEffect(() => paint(colour), [colour])
  useEffect(() => () => paint(look.get().colour), []) // left without saving

  const save = async () => {
    const changes = {}
    if (name.trim() !== now.name) changes.name = name
    if (colour !== now.colour) changes.colour = colour
    let shop = Object.keys(changes).length ? await api.shop.edit(changes) : null
    for (const [kind, picture] of [['logo', logo], ['welcome', welcome]]) {
      if (picture) shop = await api.shop.setPicture(kind, picture.file)
      if (picture === null) shop = await api.shop.removePicture(kind)
    }
    if (shop) await keepLook(api, shop)
    setLogo(undefined)
    setWelcome(undefined)
  }
  const submit = async (event) => {
    event.preventDefault()
    if (!name.trim()) return say('Type the name of your shop')
    setBusy(true)
    await online(save, 'Saved. Everyone in your shop will see it')
    setBusy(false)
  }

  const logoShown = logo === undefined ? now.logo : logo?.url
  const logoDark = logo === undefined ? now.darkLogo : logo?.dark
  const welcomeShown = welcome === undefined ? now.welcome : welcome?.url
  const own = !COLOURS.some(([key]) => key === colour)
  return (
    <Page title="Shop look" backTo="/more">
      <p>This is how the app looks for you and your staff.</p>
      <form className="look-form" onSubmit={submit}>
        <TextField label="Shop name" value={name} onChange={setName} maxLength={120} />
        <Choice label="Colour" options={OPTIONS} value={colour} onChange={setColour}>
          <label className="chip own-colour" data-picked={own}>
            {own && <Dot colour={colour} />}
            Own colour
            <input type="color" value={colour ?? PLAIN.colour} onChange={(event) => setColour(event.target.value)} />
          </label>
        </Choice>
        <Picture label="Logo" hint="A PNG with a see-through background looks best." shown={logoShown} shrink={shrinkLogo} onPick={async (file) => setLogo(file, Boolean(file) && (await isDarkLogo(file)))}>
          <div className="look-logo">{logoShown ? <img className={logoDark ? 'logo-dark' : ''} src={logoShown} alt="" /> : <strong className="logo-name">{name}</strong>}</div>
        </Picture>
        <Picture label="Welcome photo" hint="One piece on a dark background works well." shown={welcomeShown} shrink={shrinkWelcome} onPick={setWelcome}>
          <div className="look-welcome">
            <WelcomeArt photo={welcomeShown} />
            <strong>{name}</strong>
          </div>
        </Picture>
        <button className="button button-wide" disabled={busy}>{busy ? 'Saving' : 'Save'}</button>
      </form>
    </Page>
  )
}

function Picture({ label, hint, shown, shrink, onPick, children }) {
  const read = async (event) => {
    const [file] = event.target.files
    event.target.value = '' // so the same picture can be picked again
    if (!file) return
    try {
      await onPick(await shrink(file))
    } catch (error) {
      say(error.message)
    }
  }
  return (
    <div className="field">
      <span className="label">{label}</span>
      {children}
      <p className="hint">{hint}</p>
      <div className="photo-buttons">
        <label className="button button-quiet">
          <Images size={20} aria-hidden /> Pick a picture
          <input type="file" aria-label={`Pick a picture for ${label}`} accept="image/png,image/jpeg,image/webp" onChange={read} />
        </label>
        {shown && <button type="button" className="button button-quiet" aria-label={`Remove ${label}`} onClick={() => onPick(null)}>Remove</button>}
      </div>
    </div>
  )
}

/** A picked picture with an address to show it. The address is given back after. */
function usePicture() {
  const [picture, setPicture] = useState(undefined)
  const url = useRef(null)
  const forget = () => url.current && URL.revokeObjectURL(url.current)
  useEffect(() => forget, [])
  const pick = (file, dark = false) => {
    forget()
    url.current = file && URL.createObjectURL(file)
    setPicture(file && { file, url: url.current, dark })
  }
  return [picture, pick]
}
