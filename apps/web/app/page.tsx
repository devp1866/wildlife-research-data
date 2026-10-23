'use client';

import Link from "next/link";
import { ArrowRight, Camera, Brain, Map as MapIcon, Database } from "lucide-react";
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
        {/* Hero Section */}
        <section className="relative overflow-hidden min-h-screen flex items-center pt-16 bg-canopy-deep text-white">
          <div className="absolute inset-0 bg-linear-to-b from-black/20 to-black/60 z-0" />
          
          <div className="container mx-auto px-6 text-center max-w-4xl relative z-10">
            <div className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-sm font-medium text-white mb-8 backdrop-blur-sm">
              <span className="flex h-2 w-2 rounded-full bg-accent-amber mr-2 shadow-[0_0_8px_rgba(181,114,11,0.8)]"></span>
              Powered by Google SpeciesNet
            </div>
            
            <h1 className="text-5xl md:text-7xl font-bold font-heading tracking-tight mb-8 text-balance leading-tight drop-shadow-md">
              Research faster with <span className="text-accent-amber">AI-powered</span> camera traps
            </h1>
            
            <p className="text-xl text-white/80 mb-10 max-w-2xl mx-auto text-balance drop-shadow-sm font-light">
              Upload thousands of trail camera images. Our AI automatically detects animals, crops bounding boxes, and classifies over 10,000 global species in seconds.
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
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="py-32 bg-surface-sunken">
          <div className="container mx-auto px-6">
            <div className="text-center mb-20 max-w-2xl mx-auto">
              <h2 className="text-4xl font-heading font-bold mb-6">Built for ecologists and researchers</h2>
              <p className="text-muted-foreground text-xl">Everything you need to manage massive camera trap datasets without the manual tagging fatigue.</p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                { icon: Camera, title: "Bulk Uploads", desc: "Upload gigabytes of images securely to AWS S3 with fault-tolerant queues." },
                { icon: Brain, title: "Auto-Tagging", desc: "MegaDetector V6 finds the animals. SpeciesNet identifies exactly what they are." },
                { icon: Database, title: "Data Integrity", desc: "Built on a robust Postgres schema to keep your taxonomies and folders perfectly organized." },
                { icon: MapIcon, title: "Spatial Analytics", desc: "Map your sightings geographically to track migration patterns and densities." }
              ].map((feature, i) => (
                <div key={i} className="bg-surface p-8 rounded-3xl border border-border-subtle shadow-sm hover:shadow-xl transition-all duration-300 group">
                  <div className="h-14 w-14 bg-accent-forest/10 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-accent-forest group-hover:text-white transition-colors text-accent-forest">
                    <feature.icon className="h-7 w-7" />
                  </div>
                  <h3 className="text-xl font-semibold mb-3">{feature.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">{feature.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
        
        {/* Bottom CTA */}
        <section className="py-32 bg-accent-forest text-white">
          <div className="container mx-auto px-6 text-center max-w-3xl">
            <h2 className="text-4xl font-heading font-bold mb-6 tracking-tight">Ready to streamline your research?</h2>
            <p className="text-xl text-white/80 mb-10 font-light">
              Join wildlife researchers worldwide using AI to process camera trap data faster than ever before.
            </p>
            <Link href="/register">
              <Button size="lg" className="h-14 px-10 bg-white text-accent-forest hover:bg-white/90 rounded-full shadow-lg hover:shadow-xl transition-all font-semibold">
                Create Free Account
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="bg-surface pt-20 pb-10">
        <div className="container mx-auto px-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-16">
            <div className="md:col-span-2">
              <div className="flex items-center gap-2 mb-6">
                <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">
                  W
                </div>
                <span className="font-heading font-semibold text-xl tracking-tight">WildlifeData</span>
              </div>
              <p className="text-base max-w-sm leading-relaxed">
                Open-source camera trap data management platform powered by advanced computer vision to accelerate ecological research.
              </p>
            </div>
            
            <div>
              <h4 className="font-semibold mb-6 text-sm tracking-wider uppercase text-foreground">Platform</h4>
              <ul className="space-y-4 text-muted-foreground">
                <li><Link href="#features" className="hover:text-accent-forest transition-colors">Features</Link></li>
                <li><Link href="/about-us" className="hover:text-accent-forest transition-colors">About Us</Link></li>
                <li><Link href="/support" className="hover:text-accent-forest transition-colors">Support & FAQ</Link></li>
              </ul>
            </div>
            
            <div>
              <h4 className="font-semibold mb-6 text-sm tracking-wider uppercase text-foreground">Legal</h4>
              <ul className="space-y-4 text-base">
                <li><Link href="/privacy" className="hover:text-accent-forest transition-colors">Privacy Policy</Link></li>
                <li><Link href="/terms" className="hover:text-accent-forest transition-colors">Terms of Service</Link></li>
              </ul>
            </div>
          </div>
          
          <div className="pt-8 border-t border-border-subtle flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
            <p>© {new Date().getFullYear()} WildlifeData. Built for wildlife research.</p>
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
