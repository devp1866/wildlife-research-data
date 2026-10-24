'use client';

import Link from "next/link";
import { 
  ArrowRight, Brain, 
  ShieldCheck, ShieldAlert, Layers, Battery, FileText
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthNavigation } from "@/components/auth-navigation";

export default function Home() {
  return (
    <div className="flex flex-col min-h-screen bg-base selection:bg-accent-forest/20">
      {/* Header */}
      <header className="fixed top-0 w-full z-50 bg-(--canopy-deep)/90 backdrop-blur-md border-b border-border/10">
        <div className="container mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm shadow-sm">
              W
            </div>
            <span className="font-heading font-semibold text-white tracking-wide">WildlifeData</span>
          </div>
          <AuthNavigation />
        </div>
      </header>

      <main className="flex-1">
        {/* Structured Data (JSON-LD) for Search Engine Rich Snippets */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "SoftwareApplication",
                  "name": "WildlifeData",
                  "applicationCategory": "ScienceApplication",
                  "operatingSystem": "Web",
                  "url": "https://wildlife-research.org",
                  "description": "Institutional AI platform for global camera trap research, automated species classification with MegaDetector V6 and Google SpeciesNet, and Darwin Core data packaging.",
                  "offers": {
                    "@type": "Offer",
                    "price": "0",
                    "priceCurrency": "USD"
                  }
                },
                {
                  "@type": "Organization",
                  "name": "Wildlife Research Platform",
                  "url": "https://wildlife-research.org"
                }
              ]
            })
          }}
        />
        {/* Hero Section */}
        <section className="relative overflow-hidden min-h-[90vh] flex items-center pt-24 pb-16 bg-canopy-deep text-white">
          <div className="absolute inset-0 bg-linear-to-b from-black/30 via-black/50 to-black/80 z-0" />
          
          <div className="container mx-auto px-6 text-center max-w-4xl relative z-10">
            <div className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs sm:text-sm font-medium text-white mb-8 backdrop-blur-sm shadow-sm">
              <span className="flex h-2 w-2 rounded-full bg-accent-amber mr-2 shadow-[0_0_8px_rgba(181,114,11,0.8)]"></span>
              MegaDetector V6 + Google SpeciesNet + TDWG Camtrap DP
            </div>
            
            <h1 className="text-4xl sm:text-6xl md:text-7xl font-bold font-heading tracking-tight mb-6 text-balance leading-tight drop-shadow-md text-white">
              Institutional AI Platform for <span className="text-accent-amber">Global Camera Trap</span> Research
            </h1>
            
            <p className="text-lg sm:text-xl text-white/90 mb-10 max-w-2xl mx-auto text-balance drop-shadow-sm font-normal leading-relaxed">
              Automate species classification, detect human &amp; vehicle activity, cluster burst sequences, and generate audit-sealed ESG biodiversity certificates at scale.
            </p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link href="/register">
                <Button size="lg" className="h-14 px-8 bg-accent-amber hover:bg-accent-amber/90 text-white rounded-full font-medium text-lg border-0 shadow-lg transition-transform hover:scale-105">
                  Start Free Project
                  <ArrowRight className="ml-2 h-5 w-5" />
                </Button>
              </Link>
              <Link href="/login">
                <Button size="lg" variant="outline" className="h-14 px-8 rounded-full border-white/30 text-white hover:bg-white/10 hover:text-white transition-colors bg-transparent">
                  Log In
                </Button>
              </Link>
            </div>

            {/* Quick Metrics Bar */}
            <div className="mt-16 pt-8 border-t border-white/15 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
              <div>
                <div className="text-2xl sm:text-3xl font-bold font-heading text-white">10,000+</div>
                <div className="text-xs text-white/70 mt-0.5">Global Taxa Cataloged</div>
              </div>
              <div>
                <div className="text-2xl sm:text-3xl font-bold font-heading text-accent-amber">MegaDetector V6</div>
                <div className="text-xs text-white/70 mt-0.5">Animal, Human, Vehicle CV</div>
              </div>
              <div>
                <div className="text-2xl sm:text-3xl font-bold font-heading text-emerald-400">TDWG Standard</div>
                <div className="text-xs text-white/70 mt-0.5">Camtrap DP 1.0 Export</div>
              </div>
              <div>
                <div className="text-2xl sm:text-3xl font-bold font-heading text-sky-400">SHA-256</div>
                <div className="text-xs text-white/70 mt-0.5">Cryptographic ESG Provenance</div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="py-24 bg-surface-sunken">
          <div className="container mx-auto px-6">
            <div className="text-center mb-16 max-w-2xl mx-auto">
              <h2 className="text-3xl sm:text-4xl font-heading font-bold text-foreground mb-4">
                Built for Ecologists, Conservationists, and Wildlife Trusts
              </h2>
              <p className="text-muted-foreground text-[15px] sm:text-lg">
                Complete survey lifecycle management — from raw camera trap SD card dumps to peer-reviewed publication and ESG compliance.
              </p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                { 
                  icon: Brain, 
                  title: "MegaDetector V6 & SpeciesNet", 
                  desc: "Dual-stage vision pipeline: detects animal, human, and vehicle classes with pixel-level bounding boxes and identifies over 10,000 global species." 
                },
                { 
                  icon: ShieldAlert, 
                  title: "Smart Human Activity Triage", 
                  desc: "Automatic day/night classification distinguishes daytime ranger patrols from off-hour perimeter threats with 1-click triage actions." 
                },
                { 
                  icon: Layers, 
                  title: "Burst Sequence Clustering", 
                  desc: "Groups multi-shot camera trap bursts within 60s into unified biological events (30-min encounter windows) to eliminate double-counting." 
                },
                { 
                  icon: ShieldCheck, 
                  title: "IUCN Red List & Anti-Poaching GPS", 
                  desc: "Automatic conservation red-listing (CR, EN, VU) with role-based coordinate fuzzing protecting vulnerable rhino, tiger, and leopard habitats." 
                },
                { 
                  icon: Battery, 
                  title: "Station Fleet Health & Telemetry", 
                  desc: "Zero-IoT passive telemetry: extracts hardware EXIF, ambient temperatures, and models lithium/alkaline depletion curves to schedule field maintenance." 
                },
                { 
                  icon: FileText, 
                  title: "ESG Provenance Certification", 
                  desc: "Generates SHA-256 sealed compliance reports and TDWG Camtrap DP 1.0 ZIP packages aligned with CSRD, TNFD, and nature credit standards." 
                }
              ].map((feature, i) => (
                <div key={i} className="bg-surface p-7 rounded-2xl border border-border-subtle shadow-xs hover:border-accent-forest/50 hover:shadow-md transition-all duration-200 group">
                  <div className="h-12 w-12 bg-accent-forest/10 rounded-xl flex items-center justify-center mb-5 group-hover:bg-accent-forest group-hover:text-white transition-colors text-accent-forest">
                    <feature.icon className="h-6 w-6" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">{feature.title}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{feature.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
        
        {/* Bottom CTA */}
        <section className="py-24 bg-accent-forest text-white">
          <div className="container mx-auto px-6 text-center max-w-3xl">
            <h2 className="text-3xl sm:text-4xl font-heading font-bold mb-4 tracking-tight">
              Ready to Accelerate Your Wildlife Research?
            </h2>
            <p className="text-lg text-white/90 mb-8 font-normal leading-relaxed">
              Join leading research institutes, national parks, and ecological researchers processing camera trap surveys with institutional-grade AI.
            </p>
            <Link href="/register">
              <Button size="lg" className="h-14 px-10 bg-white text-accent-forest hover:bg-white/90 rounded-full shadow-lg hover:shadow-xl transition-all font-semibold text-[16px]">
                Create Free Account
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="bg-surface pt-16 pb-10 border-t border-border-subtle">
        <div className="container mx-auto px-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-10 mb-12">
            <div className="md:col-span-2">
              <div className="flex items-center gap-2 mb-4">
                <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">
                  W
                </div>
                <span className="font-heading font-semibold text-lg text-foreground tracking-tight">WildlifeData</span>
              </div>
              <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
                Institutional camera trap data management platform powered by modern computer vision, standardized on TDWG Camtrap DP and Darwin Core.
              </p>
            </div>
            
            <div>
              <h4 className="font-semibold mb-4 text-xs tracking-wider uppercase text-foreground">Platform</h4>
              <ul className="space-y-3 text-sm text-muted-foreground">
                <li><Link href="#features" className="hover:text-accent-forest transition-colors">Features</Link></li>
                <li><Link href="/about-us" className="hover:text-accent-forest transition-colors">About Us</Link></li>
                <li><Link href="/support" className="hover:text-accent-forest transition-colors">Support &amp; FAQ</Link></li>
              </ul>
            </div>
            
            <div>
              <h4 className="font-semibold mb-4 text-xs tracking-wider uppercase text-foreground">Legal &amp; Privacy</h4>
              <ul className="space-y-3 text-sm text-muted-foreground">
                <li><Link href="/privacy" className="hover:text-accent-forest transition-colors">Privacy Policy</Link></li>
                <li><Link href="/terms" className="hover:text-accent-forest transition-colors">Terms of Service</Link></li>
                <li><Link href="/contact" className="hover:text-accent-forest transition-colors">Contact Support</Link></li>
              </ul>
            </div>
          </div>
          
          <div className="pt-8 border-t border-border-subtle flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
            <p>© {new Date().getFullYear()} WildlifeData. Built for Wildlife Research &amp; Conservation.</p>
            <div className="flex gap-6">
              <Link href="/about-us" className="hover:text-foreground transition-colors">About</Link>
              <Link href="/privacy" className="hover:text-foreground transition-colors">Privacy Policy</Link>
              <Link href="/terms" className="hover:text-foreground transition-colors">Terms of Service</Link>
              <Link href="/contact" className="hover:text-foreground transition-colors">Contact</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
