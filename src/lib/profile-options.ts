export type Option = { value: string; label: string; hint?: string };

export const YES_NO: Option[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export const PRONOUNS: Option[] = [
  { value: "she/her", label: "she/her" },
  { value: "he/him", label: "he/him" },
  { value: "they/them", label: "they/them" },
  { value: "other", label: "Other" },
];

export const WORK_STATUS: Option[] = [
  { value: "citizen", label: "Citizen" },
  { value: "permanent-resident", label: "Permanent resident (Green card)" },
  { value: "f1-cpt", label: "F-1 student (CPT)" },
  { value: "f1-opt", label: "F-1 student (OPT)" },
  { value: "f1-stem-opt", label: "F-1 student (STEM OPT)" },
  { value: "h1b", label: "H-1B" },
  { value: "l1", label: "L-1" },
  { value: "o1", label: "O-1" },
  { value: "tn", label: "TN" },
  { value: "e3", label: "E-3" },
  { value: "ead", label: "Other work permit (EAD)" },
  { value: "other", label: "Other" },
];

export const WORK_MODES: Option[] = [
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "On-site" },
  { value: "any", label: "Open to any" },
];

export const EMPLOYMENT_TYPES: Option[] = [
  { value: "full-time", label: "Full-time" },
  { value: "part-time", label: "Part-time" },
  { value: "contract", label: "Contract" },
  { value: "internship", label: "Internship" },
  { value: "any", label: "Open to any" },
];

export const DECLINE = "decline";

export const GENDERS: Option[] = [
  { value: "woman", label: "Woman" },
  { value: "man", label: "Man" },
  { value: "non-binary", label: "Non-binary" },
  { value: "self-describe", label: "I use a different term" },
  { value: DECLINE, label: "Prefer not to say" },
];

export const RACES: Option[] = [
  { value: "american-indian", label: "American Indian or Alaska Native" },
  { value: "asian", label: "Asian" },
  { value: "black", label: "Black or African American" },
  { value: "pacific-islander", label: "Native Hawaiian or Other Pacific Islander" },
  { value: "white", label: "White" },
  { value: "two-or-more", label: "Two or more races" },
  { value: DECLINE, label: "Prefer not to say" },
];

export const YES_NO_DECLINE: Option[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: DECLINE, label: "Prefer not to say" },
];

export const VETERAN: Option[] = [
  { value: "not-veteran", label: "I am not a protected veteran" },
  { value: "veteran", label: "I am a protected veteran" },
  { value: DECLINE, label: "Prefer not to say" },
];

export const DISABILITY: Option[] = [
  { value: "yes", label: "Yes, I have a disability" },
  { value: "no", label: "No, I don't have a disability" },
  { value: DECLINE, label: "Prefer not to say" },
];

export const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "INR"];

export const ANSWER_STARTERS = [
  "Why do you want to work here?",
  "What are your salary expectations?",
  "Tell us about yourself.",
  "What is your greatest strength?",
  "How did you hear about this role?",
];
