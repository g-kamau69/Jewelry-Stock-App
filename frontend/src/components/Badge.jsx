export function Badge({ kind, children }) {
  return <span className={`badge badge-${kind}`}>{children}</span>
}

/** How many are left of one size. */
export function Left({ variant }) {
  const { status, on_hand, reserved } = variant
  if (reserved > 0 && on_hand > 0 && status !== 'check') return <Badge kind={status === 'low' ? 'low' : 'ok'}>{on_hand} left, {reserved} reserved</Badge>
  if (status === 'check') return <Badge kind="check">{on_hand}, check count</Badge>
  if (status === 'sold_out') return <Badge kind="sold_out">Sold out</Badge>
  if (status === 'low') return <Badge kind="low">Low, {on_hand} left</Badge>
  return <Badge kind="ok">{on_hand} left</Badge>
}
