/** The item's code on a paper tag, like the one tied to the piece. */
export function Tag({ code, big }) {
  return (
    <span className={`tag${big ? ' tag-big' : ''}${code ? '' : ' tag-coming'}`}>
      {code ?? 'Code coming'}
    </span>
  )
}
