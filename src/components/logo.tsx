import type { SVGProps } from "react";

/**
 * "Pita Urut": three strip segments holding one, two and three holes, read in attachment
 * order. Theme tokens colour it, so it follows the light/dark toggle. Keep the paths in
 * step with public/favicon.svg.
 */
export function Logo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="22 39 211 173" fillRule="evenodd" aria-hidden {...props}>
      <path className="fill-sodium" d="M43 77H90V212H43Q22 212 22 191V98Q22 77 43 77ZM44 135V153H68V135Z" />
      <path className="fill-muted-foreground" d="M90 58H159V193H90ZM112 99V117H137V99ZM112 135V153H137V135Z" />
      <path className="fill-foreground" d="M159 39H212Q233 39 233 60V153Q233 174 212 174H159ZM182 61V79H208V61ZM182 97V115H208V97ZM182 133V151H208V133Z" />
    </svg>
  );
}
