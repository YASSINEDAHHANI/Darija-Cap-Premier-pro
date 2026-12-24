import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, RefreshCw, Search, Type, X } from "lucide-react";
import type { SystemFontItem } from "../types/darijacap";
import type { TranslationDict } from "../lib/i18n";
import { readFontFile } from "../lib/audioExtractor";
import {
  cssWeight,
  describeBaseFont,
  FONT_AUTO,
  FONT_SAME_AS_BASE,
  FONT_TEMPLATE,
  loadFontFace,
} from "../lib/captionFonts";
import { findFont, searchFonts } from "../lib/fontScanner";

interface FontSectionProps {
  t: TranslationDict;
  fonts: SystemFontItem[];
  loading: boolean;
  onRescan: () => void;
  baseFont: string;
  onChangeBaseFont: (postScriptName: string) => void;
  heroFont: string;
  onChangeHeroFont: (postScriptName: string) => void;
}

type Role = "base" | "hero";
type Filter = "all" | "arabic" | "adobe";

const ROW_PX = 36;
const LIST_PX = 252;

/** Loads a font so text can be drawn in it. Waits a moment, so fast scrolling loads nothing. */
function useFontStyle(font: SystemFontItem | undefined, delayMs = 0): React.CSSProperties | undefined {
  const [family, setFamily] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setFamily(null);
    if (!font) return;
    const timer = setTimeout(() => {
      loadFontFace(font, readFontFile).then((name) => live && setFamily(name));
    }, delayMs);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [font, delayMs]);
  return font && family ? { fontFamily: `"${family}"`, fontWeight: cssWeight(font) } : undefined;
}

const Tag: React.FC<{ children: React.ReactNode; accent?: boolean }> = ({ children, accent }) => (
  <span
    className={`px-1.5 rounded-pill text-[9.5px] leading-4 shrink-0 ${
      accent ? "bg-tangerine/15 text-tangerine-light" : "bg-cobalt-blue/15 text-cobalt-light"
    }`}
  >
    {children}
  </span>
);

const FontRow: React.FC<{
  font: SystemFontItem;
  top: number;
  selected: boolean;
  active: boolean;
  arabicLabel: string;
  onPick: () => void;
}> = ({ font, top, selected, active, arabicLabel, onPick }) => {
  const style = useFontStyle(font, 90);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onPick}
      title={font.postScriptName}
      style={{ top, height: ROW_PX }}
      className={`absolute inset-x-0 px-3 flex items-center gap-2 text-left hover:bg-[var(--dc-hover-row)] ${
        active ? "bg-[var(--dc-hover-row)]" : ""
      } ${selected ? "text-cobalt-light" : "text-on-surface"}`}
    >
      <span className="text-[14px] truncate flex-1 min-w-0" style={font.latin ? style : undefined}>
        {font.displayName}
      </span>
      {font.arabic && (
        <span className="text-[14px] shrink-0 text-on-surface-muted" style={style} dir="rtl">
          مزيان
        </span>
      )}
      {font.source === "adobe" && <Tag accent>Adobe</Tag>}
      {font.arabic && <Tag>{arabicLabel}</Tag>}
      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
    </button>
  );
};

