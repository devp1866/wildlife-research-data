import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About Us',
  description: 'Learn about WildlifeData, our open-source institutional AI platform for camera trap analysis, species classification, and biodiversity monitoring.',
  alternates: {
    canonical: 'https://wildlife-research.org/about-us',
  },
  openGraph: {
    title: 'About Us | WildlifeData',
    description: 'Learn about WildlifeData, our open-source institutional AI platform for camera trap analysis, species classification, and biodiversity monitoring.',
    url: 'https://wildlife-research.org/about-us',
  },
};

export default function AboutUsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
