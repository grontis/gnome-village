import type { ReactNode } from 'react';

interface IconProps {
  className?: string | undefined;
}

function Icon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const CheckIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 13l5 5L19.5 7" />
  </Icon>
);

/** A turning arrow: have another go. */
export const AgainIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M18.5 14.5A7 7 0 1 1 17 7.3L19.5 9.5M19.5 4v5.5H14" />
  </Icon>
);

export const StarIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fill="currentColor"
      strokeWidth="1.5"
      d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.1l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"
    />
  </Icon>
);

export const SpeakerIcon = (props: IconProps) => (
  <Icon {...props}>
    <path fill="currentColor" strokeWidth="2" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path strokeWidth="2.5" d="M15.5 9.5a4 4 0 0 1 0 5M18 6.5a8 8 0 0 1 0 11" />
  </Icon>
);

export const NextIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);
