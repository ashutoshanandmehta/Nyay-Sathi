import type { SVGProps } from 'react'

export type TopicArtKey =
  | 'police_fir'
  | 'upi_fraud'
  | 'consumer_refund'
  | 'salary_work'
  | 'land_property'
  | 'safety_rights'

/**
 * Shared SVG definitions for progressive Liquid Glass specular edge refraction.
 * Mounted once at the root; non-supporting browsers fall back cleanly to CSS blur.
 */
export function LiquidGlassDefs() {
  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
    >
      <defs>
        <filter id="ns-glass-refract" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.015 0.015"
            numOctaves="1"
            seed="7"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="4"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  )
}

/**
 * Unified Nyay Saathi Brand Emblem: Forest-green frosted shield + balanced warm-gold scales.
 */
export function NyayLogoMark({ size = 28, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient id="ns-logo-bg" x1="4" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2F6F5F" />
          <stop offset="100%" stopColor="#1B4339" />
        </linearGradient>
        <linearGradient id="ns-logo-shine" x1="6" y1="3" x2="26" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ns-logo-gold" x1="10" y1="9" x2="26" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5D99B" />
          <stop offset="100%" stopColor="#D69E49" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="10" fill="url(#ns-logo-bg)" />
      <rect x="2.5" y="2.5" width="31" height="31" rx="9.5" stroke="#FFFFFF" strokeOpacity="0.24" />
      <path d="M5 10C5 6.5 7.5 4 11 4H25C28.5 4 31 6.5 31 10V13C24 16 12 16 5 13V10Z" fill="url(#ns-logo-shine)" />
      {/* Balanced scales */}
      <path d="M18 9.5V25.5" stroke="url(#ns-logo-gold)" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M13 25.5H23" stroke="url(#ns-logo-gold)" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M10.5 13.5H25.5" stroke="#F7F5EF" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="18" cy="13.5" r="1.7" fill="#F5D99B" />
      {/* Left pan */}
      <path d="M11.5 13.8L8.8 19.6H14.2L11.5 13.8Z" stroke="#F7F5EF" strokeWidth="1.35" strokeLinejoin="round" />
      <path d="M8.4 19.6C8.8 21.3 10 22.1 11.5 22.1C13 22.1 14.2 21.3 14.6 19.6H8.4Z" fill="url(#ns-logo-gold)" />
      {/* Right pan */}
      <path d="M24.5 13.8L21.8 19.6H27.2L24.5 13.8Z" stroke="#F7F5EF" strokeWidth="1.35" strokeLinejoin="round" />
      <path d="M21.4 19.6C21.8 21.3 23 22.1 24.5 22.1C26 22.1 27.2 21.3 27.6 19.6H21.4Z" fill="url(#ns-logo-gold)" />
    </svg>
  )
}

/**
 * Six bespoke editorial vector spot illustrations for the Home Bento Cards.
 * Lightweight inline SVG (<2KB each), infinite retina clarity, unified Forest/Sage/Gold palette.
 */
export function TopicIllustration({ kind, size = 44 }: { kind: TopicArtKey; size?: number }) {
  switch (kind) {
    case 'police_fir':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="13" fill="#E6F2EE" />
          <path
            d="M15 13.5C15 12.1 16.1 11 17.5 11H28.5L33 15.5V34.5C33 35.9 31.9 37 30.5 37H17.5C16.1 37 15 35.9 15 34.5V13.5Z"
            fill="#FFFFFF"
            stroke="#24594C"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M28 11V16H33" stroke="#24594C" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M19.5 21H28.5M19.5 25.5H26" stroke="#24594C" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="32.5" cy="31.5" r="7" fill="#24594C" />
          <path d="M29.6 31.6L31.6 33.5L35.4 29.6" stroke="#F5D99B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'upi_fraud':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="13" fill="#FBF0DF" />
          <rect x="13" y="10" width="18" height="28" rx="4.5" fill="#FFFFFF" stroke="#24594C" strokeWidth="1.75" />
          <path d="M19 14H25" stroke="#8A5A18" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M18.5 20.5H25.5M18.5 23.5H24.5M20 20.5C22.2 20.5 23.2 21.8 23.2 23.2C23.2 24.8 21.8 25.7 19.5 25.7L24 29.8" stroke="#24594C" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
          <path
            d="M32.5 20.5L38 22.8V27.6C38 31.6 35.6 34.8 32.5 36.2C29.4 34.8 27 31.6 27 27.6V22.8L32.5 20.5Z"
            fill="#24594C"
          />
          <path d="M32.5 25.4V29.2M32.5 31.8H32.52" stroke="#F5D99B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )
    case 'consumer_refund':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="13" fill="#E8F3F5" />
          <path
            d="M24 11.5L35 17.2V29.8L24 35.5L13 29.8V17.2L24 11.5Z"
            fill="#FFFFFF"
            stroke="#24594C"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M13.5 17.4L24 23L34.5 17.4M24 23V35.2" stroke="#24594C" strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M18.5 14.4L29.5 20.1" stroke="#D69E49" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="34.5" cy="33" r="6.8" fill="#24594C" />
          <path d="M36.6 31.6C35.9 30.6 34.7 30.2 33.5 30.5C32.2 30.9 31.4 32 31.5 33.4M31.5 33.4L30.2 32.2M31.5 33.4L32.9 32.3" stroke="#F7F5EF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'salary_work':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="13" fill="#EEF2E8" />
          <rect x="11.5" y="16.5" width="25" height="18.5" rx="4" fill="#FFFFFF" stroke="#24594C" strokeWidth="1.75" />
          <path d="M19 16.5V14.2C19 13 20 12 21.2 12H26.8C28 12 29 13 29 14.2V16.5" stroke="#24594C" strokeWidth="1.75" />
          <path d="M11.5 23.5H36.5" stroke="#D69E49" strokeWidth="1.75" />
          <rect x="21.5" y="21.5" width="5" height="4" rx="1.2" fill="#24594C" />
          <circle cx="34.5" cy="33" r="6.5" fill="#F5D99B" stroke="#24594C" strokeWidth="1.5" />
          <path d="M32.4 31.2H36.4M32.4 33H35.8M33.4 31.2C34.5 31.2 35.1 31.8 35.1 32.6C35.1 33.4 34.4 34 33 34L35.6 36" stroke="#24594C" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'land_property':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="13" fill="#F4EFE6" />
          <path d="M11.5 23.2L24 13L36.5 23.2" stroke="#24594C" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15 21V35H33V21" fill="#FFFFFF" stroke="#24594C" strokeWidth="1.75" strokeLinejoin="round" />
          <rect x="21" y="26.5" width="6" height="8.5" rx="1.5" fill="#E6F2EE" stroke="#24594C" strokeWidth="1.6" />
          <circle cx="34" cy="33" r="6" fill="#24594C" />
          <path d="M31.8 33H36.2M34 30.8V35.2" stroke="#F5D99B" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      )
    case 'safety_rights':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="40" height="40" rx="13" fill="#FCECEB" />
          <path
            d="M24 11L35 15.6V23.8C35 30.5 30.4 35.7 24 38C17.6 35.7 13 30.5 13 23.8V15.6L24 11Z"
            fill="#FFFFFF"
            stroke="#24594C"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M24 29.8C24 29.8 18.5 26.5 18.5 22.5C18.5 20.6 19.9 19.3 21.6 19.3C22.7 19.3 23.6 19.9 24 20.8C24.4 19.9 25.3 19.3 26.4 19.3C28.1 19.3 29.5 20.6 29.5 22.5C29.5 26.5 24 29.8 24 29.8Z"
            fill="#A12D2F"
            fillOpacity="0.18"
            stroke="#A12D2F"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      )
  }
}

