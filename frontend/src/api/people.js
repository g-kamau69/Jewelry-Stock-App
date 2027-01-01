// Login, and the people in the shop.
export const people = (call) => ({
  logIn: (phone, pin) => call('POST', '/auth/login', { phone, pin }),
  logOut: () => call('POST', '/auth/logout'),
  staff: () => call('GET', '/staff'),
  addStaff: (person) => call('POST', '/staff', person),
  editStaff: (id, changes) => call('PATCH', `/staff/${id}`, changes),
})