const FontPicker: React.FC<{
  t: TranslationDict;
  fonts: SystemFontItem[];
  value: string;
  special: Array<{ value: string; label: string; detail?: string }>;
  onPick: (value: string) => void;
}> = ({ t, fonts, value, special, onPick }) => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [scrollTop, setScrollTop] = useState(0);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(
    () => ({
      all: fonts.length,
      arabic: fonts.filter((f) => f.arabic).length,
      adobe: fonts.filter((f) => f.source === "adobe").length,
    }),
    [fonts]
  );
  const found = useMemo(() => {
    const pool =
      filter === "arabic" ? fonts.filter((f) => f.arabic) : filter === "adobe" ? fonts.filter((f) => f.source === "adobe") : fonts;
    return searchFonts(pool, query);
  }, [fonts, filter, query]);

  // Special choices ("Automatic"...) scroll with the list, above the fonts.
  const head = query ? [] : special;
  const total = head.length + found.length;
  const scrollTo = (index: number) => {
    const el = listRef.current;
    if (!el) return;
    const top = index * ROW_PX;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_PX > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_PX - el.clientHeight;
  };

  useEffect(() => {
    setActive(query ? 0 : -1);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query, filter]);

  // Open on the current font.
  useEffect(() => {
    const at = fonts.findIndex((f) => f.postScriptName === value);
    if (at >= 0 && listRef.current) listRef.current.scrollTop = Math.max(0, (at + special.length - 3) * ROW_PX);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickAt = (index: number) => {
    if (index < 0 || index >= total) return;
    onPick(index < head.length ? head[index].value : found[index - head.length].postScriptName);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") pickAt(active);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = Math.max(0, Math.min(total - 1, active + (e.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      scrollTo(next);
    } else return;
    e.preventDefault();
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_PX) - 2);
  const lastRow = Math.min(total, first + Math.ceil(LIST_PX / ROW_PX) + 4);
  const exactName = query.trim().replace(/\s+/g, "-");
  const offerExact = found.length === 0 && /^[!-~]{2,}$/.test(exactName);

  return (
    <div className="rounded-preview bg-surface-well border border-border-subtle overflow-hidden flex flex-col">
      <div className="px-3 h-9 flex items-center gap-2 border-b border-[var(--dc-divider)]">
        <Search className="w-3.5 h-3.5 text-on-surface-muted shrink-0" />
        <input
          autoFocus
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t.studio.searchFonts}
          aria-label={t.studio.searchFonts}
          className="flex-1 min-w-0 bg-transparent text-[12.5px] text-on-surface placeholder:text-on-surface-muted focus:outline-none"
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} className="text-on-surface-muted hover:text-on-surface">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="px-2 py-1.5 flex items-center gap-1 border-b border-[var(--dc-divider)]">
        {(
          [
            { id: "all", label: t.studio.allFilter },
            { id: "arabic", label: t.studio.fontArabic },
            { id: "adobe", label: "Adobe Fonts" },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            disabled={counts[f.id] === 0}
            onClick={() => setFilter(f.id)}
            className={`px-2 py-0.5 rounded-pill text-[11px] font-control disabled:opacity-45 ${
              filter === f.id ? "cobalt-pill font-semibold" : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            {f.label} {counts[f.id]}
          </button>
        ))}
      </div>
      <div
        ref={listRef}
        role="listbox"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{ height: `min(${LIST_PX}px, 40vh)` }}
        className="overflow-y-auto relative"
      >
        <div className="relative" style={{ height: total * ROW_PX }}>
          {Array.from({ length: Math.max(0, lastRow - first) }, (_, k) => first + k).map((index) => {
            const top = index * ROW_PX;
            if (index < head.length) {
              const s = head[index];
              const selected = value === s.value;
              return (
                <button
                  key={s.value || "auto"}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onPick(s.value)}
                  style={{ top, height: ROW_PX }}
                  className={`absolute inset-x-0 px-3 flex items-center gap-2 text-left text-[12.5px] font-medium hover:bg-[var(--dc-hover-row)] ${
                    active === index ? "bg-[var(--dc-hover-row)]" : ""
                  } ${selected ? "text-cobalt-light" : "text-on-surface"}`}
                >
                  <span className="truncate">{s.label}</span>
                  <span className="truncate flex-1 text-[11px] font-normal text-on-surface-muted">{s.detail}</span>
                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            }
            const font = found[index - head.length];
            return (
              <FontRow
                key={font.postScriptName}
                font={font}
                top={top}
                selected={font.postScriptName === value}
                active={active === index}
                arabicLabel={t.studio.fontArabic}
                onPick={() => onPick(font.postScriptName)}
              />
            );
          })}
        </div>
        {found.length === 0 && (
          <p className="px-3 py-3 text-[11.5px] text-on-surface-muted text-center">{t.studio.noFontsMatch}</p>
        )}
        {offerExact && (
          <button
            type="button"
            onClick={() => onPick(exactName)}
            className="w-full px-3 pb-3 text-[11.5px] text-cobalt-light hover:underline truncate"
          >
            {t.studio.fontExact} {exactName}
          </button>
        )}
      </div>
    </div>
  );
};

const FontButton: React.FC<{
  label: string;
  name: string;
  /** The font that draws Latin lines, and the one that draws Arabic lines. */
  latin?: SystemFontItem;
  arabic?: SystemFontItem;
  open: boolean;
  onToggle: () => void;
}> = ({ label, name, latin, arabic, open, onToggle }) => {
  const latinStyle = useFontStyle(latin);
  const arabicStyle = useFontStyle(arabic);
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={`min-w-0 rounded-preview px-3 py-2 bg-surface-well border text-left transition-colors ${
        open ? "border-cobalt-light" : "border-border-subtle hover:border-on-surface-muted/50"
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-label text-[11px] text-on-surface-muted">{label}</span>
        <ChevronDown className={`w-4 h-4 text-on-surface-muted shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </span>
      <span className="block font-control text-[13px] font-semibold text-on-surface truncate">{name}</span>
      <span className="mt-0.5 flex items-baseline gap-2 text-[17px] leading-6 text-on-surface overflow-hidden whitespace-nowrap">
        <span style={latinStyle}>Séance</span>
        <span style={arabicStyle} dir="rtl">
          مزيان
        </span>
      </span>
    </button>
  );
};

export const FontSection: React.FC<FontSectionProps> = ({
  t,
  fonts,
  loading,
  onRescan,
  baseFont,
  onChangeBaseFont,
  heroFont,
  onChangeHeroFont,
}) => {
  const [open, setOpen] = useState<Role | null>(null);
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!cardRef.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const base = useMemo(() => describeBaseFont(fonts, baseFont), [fonts, baseFont]);
  const heroRequest = heroFont === FONT_SAME_AS_BASE ? baseFont : heroFont === FONT_TEMPLATE ? FONT_AUTO : heroFont;
  const hero = useMemo(() => describeBaseFont(fonts, heroRequest), [fonts, heroRequest]);

  const nameOf = (value: string) => findFont(fonts, value)?.displayName || value;
  const autoDetail = base.arabic && baseFont === FONT_AUTO ? base.arabic.displayName : undefined;
  const baseName = baseFont === FONT_AUTO ? [t.studio.fontAuto, autoDetail].filter(Boolean).join(" · ") : nameOf(baseFont);
  const heroName =
    heroFont === FONT_SAME_AS_BASE ? t.studio.sameAsBase : heroFont === FONT_TEMPLATE ? t.studio.mogrtDefault : nameOf(heroFont);

  // What Premiere will really use, when that is not what was picked.
  const notes = ([["base", baseFont, base], ["hero", heroRequest, hero]] as const).flatMap(([role, value, used]) => {
    if (!value || fonts.length === 0 || (role === "hero" && heroFont === FONT_SAME_AS_BASE)) return [];
    if (!findFont(fonts, value)) return [`${value} ${t.studio.fontMissing} ${used.arabic?.displayName ?? ""}`];
    return used.replacedForArabic ? [`${nameOf(value)} ${t.studio.fontNoArabic} ${used.arabic?.displayName ?? ""}`] : [];
  });

  const pick = (role: Role) => (value: string) => {
    (role === "base" ? onChangeBaseFont : onChangeHeroFont)(value);
    setOpen(null);
  };

  return (
    <section ref={cardRef} className="shrink-0 mb-2.5 rounded-card bg-surface-card sculpted-card p-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Type className="w-4 h-4 text-cobalt-light shrink-0" />
        <h2 className="text-card-title text-on-surface">{t.studio.typography}</h2>
        <span className="flex-1 text-[11.5px] text-on-surface-muted truncate">
          {loading ? t.studio.fontLoading : `${fonts.length} ${t.studio.fontsFound}`}
        </span>
        <button
          type="button"
          onClick={onRescan}
          disabled={loading}
          title={t.studio.fontRescan}
          aria-label={t.studio.fontRescan}
          className="w-6 h-6 rounded-pill flex items-center justify-center text-on-surface-muted hover:text-on-surface disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <FontButton
          label={t.studio.baseFont}
          name={baseName}
          latin={base.latin}
          arabic={base.arabic}
          open={open === "base"}
          onToggle={() => setOpen(open === "base" ? null : "base")}
        />
        <FontButton
          label={t.studio.heroFont}
          name={heroName}
          latin={hero.latin}
          arabic={hero.arabic}
          open={open === "hero"}
          onToggle={() => setOpen(open === "hero" ? null : "hero")}
        />
      </div>

      {open && (
        <FontPicker
          key={open}
          t={t}
          fonts={fonts}
          value={open === "base" ? baseFont : heroFont}
          special={
            open === "base"
              ? [{ value: FONT_AUTO, label: t.studio.fontAuto, detail: t.studio.fontAutoHint }]
              : [
                  { value: FONT_SAME_AS_BASE, label: t.studio.sameAsBase },
                  { value: FONT_TEMPLATE, label: t.studio.mogrtDefault },
                ]
          }
          onPick={pick(open)}
        />
      )}

      {notes.map((note) => (
        <p key={note} className="text-[11.5px] leading-4 text-tangerine-light">
          {note}
        </p>
      ))}
    </section>
  );
};
