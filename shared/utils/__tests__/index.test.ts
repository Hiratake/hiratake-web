import { describe, expect, test } from 'vitest'
import { blogPathToUrl, blogUrlToPath } from '../index'

// ----------------------------------------
// blogUrlToPath
// ----------------------------------------
describe('blogUrlToPath', () => {
  test.each(['/blog/20260320/', '/blog/20260320'])(
    '「%s」の場合、年月日で区切られたコンテンツのパスが返る',
    (url) => {
      // 実行
      const result = blogUrlToPath(url)
      // 検証
      expect(result).toBe('/blog/2026/03/20')
    },
  )

  test.each(['/about/', '/blog/2026032/'])(
    '「%s」の場合、入力がそのまま返る',
    (url) => {
      // 実行
      const result = blogUrlToPath(url)
      // 検証
      expect(result).toBe(url)
    },
  )

  test('空文字の場合、空文字が返る', () => {
    // 実行
    const result = blogUrlToPath('')
    // 検証
    expect(result).toBe('')
  })
})

// ----------------------------------------
// blogPathToUrl
// ----------------------------------------
describe('blogPathToUrl', () => {
  test('年月日で区切られたパスの場合、末尾にスラッシュが付いた記事 URL が返る', () => {
    // 実行
    const result = blogPathToUrl('/blog/2026/03/20')
    // 検証
    expect(result).toBe('/blog/20260320/')
  })

  test.each(['/about/', '/blog/2026/3/20', '/blog/2026/03/20/'])(
    '「%s」の場合、入力がそのまま返る',
    (path) => {
      // 実行
      const result = blogPathToUrl(path)
      // 検証
      expect(result).toBe(path)
    },
  )

  test('空文字の場合、空文字が返る', () => {
    // 実行
    const result = blogPathToUrl('')
    // 検証
    expect(result).toBe('')
  })
})
