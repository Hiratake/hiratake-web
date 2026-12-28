import type { Config } from 'prettier'

// https://prettier.io/docs/en/configuration.html
const Configuration: Config = {
  semi: false,
  singleQuote: true,
  plugins: ['prettier-plugin-tailwindcss'],
  overrides: [{ files: '**/*.jsonc', options: { trailingComma: 'none' } }],
}

export default Configuration
