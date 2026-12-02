import React from 'react';

interface CampusoraLogoProps {
  size?: number;
  compact?: boolean;
  variant?: 'dark' | 'light';
}

export const CampusoraLogo: React.FC<CampusoraLogoProps> = ({
  size = 38,
  compact = false,
  variant = 'dark',
}) => {
  const isLightSurface = variant === 'light';

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="CAMPUSORA emblem"
        className="shrink-0"
      >
        {/* Solid institutional badge */}
        <rect
          x="2"
          y="2"
          width="44"
          height="44"
          rx="10"
          fill={isLightSurface ? '#172554' : '#1E3A8A'}
          stroke={isLightSurface ? '#172554' : 'rgba(255,255,255,0.16)'}
          strokeWidth="1.5"
        />

        {/* Calendar top tabs */}
        <path
          d="M16 11V15M32 11V15"
          stroke="#0F9D8A"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* Calendar / Campus building frame */}
        <rect
          x="11"
          y="14"
          width="26"
          height="23"
          rx="4"
          fill="#FFFFFF"
          fillOpacity="0.1"
          stroke="#FFFFFF"
          strokeWidth="1.8"
        />

        {/* Building pediment & roof rail */}
        <path
          d="M11 20.5H37"
          stroke="#FFFFFF"
          strokeOpacity="0.45"
          strokeWidth="1.4"
        />

        {/* Campus columns + confirmation checkmark */}
        <path
          d="M18.5 29L22.5 33L30.5 24.5"
          stroke="#0F9D8A"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {!compact && (
        <div className="leading-tight">
          <div
            className={`font-display font-bold tracking-tight text-base ${
              isLightSurface ? 'text-[#172554]' : 'text-white'
            }`}
          >
            CAMPUSORA
          </div>
          <div
            className={`text-[11px] font-medium ${
              isLightSurface ? 'text-[#334155]' : 'text-slate-300'
            }`}
          >
            Resource Booking System
          </div>
        </div>
      )}
    </div>
  );
};
