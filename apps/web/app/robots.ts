import { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/dashboard/', '/explorer/', '/api/'], // Protect authenticated/data routes
    },
    sitemap: 'https://wildlife-research.org/sitemap.xml',
  }
}
