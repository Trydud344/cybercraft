const basePath = process.env.NEXT_PUBLIC_BASE_PATH || ''

export default {
  devIndicators: false,
  basePath,
  ...(basePath && { output: 'export', trailingSlash: true }),
}
