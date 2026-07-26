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
  description: "Open-source wildlife research platform. Upload camera trap images, auto-tag with MegaDetector and Google SpeciesNet, and manage ecological data efficiently.",
  keywords: ["wildlife research", "camera trap", "ecology", "AI", "SpeciesNet", "MegaDetector", "conservation technology"],
  authors: [{ name: "Wildlife Research Platform Team" }],
  creator: "Wildlife Research Platform",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://wildlifedata.example.com",
    title: "WildlifeData | AI-Powered Camera Trap Analysis",
    description: "Upload camera trap images and auto-tag them with AI. Built for ecologists.",
    siteName: "WildlifeData",
  },
  twitter: {
    card: "summary_large_image",
    title: "WildlifeData | AI-Powered Camera Trap Analysis",
    description: "Upload camera trap images and auto-tag them with AI. Built for ecologists.",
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
        <Toaster richColors position="bottom-right" />
      </body>
    </html>
  );
}
