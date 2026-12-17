import * as React from "react";

/**
 * The outline house, filled — what marks the home you are in, in the row of
 * homes at the top of the switcher. The iOS app uses the system's filled
 * house there; this is the web's own icon set's house drawn solid, with the
 * door left open, on the same 24-unit grid and stroke so the two sit together.
 */
export const HouseFilled = React.forwardRef<SVGSVGElement, React.SVGProps<SVGSVGElement>>(
  ({ className, ...props }, ref) => (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-4v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8H5a2 2 0 0 1-2-2z" />
    </svg>
  ),
);
HouseFilled.displayName = "HouseFilled";
