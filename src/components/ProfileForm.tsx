import type { UserProfile } from "@/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const FIELDS: {
  key: keyof UserProfile;
  label: string;
  placeholder?: string;
  type?: string;
  hint?: string;
  rows?: number;
  span?: 2;
}[] = [
  {
    key: "profileName",
    label: "Profile name",
    placeholder: "adalovelace",
    hint: "Identifies this Profile — no spaces.",
    span: 2,
  },
  {
    key: "firstName",
    label: "First name",
    placeholder: "Ada",
  },
  {
    key: "middleName",
    label: "Middle name",
    placeholder: "Optional",
  },
  {
    key: "lastName",
    label: "Last name",
    placeholder: "Lovelace",
  },
  {
    key: "email",
    label: "Email",
    placeholder: "ada@example.com",
    type: "email",
  },
  {
    key: "headline",
    label: "Headline",
    placeholder: "Software engineer",
  },
  {
    key: "location",
    label: "Location",
    placeholder: "San Francisco, CA",
  },
  {
    key: "phone",
    label: "Phone",
    placeholder: "+1 555 0100",
    type: "tel",
  },
  {
    key: "website",
    label: "Website",
    placeholder: "https://example.com",
    type: "url",
  },
  {
    key: "linkedin",
    label: "LinkedIn",
    placeholder: "https://linkedin.com/in/…",
    type: "url",
  },
  {
    key: "github",
    label: "GitHub",
    placeholder: "https://github.com/…",
    type: "url",
  },
  {
    key: "bio",
    label: "Short bio",
    placeholder: "A sentence or two about what you’re looking for.",
    rows: 3,
    span: 2,
  },
];

export function ProfileForm({
  value,
  onChange,
  idPrefix = "profile",
  disabled = false,
}: {
  value: UserProfile;
  onChange: (next: UserProfile) => void;
  idPrefix?: string;
  disabled?: boolean;
}) {
  function setField(key: keyof UserProfile, next: string) {
    const cleaned = key === "profileName" ? next.replace(/\s+/g, "") : next;
    onChange({ ...value, [key]: cleaned });
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {FIELDS.map((field) => {
        const id = `${idPrefix}-${field.key}`;
        const isBio = field.key === "bio";
        const wide = field.span === 2 || isBio;
        return (
          <div
            key={field.key}
            className={wide ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}
          >
            <Label htmlFor={id}>{field.label}</Label>
            {isBio ? (
              <Textarea
                id={id}
                rows={field.rows}
                value={value.bio}
                disabled={disabled}
                placeholder={field.placeholder}
                onChange={(e) => setField("bio", e.target.value)}
              />
            ) : (
              <Input
                id={id}
                type={field.type || "text"}
                value={value[field.key]}
                disabled={disabled}
                placeholder={field.placeholder}
                autoComplete={
                  field.key === "profileName"
                    ? "username"
                    : field.key === "firstName"
                      ? "given-name"
                      : field.key === "middleName"
                        ? "additional-name"
                        : field.key === "lastName"
                          ? "family-name"
                          : undefined
                }
                onChange={(e) => setField(field.key, e.target.value)}
              />
            )}
            {field.hint ? (
              <p className="text-xs text-muted-foreground">{field.hint}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
