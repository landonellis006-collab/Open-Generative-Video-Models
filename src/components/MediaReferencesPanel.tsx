import { useState } from 'react';
import { Image, Film, Music, Plus, Trash2, AlertCircle } from 'lucide-react';
import type { GenerationMode, MediaReference, ProviderSpec } from '../../shared/types.ts';

interface MediaReferencesPanelProps {
  spec: ProviderSpec;
  mode: GenerationMode;
  references: MediaReference[];
  onChange: (refs: MediaReference[]) => void;
}

export function MediaReferencesPanel({
  spec,
  mode,
  references,
  onChange,
}: MediaReferencesPanelProps) {
  const [kind, setKind] = useState<'image' | 'video' | 'audio'>('image');
  const [role, setRole] = useState<'first_frame' | 'last_frame' | 'reference'>(
    mode === 'image_to_video' ? 'first_frame' : 'reference'
  );
  const [url, setUrl] = useState('');
  const [durationSec, setDurationSec] = useState('5');
  const [label, setLabel] = useState('');

  const imgCount = references.filter((r) => r.kind === 'image').length;
  const vidCount = references.filter((r) => r.kind === 'video').length;
  const audCount = references.filter((r) => r.kind === 'audio').length;

  const canAddVideos = spec.maxVideos > 0;
  const canAddAudio = spec.maxAudio > 0;

  const handleAdd = () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    const effectiveRole =
      kind === 'image'
        ? mode === 'image_to_video'
          ? role === 'reference'
            ? 'first_frame'
            : role
          : role
        : 'reference';

    const next: MediaReference = {
      id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind,
      role: effectiveRole,
      url: trimmed,
      durationSec: kind === 'video' || kind === 'audio' ? Math.max(1, Number(durationSec) || 5) : undefined,
      label: label.trim() || undefined,
    };
    onChange([...references, next]);
    setUrl('');
    setLabel('');
  };

  const handleRemove = (id: string) => {
    onChange(references.filter((r) => r.id !== id));
  };

  if (mode === 'draft_to_final') {
    return (
      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-200/90">
        Draft → 1080p Final Cut promotion locks duration, ratio, and visual inputs from the original 480p draft task. No extra references are accepted.
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0b0e14]/80 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium text-zinc-200">Media Inputs &amp; References</div>
        <div className="flex items-center gap-2 font-mono text-[10px]">
          <span
            className={`rounded px-1.5 py-0.5 ${
              imgCount > spec.maxImages
                ? 'bg-red-500/20 text-red-300'
                : 'bg-white/[0.05] text-zinc-400'
            }`}
          >
            IMG {imgCount}/{spec.maxImages}
          </span>
          <span
            className={`rounded px-1.5 py-0.5 ${
              vidCount > spec.maxVideos
                ? 'bg-red-500/20 text-red-300'
                : 'bg-white/[0.05] text-zinc-400'
            }`}
          >
            VID {vidCount}/{spec.maxVideos}
          </span>
          <span
            className={`rounded px-1.5 py-0.5 ${
              audCount > spec.maxAudio
                ? 'bg-red-500/20 text-red-300'
                : 'bg-white/[0.05] text-zinc-400'
            }`}
          >
            AUD {audCount}/{spec.maxAudio}
          </span>
        </div>
      </div>

      {/* Add bar */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_auto_1fr_auto]">
        <select
          value={kind}
          onChange={(e) => {
            const v = e.target.value as 'image' | 'video' | 'audio';
            setKind(v);
            if (v !== 'image') setRole('reference');
          }}
          className="rounded-lg border border-white/10 bg-[#141923] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-sky-400/60"
        >
          <option value="image">Image</option>
          <option value="video" disabled={!canAddVideos}>
            Video {!canAddVideos ? '(N/A)' : ''}
          </option>
          <option value="audio" disabled={!canAddAudio}>
            Audio {!canAddAudio ? '(N/A)' : ''}
          </option>
        </select>

        {kind === 'image' ? (
          <select
            value={role}
            onChange={(e) =>
              setRole(e.target.value as 'first_frame' | 'last_frame' | 'reference')
            }
            className="rounded-lg border border-white/10 bg-[#141923] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-sky-400/60"
          >
            <option value="first_frame">First frame</option>
            <option value="last_frame">Last frame</option>
            <option value="reference">Reference</option>
          </select>
        ) : (
          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#141923] px-2 py-1">
            <input
              type="number"
              min={1}
              max={60}
              value={durationSec}
              onChange={(e) => setDurationSec(e.target.value)}
              className="w-10 bg-transparent text-right font-mono text-xs text-zinc-200 outline-none"
              title="Clip duration in seconds (for cost estimation)"
            />
            <span className="text-[10px] text-zinc-500">sec</span>
          </div>
        )}

        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={
            spec.id === 'pixverse_v7' && kind === 'image'
              ? 'Public https:// URL or PixVerse img_id'
              : `Public https:// ${kind} URL...`
          }
          className="min-w-0 rounded-lg border border-white/10 bg-[#141923] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-sky-400/60"
        />

        <button
          type="button"
          onClick={handleAdd}
          disabled={!url.trim()}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>

      {/* Existing items */}
      {references.length > 0 ? (
        <ul className="space-y-1.5">
          {references.map((ref) => (
            <li
              key={ref.id}
              className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5 text-xs"
            >
              {ref.kind === 'image' ? (
                <Image className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              ) : ref.kind === 'video' ? (
                <Film className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <Music className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              )}
              <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-300">
                {ref.role.replace('_', ' ')}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-400">
                {ref.url}
              </span>
              {ref.durationSec ? (
                <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                  {ref.durationSec}s
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => handleRemove(ref.id)}
                className="rounded p-1 text-zinc-500 transition hover:bg-red-500/15 hover:text-red-300"
                title="Remove reference"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {spec.id === 'happywan_prime'
            ? 'HappyWan Prime enforces strict separation: use first/last frames OR reference_* media, never both.'
            : spec.id === 'kling_4_5'
            ? 'Kling 4.5 Preview accepts first_frame + optional last_frame (last_frame alone is rejected).'
            : 'Attach public HTTPS URLs for keyframes, characters, style videos, or audio cues.'}
        </p>
      )}
    </div>
  );
}
