// Spreadsheets, out and in.
export const files = (call) => ({
  everything: () => call('GET', '/export.xlsx', undefined, { blob: true }),
  emptySheet: () => call('GET', '/import/template.xlsx', undefined, { blob: true }),
  readSheet: (file) => call('POST', '/import/read', file),
})
