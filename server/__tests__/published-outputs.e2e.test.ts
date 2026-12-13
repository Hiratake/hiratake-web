import type { DocumentFragment } from 'happy-dom'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { XMLParser } from 'fast-xml-parser'
import { SyntaxValidator } from 'fast-xml-validator'
import { Window } from 'happy-dom'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import { PRODUCTION_SITE_URL } from '../../shared/site'

/** クラウド配信画像を含む代表記事の公開パス */
const articlePath = '/blog/20260320/'
/** RSS フィードに掲載する記事数 */
const rssPostCount = 10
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
  'content:encoded': z.string().optional(),
})
/** RSS 2.0 のフィード */
const rssSchema = z.object({
  rss: z.object({
    '@_version': z.literal('2.0'),
    channel: z.object({ item: rssItemSchema.array().length(rssPostCount) }),
  }),
})

/** 公開 URL を検証し、テストサーバーで使用するリクエストパスを返す */
const toRequestPath = (location: string) => {
  const url = new URL(location)
  expect(url.origin).toBe(PRODUCTION_SITE_URL)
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

/** 生成された HTML を解析して必要な情報を取り出す */
const readHtml = async <T>(
  html: string,
  read: (document: DocumentFragment) => T,
) => {
  const window = new Window()
  try {
    const template = window.document.createElement('template')
    template.innerHTML = html
    return read(template.content)
  } finally {
    await window.happyDOM.close()
  }
}

/** 生成された HTML から指定したメタタグの値を取得する */
const getMetaContent = (html: string, selector: string) =>
  readHtml(html, (document) =>
    document.querySelector(selector)?.getAttribute('content'),
  )

/** テストサーバーからページの HTML を取得する */
const fetchHtml = async (path: string) => {
  const response = await fetch(path, { redirect: 'error' })
  expect(response.status, path).toBe(200)
  return response.text()
}

/** ブログ一覧の投稿カードから記事 URL を表示順に取得する */
const fetchBlogPostUrls = async (path: string) =>
  readHtml(await fetchHtml(path), (document) =>
    Array.from(document.querySelectorAll('main article a[href]'), (anchor) => {
      const href = anchor.getAttribute('href') ?? ''
      expect(href, path).toMatch(/^\/blog\/\d{8}\/$/)
      return new URL(href, PRODUCTION_SITE_URL).href
    }),
  )

/** RSS フィードから記事項目を取得する */
const fetchRssPosts = async () => {
  const { rss } = rssSchema.parse(
    await fetchXml('/feed.xml', /^application\/rss\+xml\b/i),
  )
  return rss.channel.item
}

/** 記事ページの本文に RSS へ配信できる内容があるかを確認する */
const hasPublishableArticleBody = async (path: string) =>
  readHtml(await fetchHtml(path), (document) => {
    const body = document.querySelector(
      'main article > [data-slot="center"] > div:not([data-slot])',
    )
    expect.assert(body, `${path} の記事本文の領域が見つかる`)

    if (body.querySelector('img[src], hr')) return true

    return Array.from(
      body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre'),
    ).some((element) => {
      const text = element.textContent.trim()
      return text !== '' && text !== 'コンテンツがありません。'
    })
  })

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
    expect(entries.map(({ loc }) => loc)).toContain(`${PRODUCTION_SITE_URL}/`)
    const article = entries.find(
      ({ loc }) => loc === `${PRODUCTION_SITE_URL}${articlePath}`,
    )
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
    const diff = new PNG({ width, height })
    const maxChangedPixels = 50
    // 実行
    const png = await fetchArticleOgImage()
    PNG.bitblt(png, titleRegion, 240, 160, width, height, 0, 0)
    const changedPixels = pixelmatch(
      baseline.data,
      titleRegion.data,
      diff.data,
      width,
      height,
    )
    // 検証
    let message = 'タイトル領域で基準画像と異なるピクセル数'
    if (changedPixels > maxChangedPixels) {
      const directory =
        process.env.OG_IMAGE_DIFF_DIR ||
        (await mkdtemp(join(tmpdir(), 'hiratake-og-diff-')))
      await mkdir(directory, { recursive: true })
      const diffPath = join(directory, 'og-title-20260320-diff.png')
      await writeFile(diffPath, PNG.sync.write(diff))
      message += `（${changedPixels} ピクセル、差分 PNG は ${diffPath}）`
    }
    expect(changedPixels, message).toBeLessThanOrEqual(maxChangedPixels)
  })

  test('RSS フィードにブログ一覧の先頭 10 件が掲載順どおりに並ぶ', async () => {
    // 実行
    const [posts, blogPostUrls] = await Promise.all([
      fetchRssPosts(),
      fetchBlogPostUrls('/blog/'),
    ])
    // 検証
    const links = posts.map(({ link }) => link)
    expect(links).toEqual(blogPostUrls.slice(0, rssPostCount))
    expect(new Set(links).size).toBe(rssPostCount)
    const dates = posts.map(({ pubDate }) => Date.parse(pubDate))
    expect(dates.every(Number.isFinite)).toBe(true)
    expect(dates).toEqual(dates.toSorted((first, second) => second - first))
  })

  test('配信対象の本文がある記事は RSS フィードに本文が含まれる', async () => {
    // 実行
    const posts = await fetchRssPosts()
    const articles = await Promise.all(
      posts.map(async (post) => {
        const path = toRequestPath(post.link)
        return { post, path, hasBody: await hasPublishableArticleBody(path) }
      }),
    )
    // 検証
    for (const { post, path, hasBody } of articles) {
      if (!hasBody) continue
      expect(
        post['content:encoded']?.trim(),
        `${path} の RSS 本文`,
      ).toBeTruthy()
    }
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

  test('ブログ一覧の 1 ページ目と 2 ページ目に記事が日付順で掲載される', async () => {
    // 準備
    const pageSize = 20
    const articleFilePattern = /^(\d{4})\/(\d{2})\/(\d{2})\.md$/
    const files = await readdir(
      new URL('../../content/blog/', import.meta.url),
      {
        recursive: true,
      },
    )
    const expectedUrls = files
      .map((file) => file.split(sep).join('/'))
      .filter((file) => articleFilePattern.test(file))
      .sort()
      .reverse()
      .slice(0, pageSize * 2)
      .map(
        (file) =>
          PRODUCTION_SITE_URL +
          file.replace(articleFilePattern, '/blog/$1$2$3/'),
      )
    // 実行
    const [firstPage, secondPage] = await Promise.all([
      fetchBlogPostUrls('/blog/'),
      fetchBlogPostUrls('/blog/page/2/'),
    ])
    // 検証
    expect(expectedUrls).toHaveLength(pageSize * 2)
    expect(firstPage, '/blog/').toEqual(expectedUrls.slice(0, pageSize))
    expect(secondPage, '/blog/page/2/').toEqual(expectedUrls.slice(pageSize))
  })

  test('ブログ一覧は 2 ページ目に noindex が付く', async () => {
    // 実行
    const robots = await Promise.all(
      ['/blog/', '/blog/page/2/'].map(async (path) =>
        getMetaContent(await fetchHtml(path), 'meta[name="robots"]'),
      ),
    )
    // 検証
    const [firstPage, secondPage] = robots.map((content) =>
      (content ?? '').split(',').map((directive) => directive.trim()),
    )
    expect(firstPage, '/blog/').not.toContain('noindex')
    expect(secondPage, '/blog/page/2/').toContain('noindex')
  })
})
