import { Thumb } from './Photos.jsx'
import { Tag } from './Tag.jsx'

/** Which piece this is about: its photo, because most pieces carry no code. */
export function ItemHead({ item, code, children }) {
  return (
    <div className="item-head">
      <Thumb photo={item.photos[0]} code={item.code} />
      <div>
        <Tag code={code ?? item.code} />
        <h2>{children}</h2>
      </div>
    </div>
  )
}
