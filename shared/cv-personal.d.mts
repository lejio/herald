export const NAME_FIELD_ID: string;
export const HEADLINE_FIELD_ID: string;
export const CONTACT_LINE_LIMIT: number;

export type PersonalField = {
  id: string;
  kind: "name" | "headline" | "contact";
  label: string;
  text: string;
  href?: string;
};

export function personalFields(
  profile: Record<string, unknown> | null | undefined,
): PersonalField[];

export function personalChecklist(
  profile: Record<string, unknown> | null | undefined,
  headline?: unknown,
): PersonalField[];
