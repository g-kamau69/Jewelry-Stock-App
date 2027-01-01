// What a real iPhone or Android app can do and a web page can not. In the web
// version everything here falls back to the browser, or does nothing.
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { SplashScreen } from '@capacitor/splash-screen'

export const isNative = Capacitor.isNativePlatform()

/** A small shake: "tick" for a change of tab, "firm" for a hold, "done" for a sale. */
export function buzz(kind) {
  if (!isNative) return
  const shake =
    kind === 'done' ? Haptics.notification({ type: NotificationType.Success })
    : kind === 'firm' ? Haptics.impact({ style: ImpactStyle.Medium })
    : Haptics.impact({ style: ImpactStyle.Light })
  shake.catch(() => {}) // some phones have it switched off
}

/** Once the first screen is there. */
export function appReady() {
  if (!isNative) return
  SplashScreen.hide().catch(() => {})
  // The Back button of an Android phone. On the first screen it leaves the app.
  App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack && history.state?.depth) history.back()
    else App.minimizeApp()
  })
}

const base64 = (blob) =>
  new Promise((done, failed) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result.split(',')[1])
    reader.onerror = () => failed(reader.error)
    reader.readAsDataURL(blob)
  })

/** Give her a file. A phone app opens the share sheet: Files, WhatsApp, email. */
export async function giveFile(blob, name) {
  if (isNative) {
    const { uri } = await Filesystem.writeFile({ path: name, data: await base64(blob), directory: Directory.Cache })
    // Closing the share sheet without picking anything is not a fault.
    await Share.share({ title: name, files: [uri] }).catch(() => {})
    return null
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return 'Excel file saved to your downloads'
}

/** One small text file in the app's own folder, which the phone never clears. */
export function textFile(path) {
  const place = { path, directory: Directory.Data }
  return {
    /** The text, or null if there is no such file. */
    async read() {
      const { files } = await Filesystem.readdir({ path: '', directory: Directory.Data })
      if (!files.some((file) => file.name === path)) return null
      return (await Filesystem.readFile({ ...place, encoding: Encoding.UTF8 })).data
    },
    write: (data) => Filesystem.writeFile({ ...place, data, encoding: Encoding.UTF8 }),
  }
}
