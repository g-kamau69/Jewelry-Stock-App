import { dropProblem, retryProblems } from '../../lib/db.js'
import { useShop } from '../../shop.js'
import { say } from '../../components/Toast.jsx'
import { Page } from '../../components/Page.jsx'
import { SureButton } from '../../components/SureButton.jsx'

export default function Problems() {
  const { db, problems, sync } = useShop()
  const again = async () => {
    await retryProblems(db)
    const ok = await sync.run()
    if (!ok) return say('No connection. They will be sent later.')
    const left = await db.problems.count()
    say(left ? 'Some still could not be saved' : 'All saved now')
  }
  return (
    <Page title="Needs a look" backTo="/more">
      {problems.length ? (
        <>
          <p>The server did not accept these, so they are not in your counts.</p>
          <ul className="lines">
            {[...problems].sort((a, b) => a.seq - b.seq).map((op) => (
              <li key={op.op_id}>
                <div>
                  <strong>{op.label}</strong>
                  <small>{new Date(op.happened_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  <p>{op.reason}</p>
                  <SureButton sure="Yes, remove it" onSure={() => dropProblem(db, op.op_id)}>Remove</SureButton>
                </div>
              </li>
            ))}
          </ul>
          <button className="button button-wide" onClick={again}>Try all again</button>
        </>
      ) : (
        <p>Everything was accepted.</p>
      )}
    </Page>
  )
}
