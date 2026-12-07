/**
 * AUXDROP mark (public/icons/auxdrop_original_icon.svg), inlined so it
 * inherits `currentColor`: #F7F7F5 on dark surfaces, #09090B on light ones.
 */
export function LogoMark({ className = "h-7 w-7", title = "AUXDROP" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="285 330 683 590" fill="currentColor" className={className} {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}>
      <path
        fillRule="evenodd"
        d="M285 841 L389 840 L465 676 L510 655 L626 453 L742 655 L786 675 L863 841 L968 841 L674 346 L654 345 L579 346 Z"
      />
      <rect x="489" y="707" width="38" height="103" rx="19" />
      <rect x="547" y="645" width="40" height="214" rx="20" />
      <rect x="605" y="576" width="43" height="335" rx="21.5" />
      <rect x="666" y="645" width="40" height="214" rx="20" />
      <rect x="726" y="707" width="38" height="103" rx="19" />
    </svg>
  );
}
