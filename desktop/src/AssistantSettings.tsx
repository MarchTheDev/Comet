import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy } from "lucide-react";
import { AppSelect } from "./AppSelect";
import { assistantConfig, claudeCodeCommand } from "./utils/assistants";

/** Said on the window when the choice changes, for the part that listens for what assistants change. */
export const ASSISTANT_ACCESS = "comet-assistant-access";
type Call = (command: string, args: Record<string, unknown>) => Promise<unknown>;
const said = (error: unknown) => (typeof error === "string" ? error : error instanceof Error ? error.message : "Something went wrong.");

function CopyRow({ title, hint, text }: { title: string; hint: string; text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(false), 1600); return () => window.clearTimeout(timer); }, [copied]);
  return <div className="assistant-copy">
    <div className="setting-row"><span className="setting-copy"><strong>{title}</strong><small>{hint}</small></span>
      <button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => undefined)}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}</button></div>
    <pre aria-label={title}>{text}</pre>
  </div>;
}

export function AssistantSettings({ desktop, workspace, workspaceName, call = invoke }: { desktop: boolean; workspace: string; workspaceName: string; call?: Call }) {
  const [state, setState] = useState<{ access: string; program: string } | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try { setState(await call("assistant_access", { vault: workspace }) as { access: string; program: string }); } catch (error) { setProblem(said(error)); }
  }, [call, workspace]);
  useEffect(() => { if (desktop && workspace) void load(); }, [desktop, workspace, load]);
  const choose = async (access: string) => {
    setProblem("");
    try { await call("set_assistant_access", { vault: workspace, access }); } catch (error) { setProblem(said(error)); }
    await load();
    window.dispatchEvent(new Event(ASSISTANT_ACCESS));
  };
  return <div className="sync-settings">
    <section className="settings-card sync-card" aria-labelledby="assistants-title">
      <div className="settings-card-heading"><div><h2 id="assistants-title">AI assistants</h2><p>Let an assistant on this computer, such as Claude, find and read your notes, and make notes, mind maps, flowcharts and to-do boards for you. It is off until you turn it on, for each workspace by itself. What an assistant reads is sent to the company that runs it.</p></div></div>
      {!desktop || !workspace ? <p className="sync-note">{desktop ? "Open a workspace of your own to let an assistant work in it." : "This works in the Comet app for your computer."}</p> : <>
        <div className="setting-row">
          <span className="setting-copy"><strong>What it may do in "{workspaceName}"</strong><small>It can never delete, rename or move a file. Before it changes one, Comet keeps how it was in the trash for 30 days.</small></span>
          <AppSelect label="What assistants may do" value={state?.access ?? "off"} disabled={!state} onChange={(value) => void choose(String(value))}>
            <option value="off">Nothing</option>
            <option value="read">Read only</option>
            <option value="write">Read and change</option>
          </AppSelect>
        </div>
        {problem && <p className="sync-problem" role="alert">{problem}</p>}
      </>}
    </section>
    {state && state.access !== "off" && <section className="settings-card sync-card" aria-labelledby="assistants-connect-title">
      <div className="settings-card-heading"><div><h2 id="assistants-connect-title">Connect your assistant</h2><p>Do this once. It works for every workspace you turn on, also while Comet is closed.</p></div></div>
      <CopyRow title="Claude Desktop" hint="Settings, Developer, Edit Config. Paste this into the file, save it, and restart Claude. If the file has other servers, add only the comet part to them." text={assistantConfig(state.program)} />
      <CopyRow title="Claude Code" hint="Run this in a terminal." text={claudeCodeCommand(state.program)} />
      <p className="sync-note">Other assistants that support MCP servers use the first text, or ask for the program and the argument in it.</p>
    </section>}
  </div>;
}
