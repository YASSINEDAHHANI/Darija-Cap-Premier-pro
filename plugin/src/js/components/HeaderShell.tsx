import React from "react";
import { RefreshCw, Settings } from "lucide-react";
import type { TranslationDict } from "../lib/i18n";

export type PanelTab = "setup" | "studio";

interface HeaderShellProps {
  t: TranslationDict;
  activeTab: PanelTab;
  onSelectTab: (tab: PanelTab) => void;
  onOpenSettings: () => void;
  sequenceName?: string;
  isMock?: boolean;
  onRefreshSequence?: () => void;
  captionCount: number;
}

export const HeaderShell: React.FC<HeaderShellProps> = ({
  t,
  activeTab,
  onSelectTab,
  onOpenSettings,
  sequenceName,
  isMock,
  onRefreshSequence,
  captionCount,
}) => {
  return (
    <header className="px-panel-pad pt-3.5 pb-2.5 flex flex-col gap-2.5 shrink-0 border-b border-[var(--dc-divider)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0" aria-label={t.brand}>
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect
              x="2"
              y="3"
              width="16"
              height="14"
              rx="4.5"
              className="stroke-cobalt-light"
              strokeWidth="1.5"
            />
            <path
              d="M5.5 8H14.5"
              className="stroke-on-surface"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M5.5 12H10"
              className="stroke-on-surface"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M12.5 12H14.5"
              className="stroke-tangerine"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-title text-brand-title text-on-surface tracking-tight max-[410px]:hidden">
            {t.brand}
          </span>
          {sequenceName && (
            <span
              title={sequenceName}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-pill bg-surface-well border border-border-subtle text-[11px] text-on-surface-muted truncate max-w-[180px]"
            >
              <span
                className={`w-1.5 h-1.5 rounded-pill shrink-0 ${
                  isMock ? "bg-cobalt-light" : "bg-status-ready"
                }`}
              />
              <span className="truncate">{sequenceName}</span>
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Panel view"
          className="inline-grid grid-cols-2 bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5 w-44 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "setup"}
            onClick={() => onSelectTab("setup")}
            className={`rounded-pill py-1 text-center font-control text-control-sm transition-all duration-tactile ease-tactile ${
              activeTab === "setup"
                ? "cobalt-pill font-semibold"
                : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            {t.tabs.setup}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "studio"}
            onClick={() => onSelectTab("studio")}
            className={`rounded-pill py-1 text-center font-control text-control-sm transition-all duration-tactile ease-tactile flex items-center justify-center gap-1 ${
              activeTab === "studio"
                ? "cobalt-pill font-semibold"
                : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            <span>{t.tabs.studio}</span>
            {captionCount > 0 && (
              <span
                className={`text-[10px] px-1.5 rounded-pill tabular-nums ${
                  activeTab === "studio"
                    ? "bg-black/15"
                    : "bg-surface-well text-on-surface-muted"
                }`}
              >
                {captionCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onRefreshSequence && (
            <button
              type="button"
              onClick={onRefreshSequence}
              title={t.header.refreshSeq}
              aria-label={t.header.refreshSeq}
              className="w-8 h-8 rounded-pill bg-surface-card sculpted-card text-on-surface-muted hover:text-on-surface transition-colors duration-tactile ease-tactile flex items-center justify-center"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            title={t.header.settings}
            aria-label={t.header.settings}
            className="w-8 h-8 rounded-pill bg-surface-card sculpted-card text-on-surface-muted hover:text-on-surface transition-colors duration-tactile ease-tactile flex items-center justify-center"
          >
            <Settings className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </header>
  );
};
