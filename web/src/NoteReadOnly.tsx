import { useEffect, useRef } from "react";
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { cleanNoteMarkdown } from "./utils/markdown";
import { cometLinkExtension, noteBlockExtensions } from "./utils/noteExtensions";
import { richTextExtensions } from "./utils/richText";

/**
 * A note as it reads, not as it is written: headings, lists and the rest, for
 * looking only. Nothing here is ever saved, so showing a note this way cannot
 * change it.
 */
export function NoteReadOnly({ markdown, className = "" }: { markdown: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const editor = new Editor({
      element: host.current,
      editable: false,
      content: cleanNoteMarkdown(markdown),
      contentType: "markdown",
      extensions: [StarterKit.configure({ paragraph: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, ...richTextExtensions, Markdown],
      editorProps: { attributes: { class: "comet-editor-prose note-read-only-prose" } },
    });
    return () => editor.destroy();
  }, [markdown]);
  return <div className={`note-read-only ${className}`.trim()} ref={host} />;
}
