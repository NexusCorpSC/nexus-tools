import type { SVGProps } from "react";

/** La lampe banu de l'habillage du nouvel an, au trait des Heroicons. */
export function LampIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M12 1.5v2.2M8.6 6.7 10 3.7h4l1.4 3M7.2 6.7h9.6M7.8 6.7c-2.7 2.7-2.7 8.2 0 10.8h8.4c2.7-2.6 2.7-8.1 0-10.8M9.3 17.5l.7 2h4l.7-2M12 19.5v3" />
      <path
        d="M12 9.6c1.5 1.7 2 2.8 2 3.8a2 2 0 0 1-4 0c0-1 .5-2.1 2-3.8Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
