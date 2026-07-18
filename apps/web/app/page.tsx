export default function Home() {
  return (
    <div className="flex flex-col flex-1 items-center justify-center min-h-screen bg-base">
      <h1 className="font-heading text-4xl text-foreground font-bold mb-4">
        Wildlife Research Data Management
      </h1>
      <p className="text-muted-foreground text-lg mb-8">
        Welcome to the research platform.
      </p>
      <div className="flex gap-4">
        <a href="/login" className="px-6 py-2 bg-accent-forest text-white rounded-md hover:opacity-90 transition">
          Login
        </a>
        <a href="/register" className="px-6 py-2 border border-border-subtle bg-surface rounded-md hover:bg-surface-sunken transition">
          Register
        </a>
      </div>
    </div>
  );
}
