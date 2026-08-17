import { LifeBuoy, Mail, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function SupportPage() {
  return (
    <div className="max-w-3xl mx-auto py-12 px-6">
      <div className="flex flex-col items-center text-center mb-12">
        <div className="h-16 w-16 bg-accent-forest/10 text-accent-forest rounded-2xl flex items-center justify-center mb-6">
          <LifeBuoy className="h-8 w-8" />
        </div>
        <h1 className="text-3xl font-heading font-bold mb-4">How can we help?</h1>
        <p className="text-muted-foreground max-w-md">
          Need assistance with the Wildlife Research Platform? We&apos;re here to help you resolve issues, configure projects, or understand the ML pipeline.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-surface border border-border-subtle rounded-xl p-6 text-center hover:border-accent-forest/40 transition-colors">
          <Mail className="h-8 w-8 text-accent-amber mx-auto mb-4" />
          <h3 className="font-heading font-semibold text-lg mb-2">Email Support</h3>
          <p className="text-sm text-muted-foreground mb-6">
            For technical issues, bug reports, or account assistance. We typically respond within 24 hours.
          </p>
          <a href="mailto:support@wildlifedata.example">
            <Button variant="outline" className="w-full border-border-subtle hover:bg-surface-sunken text-foreground">
              Contact Support
            </Button>
          </a>
        </div>

        <div className="bg-surface border border-border-subtle rounded-xl p-6 text-center hover:border-accent-forest/40 transition-colors">
          <MessageSquare className="h-8 w-8 text-accent-forest mx-auto mb-4" />
          <h3 className="font-heading font-semibold text-lg mb-2">Community Forum</h3>
          <p className="text-sm text-muted-foreground mb-6">
            Connect with other researchers, share best practices for tagging, and discuss ML accuracy.
          </p>
          <a href="https://github.com/wildlifedata/discussions" target="_blank" rel="noopener noreferrer">
            <Button variant="outline" className="w-full border-border-subtle hover:bg-surface-sunken text-foreground">
              Visit Forum
            </Button>
          </a>
        </div>
      </div>
    </div>
  );
}
