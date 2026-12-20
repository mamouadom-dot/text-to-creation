import { compositionFromAsset, compositionFromGaming, compositionFromTimeline, timelineDuration } from "./composition";
import { makeClip } from "./store";
import { formatTime } from "./time";
import type { Asset, Clip, ClipOrigin, Composition, Project } from "./types";

/** "timeline", "gaming", or an asset id. */
export type SourceKey = string;

export type SourceInfo = { key: SourceKey; label: string; duration: number; asset?: Asset; rangeKey: string; kind: "timeline" | "asset" | "gaming" };

export function sourceInfo(p: Project, key: SourceKey): SourceInfo | null {
  if (key === "timeline") {
    const duration = timelineDuration(p.items);
    return duration > 0 ? { key, label: "Edited timeline", duration, rangeKey: "timeline", kind: "timeline" } : null;
  }
  const asset = p.assets.find((a) => a.id === (key === "gaming" ? p.gaming.assetId : key));
  if (!asset || asset.kind === "image") return null;
  if (key === "gaming") return { key, label: `Gaming layout · ${asset.name}`, duration: asset.duration, asset, rangeKey: asset.id, kind: "gaming" };
  return { key, label: asset.name, duration: asset.duration, asset, rangeKey: asset.id, kind: "asset" };
}

export function sourceList(p: Project, include?: SourceKey): SourceInfo[] {
  const keys = [...(include === "gaming" ? ["gaming"] : []), "timeline", ...p.assets.map((a) => a.id)];
  return keys.map((k) => sourceInfo(p, k)).filter((s): s is SourceInfo => !!s);
}

export function buildComposition(p: Project, src: SourceInfo, start: number, end: number): Composition {
  if (src.kind === "timeline") return compositionFromTimeline(p.items, p.tracks, start, end, p.aspect);
  if (src.kind === "gaming" && src.asset) return compositionFromGaming(src.asset, p.gaming, start, end);
  if (!src.asset) throw new Error("Source file not found.");
  return compositionFromAsset(src.asset, start, end, p.aspect, p.fit);
}

export function buildClip(p: Project, src: SourceInfo, start: number, end: number, origin: ClipOrigin, extra: Partial<Clip> = {}): Clip {
  return makeClip({
    origin: src.kind === "gaming" && origin !== "suggestion" ? "gaming" : origin,
    sourceKind: src.kind === "timeline" ? "timeline" : "asset",
    ...(src.asset ? { sourceAssetId: src.asset.id } : {}),
    sourceLabel: src.label,
    sourceStart: start,
    sourceEnd: end,
    composition: buildComposition(p, src, start, end),
    title: `${src.kind === "timeline" ? "Timeline" : (src.asset?.name.replace(/\.[^.]+$/, "") ?? "Clip")} ${formatTime(start)}–${formatTime(end)}`,
    ...extra,
  });
}
