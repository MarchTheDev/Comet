import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Eraser,
  Highlighter,
  Italic,
  Lightbulb,
  Link2,
  MoreHorizontal,
  Strikethrough,
  Superscript,
  Table2,
  Network,
  Underline,
} from "lucide-react";
import type { Editor } from "@tiptap/core";
import { ColorMenu } from "./ColorMenu";
import { blockIcon, iconForLabel } from "../../shared/ts/blockIcons";
import { addFootnote } from "../../shared/ts/footnoteBlocks";
import { openCalloutMenu } from "../../shared/ts/calloutBlocks";

/**
 * The bar that follows a selection, built the way AFFiNE's is: one calm row,
 * grouped by what it does, everything that is not an everyday press behind a
 * menu. Turn into a block, the four marks, colour and highlight, alignment,
 * the link, and one `…` for the rest — so the bar is short enough to sit over
 * the words without covering them.
 *
 * Alignment lives in a menu now instead of four buttons in the row: the four
 * arrows were the widest thing in the bar and the least pressed. The justify
 * press is the same command as before (`cometTextAlign`), which sets
 * `text-align: justify` on the block; the note keeps it, because an aligned
 * block is written as the one piece of HTML Markdown understands.
 */

export interface SelectionFormatting {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  codeBlock: boolean;
  headingLevel: number;
  textAlign: string;
  highlight: boolean;
  highlightColor: string;
  textColor: string;
  fontSize: string;
  orderedList: boolean;
  bulletList: boolean;
  taskList: boolean;
  quote: boolean;
  link: boolean;
}

interface Props {
  editor: Editor | null;
  formatting: SelectionFormatting | null;
  disabled?: boolean;
  onAddLink: () => void;
  onCopy: () => void;
  palette: readonly string[];
  highlightPalette: readonly string[];
}

type OpenMenu = "turn" | "align" | "more" | null;

const FONT_STEPS = ["10px", "12px", "14px", "16px", "18px", "20px", "24px", "28px", "32px"];

const ALIGNMENTS = [
  { value: "left", label: "Align left", Icon: AlignLeft },
  { value: "center", label: "Align center", Icon: AlignCenter },
  { value: "right", label: "Align right", Icon: AlignRight },
  { value: "justify", label: "Justify", Icon: AlignJustify },
] as const;

/** What the selection currently is, said in one word for the turn-into button. */
function blockName(formatting: SelectionFormatting | null): string {
  if (!formatting) return "Text";
  if (formatting.headingLevel > 0) return `Heading ${formatting.headingLevel}`;
  if (formatting.codeBlock) return "Code block";
  if (formatting.quote) return "Quote";
  if (formatting.bulletList) return "Bulleted list";
  if (formatting.orderedList) return "Numbered list";
  if (formatting.taskList) return "To-do list";
  return "Text";
}

/** A row of the Turn into list: a block it can become, a caption above a
 * group of them, or a row that opens the smaller headings beside it, the way
 * AFFiNE folds them. */
type TurnRow =
  | { label: string; gap?: string; run: (editor: Editor) => void; submenu?: never }
  | { label: string; gap?: string; submenu: { label: string; run: (editor: Editor) => void }[]; run?: never };

/** The selected words go into the table or the map; what cannot (a picture, another table) stays, and an empty one is put beside it. */
const intoTable = (editor: Editor) => { if (!editor.chain().focus().turnIntoTable().run()) editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); };
const intoFlowchart = (editor: Editor) => { if (!editor.chain().focus().turnIntoFlowchart().run()) editor.chain().focus().insertFlowchart().run(); };
const intoMindMap = (editor: Editor) => { if (!editor.chain().focus().turnIntoMindMap().run()) editor.chain().focus().insertMindMap().run(); };

const headingRun = (level: 1 | 2 | 3 | 4 | 5 | 6) => (editor: Editor) => void editor.chain().focus().setHeading({ level }).run();

const TURN_INTO: TurnRow[] = [
  { label: "Text", run: (editor) => void editor.chain().focus().setParagraph().run() },
  { label: "Heading 1", run: headingRun(1) },
  { label: "Heading 2", run: headingRun(2) },
  { label: "Heading 3", run: headingRun(3) },
  // The smaller three open beside the list: the everyday sizes stay in reach.
  {
    label: "Headings 4–6",
    submenu: [
      { label: "Heading 4", run: headingRun(4) },
      { label: "Heading 5", run: headingRun(5) },
      { label: "Heading 6", run: headingRun(6) },
    ],
  },
  { label: "Bulleted list", gap: "Lists", run: (editor) => void editor.chain().focus().toggleBulletList().run() },
  { label: "Numbered list", run: (editor) => void editor.chain().focus().toggleOrderedList().run() },
  { label: "To-do list", run: (editor) => void editor.chain().focus().toggleTaskList().run() },
  { label: "Quote", gap: "Blocks", run: (editor) => void editor.chain().focus().toggleBlockquote().run() },
  { label: "Callout", run: (editor) => void editor.chain().focus().toggleCallout().run() },
  { label: "Code block", run: (editor) => void editor.chain().focus().toggleCodeBlock().run() },
  // The table was only in the `/` menu; a selection can become one too.
  { label: "Table", run: (editor) => intoTable(editor) },
  { label: "Mind map", run: (editor) => intoMindMap(editor) },
  { label: "Flowchart", run: (editor) => intoFlowchart(editor) },
];

