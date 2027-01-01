// One piece in full, its history and its photos. Everything else about a piece
// comes with the sync.
export const products = (call) => ({
  get: (id) => call('GET', `/products/${id}`),
  moves: (variantId) => call('GET', `/variants/${variantId}/moves`),
  makeCover: (photoId) => call('PATCH', `/photos/${photoId}`, { is_cover: true }),
  setPhotoColour: (photoId, colour) => call('PATCH', `/photos/${photoId}`, { colour }),
  removePhoto: (photoId) => call('DELETE', `/photos/${photoId}`),
})
