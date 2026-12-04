import { withoutTrailingSlash } from 'ufo'
import { getSiteConfig } from '#site-config/server/composables'

/** 記事に記載される Cloudflare Images の画像 ID */
const imageIdPath = /^\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/i

export default defineNitroPlugin((nitroApp) => {
  const { cloudflareImageHash } = useRuntimeConfig().public
  const imageDeliveryPath = `/cdn-cgi/imagedelivery/${cloudflareImageHash}/`

  nitroApp.hooks.hook('sitemap:resolved', ({ event, urls }) => {
    const site = getSiteConfig(event)
    const siteOrigin = new URL(site.url).origin

    for (const url of urls) {
      if (!url.images) {
        continue
      }

      url.images = url.images.filter((image) => {
        const imageUrl = URL.parse(image.loc, site.url)
        return (
          !imageUrl ||
          imageUrl.origin !== siteOrigin ||
          !imageIdPath.test(imageUrl.pathname)
        )
      })
    }
  })

  // サイトマップによる末尾スラッシュの正規化後に配信用 URL を補正する。
  nitroApp.hooks.hook('sitemap:output', (context) => {
    const siteOrigin = new URL(getSiteConfig(context.event).url).origin
    const imageDeliveryPrefix = `${siteOrigin}${imageDeliveryPath}`

    context.sitemap = context.sitemap.replaceAll(
      /<image:loc>([^<]+)<\/image:loc>/g,
      (element, loc: string) =>
        loc.startsWith(imageDeliveryPrefix)
          ? `<image:loc>${withoutTrailingSlash(loc, true)}</image:loc>`
          : element,
    )
  })
})
