import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FolderOpen, Upload, BarChart3, Map } from "lucide-react";

export default function DashboardPage() {
  return (
    <div className="p-8 bg-base min-h-screen">
      <div className="mb-8">
        <h1 className="font-heading text-3xl font-bold text-foreground mb-2">Dashboard</h1>
        <p className="text-muted-foreground">Welcome to your Wildlife Research Data Management platform.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Explorer Shortcut */}
        <a href="/explorer" className="block group">
          <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition">
            <CardHeader>
              <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-2 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                <FolderOpen className="h-5 w-5" />
              </div>
              <CardTitle className="font-heading text-lg text-foreground">Explorer</CardTitle>
              <CardDescription>Browse folders, tags, and sightings</CardDescription>
            </CardHeader>
          </Card>
        </a>

        {/* Upload Shortcut (Coming Phase 3) */}
        <div className="block group cursor-not-allowed opacity-60">
          <Card className="h-full border-border-subtle bg-surface">
            <CardHeader>
              <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-2">
                <Upload className="h-5 w-5" />
              </div>
              <CardTitle className="font-heading text-lg text-primary">Upload</CardTitle>
              <CardDescription>Camera trap ingestion (Coming in Phase 3)</CardDescription>
            </CardHeader>
          </Card>
        </div>

        {/* Analytics Shortcut (Coming Phase 5) */}
        <div className="block group cursor-not-allowed opacity-60">
          <Card className="h-full border-border-subtle bg-surface">
            <CardHeader>
              <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-2">
                <BarChart3 className="h-5 w-5" />
              </div>
              <CardTitle className="font-heading text-lg text-primary">Analytics</CardTitle>
              <CardDescription>Species trends (Coming in Phase 5)</CardDescription>
            </CardHeader>
          </Card>
        </div>

        {/* Map Shortcut (Coming Phase 5) */}
        <div className="block group cursor-not-allowed opacity-60">
          <Card className="h-full border-border-subtle bg-surface">
            <CardHeader>
              <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-2">
                <Map className="h-5 w-5" />
              </div>
              <CardTitle className="font-heading text-lg text-primary">Map View</CardTitle>
              <CardDescription>Geospatial analysis (Coming in Phase 5)</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </div>
    </div>
  );
}
