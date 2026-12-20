import { useState } from 'react';
import { Copy, Check, Terminal, Code2, Globe } from 'lucide-react';
import type { PreviewResponse } from '../lib/api.ts';

interface RequestInspectorProps {
  preview: PreviewResponse | null;
  loading: boolean;
}

export function RequestInspector({ preview, loading }: RequestInspectorProps) {
  const [tab, setTab] = useState<'curl' | 'json' | 'headers'>('curl');
  const [copied, setCopied] = useState(false);

  const activeText = !preview
    ? ''
    : tab === 'curl'
    ? preview.request.curlPreview
    : tab === 'json'
    ? JSON.stringify(preview.request.body ?? {}, null, 2)
    : JSON.stringify(
        {
          createEndpoint: `${preview.request.method} ${preview.request.url}`,
          pollEndpoint: `GET ${preview.request.pollUrlTemplate}`,
          headers: preview.request.headers,
        },
        null,
        2
      );

  const handleCopy = async () => {
    if (!activeText) return;
    await navigator.clipboard.writeText(activeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex h-full flex-col rounded-xl border border-white/[0.08] bg-[#0b0e14]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('curl')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === 'curl'
                ? 'bg-white/[0.1] text-white'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            cURL
          </button>
          <button
            type="button"
            onClick={() => setTab('json')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === 'json'
                ? 'bg-white/[0.1] text-white'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            JSON Body
          </button>
          <button
            type="button"
            onClick={() => setTab('headers')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === 'headers'
                ? 'bg-white/[0.1] text-white'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Endpoints
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          disabled={!activeText}
          className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.09] disabled:opacity-40"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>

      <div className="relative flex-1 overflow-auto p-3">
        {loading && !preview ? (
          <div className="font-mono text-xs text-zinc-500">Building normalized request preview…</div>
        ) : (
          <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-zinc-300">
            {activeText || 'Type a prompt to inspect the exact upstream payload.'}
          </pre>
        )}
      </div>

      {preview && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] px-3 py-2 text-[11px] text-zinc-400">
          <span>
            Key env var:{' '}
            <code className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-sky-300">
              ${preview.provider.envVarName}
            </code>
          </span>
          <span className="font-mono text-zinc-500">Secrets are never printed in previews</span>
        </div>
      )}
    </div>
  );
}
