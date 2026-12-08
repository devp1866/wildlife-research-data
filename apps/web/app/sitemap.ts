import { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://wildlife-research.org';
  return [
    { url: base,                      lastModified: new Date(), changeFrequency: 'monthly', priority: 1 },
    { url: `${base}/about-us`,        lastModified: new Date(), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/support`,         lastModified: new Date(), changeFrequency: 'monthly', priority: 0.6 },
    { url: `${base}/contact`,         lastModified: new Date(), changeFrequency: 'yearly',  priority: 0.5 },
    { url: `${base}/privacy`,         lastModified: new Date(), changeFrequency: 'yearly',  priority: 0.3 },
    { url: `${base}/terms`,           lastModified: new Date(), changeFrequency: 'yearly',  priority: 0.3 },
  ];
}
