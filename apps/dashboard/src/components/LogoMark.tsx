import { useId } from "react";

interface LogoMarkProps {
  className?: string;
  size?: number;
  light?: boolean;
}

export function LogoMark({ className = "brand-mark", size = 38, light = false }: LogoMarkProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `tu-logo-grad-${uid}`;
  const maskId = `tu-shop-mask-${uid}`;
  const mainFill = light ? "#ffffff" : `url(#${gradId})`;
  const checkStroke = light ? "#4f46e5" : "#ffffff";

  return (
    <svg
      className={className}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="7" x2="58.5" y2="57.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3346f0" />
          <stop offset="100%" stopColor="#7c2ae8" />
        </linearGradient>
        <mask id={maskId}>
          <rect width="64" height="64" fill="#fff" />
          <path
            d="M 12.5 24.5 L 19.5 17.5 H 40.5 L 47.5 24.5 V 25.5 A 5.83 5.83 0 0 1 35.83 25.5 A 5.83 5.83 0 0 1 24.17 25.5 A 5.83 5.83 0 0 1 12.5 25.5 Z"
            stroke="#000"
            strokeWidth="2.2"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M 26.8 17.5 L 24.17 25.5 M 33.2 17.5 L 35.83 25.5"
            stroke="#000"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
          <path d="M 22.5 54 V 39 A 7.5 7.5 0 0 1 37.5 39 V 54 Z" fill="#000" />
          <rect x="32" y="42.5" width="2.4" height="5.5" rx="1.2" fill="#fff" />
          <circle cx="47.5" cy="46.5" r="13.5" fill="#000" />
        </mask>
      </defs>
      <g fill={mainFill} mask={`url(#${maskId})`}>
        <rect x="6" y="7" width="48" height="16.5" rx="5.5" />
        <rect x="13" y="18" width="34" height="36" rx="4.5" />
      </g>
      <circle cx="47.5" cy="46.5" r="11" fill={mainFill} />
      <path
        d="M 42.8 46.7 L 46.1 50 L 52.6 43.5"
        stroke={checkStroke}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
