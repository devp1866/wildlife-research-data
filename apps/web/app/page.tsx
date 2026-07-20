import Link from "next/link";
import { ArrowRight, Camera, Brain, Map as MapIcon, Database } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="flex flex-col min-h-screen bg-base selection:bg-accent-forest/20">
      {/* Header */}
      <header className="fixed top-0 w-full z-50 bg-base/80 backdrop-blur-md border-b border-border-subtle">
        <div className="container mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">
              W
            </div>
            <span className="font-heading font-semibold text-lg tracking-tight">WildlifeData</span>
          </div>
          <nav className="flex items-center gap-4">
            <Link href="/login">
              <Button variant="ghost" className="text-muted-foreground hover:text-foreground">Log in</Button>
            </Link>
            <Link href="/register">
              <Button className="bg-accent-forest text-white hover:bg-accent-forest/90">Get Started</Button>
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 pt-24">
        {/* Hero Section */}
        <section className="relative overflow-hidden pt-20 pb-32">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-accent-forest/10 via-base to-base -z-10" />
          
          <div className="container mx-auto px-6 text-center max-w-4xl">
            <div className="inline-flex items-center rounded-full border border-accent-forest/20 bg-accent-forest/5 px-3 py-1 text-sm font-medium text-accent-forest mb-8">
              <span className="flex h-2 w-2 rounded-full bg-accent-forest mr-2"></span>
              Powered by Google SpeciesNet
            </div>
            
            <h1 className="text-5xl md:text-7xl font-bold font-heading tracking-tight mb-8 text-balance leading-tight">
              Research faster with <span className="text-accent-forest">AI-powered</span> camera traps
            </h1>
            
            <p className="text-xl text-muted-foreground mb-10 max-w-2xl mx-auto text-balance">
              Upload thousands of trail camera images. Our AI automatically detects animals, crops bounding boxes, and classifies over 10,000 global species in seconds.
            </p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link href="/register">
                <Button size="lg" className="h-14 px-8 bg-accent-forest hover:bg-accent-forest/90 text-white rounded-full">
                  Start Free Project
                  <ArrowRight className="ml-2 h-5 w-5" />
                </Button>
              </Link>
              <Link href="#features">
                <Button size="lg" variant="outline" className="h-14 px-8 rounded-full border-border-subtle hover:bg-surface-sunken">
                  See how it works
                </Button>
              </Link>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="py-24 bg-surface-sunken border-y border-border-subtle">
          <div className="container mx-auto px-6">
            <div className="text-center mb-16 max-w-2xl mx-auto">
              <h2 className="text-3xl font-heading font-bold mb-4">Built for ecologists and researchers</h2>
              <p className="text-muted-foreground text-lg">Everything you need to manage massive camera trap datasets without the manual tagging fatigue.</p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                { icon: Camera, title: "Bulk Uploads", desc: "Upload gigabytes of images securely to AWS S3 with fault-tolerant queues." },
                { icon: Brain, title: "Auto-Tagging", desc: "MegaDetector v5 finds the animals. SpeciesNet identifies exactly what they are." },
                { icon: Database, title: "Data Integrity", desc: "Built on a robust Postgres schema to keep your taxonomies and folders perfectly organized." },
                { icon: MapIcon, title: "Spatial Analytics", desc: "Map your sightings geographically to track migration patterns and densities." }
              ].map((feature, i) => (
                <div key={i} className="bg-surface p-6 rounded-2xl border border-border-subtle shadow-sm hover:shadow-md transition-shadow">
                  <div className="h-12 w-12 bg-accent-forest/10 rounded-xl flex items-center justify-center mb-6">
                    <feature.icon className="h-6 w-6 text-accent-forest" />
                  </div>
                  <h3 className="text-lg font-semibold mb-2">{feature.title}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{feature.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border-subtle bg-surface py-12">
        <div className="container mx-auto px-6 text-center text-muted-foreground text-sm">
          <p>© {new Date().getFullYear()} Wildlife Research Platform. Open Source Research Tools.</p>
        </div>
      </footer>
    </div>
  );
}
