import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, Combine, X } from "lucide-react";
import { useContext, useRef } from "react";
import { IconButton } from "../components/IconButton";
import { AlignmentContext } from "./reference";
import "./alignment.css";

export function AlignButton({ blocked }: { blocked: string | null }) {
  const openingPanel = useRef<"protein" | "ligand" | null>(null);
  const alignment = useContext(AlignmentContext);
  if (!alignment) return null;
  const { reference, labels, mobileIds, pinned, fallback, dismissFallback, onQuick, onAdvanced } = alignment;
  const reason = alignment.unavailable ?? blocked;
  const ligandReason = alignment.ligandBlocked ?? blocked;
  const name = reference ? labels.get(reference.id) : null;
  const target = name ? `Align ${mobileIds.length} ${mobileIds.length === 1 ? "protein" : "proteins"} to ${name} (${pinned ? "pinned" : "automatic"})` : "";
  const help = [target, reason].filter(Boolean).join(". ");
  const quick = () => {
    if (reason || !onQuick) return;
    dismissFallback();
    onQuick();
  };
  return <>
    <div className="alignment-split" role="group" aria-label="Protein alignment">
      <IconButton className="viewer-modeling-action" label="Align" tooltip={help} tooltipClassName="viewer-toolbar-tooltip"
        aria-description={help} aria-disabled={Boolean(reason || !onQuick)} onClick={quick}>
        <Combine size={16} aria-hidden="true" />
      </IconButton>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <IconButton className="viewer-modeling-action alignment-options" label="Alignment options">
            <ChevronDown size={16} aria-hidden="true" />
          </IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="dropdown-content alignment-menu" align="end" sideOffset={5} collisionPadding={8}
            onCloseAutoFocus={event => {
              if (!openingPanel.current) return;
              const launch = openingPanel.current === "protein" ? onAdvanced : alignment.onLigand;
              openingPanel.current = null;
              event.preventDefault();
              launch?.();
            }}>
            <DropdownMenu.Item className="dropdown-item" aria-label="Quick Align" aria-description={help}
              disabled={Boolean(reason || !onQuick)} onSelect={quick}>
              Quick Align
              <small>{help}</small>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="dropdown-separator" />
            <DropdownMenu.Item className="dropdown-item" aria-label="Protein Alignment…" disabled={Boolean(reason || !onAdvanced)}
              aria-description="Choose proteins, regions or atom pairs and preview the fit." onSelect={() => { openingPanel.current = "protein"; }}>
              Protein Alignment…
              <small>Choose proteins, regions or atom pairs and preview the fit.</small>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="dropdown-item" aria-label="Ligand Superposition…"
              disabled={Boolean(ligandReason || !alignment.onLigand)}
              onSelect={() => { openingPanel.current = "ligand"; }}>
              Ligand Superposition…
              <small>{ligandReason ?? "Compare small molecules to a fixed ligand."}</small>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
    {fallback ? <div className="alignment-fallback" role="status">
      {name ? `New automatic reference: ${name}` : "Previous alignment reference unavailable."}
      <IconButton label="Dismiss reference change" onClick={dismissFallback}><X size={14} /></IconButton>
    </div> : null}
  </>;
}
