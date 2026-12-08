'use client';

import Link from 'next/link';
import { FileText, ArrowLeft } from 'lucide-react';

export default function TermsPage() {
  const lastUpdated = '2026-12-02';

  return (
    <div className="min-h-screen bg-base">
      <div className="max-w-3xl mx-auto px-6 py-16">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-8 transition-colors">
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <div className="flex items-center gap-4 mb-2">
          <div className="h-10 w-10 rounded-lg bg-accent-forest/10 flex items-center justify-center">
            <FileText className="h-5 w-5 text-accent-forest" />
          </div>
          <h1 className="font-heading font-semibold text-3xl text-primary">Terms of Service</h1>
        </div>
        <p className="text-muted-foreground text-sm mb-10">Last updated: {lastUpdated}</p>

        <div className="space-y-8 text-foreground">
          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">1. Acceptance</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              By using WildlifeData, you agree to these terms. If you do not agree, do not use the platform.
              These terms apply to all users, including researchers, project leads, and institutional users.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">2. Permitted Use</h2>
            <p className="text-muted-foreground text-sm leading-relaxed mb-3">
              WildlifeData is a research data management tool. Permitted uses include:
            </p>
            <ul className="space-y-1.5 text-muted-foreground text-sm pl-4">
              <li className="flex items-start gap-2"><span className="text-accent-forest mt-0.5">•</span>Uploading and organizing camera trap images, GPS data, and field notes for research purposes</li>
              <li className="flex items-start gap-2"><span className="text-accent-forest mt-0.5">•</span>Collaborating with team members on shared research projects</li>
              <li className="flex items-start gap-2"><span className="text-accent-forest mt-0.5">•</span>Exporting your data for use in academic publications, GIS tools, or reports</li>
            </ul>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">3. Prohibited Use</h2>
            <ul className="space-y-1.5 text-muted-foreground text-sm pl-4">
              <li className="flex items-start gap-2"><span className="text-error mt-0.5">•</span>Uploading content that infringes intellectual property rights</li>
              <li className="flex items-start gap-2"><span className="text-error mt-0.5">•</span>Using the platform to publish or disseminate precise location data for endangered species in ways that could facilitate poaching</li>
              <li className="flex items-start gap-2"><span className="text-error mt-0.5">•</span>Attempting to access other projects or organizations&apos; data without authorization</li>
              <li className="flex items-start gap-2"><span className="text-error mt-0.5">•</span>Overloading the platform with automated uploads or API abuse</li>
            </ul>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">4. Data Ownership</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              You retain ownership of all research data you upload. WildlifeData does not claim any rights 
              to your images, GPS tracks, species observations, or documents. We store and process them 
              only to provide the service to you.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">5. Service Availability</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              WildlifeData is provided as-is for research and educational purposes. We do not guarantee 
              100% uptime. We will make reasonable efforts to maintain service continuity and provide 
              advance notice of planned maintenance.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">6. Limitation of Liability</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              To the fullest extent permitted by applicable law, WildlifeData is not liable for any 
              indirect, incidental, or consequential damages arising from use or inability to use the 
              platform. Always maintain your own backups of critical research data.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">7. Changes to Terms</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              We may update these terms. Continued use of the platform after changes constitutes 
              acceptance of the new terms. Material changes will be communicated by email.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-semibold text-lg mb-3">8. Governance, Compliance &amp; Contact</h2>
            <p className="text-muted-foreground text-sm">
              Institutional organizations deploying WildlifeData as a Data Controller/Fiduciary remain responsible for obtaining field capture permissions and ethical wildlife research clearances. Questions? Reach out via our{' '}
              <Link href="/contact" className="text-accent-forest hover:underline">
                Contact &amp; Grievance Support page
              </Link>.
            </p>
          </section>
        </div>

        <div className="mt-12 pt-8 border-t border-border-subtle">
          <Link href="/privacy" className="text-sm text-accent-forest hover:underline">
            View Privacy Policy →
          </Link>
        </div>
      </div>
    </div>
  );
}