/** A press in the bar: drawn as an icon, named for the pointer and for a
 * reader, and never taking the selection away while it is pressed. */
function BarButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      className={`format-button${active ? " active" : ""}`}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function SelectionToolbar({ editor, formatting, disabled, onAddLink, onCopy, palette, highlightPalette }: Props) {
  const [open, setOpen] = useState<OpenMenu>(null);
  // The smaller headings, open beside the Turn into list.
  const [subOpen, setSubOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // A new selection is a new question: menus left open from the last one close.
  const signature = formatting ? Object.values(formatting).join("|") : "";
  useEffect(() => setOpen(null), [signature]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  const blocked = disabled || !editor;
  const align = ALIGNMENTS.find((option) => option.value === (formatting?.textAlign ?? "left")) ?? ALIGNMENTS[0];
  const AlignIcon = align.Icon;
  const stepFont = (direction: 1 | -1) => {
    if (!editor) return;
    const current = formatting?.fontSize ?? "";
    const at = FONT_STEPS.indexOf(current);
    const next = at < 0
      ? (direction > 0 ? "16px" : "12px")
      : FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, at + direction))];
    if (next === current) return;
    void editor.chain().focus().setFontSize(next).run();
  };

  return (
    <div className="bubble-row" ref={root}>
      <div className="bubble-menu-wrap">
        <button
          className="bubble-trigger bubble-turn"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open === "turn"}
          title="Turn into"
          disabled={blocked}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((value) => (value === "turn" ? null : "turn"))}
        >
          <span className="bubble-trigger-text">{blockName(formatting)}</span>
          <ChevronDown size={13} />
        </button>
        {open === "turn" && (
          <div className="bubble-pop bubble-turn-pop" role="menu" aria-label="Turn into">
            <div className="bubble-pop-heading">Turn into</div>
            {TURN_INTO.map((row) => (
              <Fragment key={row.label}>
                {row.gap && <div className="bubble-pop-heading is-group">{row.gap}</div>}
                {row.submenu ? (
                  // A row with more than fits: the smaller headings open
                  // beside the list, under the pointer that asked for them.
                  <div className="bubble-pop-row" onMouseLeave={() => setSubOpen(false)}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={subOpen}
                      className={row.submenu.some((child) => child.label === blockName(formatting)) ? "is-active" : ""}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setSubOpen(true)}
                      onClick={() => setSubOpen(true)}
                    >
                      <span className="bubble-pop-sign" aria-hidden="true" dangerouslySetInnerHTML={{ __html: blockIcon(iconForLabel(row.label)) }} />
                      <span>{row.label}</span>
                      <ChevronRight size={14} className="bubble-pop-check" />
                    </button>
                    {subOpen && (
                      <div className="bubble-pop-sub" role="menu" aria-label={row.label}>
                        {row.submenu.map((child) => (
                          <button
                            key={child.label}
                            type="button"
                            role="menuitem"
                            className={child.label === blockName(formatting) ? "is-active" : ""}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              if (editor) child.run(editor);
                              setSubOpen(false);
                              setOpen(null);
                            }}
                          >
                            <span className="bubble-pop-sign" aria-hidden="true" dangerouslySetInnerHTML={{ __html: blockIcon(iconForLabel(child.label)) }} />
                            <span>{child.label}</span>
                            {child.label === blockName(formatting) && <Check size={14} className="bubble-pop-check" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className={row.label === blockName(formatting) ? "is-active" : ""}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (editor) row.run(editor);
                      setOpen(null);
                    }}
                  >
                    <span className="bubble-pop-sign" aria-hidden="true" dangerouslySetInnerHTML={{ __html: blockIcon(iconForLabel(row.label)) }} />
                    <span>{row.label}</span>
                    {row.label === blockName(formatting) && <Check size={14} className="bubble-pop-check" />}
                  </button>
                )}
              </Fragment>
            ))}
          </div>
        )}
      </div>

      <span className="format-divider" />
      <BarButton label="Bold" active={formatting?.bold} disabled={blocked} onClick={() => void editor?.chain().focus().toggleBold().run()}>
        <Bold size={16} />
      </BarButton>
      <BarButton label="Italic" active={formatting?.italic} disabled={blocked} onClick={() => void editor?.chain().focus().toggleItalic().run()}>
        <Italic size={16} />
      </BarButton>
      <BarButton label="Underline" active={formatting?.underline} disabled={blocked} onClick={() => void editor?.chain().focus().toggleUnderline().run()}>
        <Underline size={16} />
      </BarButton>
      <BarButton label="Strikethrough" active={formatting?.strike} disabled={blocked} onClick={() => void editor?.chain().focus().toggleStrike().run()}>
        <Strikethrough size={16} />
      </BarButton>

      <span className="format-divider" />
      <ColorMenu
        label="Text color"
        color={formatting?.textColor ?? "#263f4f"}
        palette={palette}
        preserveSelection
        onReset={() => void editor?.chain().focus().unsetColor().run()}
        onChange={(color) => void editor?.chain().focus().setColor(color).run()}
        trigger={
          <span className="bubble-colour-mark">
            <span className="bubble-colour-letter" style={{ borderBottomColor: formatting?.textColor ?? "#263f4f" }}>A</span>
          </span>
        }
      />
      <ColorMenu
        label="Highlight color"
        color={formatting?.highlightColor || "#f2df8d"}
        palette={highlightPalette}
        preserveSelection
        onReset={() => void editor?.chain().focus().unsetHighlight().run()}
        onChange={(color) => void editor?.chain().focus().setHighlight({ color }).run()}
        trigger={
          <span className="bubble-colour-mark">
            <Highlighter size={15} />
            <span className="bubble-colour-bar" style={{ background: formatting?.highlightColor || "#f2df8d" }} />
          </span>
        }
      />

      <BarButton label="Make a callout" disabled={blocked} onClick={() => { if (editor) openCalloutMenu(editor); }}>
        <Lightbulb size={16} />
      </BarButton>
      <BarButton label="Add a footnote (Ctrl+Alt+F)" disabled={blocked} onClick={() => { if (editor) addFootnote(editor); }}>
        <Superscript size={16} />
      </BarButton>

      <span className="format-divider" />
      {/* Two blocks that are made, not switched to: a table and a mind map,
          there in the bar so nobody has to open a list to find them. */}
      <BarButton label="Insert a table" disabled={blocked} onClick={() => { if (editor) intoTable(editor); }}>
        <Table2 size={15} />
      </BarButton>
      <BarButton label="Insert a mind map" disabled={blocked} onClick={() => { if (editor) intoMindMap(editor); }}>
        <Network size={15} />
      </BarButton>
      <span className="format-divider" />
      <div className="bubble-menu-wrap">
        <button
          className="bubble-trigger is-icon"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open === "align"}
          title={`Alignment: ${align.label.replace("Align ", "")}`}
          aria-label={`Alignment: ${align.label.replace("Align ", "")}`}
          disabled={blocked}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((value) => (value === "align" ? null : "align"))}
        >
          <AlignIcon size={16} />
        </button>
        {open === "align" && (
          <div className="bubble-pop" role="menu" aria-label="Alignment">
            <div className="bubble-pop-heading">Alignment</div>
            {ALIGNMENTS.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={(formatting?.textAlign ?? "left") === value}
                className={(formatting?.textAlign ?? "left") === value ? "is-active" : ""}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  void editor?.chain().focus().setTextAlign(value).run();
                  setOpen(null);
                }}
              >
                <Icon size={15} />
                <span>{label}</span>
                {(formatting?.textAlign ?? "left") === value && <Check size={14} className="bubble-pop-check" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <span className="format-divider" />
      <BarButton label={formatting?.link ? "Edit link" : "Add link"} active={formatting?.link} disabled={blocked} onClick={onAddLink}>
        <Link2 size={16} />
      </BarButton>

      <div className="bubble-menu-wrap">
        <button
          className="bubble-trigger is-icon"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open === "more"}
          title="More"
          aria-label="More formatting"
          disabled={blocked}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((value) => (value === "more" ? null : "more"))}
        >
          <MoreHorizontal size={16} />
        </button>
        {open === "more" && (
          <div className="bubble-pop to-right" role="menu" aria-label="More formatting">
            <div className="bubble-pop-heading">Text</div>
            <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { stepFont(1); setOpen(null); }}>
              <span className="bubble-pop-a is-large">A</span>
              <span>Larger text</span>
            </button>
            <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { stepFont(-1); setOpen(null); }}>
              <span className="bubble-pop-a is-small">A</span>
              <span>Smaller text</span>
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={formatting?.code ?? false}
              className={formatting?.code ? "is-active" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { void editor?.chain().focus().toggleCode().run(); setOpen(null); }}
            >
              <Code2 size={15} />
              <span>Inline code</span>
            </button>
            <div className="bubble-pop-heading">The selection</div>
            <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { onCopy(); setOpen(null); }}>
              <Copy size={15} />
              <span>Copy text</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { void editor?.chain().focus().clearNodes().unsetAllMarks().run(); setOpen(null); }}
            >
              <Eraser size={15} />
              <span>Clear formatting</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
