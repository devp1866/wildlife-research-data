'use client';

import Link from 'next/link';
import { Shield, Lock, Server, Mail, ArrowLeft, BellRing, UserCheck } from 'lucide-react';

export default function PrivacyPage() {
  const lastUpdated = '2026-12-02';

  return (
    <div className="min-h-screen bg-base">
      <div className="max-w-3xl mx-auto px-6 py-16">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-8 transition-colors">
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <h1 className="font-heading font-semibold text-3xl text-primary mb-2">Privacy Policy</h1>
        <p className="text-muted-foreground text-sm mb-10">
          Last updated: {lastUpdated} · Compliant with EU GDPR &amp; India DPDP Act 2023 Principles
        </p>

        <div className="space-y-10 text-foreground">
          <section>
            <div className="flex items-center gap-3 mb-4">
              <div className="h-8 w-8 rounded-lg bg-accent-forest/10 flex items-center justify-center">
                <Shield className="h-4 w-4 text-accent-forest" />
              </div>
              <h2 className="font-heading font-semibold text-xl">1. Overview &amp; Lawful Basis</h2>
            </div>
            <p className="text-muted-foreground leading-relaxed text-sm">
              WildlifeData (&quot;the platform&quot;) is an institutional wildlife research data management system built for
              researchers, conservation trusts, and forest departments. We process digital personal data strictly on the basis
              of your explicit consent at registration and contractual necessity to deliver collaborative project tools.
              We never sell your data, never run behavioral ads, and never share research datasets with third parties for marketing.
            </p>
          </section>

          <section>
            <div className="flex items-center gap-3 mb-4">
              <div className="h-8 w-8 rounded-lg bg-accent-forest/10 flex items-center justify-center">
                <Server className="h-4 w-4 text-accent-forest" />
              </div>
              <h2 className="font-heading font-semibold text-xl">2. Data We Collect &amp; Sub-Processors</h2>
            </div>
            <div className="space-y-4">
              <div className="bg-surface border border-border-subtle rounded-lg p-4">
                <h3 className="font-semibold text-sm mb-2">Account Data</h3>
                <p className="text-muted-foreground text-sm">
                  Email address, optional display name, and optional TOTP MFA factor state managed securely in Supabase Auth.
                </p>
              </div>
              <div className="bg-surface border border-border-subtle rounded-lg p-4">
                <h3 className="font-semibold text-sm mb-2">Research Data You Upload</h3>
                <p className="text-muted-foreground text-sm">
                  Camera trap images/videos, GPS coordinates, field notes, species sightings, and uploaded documents (PDF, XLSX, DOCX, CSV).
                  Media is stored in private AWS S3 buckets and metadata is isolated to your authorized project workspace in Postgres.
                </p>
              </div>
              <div className="bg-surface border border-border-subtle rounded-lg p-4">
                <h3 className="font-semibold text-sm mb-2">Audit &amp; Accountability Logs</h3>
                <p className="text-muted-foreground text-sm">
                  Security and scientific lineage logs (member additions/removals, permission changes, species verification audits)
                  maintained to satisfy institutional provenance and forensic breach auditing.
                </p>
              </div>
              <div className="bg-surface border border-border-subtle rounded-lg p-4">
                <h3 className="font-semibold text-sm mb-2">Infrastructure Sub-Processors</h3>
                <p className="text-muted-foreground text-sm">
                  Supabase (Postgres + Authentication), Amazon Web Services S3 (encrypted object storage), and GBIF Backbone API
                  (only species common/scientific names — never personal data — for taxonomy resolution).
                </p>
              </div>
            </div>
          </section>

          <section>
            <div className="flex items-center gap-3 mb-4">
              <div className="h-8 w-8 rounded-lg bg-accent-forest/10 flex items-center justify-center">
                <Lock className="h-4 w-4 text-accent-forest" />
              </div>
              <h2 className="font-heading font-semibold text-xl">3. Security Safeguards</h2>
            </div>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex items-start gap-2 text-sm"><span className="text-accent-forest mt-0.5">•</span>All data in transit is encrypted via TLS 1.2+/HTTPS with strict HSTS headers; S3 buckets enforce AES-256 encryption at rest and block public ACLs.</li>
              <li className="flex items-start gap-2 text-sm"><span className="text-accent-forest mt-0.5">•</span>Media access requires time-limited (1-hour) HMAC-SHA256 pre-signed URLs issued only after project-scoped RBAC authorization.</li>
              <li className="flex items-start gap-2 text-sm"><span className="text-accent-forest mt-0.5">•</span>Database tables enforce Row Level Security (RLS) denying direct public PostgREST access.</li>
              <li className="flex items-start gap-2 text-sm"><span className="text-accent-forest mt-0.5">•</span>Accounts support TOTP Two-Factor Authentication (2FA) via Settings → Security.</li>
              <li className="flex items-start gap-2 text-sm"><span className="text-accent-forest mt-0.5">•</span>Anti-Poaching Protection: Precise GPS coordinates for IUCN Critically Endangered (CR) and Endangered (EN) species are cryptographically fuzzed for Viewer-role accounts across UI and exports.</li>
            </ul>
          </section>

          <section>
            <div className="flex items-center gap-3 mb-4">
              <div className="h-8 w-8 rounded-lg bg-accent-forest/10 flex items-center justify-center">
                <UserCheck className="h-4 w-4 text-accent-forest" />
              </div>
              <h2 className="font-heading font-semibold text-xl">4. Your Rights (GDPR &amp; India DPDP Act)</h2>
            </div>
            <ul className="space-y-2 text-muted-foreground text-sm">
              <li><strong className="text-foreground">Right to Access &amp; Portability:</strong> Export all personal profile, membership, and activity records directly in Settings → Profile (&quot;Export JSON&quot;), and export research datasets as CSV, GeoJSON, KML, XLSX, or Camtrap DP.</li>
              <li><strong className="text-foreground">Right to Correction:</strong> Update your profile name and project observations at any time.</li>
              <li><strong className="text-foreground">Right to Erasure (&quot;Right to be Forgotten&quot;):</strong> Permanently delete your account in Settings → Profile (&quot;Delete Account&quot;), or delete entire projects in Project Settings.</li>
              <li><strong className="text-foreground">Grievance Redressal:</strong> Contact us via the <Link href="/contact" className="text-accent-forest hover:underline">Contact page</Link> for data protection inquiries or formal grievance resolution.</li>
            </ul>
          </section>

          <section>
            <div className="flex items-center gap-3 mb-4">
              <div className="h-8 w-8 rounded-lg bg-accent-forest/10 flex items-center justify-center">
                <BellRing className="h-4 w-4 text-accent-forest" />
              </div>
              <h2 className="font-heading font-semibold text-xl">5. Data Breach Notification Commitment</h2>
            </div>
            <p className="text-muted-foreground text-sm leading-relaxed">
              In the event of a confirmed personal data breach, we follow our incident containment protocol immediately (credential rotation, session revocation, forensic log review) and commit to notifying relevant Data Protection Authorities (EU DPA / Data Protection Board of India) within <strong>72 hours</strong> and alerting affected users without undue delay with clear protective steps.
            </p>
          </section>

          <section>
            <div className="flex items-center gap-3 mb-4">
              <div className="h-8 w-8 rounded-lg bg-accent-forest/10 flex items-center justify-center">
                <Mail className="h-4 w-4 text-accent-forest" />
              </div>
              <h2 className="font-heading font-semibold text-xl">6. Contact &amp; Data Protection Lead</h2>
            </div>
            <p className="text-muted-foreground text-sm">
              Questions or Data Subject Requests? Reach us via our{' '}
              <Link href="/contact" className="text-accent-forest hover:underline">Support &amp; Contact portal</Link>{' '}
              or check our <Link href="/terms" className="text-accent-forest hover:underline">Terms of Service</Link>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
