import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Terms of service and data governance policies for the WildlifeData institutional camera trap management platform.',
  alternates: {
    canonical: 'https://wildlife-research.org/terms',
  },
  openGraph: {
    title: 'Terms of Service | WildlifeData',
    description: 'Terms of service and data governance policies for the WildlifeData institutional camera trap management platform.',
    url: 'https://wildlife-research.org/terms',
  },
};

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
