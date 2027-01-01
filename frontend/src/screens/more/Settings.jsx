import { useState } from 'react'
import { knowsWifi, settings } from '../../lib/local.js'
import { useShop } from '../../shop.js'
import { NumberField } from '../../components/fields.jsx'
import { Page } from '../../components/Page.jsx'
import Categories from './Categories.jsx'
import Channels from './Channels.jsx'

export default function Settings() {
  const { isOwner, categories, channels, sync } = useShop()
  const { wifiOnly, lowLevel } = settings.use()
  const [low, setLow] = useState(String(lowLevel))
  return (
    <Page title="Settings" backTo="/more">
      <label className="switch">
        <span>Send photos on Wi-Fi only</span>
        <input
          type="checkbox"
          role="switch"
          checked={wifiOnly}
          disabled={!knowsWifi()}
          onChange={(event) => {
            settings.set({ wifiOnly: event.target.checked })
            sync.uploadPhotos()
          }}
        />
      </label>
      {!knowsWifi() && <p className="hint">This browser cannot tell Wi-Fi from mobile data. Chrome on Android can.</p>}
      <NumberField
        label="Show Low at"
        hint="For new items added on this device"
        value={low}
        onChange={(value) => {
          setLow(value)
          if (value) settings.set({ lowLevel: Number(value) })
        }}
      />
      {isOwner && <Categories categories={categories} />}
      {isOwner && <Channels channels={channels} />}
    </Page>
  )
}
