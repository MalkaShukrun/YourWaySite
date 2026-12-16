// A form field's validation message, under its input. role="alert": a screen
// reader reads it out as it appears, not only by its color (IS 5568 / WCAG 3.3.1).
export function FieldError({ message }: { message?: string }) {
  return message ? <small className="field-error" role="alert">{message}</small> : null;
}
