import { GitCompareArrows, ArrowUpRight, Sparkles, ShieldCheck } from 'lucide-react';
import type { ProviderStatus } from '../../shared/types.ts';

interface CompareViewProps {
  providers: ProviderStatus[];
  onUseProvider: (providerId: string) => void;
}

export function CompareView({ providers, onUseProvider }: CompareViewProps) {
  return (
    <div className="h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-6 pb-10">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
            <GitCompareArrows className="h-5 w-5 text-rose-400" />
            Model Specs &amp; Pricing Matrix
          </h1>
          <p className="text-xs text-zinc-400">
            Grounded in December 2026 official API docs. Rates are public reference estimates —
            verify actual account billing in each vendor console.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#0f131b]">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-white/[0.08] bg-white/[0.02] text-[11px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-4 py-3">Model / Vendor</th>
                <th className="px-4 py-3">Your Key Env Var</th>
                <th className="px-4 py-3">Max Length</th>
                <th className="px-4 py-3">Resolutions</th>
                <th className="px-4 py-3">Refs (I / V / A)</th>
                <th className="px-4 py-3">Est. $/sec</th>
                <th className="px-4 py-3">Special Strengths</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {providers.map((p) => {
                const s = p.spec;
                const priceEntries = Object.entries(s.ratesUsdPerSec)
                  .map(([res, rate]) => `${res.toUpperCase()}: $${rate?.toFixed(3)}`)
                  .join(' · ');

                return (
                  <tr key={p.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3.5 align-top">
                      <div className="flex items-center gap-2 font-semibold text-white">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: s.accentColor }}
                        />
                        {p.displayName}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">{s.vendor}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-zinc-500">{p.modelId}</div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <code className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                        {p.envVarName}
                      </code>
                      <div className="mt-1 font-mono text-[10px] text-zinc-500">
                        {p.authHeaderName} ({p.authScheme})
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top font-mono text-zinc-200">
                      {s.minDurationSec}–{s.maxDurationSec}s
                      {s.supportsAutoDuration ? (
                        <div className="text-[10px] text-zinc-500">+ Auto (-1)</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-wrap gap-1">
                        {s.supportedResolutions.map((r) => (
                          <span
                            key={r}
                            className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                          >
                            {r.toUpperCase()}
                          </span>
                        ))}
                      </div>
                      {s.supportsHdr && (
                        <span className="mt-1 inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                          4K HDR
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-top font-mono text-zinc-300">
                      {s.maxImages} / {s.maxVideos} / {s.maxAudio}
                    </td>
                    <td className="px-4 py-3.5 align-top font-mono text-[11px] text-zinc-300">
                      {priceEntries}
                    </td>
                    <td className="max-w-[240px] px-4 py-3.5 align-top text-[11px] leading-relaxed text-zinc-400">
                      {s.tagline}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right">
                      <div className="flex flex-col items-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onUseProvider(p.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#090b10] hover:bg-zinc-200"
                        >
                          <Sparkles className="h-3 w-3" />
                          Use
                        </button>
                        {s.builtIn && (
                          <a
                            href={s.docsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400 hover:text-zinc-200"
                          >
                            Docs
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Exclusion callout */}
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.04] p-4 text-xs text-zinc-300">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div className="space-y-1">
            <div className="font-semibold text-white">Explicit Exclusion: Zero LTX 2.5</div>
            <p className="leading-relaxed text-zinc-400">
              LTX 2.5 is deliberately omitted from the built-in registry, defaults, presets,
              storyboards, and fallbacks, and blocked by our automated test suite. Only Seedance 2.6,
              HappyWan Prime, Kling 4.5 Preview, PixVerse V7, and your own custom BYOK video
              providers are included.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
