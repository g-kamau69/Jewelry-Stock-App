// Categories, sales channels and places.
export const lists = (call) => ({
  addCategory: (category) => call('POST', '/categories', category),
  addChannel: (channel) => call('POST', '/channels', channel),
  editChannel: (id, changes) => call('PATCH', `/channels/${id}`, changes),
  addPlace: (place) => call('POST', '/places', place),
  editPlace: (id, changes) => call('PATCH', `/places/${id}`, changes),
})
