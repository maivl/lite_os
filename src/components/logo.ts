import { svg } from "lit";

/**
 * lite_os icon: the blue terminal prompt mark (">_") under a colorless water
 * ripple halo — the white ripples only tint the mark where they cross it.
 * `uid` keeps the gradient/filter ids distinct when mounted more than once.
 */
export const appIcon = (uid: string, cls = "h-full w-full") => svg`
  <svg viewBox="0 0 512 512" class=${cls} aria-hidden="true">
    <defs>
      <linearGradient id="lo-sym-${uid}" gradientUnits="userSpaceOnUse" x1="150" y1="160" x2="370" y2="360">
        <stop offset="0" stop-color="#5a89f7"/>
        <stop offset="0.55" stop-color="#3568e8"/>
        <stop offset="1" stop-color="#274fd0"/>
      </linearGradient>
      <filter id="lo-rip-${uid}" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="7"/>
      </filter>
    </defs>
    <g transform="translate(256 256) scale(1.3) translate(-256 -256)">
      <path d="M178 186 L250 256 L178 326" fill="none" stroke="url(#lo-sym-${uid})" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M280 326 H334" fill="none" stroke="url(#lo-sym-${uid})" stroke-opacity="0.88" stroke-width="40" stroke-linecap="round"/>
    </g>
    <g fill="none" stroke="#ffffff" filter="url(#lo-rip-${uid})" style="mix-blend-mode: screen">
      <circle cx="256" cy="256" r="96" stroke-width="11" stroke-opacity="0.34"/>
      <circle cx="256" cy="256" r="124" stroke-width="10" stroke-opacity="0.29"/>
      <circle cx="256" cy="256" r="152" stroke-width="10" stroke-opacity="0.24"/>
      <circle cx="256" cy="256" r="176" stroke-width="9" stroke-opacity="0.19"/>
      <circle cx="256" cy="256" r="200" stroke-width="8" stroke-opacity="0.14"/>
      <circle cx="256" cy="256" r="224" stroke-width="7" stroke-opacity="0.095"/>
    </g>
  </svg>`;
