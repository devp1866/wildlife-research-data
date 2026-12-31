'use client';

import { ShieldAlert, BookOpen, Scale, ArrowRight, Eye, Globe } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ConditionalDashboardWrapper, GuestOnly } from "@/components/conditional-dashboard-wrapper";

export default function AboutUsPage() {
  return (
    <ConditionalDashboardWrapper>
      <div className="min-h-screen bg-base">
        <main className="max-w-4xl mx-auto py-10 sm:py-16 px-4 sm:px-6">
          <div className="mb-10 text-center">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-accent-forest mb-2">
              About the Platform
            </p>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-heading font-bold text-foreground tracking-tight mb-4">
              Wildlife Research Data Platform
            </h1>
            <p className="sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              A modern platform for managing, classifying, and analyzing global camera trap surveys at scale.
            </p>
          </div>

          <div className="max-w-none text-muted-foreground space-y-8">
            <section className="bg-surface p-6 sm:p-8 rounded-md border border-border-subtle shadow-xs">
              <h2 className="text-xl sm:text-2xl font-heading font-bold text-foreground mb-3">Our Mission</h2>
              <p className="text-sm sm:text-base leading-relaxed">
                Wildlife Research Platform was built to solve the scalability challenges faced by ecologists and researchers
                handling massive volumes of camera trap imagery. By combining a distributed ML classification pipeline with
                a high-performance, virtualized frontend, we enable rapid triage and verification of sightings, saving thousands of hours of manual labor.
              </p>
            </section>

            <h3 className="text-xl sm:text-2xl font-heading font-bold text-foreground mt-10 mb-5 text-center">Core Principles</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-6">
              <div className="bg-surface border border-border-subtle p-6 rounded-md hover:border-accent-amber/50 transition-colors">
                <div className="h-10 w-10 bg-accent-amber/12 rounded-md flex items-center justify-center mb-4">
                  <ShieldAlert className="h-5 w-5 text-accent-amber-text" />
                </div>
                <h4 className="text-lg font-heading font-semibold text-foreground mb-2">Data Integrity</h4>
                <p className="text-sm leading-relaxed">We preserve the original state of all uploaded media and maintain a strict append-only audit trail for all ML verifications to support scientific reproducibility.</p>
              </div>

              <div className="bg-surface border border-border-subtle p-6 rounded-md hover:border-accent-forest/50 transition-colors">
                <div className="h-10 w-10 bg-accent-forest/12 rounded-md flex items-center justify-center mb-4">
                  <BookOpen className="h-5 w-5 text-accent-forest" />
                </div>
                <h4 className="text-lg font-heading font-semibold text-foreground mb-2">Open Collaboration</h4>
                <p className="text-sm leading-relaxed">Built for teams and organizations. Granular role-based access control allows lead researchers, field technicians, and volunteers to collaborate safely.</p>
              </div>

              <div className="bg-surface border border-border-subtle p-6 rounded-md hover:border-accent-sky/50 transition-colors">
                <div className="h-10 w-10 bg-accent-sky/12 rounded-md flex items-center justify-center mb-4">
                  <Eye className="h-5 w-5 text-accent-sky" />
                </div>
                <h4 className="text-lg font-heading font-semibold text-foreground mb-2">Advanced Vision AI</h4>
                <p className="text-sm leading-relaxed">Integrating MegaDetector V6 for precise bounding boxes and Google SpeciesNet across 2,000+ labels to automate the hardest parts of data review.</p>
              </div>

              <div className="bg-surface border border-border-subtle p-6 rounded-md hover:border-accent-forest/50 transition-colors">
                <div className="h-10 w-10 bg-canopy-mid/12 rounded-md flex items-center justify-center mb-4">
                  <Globe className="h-5 w-5 text-accent-forest" />
                </div>
                <h4 className="text-lg font-heading font-semibold text-foreground mb-2">Global Standards</h4>
                <p className="text-sm leading-relaxed">Whether tracking corridors or monitoring biodiversity indices, exports follow TDWG Camtrap DP 1.0 and Darwin Core conventions.</p>
              </div>
            </div>

            <div className="mt-16 pt-8 border-t border-border-subtle">
              <h3 className="text-xl font-heading font-semibold text-foreground mb-4 flex items-center gap-2">
                <Scale className="h-5 w-5 text-muted-foreground" />
                License &amp; Usage
              </h3>
              <p className="leading-relaxed max-w-3xl">
                This software is provided for research and conservation purposes. All uploaded data remains the property of
                the respective project owners. By utilizing the machine learning endpoints, you agree to our fair-use policy regarding API limits and storage allocations.
              </p>
            </div>

            <GuestOnly>
              <div className="mt-12 flex justify-center">
                <Link href="/register">
                  <Button size="lg" className="h-12 px-8 bg-accent-forest hover:bg-accent-forest/90 text-white rounded-full shadow-lg hover:shadow-xl transition-all">
                    Join the Platform <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </GuestOnly>
          </div>
        </main>

        <footer className="border-t border-border-subtle bg-surface py-10 mt-12">
          <div className="container mx-auto px-4 sm:px-6 text-center text-muted-foreground text-sm flex flex-col md:flex-row items-center justify-between gap-4">
            <p>&copy; {new Date().getFullYear()} WildlifeData. Built for wildlife research.</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 justify-center">
              <Link href="/about-us" className="hover:text-foreground transition-colors">About</Link>
              <Link href="/support" className="hover:text-foreground transition-colors">Support</Link>
              <Link href="/privacy" className="hover:text-foreground transition-colors">Privacy Policy</Link>
              <Link href="/terms" className="hover:text-foreground transition-colors">Terms of Service</Link>
              <Link href="/contact" className="hover:text-foreground transition-colors">Contact</Link>
            </div>
          </div>
        </footer>
      </div>
    </ConditionalDashboardWrapper>
  );
}
