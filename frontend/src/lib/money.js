// Money is a whole number of cents everywhere. It only looks like shillings on
// the screen. No floats, so nothing is ever a cent off.

const group = (digits) => digits.replace(/\B(?=(\d{3})+$)/g, ',')

/** 125000 -> "KSh 1,250" */
export function money(cents) {
  if (cents == null) return 'No price'
  const rest = cents % 100
  const whole = group(String((cents - rest) / 100))
  return `KSh ${whole}${rest ? '.' + String(rest).padStart(2, '0') : ''}`
}

/** What goes in a text box: 125000 -> "1250" */
export function moneyText(cents) {
  if (cents == null) return ''
  const rest = cents % 100
  return `${(cents - rest) / 100}${rest ? '.' + String(rest).padStart(2, '0') : ''}`
}

/** "1,250.50" -> 125050. Empty -> null. Not a price -> undefined. */
export function readMoney(text) {
  const clean = String(text ?? '').replace(/[\s,]/g, '')
  if (!clean) return null
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(clean)
  if (!match) return undefined
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** "3.5" grams -> "3.5". Empty -> null. Not a weight -> undefined. */
export function readGrams(text) {
  const clean = String(text ?? '').trim()
  if (!clean) return null
  return /^\d{1,7}(\.\d{1,3})?$/.test(clean) && Number(clean) > 0 ? clean : undefined
}

/** Cents per gram times grams, rounded to the nearest cent like the server. */
export function priceByWeight(centsPerGram, grams) {
  const [whole, part = ''] = String(grams).split('.')
  const milligrams = BigInt(whole + part.slice(0, 3).padEnd(3, '0'))
  return Number((BigInt(centsPerGram) * milligrams + 500n) / 1000n)
}

/** What to charge for one piece. Same rule as selling_price on the server. */
export function sellingPrice(product, variant) {
  if (variant.price_cents != null) return variant.price_cents
  if (product.price_mode === 'weight' && product.price_cents != null) {
    const grams = variant.weight_g_override ?? product.weight_g
    return grams == null ? null : priceByWeight(product.price_cents, grams)
  }
  return product.price_cents ?? null
}
