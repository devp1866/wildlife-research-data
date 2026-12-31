import Link from "next/link";
import {
  Brain, ShieldCheck, ShieldAlert, Layers, Battery, FileText
} from "@/components/home-icons";
import { AuthNavigation, HomeHeroActions } from "@/components/auth-navigation";

export default function Home() {
  return (
    <div className="flex flex-col min-h-screen bg-base selection:bg-accent-forest/20">
      {/* Header */}
      <header className="fixed top-0 w-full z-50 bg-canopy-deep/95 backdrop-blur-md border-b border-white/10">
        <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6 lg:gap-8 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark"
            >
              <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm shadow-xs">
                W
              </div>
              <span className="font-heading font-semibold text-white tracking-wide">WildlifeData</span>
            </Link>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm text-white/80">
              <Link href="#features" className="hover:text-white transition-colors">Features</Link>
              <Link href="/about-us" className="hover:text-white transition-colors">About</Link>
              <Link href="/support" className="hover:text-white transition-colors">Support</Link>
              <Link href="/contact" className="hover:text-white transition-colors">Contact</Link>
            </nav>
          </div>
          <AuthNavigation variant="dark" />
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
        <section className="relative overflow-hidden min-h-[82vh] flex items-center pt-24 pb-16 bg-canopy-deep text-white">
          <div aria-hidden="true" className="absolute inset-0 bg-topo-pattern-dark opacity-90" />
          <div aria-hidden="true" className="absolute inset-0 bg-linear-to-b from-canopy-deep/50 via-canopy-deep/75 to-canopy-deep" />

          <div className="container mx-auto px-4 sm:px-6 text-center max-w-4xl relative z-10">
            <div className="inline-flex items-center rounded-sm border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-mono tracking-wide text-white/95 mb-7 backdrop-blur-sm">
              <span className="flex h-2 w-2 rounded-full bg-accent-amber-on-dark mr-2 shrink-0" />
              MegaDetector V6 &middot; Google SpeciesNet &middot; TDWG Camtrap DP 1.0
            </div>

            <h1 className="text-3xl sm:text-5xl md:text-6xl font-bold font-heading tracking-tight mb-6 text-balance leading-tight text-white">
              Institutional AI Platform for <span className="text-accent-amber-on-dark">Global Camera Trap</span> Research
            </h1>

            <p className="sm:text-lg text-white/85 mb-9 max-w-2xl mx-auto text-balance leading-relaxed">
              Automate species classification, detect human &amp; vehicle activity, cluster burst sequences, and generate signed Camtrap DP biodiversity exports at scale.
            </p>

            <HomeHeroActions location="hero" />

            {/* Quick Metrics Bar */}
            <div className="mt-14 pt-8 border-t border-white/15 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
              <div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-white">2,000+</div>
                <div className="text-xs text-white/70 mt-1">SpeciesNet Labels</div>
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-accent-amber-on-dark">MDV6</div>
                <div className="text-xs text-white/70 mt-1">Animal, Human, Vehicle CV</div>
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-emerald-300">Camtrap DP</div>
                <div className="text-xs text-white/70 mt-1">TDWG 1.0 Export Format</div>
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-sky-300">Ed25519</div>
                <div className="text-xs text-white/70 mt-1">Signed Export Provenance</div>
              </div>
            </div>
          </div>
        </section>

        {/* Workflow Pipeline Strip */}
        <section className="py-12 bg-surface border-b border-border-subtle">
          <div className="container mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { step: "01", title: "Upload", desc: "Direct presigned S3 upload with EXIF GPS extraction and stripping." },
                { step: "02", title: "Detect", desc: "Async MegaDetector V6 and SpeciesNet inference via background queue." },
                { step: "03", title: "Verify", desc: "Keyboard-first review queue with human activity triage and audit trail." },
                { step: "04", title: "Analyze & Export", desc: "Diel activity, spatial GIS layers, and signed Camtrap DP packages." },
              ].map((item) => (
                <div
                  key={item.step}
                  className="p-4 rounded-md border border-border-subtle bg-base flex flex-col gap-1.5"
                >
                  <span className="font-mono text-xs font-semibold text-accent-forest">{item.step}</span>
                  <h2 className="font-heading font-semibold text-foreground">{item.title}</h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="py-16 sm:py-24 bg-surface-sunken">
          <div className="container mx-auto px-4 sm:px-6">
            <div className="text-center mb-12 sm:mb-16 max-w-2xl mx-auto">
              <h2 className="text-2xl sm:text-4xl font-heading font-bold text-foreground mb-4">
                Built for Ecologists, Conservationists, and Wildlife Trusts
              </h2>
              <p className="text-muted-foreground text-sm sm:text-base leading-relaxed">
                Complete survey lifecycle management — from raw camera trap SD card dumps to peer-reviewed publication and reproducible data exports.
              </p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[
                {
                  icon: Brain,
                  title: "MegaDetector V6 & SpeciesNet",
                  desc: "Dual-stage vision pipeline: detects animal, human, and vehicle classes with bounding boxes and classifies across 2,000+ global wildlife, taxa, and non-animal labels."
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
                  title: "Sensitive-Species GPS Privacy",
                  desc: "HMAC-SHA256 ring obfuscation (2–5 km default) and EXIF GPS stripping protect vulnerable habitats for callers without precise-location access."
                },
                {
                  icon: Battery,
                  title: "Station Fleet Health & Telemetry",
                  desc: "Zero-IoT passive telemetry: extracts hardware EXIF, ambient temperatures, and tracks maintenance schedules across field stations."
                },
                {
                  icon: FileText,
                  title: "Signed Data Export Summaries",
                  desc: "Integrity-checked, digitally signed data export (Ed25519 / RFC 8785) and TDWG Camtrap DP 1.0 ZIP packages. Not a regulatory attestation."
                }
              ].map((feature, i) => (
                <div key={i} className="bg-surface p-6 rounded-md border border-border-subtle shadow-xs hover:border-accent-forest/50 hover:shadow-sm transition-colors group">
                  <div className="h-10 w-10 bg-accent-forest/10 rounded-md flex items-center justify-center mb-4 group-hover:bg-accent-forest group-hover:text-white transition-colors text-accent-forest">
                    <feature.icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-heading font-semibold text-foreground mb-2">{feature.title}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{feature.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="relative overflow-hidden py-16 sm:py-24 bg-canopy-deep text-white">
          <div aria-hidden="true" className="absolute inset-0 bg-topo-pattern-dark opacity-70" />
          <div className="container relative z-10 mx-auto px-4 sm:px-6 text-center max-w-3xl">
            <h2 className="text-2xl sm:text-4xl font-heading font-bold mb-4 tracking-tight">
              Ready to Accelerate Your Wildlife Research?
            </h2>
            <p className="sm:text-lg text-white/85 mb-8 leading-relaxed">
              Manage camera trap surveys with reproducible ML pipelines, role-scoped access control, and open biodiversity standards.
            </p>
            <HomeHeroActions location="cta" />
          </div>
        </section>
      </main>

      <footer className="bg-surface pt-14 pb-10 border-t border-border-subtle">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-10 mb-10">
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
            <p>&copy; {new Date().getFullYear()} WildlifeData. Built for Wildlife Research &amp; Conservation.</p>
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2">
              <Link href="/about-us" className="hover:text-foreground transition-colors">About</Link>
              <Link href="/support" className="hover:text-foreground transition-colors">Support</Link>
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
