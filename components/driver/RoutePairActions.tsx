"use client";

import { useState, useTransition } from "react";
import { Link2, Link2Off } from "lucide-react";
import { linkRoutes, unlinkRoute } from "@/app/(app)/(driver)/actions";
import { ConfirmInline } from "@/components/ui/ConfirmInline";
import { Toast } from "@/components/ui/Toast";
import { iconProps } from "@/components/ui/icon";
import { GroupName } from "@/components/ui/PlaceName";

// One of her routes that can be linked to this one, as its card shows it.
export type LinkCandidate = { id: string; origin: string; destination: string; when: string; time: string };

// "קישור לנסיעה קיימת" (docs/RETURN-TRIP-SPEC.md §5.5a): her routes that
// link_routes would accept, to choose one and confirm. Nothing else changes.
// `preselected`: the one going the other way, chosen for her when it's clear.
export function LinkRouteButton({ routeId, candidates, preselected }: { routeId: string; candidates: LinkCandidate[]; preselected?: string }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(preselected ?? null);
  const [error, setError] = useState({ message: "", id: 0 });
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        <Link2 {...iconProps} size={18} /> קישור לנסיעה קיימת
      </button>
    );
  }
  return (
    <div className="link-route-panel">
      {candidates.length === 0 ? (
        <p>אין לך נסיעה מתאימה לקישור — אפשר להוסיף נסיעה בכיוון ההפוך.</p>
      ) : (
        <>
          <p>בחרי נסיעה לקישור:</p>
          <div className="link-route-options" role="radiogroup" aria-label="נסיעה לקישור">
            {candidates.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={chosen === c.id}
                className={chosen === c.id ? "selected" : ""}
                onClick={() => setChosen(c.id)}
              >
                <strong><GroupName origin={c.origin} destination={c.destination} /></strong>
                <small>{c.when} · יציאה ב־{c.time}</small>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="link-route-actions">
        {candidates.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!chosen || pending}
            onClick={() =>
              startTransition(async () => {
                // On success the action moves to /routes?saved=linked.
                const result = await linkRoutes(routeId, chosen!);
                if (result?.error) setError((e) => ({ id: e.id + 1, message: result.error }));
              })
            }
          >
            {pending ? "מקשר..." : "קישור"}
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>ביטול</button>
      </div>
      <Toast message={error.message} id={error.id} />
    </div>
  );
}

// "ביטול הקישור" (§5.6): both legs stay published, each on its own.
export function UnlinkRouteButton({ routeId }: { routeId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState({ message: "", id: 0 });
  const [pending, startTransition] = useTransition();

  return (
    <>
      {confirming ? (
        <ConfirmInline
          question="לבטל את הקישור בין ההלוך לחזור? שתי הנסיעות יישארו מפורסמות, כל אחת בנפרד."
          confirmLabel="כן, לבטל את הקישור"
          pendingLabel="מבטל..."
          pending={pending}
          onConfirm={() =>
            startTransition(async () => {
              const result = await unlinkRoute(routeId);
              if (result?.error) setError((e) => ({ id: e.id + 1, message: result.error }));
              setConfirming(false);
            })
          }
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <button type="button" className="btn btn-secondary" onClick={() => setConfirming(true)}>
          <Link2Off {...iconProps} size={18} /> ביטול הקישור
        </button>
      )}
      <Toast message={error.message} id={error.id} />
    </>
  );
}
