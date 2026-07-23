"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FolderOpen, Upload, BarChart3, Settings, CheckCircle2, AlertTriangle, ListFilter } from "lucide-react";
import { useProject } from "@/contexts/ProjectContext";
import { fetchProjectAnalytics } from "@/lib/api";
import { UploadDialog } from "@/components/upload-dialog";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function DashboardPage() {
  const { activeProject } = useProject();
  const router = useRouter();
  
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function loadStats() {
      if (!activeProject) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data = await fetchProjectAnalytics(activeProject.id);
        if (mounted) setStats(data);
      } catch (err) {
        console.error(err);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    loadStats();
    return () => { mounted = false; };
  }, [activeProject]);

  if (!activeProject) {
    return (
      <div className="p-8 bg-base min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center justify-center p-16 bg-surface/50 border border-dashed border-border-subtle rounded-2xl text-center max-w-md">
          <FolderOpen className="h-12 w-12 text-muted-foreground/30 mb-4" />
          <h3 className="text-lg font-heading font-semibold mb-2">No Project Selected</h3>
          <p className="text-sm text-muted-foreground mb-6">
            Create or select a project from the sidebar to view your dashboard.
          </p>
        </div>
      </div>
    );
  }

  const needsReview = stats?.statusCounts?.needs_review || 0;
  const verified = stats?.statusCounts?.verified || 0;
  const total = stats?.totalSightings || 0;

  return (
    <div className="p-8 bg-base min-h-screen space-y-8">
      <div>
        <h1 className="font-heading text-3xl font-bold text-foreground mb-2">Dashboard</h1>
        <p className="text-muted-foreground">Overview for <span className="font-semibold text-foreground">{activeProject.name}</span></p>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-surface border-border-subtle">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="h-12 w-12 rounded-xl bg-accent-forest/10 flex items-center justify-center shrink-0">
              <FolderOpen className="h-6 w-6 text-accent-forest" />
            </div>
            <div>
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Total Sightings</p>
              <h2 className="text-3xl font-bold font-mono mt-1 text-foreground">
                {loading ? '...' : total.toLocaleString()}
              </h2>
            </div>
          </CardContent>
        </Card>
        
        <Card className="bg-surface border-border-subtle">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="h-12 w-12 rounded-xl bg-warning/10 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-6 w-6 text-warning" />
            </div>
            <div>
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Needs Review</p>
              <h2 className="text-3xl font-bold font-mono mt-1 text-foreground">
                {loading ? '...' : needsReview.toLocaleString()}
              </h2>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-surface border-border-subtle">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="h-12 w-12 rounded-xl bg-success/10 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-6 w-6 text-success" />
            </div>
            <div>
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Verified</p>
              <h2 className="text-3xl font-bold font-mono mt-1 text-foreground">
                {loading ? '...' : verified.toLocaleString()}
              </h2>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <button 
          onClick={() => setIsUploadOpen(true)}
          className="text-left block group"
        >
          <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition">
            <CardHeader>
              <div className="h-10 w-10 bg-accent-forest/10 text-accent-forest rounded-lg flex items-center justify-center mb-4 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                <Upload className="h-5 w-5" />
              </div>
              <CardTitle className="font-heading text-lg text-foreground mb-2">Upload Data</CardTitle>
              <CardDescription>Upload new camera trap images or video clips. The ML pipeline will automatically process and classify them.</CardDescription>
            </CardHeader>
          </Card>
        </button>

        <Link href="/analytics" className="block group">
          <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition">
            <CardHeader>
              <div className="h-10 w-10 bg-accent-amber/10 text-accent-amber rounded-lg flex items-center justify-center mb-4 group-hover:bg-accent-amber group-hover:text-white transition-colors">
                <BarChart3 className="h-5 w-5" />
              </div>
              <CardTitle className="font-heading text-lg text-foreground mb-2">Analytics</CardTitle>
              <CardDescription>View detailed time-series charts and species distribution breakdowns for this project.</CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>

      <UploadDialog 
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        projectId={activeProject.id}
        onUploadComplete={() => {
          setIsUploadOpen(false);
          router.push('/explorer');
        }}
      />
    </div>
  );
}