/**
 * Calm, editorial vector illustration for the Sign-In Showcase.
 * Replaces the glowing 3D AI robot with an authentic, trustworthy Indian legal-help visual.
 */
export function AuthEditorialIllustration() {
  return (
    <svg
      viewBox="0 0 460 320"
      fill="none"
      className="ns-auth-editorial-svg"
      role="img"
      aria-label="Illustration of Nyay Saathi organizing Indian legal guidance, checklists, and complaint steps"
    >
      <defs>
        <linearGradient id="auth-glass-card" x1="60" y1="24" x2="400" y2="296" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#F5F8F6" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id="auth-jade-pill" x1="0" y1="0" x2="180" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#24594C" />
          <stop offset="100%" stopColor="#1B4238" />
        </linearGradient>
        <linearGradient id="auth-gold-accent" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F5D99B" />
          <stop offset="100%" stopColor="#D69E49" />
        </linearGradient>
      </defs>

      {/* Soft ambient organic shapes */}
      <circle cx="366" cy="76" r="88" fill="#55B6A2" fillOpacity="0.16" />
      <circle cx="94" cy="244" r="78" fill="#D69E49" fillOpacity="0.18" />

      {/* Main frosted legal-guide card */}
      <rect x="64" y="34" width="332" height="236" rx="22" fill="url(#auth-glass-card)" stroke="#FFFFFF" strokeWidth="1.5" />
      <rect x="64" y="34" width="332" height="236" rx="22" stroke="#24594C" strokeOpacity="0.12" strokeWidth="1" />

      {/* Card header */}
      <rect x="86" y="56" width="36" height="36" rx="11" fill="url(#auth-jade-pill)" />
      <path d="M104 64V83M98 83H110M95.5 69H112.5" stroke="#F5D99B" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="104" cy="69" r="1.6" fill="#F7F5EF" />
      <text x="134" y="71" fill="#1F2926" fontSize="14" fontWeight="700" fontFamily="Inter, sans-serif">
        Plain-language Indian legal guide
      </text>
      <text x="134" y="88" fill="#5F6864" fontSize="11.5" fontFamily="Inter, 'Noto Sans Devanagari', sans-serif">
        English · हिन्दी · Hinglish
      </text>

      {/* Structured steps inside preview */}
      <rect x="86" y="108" width="288" height="44" rx="12" fill="#FFFFFF" fillOpacity="0.86" stroke="#DCE5E1" />
      <circle cx="108" cy="130" r="11" fill="#E6F2EE" />
      <text x="108" y="134" textAnchor="middle" fill="#24594C" fontSize="11" fontWeight="700" fontFamily="Inter, sans-serif">1</text>
      <text x="128" y="126" fill="#1F2926" fontSize="12" fontWeight="600" fontFamily="Inter, sans-serif">
        Understand your exact rights
      </text>
      <text x="128" y="142" fill="#5F6864" fontSize="10.5" fontFamily="Inter, sans-serif">
        BNS / BNSS, Consumer Protection &amp; RBI rules
      </text>

      <rect x="86" y="160" width="288" height="44" rx="12" fill="#FFFFFF" fillOpacity="0.86" stroke="#DCE5E1" />
      <circle cx="108" cy="182" r="11" fill="#FBF0DF" />
      <text x="108" y="186" textAnchor="middle" fill="#8A5A18" fontSize="11" fontWeight="700" fontFamily="Inter, sans-serif">2</text>
      <text x="128" y="178" fill="#1F2926" fontSize="12" fontWeight="600" fontFamily="Inter, sans-serif">
        Follow clear, step-by-step actions
      </text>
      <text x="128" y="194" fill="#5F6864" fontSize="10.5" fontFamily="Inter, sans-serif">
        Official portals, helplines &amp; document checklists
      </text>

      <rect x="86" y="212" width="288" height="40" rx="12" fill="#24594C" fillOpacity="0.08" stroke="#24594C" strokeOpacity="0.16" />
      <circle cx="108" cy="232" r="9.5" fill="#24594C" />
      <path d="M104.2 232.2L106.8 234.7L111.8 229.6" stroke="#F5D99B" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <text x="128" y="236" fill="#1F2926" fontSize="11.5" fontWeight="600" fontFamily="Inter, sans-serif">
        Private case notes &amp; ready-to-edit complaint drafts
      </text>

      {/* Floating voice pill */}
      <g transform="translate(26, 178)">
        <rect width="122" height="42" rx="21" fill="#FFFFFF" fillOpacity="0.94" stroke="#24594C" strokeOpacity="0.16" />
        <circle cx="22" cy="21" r="12" fill="url(#auth-jade-pill)" />
        <rect x="19.5" y="15.5" width="5" height="8" rx="2.5" fill="#F7F5EF" />
        <path d="M17.2 21.8C17.2 24.4 19.3 26.2 22 26.2C24.7 26.2 26.8 24.4 26.8 21.8" stroke="#F5D99B" strokeWidth="1.4" strokeLinecap="round" />
        <text x="41" y="19" fill="#1F2926" fontSize="10.5" fontWeight="700" fontFamily="Inter, sans-serif">Speak or type</text>
        <text x="41" y="31" fill="#5F6864" fontSize="9.5" fontFamily="'Noto Sans Devanagari', sans-serif">बोलकर पूछें</text>
      </g>

      {/* Floating verified helpline pill */}
      <g transform="translate(306, 246)">
        <rect width="132" height="44" rx="14" fill="url(#auth-jade-pill)" />
        <circle cx="22" cy="22" r="10" fill="url(#auth-gold-accent)" fillOpacity="0.22" />
        <circle cx="22" cy="22" r="4" fill="#F5D99B" />
        <text x="39" y="19" fill="#FFFFFF" fontSize="10.5" fontWeight="700" fontFamily="Inter, sans-serif">Free Legal Aid</text>
        <text x="39" y="32" fill="#D4E8E2" fontSize="9.5" fontFamily="Inter, sans-serif">112 · 1930 · DLSA</text>
      </g>
    </svg>
  )
}
