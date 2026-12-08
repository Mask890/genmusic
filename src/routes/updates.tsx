import { createFileRoute, Link } from "@tanstack/react-router";
import { RefreshCw, ArrowUpRight, Download } from "lucide-react";
import { SiteShell } from "@/components/SiteShell";
import { Button } from "@/components/ui/button";
import { useReleases } from "@/hooks/use-releases";
import { platforms, assetFor } from "@/lib/releases";
export const Route = createFileRoute("/updates")({ head: () => ({ meta: [{ title: "Pebble Software Updates — Release History" }, { name: "description", content: "See every Pebble release, when it came out, and what changed for Windows, Mac, and Android." }, { property: "og:title", content: "Pebble Software Updates" }, { property: "og:description", content: "Every Pebble release and what changed, in one place." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }), component: Updates });
function Updates() {
  const { releases, status } = useReleases();
  return <SiteShell><section className="site-container py-16 sm:py-20">
    <p className="font-mono text-xs uppercase text-accent">Always moving forward</p>
    <h1 className="mt-4 text-4xl font-bold">Software updates.</h1>
    <p className="mt-5 max-w-xl leading-relaxed text-muted-foreground">Every Pebble release and what changed. To install the newest version, head to Downloads.</p>
    <Button asChild className="mt-8"><Link to="/downloads"><Download /> Go to Downloads</Link></Button>
    {releases.length > 0 ? <div className="mt-12 border-t border-border">{releases.map((release, index) => {
      const files = platforms.flatMap((platform) => { const asset = assetFor(release, platform.id); return asset ? [{ platform, asset }] : []; });
      return <article key={release.tag_name} className="border-b border-border py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold">{release.name || release.tag_name}</h2>
          <span className="font-mono text-xs text-accent">{index === 0 ? "LATEST · " : ""}{new Date(release.published_at).toLocaleDateString()}</span>
        </div>
        <h3 className="mt-6 text-sm font-semibold">What changed</h3>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{release.body || "No release notes were provided for this version."}</p>
        <h3 className="mt-6 text-sm font-semibold">Included in this release</h3>
        {files.length > 0 ? <ul className="mt-2 space-y-1 text-sm text-muted-foreground">{files.map(({ platform, asset }) => <li key={platform.id}>{platform.name} · {platform.extension} · {(asset.size / 1024 / 1024).toFixed(1)} MB</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No app files were published with this version.</p>}
      </article>;
    })}</div> : <div className="mt-12 border-y border-border py-10">
      <RefreshCw className="mb-5 size-7 text-primary" />
      <h2 className="text-xl font-semibold">{status === "loading" ? "Checking for updates…" : status === "error" ? "Updates are temporarily unavailable" : "The first release is on its way."}</h2>
      <p role="status" className="mt-3 text-sm text-muted-foreground">{status === "error" ? "Please visit again later to check the newest version." : "No app version has been published here yet."}</p>
      <Button asChild variant="link" className="mt-5 px-0"><Link to="/demo">Play with the live demo <ArrowUpRight /></Link></Button>
    </div>}
    <p className="mt-10 max-w-xl text-sm leading-relaxed text-muted-foreground">Pebble does not silently install new versions. You choose when to download and install an update.</p>
  </section></SiteShell>;
}
