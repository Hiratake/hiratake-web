import type { MinimarkNode } from '@nuxt/content'
import { describe, expect, test } from 'vitest'
import { generateContentFromMinimalNode } from '../content'

/** テスト用の画像配信設定 */
const options = {
  siteUrl: 'https://example.com/',
  cloudflareImageHash: 'test-account',
}

// ----------------------------------------
// generateContentFromMinimalNode
// ----------------------------------------
describe('generateContentFromMinimalNode', () => {
  test('本文に含まれる特殊文字がエスケープされる', () => {
    // 実行
    const result = generateContentFromMinimalNode(['a & b < c > "d"'], options)
    // 検証
    expect(result).toBe('a &amp; b &lt; c &gt; &quot;d&quot;')
  })

  test('リンクの URL に含まれる特殊文字がエスケープされる', () => {
    // 準備
    const nodes: MinimarkNode[] = [
      ['a', { href: '/blog/?from=rss&title="記事"' }, '記事'],
    ]
    // 実行
    const result = generateContentFromMinimalNode(nodes, options)
    // 検証
    expect(result).toBe(
      '<a href="/blog/?from=rss&amp;title=&quot;記事&quot;">記事</a>',
    )
  })

  test('コードブロック内の特殊文字がエスケープされる', () => {
    // 準備
    const nodes: MinimarkNode[] = [['pre', { code: "const tag = '<p>'" }]]
    // 実行
    const result = generateContentFromMinimalNode(nodes, options)
    // 検証
    expect(result).toBe(
      '<pre><code>const tag = &#39;&lt;p&gt;&#39;</code></pre>',
    )
  })

  test('画像の配信 URL が組み立てられ、代替テキストが保持される', () => {
    // 準備
    const nodes: MinimarkNode[] = [
      ['img', { src: 'folder/cover', alt: '表紙 & 裏表紙' }],
    ]
    // 実行
    const result = generateContentFromMinimalNode(nodes, options)
    // 検証
    expect(result).toBe(
      '<img src="https://example.com/cdn-cgi/imagedelivery/test-account/folder%2Fcover/w=1536" alt="表紙 &amp; 裏表紙" />',
    )
  })

  test('段落内の強調とリンクの入れ子構造が保持される', () => {
    // 準備
    const nodes: MinimarkNode[] = [
      [
        'p',
        {},
        '続きは',
        ['strong', {}, ['a', { href: '/blog/' }, 'ブログ']],
        'へ',
      ],
    ]
    // 実行
    const result = generateContentFromMinimalNode(nodes, options)
    // 検証
    expect(result).toBe(
      '<p>続きは<strong><a href="/blog/">ブログ</a></strong>へ</p>',
    )
  })

  test.each(['script', 'style'])(
    '%s 要素は子ノードごと本文から除外される',
    (tag) => {
      // 準備
      const nodes: MinimarkNode[] = [
        [tag, {}, '除外されるテキスト'],
        ['p', {}, '残る本文'],
      ]
      // 実行
      const result = generateContentFromMinimalNode(nodes, options)
      // 検証
      expect(result).toBe('<p>残る本文</p>')
    },
  )
})
