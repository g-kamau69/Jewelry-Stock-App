// Categories and sales channels.
export const lists = (call) => ({
  addCategory: (category) => call('POST', '/categories', category),
  addChannel: (channel) => call('POST', '/channels', channel),
  editChannel: (id, changes) => call('PATCH', `/channels/${id}`, changes),
})
