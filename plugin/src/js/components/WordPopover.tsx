import React, { useEffect, useRef, useState } from "react";
import { Check, Merge, Scissors, Sparkles, X } from "lucide-react";
import type { HeroPresetItem, HeroStyleId } from "../types/darijacap";
import type { TranslationDict } from "../lib/i18n";

interface WordPopoverProps {
  t: TranslationDict;
  wordText: string;
  heroStyleId: HeroStyleId | null;
  heroPresets: HeroPresetItem[];
  heroShadeMap: Record<HeroStyleId, string>;
  canSplitHere?: boolean;
  onSplitHere?: () => void;
  canMergePrev?: boolean;
  onMergePrev?: () => void;
  onSave: (nextText: string, nextHeroStyle: HeroStyleId | null) => void;
  onClose: () => void;
}

export const WordPopover: React.FC<WordPopoverProps> = ({
  t,
  wordText,
  heroStyleId,
  heroPresets,
  heroShadeMap,
  canSplitHere = false,
  onSplitHere,
  canMergePrev = false,
  onMergePrev,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState(wordText);
  const [selectedHero, setSelectedHero] = useState<HeroStyleId | null>(
    heroStyleId
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(wordText);
    setSelectedHero(heroStyleId);
  }, [wordText, heroStyleId]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim() || wordText;
    onSave(cleaned, selectedHero);
  };

  return (
    <div dir="ltr"
      className="mt-2 bg-surface-well border border-border-subtle rounded-preview p-2.5 shadow-xl flex flex-col gap-2"
      onClick={(e) => e.stopPropagation()}
    >
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          dir="auto"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
          className="flex-1 min-w-0 bg-canvas-obsidian border border-border-subtle rounded-sm px-2.5 py-1 text-control-sm text-on-surface font-caption focus:outline-none focus:border-cobalt-light"
        />
        <button
          type="submit"
          aria-label={t.studio.save}
          className="cobalt-pill h-7 px-2.5 rounded-sm text-[11px] font-semibold flex items-center gap-1 shrink-0"
        >
          <Check className="w-3 h-3" strokeWidth={2.2} />
          <span>{t.studio.save}</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel edit"
          className="h-7 w-7 rounded-sm bg-surface-card border border-border-subtle text-on-surface-muted hover:text-on-surface flex items-center justify-center shrink-0"
        >
          <X className="w-3 h-3" />
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-1">
        <span className="inline-flex items-center gap-1 text-[10px] text-on-surface-muted mr-1">
          <Sparkles className="w-3 h-3 text-tangerine-light" />
          {t.studio.heroLabel}
        </span>

        <button
          type="button"
          onClick={() => {
            setSelectedHero(null);
            onSave(draft.trim() || wordText, null);
          }}
          className={`px-2 py-0.5 rounded-pill text-[11px] border transition-colors ${
            selectedHero === null
              ? "bg-surface-card border-on-surface-muted/60 text-on-surface font-medium"
              : "bg-transparent border-border-subtle text-on-surface-muted hover:text-on-surface"
          }`}
        >
          {t.studio.none}
        </button>

        {heroPresets.map((preset) => {
          const isCurrent = selectedHero === preset.id;
          const color = heroShadeMap[preset.id];
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setSelectedHero(preset.id);
                onSave(draft.trim() || wordText, preset.id);
              }}
              className={`px-2 py-0.5 rounded-pill text-[11px] border transition-colors flex items-center gap-1 ${
                isCurrent
                  ? "bg-surface-card border-cobalt-light text-on-surface font-semibold"
                  : "bg-transparent border-border-subtle text-on-surface-muted hover:text-on-surface"
              }`}
            >
              <span
                className="w-2 h-2 rounded-pill shrink-0"
                style={{ backgroundColor: color }}
              />
              <span>{preset.tag}</span>
            </button>
          );
        })}
      </div>

      {(canSplitHere || canMergePrev) && (
        <div className="pt-1.5 border-t border-[var(--dc-divider)] flex flex-wrap items-center gap-1.5">
          {canSplitHere && onSplitHere && (
            <button
              type="button"
              onClick={onSplitHere}
              className="px-2.5 py-1 rounded-pill bg-surface-card border border-border-subtle text-[11px] text-on-surface-muted hover:text-on-surface hover:border-cobalt-light/50 flex items-center gap-1.5 transition-colors"
            >
              <Scissors className="w-3 h-3" strokeWidth={1.75} />
              <span>{t.studio.splitHere}</span>
            </button>
          )}
          {canMergePrev && onMergePrev && (
            <button
              type="button"
              onClick={onMergePrev}
              className="px-2.5 py-1 rounded-pill bg-surface-card border border-border-subtle text-[11px] text-on-surface-muted hover:text-on-surface hover:border-cobalt-light/50 flex items-center gap-1.5 transition-colors"
            >
              <Merge className="w-3 h-3" strokeWidth={1.75} />
              <span>{t.studio.mergePrev}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
