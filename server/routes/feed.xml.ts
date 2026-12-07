import { queryCollection } from '@nuxt/content/server'
import { Feed } from 'feed'
import { withoutTrailingSlash, withTrailingSlash } from 'ufo'
import { getSiteConfig } from '#site-config/server/composables'

export default defineEventHandler(async (event) => {
  /** ウェブサイトの情報 */
  const site = getSiteConfig(event)
  /** RSS 本文の画像 URL に使用する設定 */
  const contentOptions = {
    siteUrl: site.url,
    cloudflareImageHash: useRuntimeConfig(event).public.cloudflareImageHash,
  }
  /** ブログ一覧ページの情報 */
  const blogIndexContent = await queryCollection(event, 'diary').first()

  /**
   * 末尾のスラッシュの設定を反映したURLを返す
   * @param val URL
   * @returns 末尾のスラッシュの設定を反映したURL
   */
  const useTrailingSlash = (val: string) =>
    site?.trailingSlash ? withTrailingSlash(val) : withoutTrailingSlash(val)

  /** RSSフィード */
  const feed = new Feed({
    title: `${site.name || 'Hiratake Web'} Diary Feed`,
    description: blogIndexContent?.description || '',
    id: site.url,
    link: useTrailingSlash(`${site.url}/blog/`),
    language: site?.defaultLocale || 'ja',
    image: `${site.url}/logo.png`,
    copyright: site?.name || 'Hiratake Web',
  })
  /** ブログの投稿 */
  const posts = await queryCollection<'blog'>(event, 'blog')
    .order('created', 'DESC')
    .limit(10)
    .all()

  posts
    .filter((post) => post.path && post.title)
    .forEach((post) => {
      /** 投稿のURL */
      const url = useTrailingSlash(blogPathToUrl(post.path || ''))
      const link = new URL(url, site.url).toString()

      feed.addItem({
        title: post.title || '',
        id: link,
        link,
        description: post.description?.replace(/\r?\n/g, '') || '',
        content: generateContentFromMinimalNode(
          post.body.value,
          contentOptions,
        ),
        date: new Date(post.created || ''),
      })
    })

  return feed.rss2()
})
