import type { UserProfile } from "@/api";

/** The commonly-asked fields people fill, used for the completeness ring. */
export function profileChecklist(p: UserProfile): { label: string; done: boolean }[] {
  return [
    { label: "Name", done: Boolean(p.firstName && p.lastName) },
    { label: "Email", done: Boolean(p.email) },
    { label: "Phone", done: Boolean(p.phone) },
    { label: "Location", done: Boolean(p.location || p.address.city) },
    { label: "LinkedIn", done: Boolean(p.linkedin) },
    { label: "Work authorization", done: Boolean(p.authorization.authorizedToWork) },
    { label: "Sponsorship", done: Boolean(p.authorization.requiresSponsorship) },
    { label: "Current role", done: Boolean(p.background.currentTitle) },
    { label: "Education", done: p.background.education.length > 0 },
  ];
}

export function profileCompleteness(p: UserProfile): number {
  const list = profileChecklist(p);
  return Math.round((list.filter((i) => i.done).length / list.length) * 100);
}

export function initials(p: UserProfile): string {
  const a = p.preferredName || p.firstName;
  const b = p.lastName;
  return ((a?.[0] ?? "") + (b?.[0] ?? "")).toUpperCase();
}
