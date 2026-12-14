import { CGentMark } from "@/components/ui/cgent-logo";

interface NewsFlowLoaderProps {
  showWordmark?: boolean;
  caption?: string;
}

interface BeaconSpec {
  slot: number;
  cx: number;
  cy: number;
  tone: "emerald" | "cyan" | "indigo";
}

// Angles clockwise from 12 o'clock matching Mockup 2B; phase-locked via CSS [data-slot].
const SONAR_STAGE_SIZE = 440;
const SONAR_CENTER = SONAR_STAGE_SIZE / 2;
const SONAR_RINGS = [68, 112, 156] as const;

const SONAR_BEACONS: readonly BeaconSpec[] = [
  { slot: 0, cx: 260, cy: 137, tone: "emerald" }, // 26 deg, r=92
  { slot: 1, cx: 338, cy: 134, tone: "cyan" }, // 54 deg, r=146
  { slot: 2, cx: 342, cy: 218, tone: "cyan" }, // 89 deg, r=122
  { slot: 3, cx: 279, cy: 279, tone: "emerald" }, // 135 deg, r=84
  { slot: 4, cx: 186, cy: 348, tone: "cyan" }, // 195 deg, r=132
  { slot: 5, cx: 122, cy: 241, tone: "emerald" }, // 258 deg, r=100
  { slot: 6, cx: 132, cy: 141, tone: "indigo" }, // 312 deg, r=118
];

function NewsSonarBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="news-sonar-stage pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
    >
      {/* Subtle static dot matrix + live cyan phosphor trail behind rotating sweep */}
      <div className="news-sonar-field absolute inset-0">
        <div className="news-sonar-dots-base absolute inset-0" />
        <div className="news-sonar-phosphor-dots absolute inset-0">
          <div className="news-sonar-phosphor-sweep absolute inset-0" />
        </div>
        <div className="news-sonar-wedge absolute inset-0" />
      </div>

      {/* Crisp concentric range rings + phase-locked High-Signal beacon pings */}
      <svg
        viewBox={`0 0 ${SONAR_STAGE_SIZE} ${SONAR_STAGE_SIZE}`}
        fill="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        {SONAR_RINGS.map((r) => (
          <circle key={r} cx={SONAR_CENTER} cy={SONAR_CENTER} r={r} className="news-sonar-ring" />
        ))}
        {SONAR_BEACONS.map((b) => (
          <g key={b.slot} transform={`translate(${b.cx} ${b.cy})`}>
            <circle
              r="14"
              data-slot={b.slot}
              data-tone={b.tone}
              className="news-sonar-ping-ring"
            />
            <circle
              r="3"
              data-slot={b.slot}
              data-tone={b.tone}
              className="news-sonar-ping-dot"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

export function NewsFlowLoader({
  showWordmark = true,
  caption,
}: NewsFlowLoaderProps) {
  return (
    <div
      data-news-flow-loader=""
      className="news-loader-enter relative flex size-full min-h-72 flex-1 items-center justify-center overflow-hidden select-none"
    >
      <span aria-hidden="true" className="news-sonar-wash pointer-events-none absolute inset-0" />
      <NewsSonarBackdrop />

      <div className="relative z-10 flex items-center justify-center">
        <CGentMark
          size={74}
          className="news-sonar-emblem relative size-18 rounded-full sm:size-17"
        />
      </div>

      <div className="pointer-events-none absolute top-1/2 left-1/2 z-10 mt-13 flex -translate-x-1/2 flex-col items-center gap-3 sm:mt-12">
        {showWordmark && (
          <span className="font-news-brand text-2xl font-semibold italic leading-none tracking-tight text-foreground sm:text-xl">
            News
          </span>
        )}

        <div
          aria-hidden="true"
          className="news-loader-flow-track h-0.5 w-32 rounded-full sm:w-28"
        >
          <span className="news-loader-flow-bar" />
        </div>

        {caption && (
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            {caption}
          </span>
        )}
      </div>
    </div>
  );
}

export function NewsFeedListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải danh sách tin"
      className="relative flex min-h-72 w-full flex-1 overflow-hidden pb-12 lg:pb-0"
    >
      <NewsFlowLoader showWordmark />
    </div>
  );
}

export function NewsReaderSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải bài"
      className="@container hidden min-h-0 min-w-0 flex-1 flex-col items-center justify-center bg-card px-8 xl:flex"
    >
      <div aria-hidden="true" className="news-loader-flow-track h-0.5 w-24 rounded-full">
        <span className="news-loader-flow-bar" />
      </div>
    </div>
  );
}
