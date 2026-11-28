import { useId } from "react";
import { cn } from "@/lib/utils";

interface CrisLogoProps {
  className?: string;
}

/**
 * Sovereign C-tail signature wordmark for Cris in Vibrant Emerald & Lime gradient
 * with an infinitely spinning four-point gold spark over the dotless `i`.
 */
export function CrisLogo({ className }: CrisLogoProps) {
  const uid = useId();
  const cTailGradId = `${uid}-c-tail`;
  const risGradId = `${uid}-ris`;

  return (
    <span className="inline-flex items-center">
      <svg
        aria-hidden="true"
        viewBox="0 0 112 52"
        fill="none"
        className={cn("h-9 w-auto select-none overflow-visible sm:h-12", className)}
      >
        <defs>
          <linearGradient
            id={cTailGradId}
            x1="6"
            y1="8"
            x2="104"
            y2="46"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#059669" />
            <stop offset="55%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#84CC16" />
          </linearGradient>
          <linearGradient
            id={risGradId}
            x1="42"
            y1="18"
            x2="96"
            y2="39"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#047857" />
            <stop offset="100%" stopColor="#0D9488" />
          </linearGradient>
        </defs>

        <path
          d="M39.5 11.2C34 6.5 24.4 6.6 17.5 12.2C9.8 18.4 8.2 30.2 15.2 37.2C24 46 58 43.2 104 42.6C62 45.6 25 49.5 11.4 39.2C3 32.8 4.4 17.4 14.5 9.8C22.8 3.6 34.4 4.2 41.2 9.4L39.5 11.2Z"
          fill={`url(#${cTailGradId})`}
        />
        <path
          d="M44.5 19.6L50.8 18.6L48.5 26.8C51 22 54.6 18.6 59.2 18.6C61 18.6 62.2 19.6 62.2 21.2C62.2 22.8 60.8 24 59.1 24C57.6 24 56.9 23.1 56.4 22.6C53.4 22.8 50.2 26.5 48.5 32.4L47 37.5H41.6L45.6 24C46 22.5 45.6 21.2 44 20.8L44.5 19.6Z"
          fill={`url(#${risGradId})`}
        />
        <path
          d="M66.2 19.6L72 18.6L67.6 34C67.3 35 67.8 35.4 68.8 35.1C69.8 34.8 71 33.6 72 32.4L73.4 33.6C71.2 36.8 68.2 38.6 65.4 38.6C62.8 38.6 61.6 37 62.4 34.2L66 21.8C66.3 21 66 20.5 64.8 20.3L66.2 19.6Z"
          fill={`url(#${risGradId})`}
        />
        <path
          data-cris-spark="true"
          d="M71.5 4C72 8.8 72.9 9.7 77.7 10.2C72.9 10.7 72 11.6 71.5 16.4C71 11.6 70.1 10.7 65.3 10.2C70.1 9.7 71 8.8 71.5 4Z"
          fill="#EAB308"
          className="origin-center [transform-box:fill-box] animate-[spin_6s_linear_infinite] motion-reduce:animate-none"
        />
        <path
          d="M94.8 21C92.8 19.4 90 18.6 86.8 18.6C81.2 18.6 77.2 21.4 77.2 25.2C77.2 28.2 80 29.6 84 30.6C87.2 31.4 88.8 32.2 88.8 33.6C88.8 35.1 87.1 36.1 84.2 36.1C81.6 36.1 79.1 35.1 77.4 33.5L74.5 36.4C76.8 38.3 80.2 39.2 84.1 39.2C90.2 39.2 94.4 36.4 94.4 32.4C94.4 29.2 91.6 27.8 87.2 26.7C84 25.9 82.5 25.2 82.5 23.9C82.5 22.5 84.2 21.6 86.6 21.6C88.9 21.6 90.8 22.4 92.2 23.6L94.8 21Z"
          fill={`url(#${risGradId})`}
        />
      </svg>
      <span className="sr-only">Cris</span>
    </span>
  );
}
