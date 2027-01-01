// Find a piece by its photo.
export const searches = (call) => ({
  start: (id, photo) => call('PUT', `/photo-searches/${id}`, photo),
  get: (id) => call('GET', `/photo-searches/${id}`),
  answer: (id, productId) => call('POST', `/photo-searches/${id}/answer`, { product_id: productId }),
})
