import { ChevronRight } from "lucide-react";
import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { ColorScheme, Selection, SelectionChannelAppearance } from "../api/types";
import { colorSchemes } from "../viewer/settings";
import { channelThemeLabels, type selectionChannelState } from "../viewer/selectionStyleState";

interface AppearanceDraft {
  seed: Selection;
  context: string;
  theme: ColorScheme | "keep" | "inherit";
  customColor: string;
  opacityAction: "keep" | "inherit" | "set";
  opacityPercent: string;
}

export function SelectionChannelAppearanceControls({ name, state, selection, context, busy, unavailable, feedback, onApply }: {
  name: string;
  state: ReturnType<typeof selectionChannelState>;
  selection: Selection;
  context: string;
  busy: boolean;
  unavailable: boolean;
  feedback: ReactNode;
  onApply: (appearance: SelectionChannelAppearance) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<AppearanceDraft | null>(null);
  const disclosure = useRef<HTMLButtonElement>(null);
  const restoreRetiredFocus = useCallback((form: HTMLFormElement | null) => {
    if (!form) return;
    return () => {
      const toggle = disclosure.current;
      if (form.contains(document.activeElement) && toggle?.isConnected) {
        (toggle.disabled ? toggle.closest<HTMLElement>(".selection-palette") : toggle)?.focus();
      }
    };
  }, []);
  const id = useId();
  const active = draft?.seed === selection && draft.context === context && !unavailable ? draft : null;
  if (draft && !active) setDraft(null);

  const toggle = () => {
    if (active) { setDraft(null); return; }
    const { color, opacity } = state;
    setDraft({
      seed: selection, context, theme: "keep",
      customColor: color.value?.startsWith("#") ? color.value : "#3b82f6",
      opacityAction: "keep", opacityPercent: opacity.value === null ? "100" : String(opacity.value * 100),
    });
  };
  const update = (change: Partial<AppearanceDraft>) => {
    if (active) setDraft({ ...active, ...change });
  };
  const close = () => { disclosure.current?.focus(); setDraft(null); };

  const change: SelectionChannelAppearance = {};
  const fraction = active?.opacityPercent ? Number(active.opacityPercent) / 100 : NaN;
  const invalidOpacity = active?.opacityAction === "set" && !(fraction >= 0 && fraction <= 1);
  if (active && active.theme !== "keep") {
    const theme = active.theme === "inherit" ? null : active.theme === "custom" ? active.customColor : active.theme;
    if (state.color.local.size !== 1 || !state.color.local.has(theme)) {
      change.color = active.theme === "inherit" ? null : active.theme === "custom"
        ? { color_by: "custom", custom_color: active.customColor } : { color_by: active.theme };
    }
  }
  if (active && active.opacityAction !== "keep" && !invalidOpacity) {
    const opacity = active.opacityAction === "inherit" ? null : fraction;
    if (state.opacity.local.size !== 1 || !state.opacity.local.has(opacity)) change.opacity = opacity;
  }
  const canApply = Boolean(active && !invalidOpacity && ("color" in change || "opacity" in change) && !busy);
  const apply = async (event: FormEvent) => {
    event.preventDefault();
    if (!canApply) return;
    disclosure.current?.focus();
    if (await onApply(change)) setDraft(current => current === active ? null : current);
  };

  return <div className="selection-channel-appearance">
    <button ref={disclosure} type="button" className="selection-appearance-toggle"
      aria-label={`${name} appearance`} aria-expanded={Boolean(active)} aria-controls={id}
      aria-describedby={unavailable && selection.atoms.length ? "selection-polymer-reason" : undefined}
      disabled={unavailable} onClick={toggle}>
      <ChevronRight size={14} aria-hidden="true" /> Appearance
    </button>
    {feedback}
    <div id={id} hidden={!active}>
      {active ? <form ref={restoreRetiredFocus} className="selection-appearance-form" aria-label={`${name} appearance settings`}
        onSubmit={(event) => void apply(event)}>
        <div className="selection-appearance-field">
          <label htmlFor={`${id}-theme`}>Color theme</label>
          <span id={`${id}-current-theme`} className="selection-channel-summary">{state.color.label}</span>
          <select id={`${id}-theme`} value={active.theme} disabled={busy}
            aria-describedby={`${id}-current-theme`} onChange={(event) => update({ theme: event.target.value as AppearanceDraft["theme"] })}>
            <option value="keep">Keep current</option>
            <option value="inherit">Inherit</option>
            {colorSchemes.map(scheme => <option key={scheme} value={scheme}>{channelThemeLabels[scheme]}</option>)}
          </select>
          {active.theme === "custom" ? <label className="selection-appearance-value">Custom color
            <input type="color" value={active.customColor} disabled={busy}
              onChange={(event) => update({ customColor: event.target.value })} />
          </label> : null}
        </div>
        <div className="selection-appearance-field">
          <label htmlFor={`${id}-opacity`}>Opacity</label>
          <span id={`${id}-current-opacity`} className="selection-channel-summary">{state.opacity.label}</span>
          <select id={`${id}-opacity`} value={active.opacityAction} disabled={busy}
            aria-describedby={`${id}-current-opacity`} onChange={(event) => update({ opacityAction: event.target.value as AppearanceDraft["opacityAction"] })}>
            <option value="keep">Keep current</option>
            <option value="inherit">Inherit</option>
            <option value="set">Set opacity</option>
          </select>
          {active.opacityAction === "set" ? <label className="selection-appearance-value">Opacity (%)
            <input type="number" min="0" max="100" step="any" required aria-invalid={invalidOpacity || undefined}
              aria-describedby={invalidOpacity ? `${id}-opacity-error` : undefined}
              value={active.opacityPercent} disabled={busy} onChange={(event) => update({ opacityPercent: event.target.value })} />
          </label> : null}
          {invalidOpacity ? <p id={`${id}-opacity-error`} className="selection-appearance-error">Enter a value from 0 to 100%.</p> : null}
        </div>
        <div className="selection-appearance-actions">
          <button type="button" className="selection-reset" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="primary-button" disabled={!canApply}>Apply</button>
        </div>
      </form> : null}
    </div>
  </div>;
}
