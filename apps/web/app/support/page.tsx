"use client";

import { useState } from "react";
import Link from "next/link";
import {
  LifeBuoy, Mail, MessageSquare, Send, CheckCircle2,
  Sparkles, BookOpen, Clock
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConditionalDashboardWrapper } from "@/components/conditional-dashboard-wrapper";
import { useAuthStatus } from "@/components/auth-navigation";

export default function SupportPage() {
  const isAuth = useAuthStatus();
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    category: "technical",
    priority: "normal",
    subject: "",
    message: ""
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    // Simulate support ticket dispatch
    setTimeout(() => {
      const ticketId = `WRP-${Math.floor(1000 + Math.random() * 9000)}`;
      setSubmittedTicket(ticketId);
      setIsSubmitting(false);
    }, 600);
  };

  const handleResetForm = () => {
    setSubmittedTicket(null);
    setFormData({
      name: "",
      email: "",
      category: "technical",
      priority: "normal",
      subject: "",
      message: ""
    });
  };

  return (
    <ConditionalDashboardWrapper>
      <div className="max-w-4xl mx-auto py-8 sm:py-10 px-4 sm:px-6">
        {/* Header */}
        <div className="flex flex-col items-center text-center mb-10">
          <div className="h-12 w-12 bg-accent-forest/15 text-accent-forest rounded-md flex items-center justify-center mb-4">
            <LifeBuoy className="h-6 w-6" />
          </div>
          <h1 className="text-3xl font-heading font-bold mb-3 text-foreground">Research Support &amp; Help Desk</h1>
          <p className="text-muted-foreground max-w-xl text-sm leading-relaxed">
            Need assistance with WildlifeData? Submit a ticket below, browse documentation, or connect directly with our field engineering team.
          </p>
        </div>

        {/* Support Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
          <div className="bg-surface border border-border-subtle rounded-md p-5 hover:border-accent-forest/40 transition-colors flex flex-col justify-between">
            <div>
              <div className="h-9 w-9 rounded-md bg-accent-amber/12 text-accent-amber-text flex items-center justify-center mb-3">
                <Mail className="h-5 w-5" />
              </div>
              <h3 className="font-heading font-semibold text-[1rem] mb-1 text-foreground">Contact &amp; Legal</h3>
              <p className="text-xs text-muted-foreground mb-4 leading-normal">
                For security reports, GDPR/DPDP requests, or escalated production issues.
              </p>
            </div>
            <Link href="/contact">
              <Button variant="outline" size="sm" className="w-full border-border-subtle hover:bg-surface-sunken text-xs">
                Open Contact Form
              </Button>
            </Link>
          </div>

          <div className="bg-surface border border-border-subtle rounded-xl p-5 hover:border-accent-forest/40 transition-colors flex flex-col justify-between">
            <div>
              <div className="h-10 w-10 rounded-lg bg-accent-forest/10 text-accent-forest flex items-center justify-center mb-3">
                <MessageSquare className="h-5 w-5" />
              </div>
              <h3 className="font-heading font-semibold text-[1rem] mb-1 text-foreground">Community Forum</h3>
              <p className="text-xs text-muted-foreground mb-4 leading-normal">
                Discuss species identification, ML threshold tuning, and camera deployment tips.
              </p>
            </div>
            <a href="https://github.com/wildlifedata/discussions" target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm" className="w-full border-border-subtle hover:bg-surface-sunken text-xs">
                Visit GitHub Discussions
              </Button>
            </a>
          </div>

          <div className="bg-surface border border-border-subtle rounded-md p-5 hover:border-accent-forest/40 transition-colors flex flex-col justify-between">
            <div>
              <div className="h-9 w-9 rounded-md bg-accent-sky/12 text-accent-sky flex items-center justify-center mb-3">
                <BookOpen className="h-5 w-5" />
              </div>
              <h3 className="font-heading font-semibold text-[1rem] mb-1 text-foreground">
                {isAuth ? "Project Documents" : "Platform Architecture"}
              </h3>
              <p className="text-xs text-muted-foreground mb-4 leading-normal">
                {isAuth
                  ? "Browse your field notes, research spreadsheets, and Camtrap DP exports."
                  : "Learn how WildlifeData processes camera trap surveys and protects GPS coordinates."}
              </p>
            </div>
            <Link href={isAuth ? "/documents" : "/about-us"}>
              <Button variant="outline" size="sm" className="w-full border-border-subtle hover:bg-surface-sunken text-xs">
                {isAuth ? "Browse Platform Docs" : "Read About WildlifeData"}
              </Button>
            </Link>
          </div>
        </div>

        {/* Interactive Contact / Support Ticket Form */}
        <div className="bg-surface border border-border-subtle rounded-md p-5 sm:p-8 shadow-xs">
          {submittedTicket ? (
            <div className="py-8 text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
              <div className="h-16 w-16 bg-success/15 text-success rounded-full flex items-center justify-center mx-auto mb-2">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h3 className="text-2xl font-heading font-bold text-foreground">Support Request Received!</h3>
              <p className="text-muted-foreground max-w-md mx-auto text-sm leading-relaxed">
                Thank you, <strong className="text-foreground">{formData.name || 'Researcher'}</strong>. Your ticket has been logged with reference number:
              </p>
              <div className="inline-block px-4 py-2 bg-surface-sunken border border-border-subtle rounded-lg font-mono text-[1rem] font-bold text-accent-forest">
                {submittedTicket}
              </div>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                A confirmation has been queued for <span className="font-mono text-foreground">{formData.email}</span>. A research support engineer will respond within 24 hours.
              </p>
              <div className="pt-4">
                <Button onClick={handleResetForm} variant="outline" className="text-xs border-border-subtle">
                  Submit Another Message
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-6 pb-4 border-b border-border-subtle">
                <div>
                  <h2 className="text-xl font-heading font-bold text-foreground">Send a Message to Support</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Direct inquiry to our engineering and biological data triage team.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-surface-sunken px-2.5 py-1 rounded-md border border-border-subtle">
                  <Clock className="h-3.5 w-3.5 text-accent-forest" />
                  <span>Avg response &lt; 24h</span>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="name" className="text-xs font-semibold text-foreground">
                      Full Name <span className="text-error">*</span>
                    </label>
                    <Input
                      id="name"
                      required
                      placeholder="Dr. Jane Doe"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="h-9 bg-surface-sunken border-border-subtle focus:border-accent-forest text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="email" className="text-xs font-semibold text-foreground">
                      Email Address <span className="text-error">*</span>
                    </label>
                    <Input
                      id="email"
                      type="email"
                      required
                      placeholder="jane@fieldstation.org"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className="h-9 bg-surface-sunken border-border-subtle focus:border-accent-forest text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="category" className="text-xs font-semibold text-foreground">
                      Inquiry Category
                    </label>
                    <select
                      id="category"
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full h-9 rounded-md border border-border-subtle bg-surface-sunken px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="technical">Technical Issue &amp; Bug Report</option>
                      <option value="ml_accuracy">ML Classification &amp; Species Accuracy</option>
                      <option value="camtrap_export">Camtrap DP &amp; Darwin Core Export</option>
                      <option value="camera_hardware">Camera Hardware &amp; GPS Sync</option>
                      <option value="collaboration">Team Access &amp; Permissions</option>
                      <option value="other">General / Other Question</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="priority" className="text-xs font-semibold text-foreground">
                      Urgency Level
                    </label>
                    <select
                      id="priority"
                      value={formData.priority}
                      onChange={(e) => setFormData({ ...formData, priority: e.target.value })}
                      className="w-full h-9 rounded-md border border-border-subtle bg-surface-sunken px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="low">Low — General inquiry</option>
                      <option value="normal">Normal — Standard question</option>
                      <option value="high">High — System functioning degraded</option>
                      <option value="urgent">Urgent — Active field blocker</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="subject" className="text-xs font-semibold text-foreground">
                    Subject <span className="text-error">*</span>
                  </label>
                  <Input
                    id="subject"
                    required
                    placeholder="e.g. Question about Camtrap DP burst sequence export"
                    value={formData.subject}
                    onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                    className="h-9 bg-surface-sunken border-border-subtle focus:border-accent-forest text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="message" className="text-xs font-semibold text-foreground">
                    Detailed Message <span className="text-error">*</span>
                  </label>
                  <Textarea
                    id="message"
                    required
                    rows={5}
                    placeholder="Describe what you were doing, any error messages, or questions regarding your research dataset..."
                    value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    className="bg-surface-sunken border-border-subtle focus:border-accent-forest text-sm"
                  />
                </div>

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-accent-forest shrink-0" />
                    <span>Ticket will be routed directly to the platform team.</span>
                  </div>
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="bg-accent-forest hover:bg-canopy-mid text-white gap-2 px-6 h-9 text-sm shrink-0"
                  >
                    {isSubmitting ? (
                      "Sending..."
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" /> Send Message
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </ConditionalDashboardWrapper>
  );
}
