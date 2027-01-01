// Every address of the server, by area. Screens call these and never write an
// address themselves. `call` is made in client.js.
import { details } from './details.js'
import { files } from './files.js'
import { lists } from './lists.js'
import { people } from './people.js'
import { products } from './products.js'
import { reports } from './reports.js'
import { searches } from './searches.js'
import { shop } from './shop.js'

export const createApi = (call) => ({
  details: details(call),
  files: files(call),
  lists: lists(call),
  people: people(call),
  products: products(call),
  reports: reports(call),
  searches: searches(call),
  shop: shop(call),
})
