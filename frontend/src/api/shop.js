// The look of the shop. `kind` is logo or welcome.
export const shop = (call) => ({
  edit: (changes) => call('PATCH', '/shop', changes),
  setPicture: (kind, picture) => call('PUT', `/shop/pictures/${kind}`, picture),
  removePicture: (kind) => call('DELETE', `/shop/pictures/${kind}`),
  picture: (id) => call('GET', `/shop/pictures/${id}`, undefined, { blob: true }),
})
