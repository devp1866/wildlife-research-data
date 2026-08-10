"use client";

import { useEffect, useState } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { fetchProjectAnalytics, fetchCameras, Camera } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { AlertTriangle, BarChart3, TrendingUp, Search, Camera as CameraIcon, MapPin } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  LineChart, Line, PieChart, Pie, Cell, Legend
} from "recharts";

export default function AnalyticsPage() {
  const { activeProject } = useProject();
  const [stats, setStats] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [activeCamera, setActiveCamera] = useState<string>('all');
  const [activeLocationStatus, setActiveLocationStatus] = useState<string>('all');

  useEffect(() => {
    let mounted = true;
    async function loadStats() {
      if (!activeProject) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const [data, cams] = await Promise.all([
          fetchProjectAnalytics(
            activeProject.id, 
            activeCamera === 'all' ? undefined : activeCamera,
            activeLocationStatus === 'all' ? undefined : activeLocationStatus
          ),
          fetchCameras(activeProject.id)
        ]);
        if (mounted) {
          setStats(data);
          setCameras(cams);
        }
      } catch (err: unknown) {
        if (mounted) {
          if (err instanceof Error) {
            setError(err.message);
          } else {
            setError("Failed to load analytics");
          }
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    loadStats();
    return () => { mounted = false; };
  }, [activeProject, activeCamera, activeLocationStatus]);

  if (!activeProject) {
    return (
      <div className="p-8 bg-base min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center justify-center p-16 bg-surface/50 border border-dashed border-border-subtle rounded-2xl text-center max-w-md">
          <BarChart3 className="h-12 w-12 text-muted-foreground/30 mb-4" />
          <h3 className="text-lg font-heading font-semibold mb-2">No Project Selected</h3>
          <p className="text-sm text-muted-foreground">
            Select a project from the sidebar to view analytics.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8 bg-base min-h-screen space-y-6">
        <div className="h-8 w-48 bg-surface-sunken animate-pulse rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-surface-sunken animate-pulse rounded-xl" />
          <div className="h-80 bg-surface-sunken animate-pulse rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 bg-base min-h-screen">
        <div className="p-4 bg-error/10 border border-error/30 rounded-xl text-error text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      </div>
    );
  }

  const typedStats = stats as { 
    statusCounts: Record<string, number>;
    speciesDistribution: Array<{ name: string; count: number }>;
    timeSeries: Array<{ date: string; total: number; verified: number }>;
  };

  const { statusCounts, speciesDistribution, timeSeries } = typedStats;

  const statusData = [
    { name: 'Verified', value: statusCounts.verified || 0, color: '#10b981' }, // accent-forest
    { name: 'Auto Tagged', value: statusCounts.auto_tagged || 0, color: '#f59e0b' }, // accent-amber
    { name: 'Needs Review', value: statusCounts.needs_review || 0, color: '#ef4444' }, // error
  ].filter(d => d.value > 0);

  const topSpecies = speciesDistribution?.slice(0, 10) || [];

  return (
    <div className="p-8 bg-base min-h-screen space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-bold text-foreground mb-2">Analytics</h1>
          <p className="text-muted-foreground">Insights for <span className="font-semibold text-foreground">{activeProject.name}</span></p>
        </div>
        
        {/* Filter Bar */}
        <div className="flex items-center gap-2">
          <Select
            value={activeCamera}
            onValueChange={(v) => setActiveCamera(v || 'all')}
          >
            <SelectTrigger className="h-9 text-sm w-48 bg-surface border-border-subtle">
              <CameraIcon className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue placeholder="All Cameras" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Cameras</SelectItem>
              <SelectItem value="unlinked">Unlinked (No Camera)</SelectItem>
              {cameras.map(c => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}{c.is_demo ? ' (Demo)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={activeLocationStatus}
            onValueChange={(v) => setActiveLocationStatus(v || 'all')}
          >
            <SelectTrigger className="h-9 text-sm w-40 bg-surface border-border-subtle">
              <MapPin className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue placeholder="All Locations" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              <SelectItem value="has_location">Has Location</SelectItem>
              <SelectItem value="no_location">No Location</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Species Chart */}
        <Card className="bg-surface border-border-subtle">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="font-heading text-lg">Top Species Detected</CardTitle>
            </div>
            <CardDescription>Most frequently identified animals</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-75 w-full">
              {topSpecies.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topSpecies} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2a2a2a" horizontal={false} />
                    <XAxis type="number" stroke="#a3a3a3" tick={{fill: '#a3a3a3', fontSize: 12}} />
                    <YAxis dataKey="name" type="category" width={100} stroke="#a3a3a3" tick={{fill: '#a3a3a3', fontSize: 12}} />
                    <RechartsTooltip 
                      contentStyle={{ backgroundColor: '#1a1a1a', borderColor: '#2a2a2a', borderRadius: '8px' }}
                      itemStyle={{ color: '#10b981' }}
                    />
                    <Bar dataKey="count" fill="#10b981" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  Not enough data available.
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Verification Status */}
        <Card className="bg-surface border-border-subtle">
          <CardHeader>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="font-heading text-lg">Verification Status</CardTitle>
            </div>
            <CardDescription>Breakdown of AI vs Human verified tags</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-75 w-full">
              {statusData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {statusData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip 
                      contentStyle={{ backgroundColor: '#1a1a1a', borderColor: '#2a2a2a', borderRadius: '8px' }}
                    />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  No status data available.
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Activity Over Time */}
        <Card className="bg-surface border-border-subtle lg:col-span-2">
          <CardHeader>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="font-heading text-lg">Activity Over Time</CardTitle>
            </div>
            <CardDescription>Daily sightings count (Total vs Verified)</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-75 w-full">
              {timeSeries && timeSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={timeSeries} margin={{ top: 5, right: 30, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2a2a2a" vertical={false} />
                    <XAxis dataKey="date" stroke="#a3a3a3" tick={{fill: '#a3a3a3', fontSize: 12}} />
                    <YAxis stroke="#a3a3a3" tick={{fill: '#a3a3a3', fontSize: 12}} />
                    <RechartsTooltip 
                      contentStyle={{ backgroundColor: '#1a1a1a', borderColor: '#2a2a2a', borderRadius: '8px' }}
                    />
                    <Legend />
                    <Line type="monotone" name="Total Sightings" dataKey="total" stroke="#f59e0b" strokeWidth={2} dot={false} />
                    <Line type="monotone" name="Verified Sightings" dataKey="verified" stroke="#10b981" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  Not enough historical data.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
