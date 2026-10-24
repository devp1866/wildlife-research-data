import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy & Endangered Species Protection',
  description: 'Our privacy policy details how WildlifeData safeguards researcher data, obfuscates endangered species GPS coordinates, and protects sensitive biodiversity data.',
  alternates: {
    canonical: 'https://wildlife-research.org/privacy',
  },
  openGraph: {
    title: 'Privacy Policy | WildlifeData',
    description: 'Our privacy policy details how WildlifeData safeguards researcher data and obfuscates endangered species GPS coordinates.',
    url: 'https://wildlife-research.org/privacy',
  },
};

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
