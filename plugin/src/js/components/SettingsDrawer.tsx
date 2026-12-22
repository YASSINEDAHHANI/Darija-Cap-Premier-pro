import React from "react";
import { Cpu, Globe, Palette, X } from "lucide-react";
import type { ThemeId, UiLanguage } from "../types/darijacap";
import type { TranslationDict } from "../lib/i18n";

interface SettingsDrawerProps {
  t: TranslationDict;
  open: boolean;
  onClose: () => void;
  uiLanguage: UiLanguage;
  onChangeUiLanguage: (lang: UiLanguage) => void;
  themeId: ThemeId;
  onChangeThemeId: (theme: ThemeId) => void;
}

const THEME_SWATCHES: Array<{
  id: ThemeId;
  canvas: string;
  primary: string;
  accent: string;
}> = [
  { id: "obsidian-blue", canvas: "#090A0E", primary: "#2563EB", accent: "#FF7A1A" },
  { id: "ember-dark", canvas: "#0B0A0C", primary: "#EA580C", accent: "#F59E0B" },
  { id: "graphite-mono", canvas: "#111214", primary: "#E5E7EB", accent: "#F59E0B" },
  { id: "studio-light", canvas: "#F5F6F8", primary: "#2563EB", accent: "#EA580C" },
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  t,
  open,
  onClose,
  uiLanguage,
  onChangeUiLanguage,
  themeId,
  onChangeThemeId,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label={t.settings.title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[348px] h-full bg-canvas-obsidian border-l border-[var(--dc-divider)] obsidian-wash flex flex-col shadow-2xl"
      >
        <div className="px-4 py-3.5 border-b border-[var(--dc-divider)] flex items-center justify-between">
          <span className="font-title text-card-title text-on-surface">
            {t.settings.title}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-7 h-7 rounded-pill bg-surface-card sculpted-card text-on-surface-muted hover:text-on-surface flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
          {/* Offline engine */}
          <section className="bg-surface-card sculpted-card rounded-card p-3.5 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <Cpu
                className="w-3.5 h-3.5 text-on-surface-muted"
                strokeWidth={1.75}
              />
              <h3 className="font-title text-card-title text-on-surface">
                {t.settings.offlineTitle}
              </h3>
            </div>
            <p className="text-[11px] text-on-surface-muted leading-relaxed">
              {t.settings.offlineDesc}
            </p>
          </section>

          {/* Interface Language */}
          <section className="bg-surface-card sculpted-card rounded-card p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5">
              <Globe
                className="w-3.5 h-3.5 text-on-surface-muted"
                strokeWidth={1.75}
              />
              <h3 className="font-title text-card-title text-on-surface">
                {t.settings.interfaceLanguage}
              </h3>
            </div>

            <div className="grid grid-cols-3 bg-surface-track sculpted-track rounded-pill p-1 gap-1">
              {(
                [
                  { id: "en", label: "English" },
                  { id: "fr", label: "Français" },
                  { id: "ar", label: "العربية" },
                ] as const
              ).map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => onChangeUiLanguage(lang.id)}
                  className={`rounded-pill py-1.5 text-control-sm transition-colors ${
                    uiLanguage === lang.id
                      ? "cobalt-pill font-semibold"
                      : "text-on-surface-muted hover:text-on-surface"
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </section>

          {/* Theme Selector */}
          <section className="bg-surface-card sculpted-card rounded-card p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5">
              <Palette
                className="w-3.5 h-3.5 text-on-surface-muted"
                strokeWidth={1.75}
              />
              <h3 className="font-title text-card-title text-on-surface">
                {t.settings.theme}
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {THEME_SWATCHES.map((sw) => {
                const active = themeId === sw.id;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => onChangeThemeId(sw.id)}
                    className={`rounded-preview px-2.5 py-2 border flex items-center justify-between gap-2 text-left transition-all ${
                      active
                        ? "bg-surface-well border-cobalt-light text-on-surface font-semibold"
                        : "bg-surface-well/60 border-border-subtle text-on-surface-muted hover:text-on-surface"
                    }`}
                  >
                    <span className="text-[11.5px] truncate">
                      {t.settings.themes[sw.id]}
                    </span>
                    <span className="flex items-center gap-0.5 shrink-0">
                      <span
                        className="w-3 h-3 rounded-pill border border-black/20"
                        style={{ backgroundColor: sw.canvas }}
                      />
                      <span
                        className="w-3 h-3 rounded-pill border border-black/20"
                        style={{ backgroundColor: sw.primary }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
