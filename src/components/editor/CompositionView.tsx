import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Unplug } from "lucide-react";
import { drawCaptions } from "@/editor/captions";
import { outputSize, placeLayer } from "@/editor/composition";
import { urlFor } from "@/editor/media";
import type { Playback } from "@/editor/playback";
import { ASPECTS, type Asset, type CaptionSegment, type CaptionStyle, type Composition } from "@/editor/types";
import { cn } from "@/lib/utils";

type Props = {
  comp: Composition;
  assets: Map<string, Asset>;
  playback: Playback;
  captions?: { segments: CaptionSegment[]; style: CaptionStyle } | undefined;
  className?: string;
  children?: ReactNode;
  /** Bumped when files are relinked so the view picks up new sources. */
  filesVersion?: number;
};

/**
 * Live preview of a clip. Layers are placed with the same maths the exporter uses and captions
 * are painted by the same function, at the export's pixel grid, then scaled to fit.
 */
export function CompositionView({ comp, assets, playback, captions, className, children, filesVersion }: Props) {
  const a = ASPECTS[comp.aspect];
  const els = useRef(new Map<string, HTMLMediaElement>());
  const wraps = useRef(new Map<string, HTMLElement>());
  const canvas = useRef<HTMLCanvasElement>(null);
  const out = outputSize(comp.aspect, 720);
  const compRef = useRef(comp);
  compRef.current = comp;
  /** Files whose picture the built-in player could not show. */
  const [noPicture, setNoPicture] = useState<string[]>([]);
  const flag = (assetId: string) => setNoPicture((cur) => (cur.includes(assetId) ? cur : [...cur, assetId]));
  useEffect(() => setNoPicture([]), [filesVersion]);
  const capRef = useRef(captions);
  capRef.current = captions;

  useEffect(() => {
    playback.setDuration(comp.duration);
  }, [playback, comp.duration]);

  useEffect(() => {
    const sync = () => {
      const t = playback.time;
      const c = compRef.current;
      for (const l of c.layers) {
        const on = t >= l.start && t < l.start + l.duration;
        const wrap = wraps.current.get(l.id);
        if (wrap) wrap.style.visibility = on ? "visible" : "hidden";
        const el = els.current.get(l.id);
        if (!el) continue;
        el.volume = Math.min(1, Math.max(0, l.volume));
        el.muted = l.muted;
        if (!on) {
          if (!el.paused) el.pause();
          continue;
        }
        const want = l.in + (t - l.start);
        if (playback.playing) {
          if (el.paused) {
            if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want;
            el.play().catch(() => undefined);
          } else if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
        } else {
          if (!el.paused) el.pause();
          if (Math.abs(el.currentTime - want) > 0.01) el.currentTime = want;
        }
      }
      const cv = canvas.current;
      const ctx = cv?.getContext("2d");
      if (cv && ctx) {
        ctx.clearRect(0, 0, cv.width, cv.height);
        const cap = capRef.current;
        if (cap) drawCaptions(ctx, cv.width, cv.height, cap.segments, cap.style, t);
      }
    };
    playback.master = () => {
      for (const l of compRef.current.layers) {
        const el = els.current.get(l.id);
        if (el && !el.paused && !el.seeking && el.readyState >= 3 && playback.time >= l.start && playback.time < l.start + l.duration) return l.start + (el.currentTime - l.in);
      }
      return null;
    };
    playback.waiting = () => {
      const t = playback.time;
      for (const l of compRef.current.layers) {
        const el = els.current.get(l.id);
        if (el && !el.error && el.networkState !== 3 && t >= l.start && t < l.start + l.duration && (el.seeking || el.readyState < 3)) return true;
      }
      return false;
    };
    sync();
    const off = playback.subscribe(sync);
    return () => {
      off();
      playback.master = null;
      playback.waiting = null;
    };
  }, [playback, comp, captions, filesVersion]);

  const placed = useMemo(
    () =>
      comp.layers.map((l) => {
        const asset = assets.get(l.assetId);
        const url = urlFor(l.assetId);
        if (!asset || l.kind === "audio") return { l, asset, url, box: null };
        const p = placeLayer(asset.width || 16, asset.height || 9, a.w, a.h, l.fit, l.crop, l.dest);
        return { l, asset, url, box: p };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [comp, assets, a.w, a.h, filesVersion],
  );
  const offline = placed.filter((p) => !p.url).map((p) => p.asset?.name ?? "a source file");

  return (
    <div className={cn("relative max-h-full max-w-full overflow-hidden bg-black shadow-lg ring-1 ring-border", className)} style={{ aspectRatio: `${a.w} / ${a.h}`, height: "100%" }}>
      {placed.map(({ l, asset, url, box }) => {
        if (!url || !asset) return null;
        if (l.kind === "audio" || !box)
          return (
            <audio
              key={l.id}
              src={url}
              preload="auto"
              ref={(el) => {
                if (el) els.current.set(l.id, el);
                else els.current.delete(l.id);
              }}
            />
          );
        const pct = (n: number, of: number) => `${(n / of) * 100}%`;
        const inner = { position: "absolute" as const, maxWidth: "none", width: pct(asset.width, box.sw), height: pct(asset.height, box.sh), left: pct(-box.sx, box.sw), top: pct(-box.sy, box.sh) };
        return (
          <div
            key={l.id}
            ref={(el) => {
              if (el) wraps.current.set(l.id, el);
              else wraps.current.delete(l.id);
            }}
            className="absolute overflow-hidden"
            style={{ left: pct(box.dx, a.w), top: pct(box.dy, a.h), width: pct(box.dw, a.w), height: pct(box.dh, a.h) }}
          >
            {l.kind === "image" ? (
              <img src={url} alt="" draggable={false} style={inner} />
            ) : (
              <video
                src={url}
                playsInline
                preload="auto"
                style={{ ...inner, objectFit: "fill" }}
                onError={() => flag(l.assetId)}
                onLoadedMetadata={(e) => e.currentTarget.videoWidth === 0 && flag(l.assetId)}
                ref={(el) => {
                  if (el) els.current.set(l.id, el);
                  else els.current.delete(l.id);
                }}
              />
            )}
          </div>
        );
      })}
      <canvas ref={canvas} width={out.width} height={out.height} className="pointer-events-none absolute inset-0 h-full w-full" />
      {offline.length > 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-canvas/90 p-4 text-center text-muted-foreground">
          <Unplug className="size-6" />
          <p className="text-xs">Media offline: {offline[0]}</p>
        </div>
      )}
      {offline.length === 0 && noPicture.some((id) => placed.some((p) => p.l.assetId === id)) && (
        <div role="status" className="absolute inset-0 flex items-center justify-center overflow-hidden bg-canvas/90 p-2 text-center text-[11px] leading-tight text-muted-foreground">
          <p>No picture: this computer cannot show {assets.get(noPicture.find((id) => placed.some((p) => p.l.assetId === id)) ?? "")?.videoCodec?.toUpperCase() ?? "this"} video. Convert the file to H.264 MP4 to preview it.</p>
        </div>
      )}
      {children}
    </div>
  );
}
