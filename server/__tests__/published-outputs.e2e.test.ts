import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { XMLParser } from 'fast-xml-parser'
import { SyntaxValidator } from 'fast-xml-validator'
import { Window } from 'happy-dom'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { describe, expect, test } from 'vitest'
import { z } from 'zod'

/** ビルドに使用するサイトのオリジン */
const siteOrigin = new URL(process.env.CF_PAGES_URL || 'https://hiratake.dev')
  .origin
/** クラウド配信画像を含む代表記事の公開パス */
const articlePath = '/blog/20260320/'
/** サイトマップの画像 URL 補正を確かめる画像 ID */
const articleImageIds = [
  '3cccddce-8076-475e-3a38-bfd81cd63500',
  'b4e12f8f-e4b3-4e40-0ae9-c247d51fe900',
]
/** XML の要素が 1 件の場合も配列として扱うパーサー */
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  isArray: (name) => ['sitemap', 'url', 'image:image', 'item'].includes(name),
})
/** サイトマップ内の画像 URL */
const sitemapImageSchema = z.object({ 'image:loc': z.url() })
/** サイトマップ内の公開 URL */
const sitemapEntrySchema = z.object({
  loc: z.url(),
  'image:image': sitemapImageSchema.array().default([]),
})
/** サイトマップに掲載される URL と画像 */
const urlSetSchema = z.object({
  urlset: z.object({ url: sitemapEntrySchema.array().min(1) }),
})
/** サイトマップ本体または子サイトマップへの索引 */
const sitemapSchema = z.union([
  urlSetSchema,
  z.object({
    sitemapindex: z.object({
      sitemap: z.array(z.object({ loc: z.url() })).min(1),
    }),
  }),
])
/** RSS の記事項目 */
const rssItemSchema = z.object({
  title: z.string().trim().min(1),
  link: z.url(),
  pubDate: z.string(),
})
/** RSS 2.0 のフィード */
const rssSchema = z.object({
  rss: z.object({
    '@_version': z.literal('2.0'),
    channel: z.object({ item: rssItemSchema.array().min(1).max(10) }),
  }),
})

/** 公開 URL を検証し、テストサーバーで使用するリクエストパスを返す */
const toRequestPath = (location: string) => {
  const url = new URL(location)
  expect(url.origin).toBe(siteOrigin)
  return url.pathname + url.search
}

/** テストサーバーから XML を取得し、構文を検証する */
const fetchXml = async (
  path: string,
  contentType: RegExp,
): Promise<unknown> => {
  const response = await fetch(path, { redirect: 'error' })
  expect(response.status, path).toBe(200)
  expect(response.headers.get('content-type'), path).toMatch(contentType)
  const xml = await response.text()
  expect(
    () => SyntaxValidator.validate(xml, { multipleRoots: false }),
    path,
  ).not.toThrow()
  return xmlParser.parse(xml)
}

/** 生成された HTML から指定したメタタグの値を取得する */
const getMetaContent = async (html: string, selector: string) => {
  const window = new Window()
  try {
    const template = window.document.createElement('template')
    template.innerHTML = html
    return template.content.querySelector(selector)?.getAttribute('content')
  } finally {
    await window.happyDOM.close()
  }
}

/** 代表記事の HTML から OG 画像を取得して PNG として読み込む */
const fetchArticleOgImage = async () => {
  const page = await fetch(articlePath, { redirect: 'error' })
  expect(page.status).toBe(200)
  const imageUrl = await getMetaContent(
    await page.text(),
    'meta[property="og:image"]',
  )
  expect.assert(imageUrl, '記事に og:image が含まれる')
  const image = await fetch(toRequestPath(imageUrl), { redirect: 'error' })
  expect(image.status).toBe(200)
  expect(image.headers.get('content-type')).toMatch(/^image\/png\b/i)
  return PNG.sync.read(Buffer.from(await image.arrayBuffer()))
}

await setup({
  rootDir: fileURLToPath(new URL('../../', import.meta.url)),
  setupTimeout: 420_000,
})

