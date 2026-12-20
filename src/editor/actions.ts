import { toast } from "sonner";
import { pickFiles, registerAsset, relinkAsset, type Picked } from "./media";
import { useEditor } from "./store";
import type { Asset } from "./types";

export async function relink(asset: Asset) {
  const [picked] = await pickFiles(false);
  if (!picked) return;
  try {
    const { same, probed } = await relinkAsset(asset, picked);
    const s = useEditor.getState();
    s.mutate((p) => {
      const a = p.assets.find((x) => x.id === asset.id);
      if (a) Object.assign(a, probed);
    });
    useEditor.setState({ missing: s.missing.filter((m) => m !== asset.id), needsPermission: s.needsPermission.filter((m) => m !== asset.id) });
    s.bumpFiles();
    if (same) toast.success(`Reconnected ${asset.name}.`);
    else toast.warning(`${picked.file.name} is not the same file as ${asset.name}. It is now used instead; check your cuts.`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

/** Probes and adds files to the project. Each failure is reported with its reason; the rest still import. */
export async function importPicked(picked: Picked[], onBusy?: (names: string[]) => void): Promise<Asset[]> {
  const added: Asset[] = [];
  const pending = picked.map((p) => p.file.name);
  onBusy?.([...pending]);
  for (const p of picked) {
    try {
      const existing = useEditor.getState().project?.assets.find((a) => a.fingerprint === `${p.file.name}|${p.file.size}|${p.file.lastModified}`);
      if (existing) {
        toast.info(`${p.file.name} is already in this project.`);
      } else {
        const asset = await registerAsset(p);
        useEditor.getState().mutate((proj) => void proj.assets.push(asset));
        added.push(asset);
        for (const w of asset.warnings) toast.warning(`${asset.name}: ${w}`, { duration: 9000 });
        if (!p.handle) sessionOnly = true;
      }
    } catch (e) {
      toast.error(`${p.file.name}: ${(e as Error).message}`, { duration: 9000 });
    }
    pending.shift();
    onBusy?.([...pending]);
  }
  if (added.length) {
    useEditor.getState().bumpFiles();
    if (sessionOnly && !warned) {
      warned = true;
      toast.info("This window cannot remember where files are. After a restart you will be asked to relink them; your edits are kept.", { duration: 9000 });
    }
  }
  return added;
}
let sessionOnly = false;
let warned = false;
