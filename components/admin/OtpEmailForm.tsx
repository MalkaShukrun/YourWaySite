"use client";

import { useState, useTransition, type FormEvent } from "react";
import { addOtpEmail, newOtpCode, removeOtpEmail } from "@/app/(app)/admin/actions";
import { ConfirmAction } from "@/components/ui/ConfirmAction";

// Only a hash is stored, so the code can be seen here once, right after it's made.
function CodeNote({ code }: { code: string }) {
  return <p className="otp-code-note" role="status">הקוד האישי: <strong dir="ltr">{code}</strong> — העתיקי ושלחי אליה. הוא לא יוצג שוב.</p>;
}

export function OtpEmailForm() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      setError("");
      setCode("");
      const result = await addOtpEmail(email);
      if (result.error) return setError(result.error);
      setCode(result.code ?? "");
      setEmail("");
    });
  };

  return (
    <form className="otp-email-form" onSubmit={onSubmit} noValidate>
      <div className="input-shell">
        <input type="email" dir="ltr" aria-label="כתובת מייל" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending || !email.trim()}>{pending ? "מוסיף..." : "הוספה"}</button>
      {code && <CodeNote code={code} />}
      {error && <p className="form-alert" role="alert">{error}</p>}
    </form>
  );
}

// A new code replaces the old one. Removing an address keeps her account, rides
// and bookings; she just can't sign in with a code any more. Removing asks
// first (docs/CANCELLATION-SPEC.md #10).
export function OtpEmailActions({ email }: { email: string }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const newCode = () =>
    startTransition(async () => {
      setError("");
      setCode("");
      const result = await newOtpCode(email);
      if (result.error) return setError(result.error);
      setCode(result.code ?? "");
    });

  return (
    <>
      <div className="otp-email-actions">
        <button type="button" className="btn btn-secondary" onClick={newCode} disabled={pending} aria-label={`קוד חדש ל־${email}`}>קוד חדש</button>
        <ConfirmAction
          verb="remove"
          label="הסרת הכתובת"
          ariaLabel={`הסרת הכתובת ${email}`}
          question="להסיר את הכתובת?"
          item={{ title: <bdi dir="ltr">{email}</bdi>, details: "כניסה עם קוד אישי" }}
          note="לא תהיה עוד כניסה עם הקוד האישי. החשבון והנסיעות יישארו."
          onConfirm={() => removeOtpEmail(email)}
          success="הכתובת הוסרה"
        />
      </div>
      {code && <CodeNote code={code} />}
      {error && <p className="form-alert" role="alert">{error}</p>}
    </>
  );
}
