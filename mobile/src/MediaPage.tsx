/** A film or a piece of music, played with the controls of the system. */
import { useEffect, useState } from "react";
import { useApp } from "./App";
import { More as Art } from "./icons";
import { mediaType, titleOf } from "./paths";

export function MediaPage({ workspace, path, kind, onProblem }: { workspace: string; path: string; kind: "video" | "audio"; onProblem: (text: string) => void }) {
  const { device } = useApp();
  const [source, setSource] = useState("");
  /** It would not play straight from its file, so all of it was read first. */
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    let alive = true, made = "";
    const failed = () => { if (alive) onProblem("This device can't play this file."); };
    (whole ? device.bytes(workspace, path).then((bytes) => (made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mediaType(path) })))) : device.address(workspace, path))
      .then((address) => { if (alive) setSource(address); else if (made) URL.revokeObjectURL(made); }, failed);
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, workspace, path, whole]);
  const onError = () => { if (!source) return; if (whole) onProblem("This device can't play this file."); else { setSource(""); setWhole(true); } };
  const props = { src: source || undefined, controls: true, preload: "metadata", onError, "aria-label": titleOf(path) } as const;
  return (
    <div className={`scroll media is-${kind}`}>
      {kind === "video" ? <video playsInline {...props} /> : <><span className="media-art">{Art.music()}</span><h2>{titleOf(path)}</h2><audio {...props} /></>}
    </div>
  );
}
