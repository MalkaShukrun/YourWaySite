"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Mail } from "lucide-react";
import { saveDailyEmail } from "@/app/(app)/profile/actions";
import { dailyEmailSchema, type DailyEmailValues } from "@/lib/validation/profile";
import { Toast } from "@/components/ui/Toast";
import { TimePicker } from "@/components/ui/TimePicker";
import { iconProps } from "@/components/ui/icon";
import { FieldError } from "@/components/ui/FieldError";
import { useHydrated } from "@/components/ui/useHydrated";

type Props = { email: string; defaults: DailyEmailValues };

// The daily email with tomorrow's passengers — its own form, because the
// profile form's schema is shared with onboarding.
export function DailyEmailForm({ email, defaults }: Props) {
  const [serverError, setServerError] = useState("");
  const [saved, setSaved] = useState(0);
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();
  const {
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<DailyEmailValues>({ resolver: zodResolver(dailyEmailSchema), defaultValues: defaults });
  const enabled = useWatch({ control, name: "enabled" });
  const updates = useWatch({ control, name: "updates" });

  const onSubmit = (values: DailyEmailValues) =>
    startTransition(async () => {
      setServerError("");
      const result = await saveDailyEmail(values);
      if (result.error) return setServerError(result.error);
      setSaved((n) => n + 1);
    });

  return (
    <form className="panel profile-panel daily-email-panel" onSubmit={handleSubmit(onSubmit)} noValidate>
      <div className="vehicle-section">
        <div>
          <h3><Mail {...iconProps} size={20} /> מייל יומי לנהגות</h3>
          <span>רשימת הנוסעות של מחר, עם טלפון, דוא״ל ותחנת איסוף</span>
        </div>
        {/* Named by its subject and its visible state, so voice control finds it by what it shows. */}
        <button
          type="button"
          className={`btn outlined ${enabled ? "btn-secondary" : "btn-ghost"}`}
          aria-label={`מייל יומי לנהגות: ${enabled ? "פעיל" : "כבוי"}`}
          aria-pressed={enabled}
          onClick={() => setValue("enabled", !enabled)}
        >
          {enabled ? "פעיל" : "כבוי"}
        </button>
      </div>
      {enabled && (
        <div className="form-grid compact profile-subgrid daily-email-grid">
          <div className="field daily-email-box">
            <span>שעת השליחה</span>
            <Controller
              control={control}
              name="time"
              render={({ field }) => <TimePicker label="שעת השליחה" value={field.value} onChange={field.onChange} />}
            />
            <FieldError message={errors.time?.message} />
            <p className="daily-email-note">
              המייל יישלח אל <span dir="ltr">{email}</span> עד כ־5 דקות אחרי השעה שבחרת, פעם ביום. אם למחר אין נוסעות
              רשומות, לא יישלח מייל.
            </p>
          </div>
          <div className="field daily-email-box daily-email-updates">
            <span id="daily-email-updates-label">מייל עדכון על שינוי ברשימת הנוסעות</span>
            <button
              type="button"
              id="daily-email-updates-toggle"
              className={`btn outlined ${updates ? "btn-secondary" : "btn-ghost"}`}
              aria-labelledby="daily-email-updates-label daily-email-updates-toggle"
              aria-pressed={updates}
              onClick={() => setValue("updates", !updates)}
            >
              {updates ? "פעיל" : "כבוי"}
            </button>
            <p className="daily-email-note">
              אחרי שהמייל היומי נשלח — אם נוסעת נרשמת או מבטלת, תקבלי מייל עדכון. נוסעות שהוספת בעצמך לא מפעילות מייל עדכון.
            </p>
          </div>
        </div>
      )}

      {serverError && <p className="auth-error" role="alert">{serverError}</p>}
      <div className="profile-save">
        <button type="submit" className="btn btn-primary" disabled={!hydrated || pending}>{pending ? "שומר..." : "שמירה"}</button>
      </div>
      <Toast message={saved ? "ההגדרות נשמרו" : ""} id={saved} />
    </form>
  );
}
