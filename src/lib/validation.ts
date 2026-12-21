export type FieldErrors = Record<string, string>;

export interface ValidationResult {
  ok: boolean;
  errors: FieldErrors;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateRegister(input: {
  name?: string;
  email?: string;
  password?: string;
  confirm?: string;
  acceptTerms?: boolean;
}): ValidationResult {
  const errors: FieldErrors = {};
  const name = (input.name ?? "").trim();
  const email = (input.email ?? "").trim();
  const password = input.password ?? "";

  if (name.length < 2) errors.name = "Please enter your name (at least 2 characters).";
  if (!EMAIL_RE.test(email)) errors.email = "Enter a valid email address.";
  if (password.length < 8) errors.password = "Password must be at least 8 characters.";
  else if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password))
    errors.password = "Include at least one letter and one number.";
  if (input.confirm !== undefined && input.confirm !== password)
    errors.confirm = "Passwords do not match.";
  if (input.acceptTerms === false)
    errors.terms = "You must accept the Terms of Service and Privacy Policy.";

  return { ok: Object.keys(errors).length === 0, errors };
}

export function validateLogin(input: { email?: string; password?: string }): ValidationResult {
  const errors: FieldErrors = {};
  const email = (input.email ?? "").trim();
  if (!EMAIL_RE.test(email)) errors.email = "Enter a valid email address.";
  if (!input.password) errors.password = "Enter your password.";
  return { ok: Object.keys(errors).length === 0, errors };
}

export function validateChannel(input: { title?: string; handle?: string }): ValidationResult {
  const errors: FieldErrors = {};
  const title = (input.title ?? "").trim();
  let handle = (input.handle ?? "").trim();
  if (handle && !handle.startsWith("@")) handle = `@${handle}`;
  if (title.length < 2) errors.title = "Enter the channel name.";
  if (!/^@[a-zA-Z0-9._-]{2,40}$/.test(handle))
    errors.handle = "Enter a valid handle, e.g. @yourchannel.";
  return { ok: Object.keys(errors).length === 0, errors };
}

export function validateApiKey(input: {
  provider?: string;
  apiKey?: string;
  label?: string;
}): ValidationResult {
  const errors: FieldErrors = {};
  if (!["openai", "anthropic", "google"].includes(input.provider ?? ""))
    errors.provider = "Choose a provider.";
  const key = (input.apiKey ?? "").trim();
  if (key.length < 12) errors.apiKey = "That key looks too short.";
  if (input.label !== undefined && input.label.trim().length > 60)
    errors.label = "Label must be 60 characters or fewer.";
  return { ok: Object.keys(errors).length === 0, errors };
}
