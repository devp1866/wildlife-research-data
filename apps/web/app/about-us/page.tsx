'use client';

import { ShieldAlert, BookOpen, Scale, ArrowRight, Eye, Globe } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

import { AuthNavigation } from "@/components/auth-navigation";
import { ConditionalDashboardWrapper } from "@/components/conditional-dashboard-wrapper";

export default function AboutUsPage() {
  const publicHeader = (
    <header className="w-full z-50 bg-base border-b border-border-subtle">
      <div className="container mx-auto px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">
            W
          </div>
          <span className="font-heading font-semibold text-lg tracking-tight">WildlifeData</span>
        </Link>
        <AuthNavigation />
      </div>
    </header>
  );

  return (
    <ConditionalDashboardWrapper publicHeader={publicHeader}>
      <div className="min-h-screen bg-base">

      <main className="max-w-4xl mx-auto py-16 px-6">
        <div className="mb-12 text-center">
          <div className="inline-block bg-accent-forest/10 border border-accent-forest/20 p-4 rounded-xl mb-6 shadow-lg shadow-accent-forest/5">
            <h1 className="text-4xl md:text-5xl font-heading font-bold text-accent-forest tracking-tight">
              About Wildlife Research Platform
            </h1>
          </div>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            A modern, high-performance platform for managing, classifying, and analyzing global camera trap data at an unprecedented scale.
          </p>
        </div>
        
        <div className="prose prose-invert max-w-none text-muted-foreground space-y-8">
          
          <section className="bg-surface p-8 rounded-2xl border border-border-subtle shadow-sm">
            <h2 className="text-2xl font-heading font-bold text-foreground mb-4">Our Mission</h2>
            <p className="text-lg leading-relaxed">
              Wildlife Research Platform was built to solve the scalability challenges faced by ecologists and researchers 
              handling massive volumes of camera trap imagery. By combining a distributed ML classification pipeline with 
              a high-performance, virtualized frontend, we enable rapid triage and verification of sightings, saving thousands of hours of manual labor.
            </p>
          </section>

          <h3 className="text-2xl font-heading font-bold text-foreground mt-12 mb-6 text-center">Core Principles</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
            <div className="bg-surface border border-border-subtle p-8 rounded-2xl hover:border-accent-amber/50 transition-colors group">
              <div className="h-12 w-12 bg-accent-amber/10 rounded-xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <ShieldAlert className="h-6 w-6 text-accent-amber" />
              </div>
              <h4 className="text-xl font-semibold text-foreground mb-3">Data Integrity</h4>
              <p className="leading-relaxed">We preserve the original state of all uploaded media and maintain a strict correction history for all ML verifications to ensure scientific integrity is never compromised.</p>
            </div>
            
            <div className="bg-surface border border-border-subtle p-8 rounded-2xl hover:border-accent-forest/50 transition-colors group">
              <div className="h-12 w-12 bg-accent-forest/10 rounded-xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <BookOpen className="h-6 w-6 text-accent-forest" />
              </div>
              <h4 className="text-xl font-semibold text-foreground mb-3">Open Collaboration</h4>
              <p className="leading-relaxed">Built for teams and organizations. Granular role-based access control allows lead researchers, field technicians, and volunteers to collaborate safely.</p>
            </div>

            <div className="bg-surface border border-border-subtle p-8 rounded-2xl hover:border-blue-500/50 transition-colors group">
              <div className="h-12 w-12 bg-blue-500/10 rounded-xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Eye className="h-6 w-6 text-blue-500" />
              </div>
              <h4 className="text-xl font-semibold text-foreground mb-3">Advanced Vision AI</h4>
              <p className="leading-relaxed">Integrating MegaDetector for precise bounding boxes and Google SpeciesNet for vast taxonomic classification, we automate the hardest parts of data review.</p>
            </div>

            <div className="bg-surface border border-border-subtle p-8 rounded-2xl hover:border-purple-500/50 transition-colors group">
              <div className="h-12 w-12 bg-purple-500/10 rounded-xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Globe className="h-6 w-6 text-purple-500" />
              </div>
              <h4 className="text-xl font-semibold text-foreground mb-3">Global Impact</h4>
              <p className="leading-relaxed">Whether you are tracking rhinos in the Serengeti or urban foxes in London, our spatial analytics help you understand biodiversity across any biome.</p>
            </div>
          </div>

          <div className="mt-16 pt-8 border-t border-border-subtle">
            <h3 className="text-xl font-heading font-semibold text-foreground mb-4 flex items-center gap-2">
              <Scale className="h-5 w-5 text-muted-foreground" />
              License & Usage
            </h3>
            <p className="leading-relaxed max-w-3xl">
              This software is provided for research and conservation purposes. All uploaded data remains the property of 
              the respective project owners. By utilizing the machine learning endpoints, you agree to our fair-use policy regarding API limits and storage allocations.
            </p>
          </div>
          
          <div className="mt-12 flex justify-center">
             <Link href="/register">
               <Button size="lg" className="h-12 px-8 bg-foreground text-base rounded-full shadow-lg hover:shadow-xl transition-all">
                 Join the Platform <ArrowRight className="ml-2 h-4 w-4" />
               </Button>
             </Link>
          </div>
        </div>
      </main>
      
      <footer className="border-t border-border-subtle bg-surface py-12 mt-12">
        <div className="container mx-auto px-6 text-center text-muted-foreground text-sm flex flex-col md:flex-row items-center justify-between gap-4">
          <p>© {new Date().getFullYear()} WildlifeData. Built for wildlife research.</p>
          <div className="flex gap-6 justify-center">
            <Link href="/about-us" className="hover:text-foreground transition-colors">About</Link>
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
