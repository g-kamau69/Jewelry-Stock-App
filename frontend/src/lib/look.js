// The look of the shop: its name, colour, logo and welcome photo. The server
// keeps it, and this phone keeps a copy, so the login page has it too.
import { PLAIN } from '../brand/index.js'
import { stored } from './local.js'
import { paint } from './palette.js'
import { asText, isDarkLogo } from './photos.js'

const NOTHING = {
  shopId: null, name: PLAIN.name, colour: null,
  logoId: null, logo: null, darkLogo: false,
  welcomeId: null, welcome: null,
}

export const look = stored('look', NOTHING)

/** What changed since this phone last looked, without the pictures. */
function words(shop) {
  return { shopId: shop.id, name: shop.name, colour: shop.colour }
}

function save(changes) {
  const before = look.get().colour
  try {
    look.set(changes)
  } catch {
    // The phone is full. The look still shows, until the app is closed.
  }
  if (look.get().colour !== before) paint(look.get().colour)
}

let latest = 0

/** Take over the look that the server sent, and fetch the pictures that are new. */
export async function keepLook(api, shop, { isDark = isDarkLogo } = {}) {
  if (!shop || shop.logo_id === undefined) return // a server from before looks
  const turn = ++latest
  const same = look.get().shopId === shop.id
  const old = look.get()
  if (!same) save({ ...NOTHING, ...words(shop) }) // never another shop's pictures
  else if (old.name !== shop.name || old.colour !== shop.colour) save(words(shop))

  const fetchOne = async (id) => (id ? api.shop.picture(id) : null)
  try {
    if (look.get().logoId !== shop.logo_id) {
      const file = await fetchOne(shop.logo_id)
      const logo = file && (await asText(file))
      const darkLogo = Boolean(file) && (await isDark(file))
      if (turn !== latest) return // a newer look came in meanwhile
      save({ logoId: shop.logo_id, logo, darkLogo })
    }
    if (look.get().welcomeId !== shop.welcome_id) {
      const file = await fetchOne(shop.welcome_id)
      const welcome = file && (await asText(file))
      if (turn !== latest) return
      save({ welcomeId: shop.welcome_id, welcome })
    }
  } catch {
    // No network, or the picture was just replaced. The next sync tries again.
  }
}
