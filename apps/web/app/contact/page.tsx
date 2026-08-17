"use client";

import Link from "next/link";
import { Mail, MessageSquare, MapPin, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthNavigation } from "@/components/auth-navigation";
import { ConditionalDashboardWrapper } from "@/components/conditional-dashboard-wrapper";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export default function ContactPage() {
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
                Get in Touch
              </h1>
            </div>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              Have questions about the platform, need help setting up your project, or want to explore partnership opportunities? We&apos;re here to help.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 mt-12">
            {/* Contact Information */}
            <div className="space-y-8">
              <div className="bg-surface border border-border-subtle p-8 rounded-2xl">
                <h3 className="text-2xl font-heading font-bold text-foreground mb-6">Contact Information</h3>
                
                <div className="space-y-6">
                  <div className="flex items-start gap-4">
                    <div className="h-10 w-10 bg-accent-forest/10 rounded-lg flex items-center justify-center shrink-0">
                      <Mail className="h-5 w-5 text-accent-forest" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-foreground">Email Support</h4>
                      <p className="text-muted-foreground text-sm mt-1">For general inquiries and technical support.</p>
                      <a href="mailto:support@wildlifedata.example.com" className="text-accent-amber hover:underline text-sm font-medium mt-1 inline-block">support@wildlifedata.example.com</a>
                    </div>
                  </div>

                  <div className="flex items-start gap-4">
                    <div className="h-10 w-10 bg-blue-500/10 rounded-lg flex items-center justify-center shrink-0">
                      <MessageSquare className="h-5 w-5 text-blue-500" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-foreground">Community Discord</h4>
                      <p className="text-muted-foreground text-sm mt-1">Join fellow researchers in our community channel.</p>
                      <Link href="https://discord.gg/wildlifedata" target="_blank" rel="noopener noreferrer" className="text-accent-amber hover:underline text-sm font-medium mt-1 inline-block">Join our server</Link>
                    </div>
                  </div>

                  <div className="flex items-start gap-4">
                    <div className="h-10 w-10 bg-purple-500/10 rounded-lg flex items-center justify-center shrink-0">
                      <MapPin className="h-5 w-5 text-purple-500" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-foreground">Office Location</h4>
                      <p className="text-muted-foreground text-sm mt-1">Global Headquarters<br/>San Francisco, CA</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Contact Form */}
            <div className="bg-surface border border-border-subtle p-8 rounded-2xl shadow-sm">
              <h3 className="text-2xl font-heading font-bold text-foreground mb-6">Send a Message</h3>
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); alert('Thank you for your message. We will get back to you soon.'); }}>
                <div className="space-y-2">
                  <label htmlFor="name" className="text-sm font-medium text-foreground">Full Name</label>
                  <Input id="name" placeholder="Dr. Jane Doe" className="bg-surface-sunken border-border-subtle focus:border-accent-forest" required />
                </div>
                
                <div className="space-y-2">
                  <label htmlFor="email" className="text-sm font-medium text-foreground">Email Address</label>
                  <Input id="email" type="email" placeholder="jane@university.edu" className="bg-surface-sunken border-border-subtle focus:border-accent-forest" required />
                </div>

                <div className="space-y-2">
                  <label htmlFor="subject" className="text-sm font-medium text-foreground">Subject</label>
                  <Input id="subject" placeholder="Project Setup Assistance" className="bg-surface-sunken border-border-subtle focus:border-accent-forest" required />
                </div>

                <div className="space-y-2">
                  <label htmlFor="message" className="text-sm font-medium text-foreground">Message</label>
                  <Textarea id="message" placeholder="How can we help you today?" className="min-h-30 bg-surface-sunken border-border-subtle focus:border-accent-forest" required />
                </div>

                <Button type="submit" className="w-full bg-accent-forest hover:bg-accent-forest/90 text-white mt-4">
                  Send Message <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </form>
            </div>
          </div>
        </main>

        <footer className="border-t border-border-subtle bg-surface py-12 mt-12">
          <div className="container mx-auto px-6 text-center text-muted-foreground text-sm">
            <p>© {new Date().getFullYear()} Wildlife Research Platform. Open Source Research Tools.</p>
          </div>
        </footer>
      </div>
    </ConditionalDashboardWrapper>
  );
}
