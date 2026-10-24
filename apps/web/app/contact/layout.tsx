import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact & Institutional Support',
  description: 'Get in touch with the WildlifeData engineering team for institutional deployments, dataset integrations, or technical support.',
  alternates: {
    canonical: 'https://wildlife-research.org/contact',
  },
  openGraph: {
    title: 'Contact Us | WildlifeData',
    description: 'Get in touch with the WildlifeData engineering team for institutional deployments, dataset integrations, or technical support.',
    url: 'https://wildlife-research.org/contact',
  },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
