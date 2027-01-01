// The sales page. Days are Kenyan days, like 2027-01-31.
export const reports = (call) => ({
  sales: (start, end) => call('GET', `/reports/sales?start=${start}&end=${end}`),
})
