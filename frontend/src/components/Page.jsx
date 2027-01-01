import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { arrival, back } from '../lib/router.js'

export function Page({ title, backTo, children }) {
  const [from] = useState(arrival)
  return (
    <section className={`page page-${from}`}>
      <header className="page-head">
        {backTo && (
          <button className="icon-button" aria-label="Back" onClick={() => back(backTo)}>
            <ArrowLeft size={22} aria-hidden />
          </button>
        )}
        <h1>{title}</h1>
      </header>
      <div className="page-body">{children}</div>
    </section>
  )
}