// ----------------------------------------
// 公開用の生成結果
// ----------------------------------------
describe('公開用の生成結果', () => {
  test('サイトマップに公開ページと補正済みの配信画像 URL が掲載される', async () => {
    // 準備
    const contentType = /^(?:application|text)\/xml\b/i
    // 実行
    const sitemap = sitemapSchema.parse(
      await fetchXml('/sitemap.xml', contentType),
    )
    const urlSets =
      'urlset' in sitemap
        ? [sitemap]
        : await Promise.all(
            sitemap.sitemapindex.sitemap.map(async ({ loc }) =>
              urlSetSchema.parse(
                await fetchXml(toRequestPath(loc), contentType),
              ),
            ),
          )
    const entries = urlSets.flatMap(({ urlset }) => urlset.url)
    // 検証
    expect(entries.map(({ loc }) => loc)).toContain(`${siteOrigin}/`)
    const article = entries.find(({ loc }) => loc === siteOrigin + articlePath)
    expect.assert(article, `${articlePath} がサイトマップに掲載される`)
    const imageUrls = article['image:image'].map(
      (image) => new URL(image['image:loc']),
    )
    for (const id of articleImageIds) {
      const matches = imageUrls
        .filter(({ pathname }) => pathname.includes(id))
        .map(({ href }) => toRequestPath(href))
      expect(matches, id).toEqual([
        expect.stringMatching(
          new RegExp(`^/cdn-cgi/imagedelivery/[^/]+/${id}/w=1536$`),
        ),
      ])
    }
  })

  test('記事の og:image から生成された PNG 画像が取得できる', async () => {
    // 実行
    const png = await fetchArticleOgImage()
    // 検証
    expect(png.width).toBeGreaterThan(0)
    expect(png.height).toBeGreaterThan(0)
  })

  test('OG 画像のタイトルにローマ数字を含む文字列が基準画像どおり描画される', async () => {
    // 準備
    const baseline = PNG.sync.read(
      await readFile(
        new URL('./fixtures/og-title-20260320.png', import.meta.url),
      ),
    )
    const { width, height } = baseline
    // 元画像のタイトル周辺だけを切り出す。サイズは基準画像に合わせる。
    const titleRegion = new PNG({ width, height })
    // 実行
    const png = await fetchArticleOgImage()
    PNG.bitblt(png, titleRegion, 240, 160, width, height, 0, 0)
    const changedPixels = pixelmatch(
      baseline.data,
      titleRegion.data,
      null,
      width,
      height,
    )
    // 検証
    expect(
      changedPixels,
      'タイトル領域で基準画像と異なるピクセル数',
    ).toBeLessThanOrEqual(50)
  })

  test('RSS フィードに公開記事が新しい順で掲載される', async () => {
    // 実行
    const { rss } = rssSchema.parse(
      await fetchXml('/feed.xml', /^application\/rss\+xml\b/i),
    )
    const posts = rss.channel.item
    // 検証
    for (const { link } of posts) {
      expect(toRequestPath(link)).toMatch(/^\/blog\/\d{8}\/$/)
    }
    expect(new Set(posts.map(({ link }) => link)).size).toBe(posts.length)
    const dates = posts.map(({ pubDate }) => Date.parse(pubDate))
    expect(dates.every(Number.isFinite)).toBe(true)
    expect(dates).toEqual(dates.toSorted((first, second) => second - first))
  })
})

// ----------------------------------------
// ブログのルーティング
// ----------------------------------------
describe('ブログのルーティング', { timeout: 30_000 }, () => {
  test('存在しない記事の URL には HTTP 404 が返る', async () => {
    // 実行
    const response = await fetch('/blog/19000101/', { redirect: 'error' })
    // 検証
    expect(response.status).toBe(404)
  })

  test('ブログ一覧の 2 ページ目には noindex が付く', async () => {
    // 実行
    const response = await fetch('/blog/page/2/', { redirect: 'error' })
    const robots = await getMetaContent(
      await response.text(),
      'meta[name="robots"]',
    )
    // 検証
    expect(response.status).toBe(200)
    const directives = robots?.split(',').map((directive) => directive.trim())
    expect(directives).toContain('noindex')
  })
})
