// Everything a person can do to the stock. Each one becomes a change in the
// outbox and shows on the screen at once. Nothing here waits for the network.
import { saveOps } from './db.js'

export const newId = () => crypto.randomUUID()

export function createActions({ db, user, deviceId, poke, onFail }) {
  const op = (op_type, payload, extra = {}) => ({
    op_id: newId(),
    op_type,
    payload,
    user_id: user.id,
    device_id: deviceId,
    happened_at: new Date().toISOString(),
    ...extra,
  })

  const save = async (ops, more) => {
    try {
      await saveOps(db, ops, more)
    } catch (error) {
      onFail?.(error) // for example, the phone is full
      throw error
    }
    poke()
    return ops[0].op_id
  }

  return {
    sell({ variant, name, qty = 1, price, channelId, payment = 'mpesa', mpesaRef = null }) {
      const items = [{ variant_id: variant.id, qty, unit_price_cents: price }]
      const payload = { channel_id: channelId, payment_method: payment, mpesa_ref: mpesaRef, items }
      const effects = [{ variant_id: variant.id, change: -qty }]
      return save([op('sale', payload, { effects, label: `Sold ${qty} ${name}` })])
    },

    undoSale({ saleId, variantId, qty, name, reason = 'Undo' }) {
      const effects = [{ variant_id: variantId, change: qty }]
      return save([op('void_sale', { sale_id: saleId, reason }, { effects, label: `Undo sale of ${name}` })])
    },

    takeBack({ saleId, variantId, qty, name, reason = null }) {
      const payload = { sale_id: saleId, reason, items: [{ variant_id: variantId, qty }] }
      const effects = [{ variant_id: variantId, change: qty }]
      return save([op('return', payload, { effects, label: `${qty} ${name} came back` })])
    },

    addProduct({ product, photos }) {
      const change = op('create_product', product, { label: `New item: ${product.name}` })
      return save([change], {
        photos: photos.map((photo, index) => ({ ...photo, product_id: change.op_id, sort_order: index })),
        clearDrafts: ['add', 'add-photos'],
      })
    },

    /** For a photo that is still on this phone. False when it has left already. */
    async setQueuedColour(photoId, colour) {
      return (await db.photoQueue.update(photoId, { colour })) > 0
    },

    addPhotos(productId, photos, firstOrder) {
      return saveOps(db, [], {
        photos: photos.map((photo, i) => ({ ...photo, product_id: productId, sort_order: firstOrder + i })),
      }).then(poke)
    },

    editProduct: (productId, name, fields) =>
      save([op('edit_product', { product_id: productId, ...fields }, { label: `Edit ${name}` })]),

    editVariant: (variantId, name, fields) =>
      save([op('edit_variant', { variant_id: variantId, ...fields }, { label: `Edit ${name}` })]),

    addVariant: (productId, name, fields) =>
      save([op('add_variant', { product_id: productId, ...fields }, { label: `New size or colour for ${name}` })]),

    /** Many at once, from a spreadsheet or from photos. `photos` has a list for
     *  each product, in the same order. */
    addProducts(products, { photos = [], ...more } = {}) {
      const ops = products.map((product) => op('create_product', product, { label: `New item: ${product.name}` }))
      const queue = photos.flatMap((list, i) =>
        list.map((photo, index) => ({ ...photo, product_id: ops[i].op_id, sort_order: index })),
      )
      return save(ops, { ...more, photos: queue })
    },

    hold: ({ variant, name, qty, customer, until }) =>
      save([op('hold', { variant_id: variant.id, qty, customer, until }, { label: `Reserve ${qty} ${name} for ${customer}` })]),

    releaseHold: (hold, name) =>
      save([op('close_hold', { hold_id: hold.id, sold: false }, { label: `${name} is not reserved any more` })]),

    /** The customer paid: the sale and the end of the reservation go together. */
    sellHold({ hold, variant, name, price, channelId, payment = 'mpesa' }) {
      const items = [{ variant_id: variant.id, qty: hold.qty, unit_price_cents: price }]
      const payload = { channel_id: channelId, payment_method: payment, mpesa_ref: null, items }
      const effects = [{ variant_id: variant.id, change: -hold.qty }]
      return save([
        op('sale', payload, { effects, label: `Sold ${hold.qty} ${name} to ${hold.customer}` }),
        op('close_hold', { hold_id: hold.id, sold: true }, { label: `End of the reservation for ${hold.customer}` }),
      ])
    },

    /** Undo that sale, and reserve the piece again. */
    undoSellHold({ saleId, hold, variant, name }) {
      const effects = [{ variant_id: variant.id, change: hold.qty }]
      return save([
        op('void_sale', { sale_id: saleId, reason: 'Undo' }, { effects, label: `Undo sale of ${name}` }),
        op('hold', { variant_id: variant.id, qty: hold.qty, customer: hold.customer, until: hold.until }, { label: `Reserve ${name} again` }),
      ])
    },

    restock({ lines, supplier }) {
      const effects = lines.map(({ variant_id, qty }) => ({ variant_id, change: qty }))
      const pieces = lines.reduce((sum, line) => sum + line.qty, 0)
      const change = op('intake', { supplier, lines }, { effects, label: `Restock of ${pieces}` })
      return save([change], { clearDrafts: ['restock'] })
    },

    startCount: (categoryId) =>
      save([op('start_count', { category_id: categoryId }, { label: 'Start of a quick count' })]),

    countLine: (line) => save([countLine(line)]),

    finishCount: (countId) =>
      save([op('finish_count', { count_id: countId }, { label: 'End of a quick count' })], {
        clearDrafts: ['count'],
      }),

    /** Fix one size: a quick count with a single line. */
    fixCount({ categoryId, ...line }) {
      const start = op('start_count', { category_id: categoryId }, { label: 'Start of a count fix' })
      const countId = start.op_id
      const end = op('finish_count', { count_id: countId }, { label: 'End of a count fix' })
      return save([start, countLine({ countId, ...line }), end])
    },
  }

  function countLine({ countId, variant, name, expected, counted, reason = null }) {
    const payload = { count_id: countId, variant_id: variant.id, expected, counted, reason }
    const effects = [{ variant_id: variant.id, change: counted - expected }]
    return op('count_line', payload, { effects, label: `Count of ${name}: ${counted}` })
  }
}
