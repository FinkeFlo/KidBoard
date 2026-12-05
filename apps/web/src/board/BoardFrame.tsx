import type { Child } from "@kidboard/shared";

import { ChildLegend } from "../components/ChildLegend";
import { DiscreetStatusBanner } from "../day/DiscreetStatusBanner";
import {
  type FormatContext,
  formatDayMonth,
  formatWeekday,
} from "../i18n/format";
import { BoardShell } from "./BoardShell";
import { NavRail } from "./NavRail";
import { formatUpdatedTime } from "./updatedTime";
import type { BoardView } from "./ViewToggle";

export interface BoardFrameProps {
  /** Today, `YYYY-MM-DD` in the config zone. */
  today: string;
  childList: readonly Child[];
  format: FormatContext;
  view: BoardView;
  onViewChange: (view: BoardView) => void;
  /** When the shown agenda was fetched (epoch ms; 0: unknown), for "Stand HH:MM". */
  updatedAt: number;
  /** Show the hidden parent entry in the rail (`config.editor`, ADR-0013). */
  editor?: boolean;
  /** Weather is shown: the rail carries the Open-Meteo attribution (T-49). */
  weatherAttribution?: boolean;
  /** The "How many sleeps?" countdown for the header (T-19), if there is one. */
  countdown?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared frame of overview and week view: the header (weekday + date, countdown, child
 * legend) above the view, the navigation rail on the right, the status banner and the
 * fullscreen control in the reserved bottom strip.
 */
export function BoardFrame({
  today,
  childList,
  format,
  view,
  onViewChange,
  updatedAt,
  editor = false,
  weatherAttribution = false,
  countdown,
  children,
}: BoardFrameProps): React.JSX.Element {
  return (
    <BoardShell
      // The banner has a fixed slot of its own in the reserved bottom strip, left of the
      // rail's bottom slot (fullscreen control): it appears and disappears without moving
      // anything, and it is not shifted (it is transient).
      bottom={
        <div className="h-touch left-touch pointer-events-none fixed right-[calc(var(--spacing-nav)+var(--spacing-gutter))] bottom-0 flex items-center justify-center">
          <DiscreetStatusBanner time={formatUpdatedTime(updatedAt, format)} />
        </div>
      }
    >
      <div className="gap-gutter flex min-w-0 flex-1 flex-col">
        <header className="gap-gutter flex shrink-0 items-center justify-between">
          {/* Date below the weekday: the header keeps room for 14 moons and three
              children on one row. */}
          <div className="shrink-0">
            <h1 className="text-display">{formatWeekday(today, format)}</h1>
            <p className="text-title text-text-muted leading-snug">
              {formatDayMonth(today, format)}
            </p>
          </div>
          <div className="gap-gutter flex min-w-0 items-center justify-end">
            {countdown}
            <ChildLegend childList={childList} />
          </div>
        </header>
        {children}
      </div>
      <NavRail
        view={view}
        onViewChange={onViewChange}
        updatedAt={updatedAt}
        format={format}
        editor={editor}
        weatherAttribution={weatherAttribution}
      />
    </BoardShell>
  );
}
