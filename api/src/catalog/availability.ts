import type { Ebook, StoreSettings } from '../generated/prisma/client.js'

type AvailabilityEbook = Pick<Ebook, 'active' | 'pdfPath'>

export const isEbookAvailable = (ebook: AvailabilityEbook) => ebook.active && !!ebook.pdfPath

export const isBundleAvailable = (
  settings: Pick<StoreSettings, 'bundleActive' | 'bundlePrice'>,
  ebooks: readonly AvailabilityEbook[],
) => {
  const activeEbooks = ebooks.filter((ebook) => ebook.active)
  return settings.bundleActive
    && Number(settings.bundlePrice) > 0
    && activeEbooks.length > 0
    && activeEbooks.every(isEbookAvailable)
}
