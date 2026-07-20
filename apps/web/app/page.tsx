import { TopographyBackground } from "@/components/topography-bg";

export default function Home() {
  return (
    <div className="relative flex flex-col flex-1 items-center justify-center min-h-screen bg-base px-6 py-12">
      {/* Signature topographic background */}
      <TopographyBackground />

      <main className="relative z-10 w-full max-w-xl text-center flex flex-col items-center">
        {/* Night-vision-like decorative symbol representing telemetry/instrumentation */}
        <div className="mb-8 flex items-center justify-center gap-1.5 px-3 py-1 rounded-sm border border-accent-forest/30 bg-accent-forest/5 text-accent-forest font-mono text-[10px] tracking-widest uppercase">
          <span className="w-1.5 h-1.5 rounded-full bg-accent-forest animate-pulse" />
          System Status: Online [28.6139° N, 77.2090° E]
        </div>

        <h1 className="font-heading text-4xl sm:text-5xl text-foreground font-bold leading-tight tracking-tight mb-4">
          Wildlife Research <br />
          <span className="text-accent-forest font-semibold">Data Platform</span>
        </h1>

        <p className="text-text-secondary text-base sm:text-lg mb-10 max-w-md">
          A centralized, precise field equipment workspace for ingestion, folder organization, and review of camera-trap datasets.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 w-full justify-center max-w-xs sm:max-w-none">
          <a
            href="/login"
            className="flex items-center justify-center h-11 px-8 bg-accent-forest text-white font-medium rounded-md hover:bg-accent-forest/90 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring transition-all text-sm"
          >
            Access Platform
          </a>
          <a
            href="/register"
            className="flex items-center justify-center h-11 px-8 border border-border-subtle bg-surface text-foreground font-medium rounded-md hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring transition-all text-sm"
          >
            Register Station
          </a>
        </div>

        {/* Decorative instrumentation border at the bottom */}
        <div className="mt-16 w-full border-t border-border-subtle pt-6 flex justify-between text-[11px] font-mono text-text-secondary">
          <span>LAT/LONG DEVIATION: ±0.0001</span>
          <span>PLATFORM V1.0.0</span>
        </div>
      </main>
    </div>
  );
}
