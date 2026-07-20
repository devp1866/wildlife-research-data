import type { Metadata } from "next";
import { Inter, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";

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
  title: {
    default: "Wildlife Research Data Platform",
    template: "%s | Wildlife Research Data Platform",
  },
  description: "Centralized workspace for ingest, folder organization, and review of camera-trap datasets.",
  keywords: ["wildlife research", "camera trap", "biodiversity database", "megadetector", "species classification"],
  authors: [{ name: "Devkumar" }],
  openGraph: {
    title: "Wildlife Research Data Platform",
    description: "Centralized field instrumentation workspace for managing camera trap images, folders, and classification review.",
    type: "website",
    locale: "en_IN",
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
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
