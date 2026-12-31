import type { Metadata } from "next";
import { Inter, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from 'sonner';

const fontSans = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const fontHeading = Space_Grotesk({
  variable: "--font-heading",
  subsets: ["latin"],
});

const fontMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://wildlife-research.org'),
  title: {
    default: "WildlifeData | AI-Powered Camera Trap Analysis",
    template: "%s | WildlifeData"
  },
  description: "Institutional AI platform for global camera trap research. Automate species classification with MegaDetector V6 and Google SpeciesNet, manage biodiversity records, and export TDWG Camtrap DP & Darwin Core packages.",
  keywords: [
    "wildlife research",
    "camera trap analysis",
    "MegaDetector V6",
    "Google SpeciesNet",
    "Camtrap DP",
    "Darwin Core export",
    "biodiversity monitoring",
    "ecological data management",
    "AI species classification"
  ],
  authors: [{ name: "Wildlife Research Platform Team" }],
  creator: "Wildlife Research Platform",
  alternates: {
    canonical: "https://wildlife-research.org",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://wildlife-research.org",
    title: "WildlifeData | AI-Powered Camera Trap Analysis",
    description: "Automate camera trap classification with MegaDetector V6 and Google SpeciesNet. Institutional data management built for ecologists.",
    siteName: "WildlifeData",
  },
  twitter: {
    card: "summary_large_image",
    title: "WildlifeData | AI-Powered Camera Trap Analysis",
    description: "Automate camera trap classification with MegaDetector V6 and Google SpeciesNet. Institutional data management built for ecologists.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${fontSans.variable} ${fontHeading.variable} ${fontMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-base">
        {children}
        <Toaster
          theme="light"
          richColors
          closeButton
          position="bottom-right"
          toastOptions={{
            className: "font-sans border border-border-subtle shadow-md rounded-md",
          }}
        />
      </body>
    </html>
  );
}
