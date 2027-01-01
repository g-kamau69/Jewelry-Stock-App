// Suggest what a new piece is, from its photo.
export const details = (call) => ({
  start: (id, photo) => call('PUT', `/photo-details/${id}`, photo),
  get: (id) => call('GET', `/photo-details/${id}`),
})
