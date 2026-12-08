import { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/about-us', '/contact', '/support', '/privacy', '/terms'],
      disallow: [
        '/dashboard/',
        '/explorer/',
        '/review/',
        '/map/',
        '/cameras/',
        '/tags/',
        '/analytics/',
        '/documents/',
        '/settings/',
        '/invitations/',
        '/verify-mfa/',
        '/api/',
      ],
    },
    sitemap: 'https://wildlife-research.org/sitemap.xml',
  };
}
