"use client";

import { deleteGroup, setGroupActive } from "@/app/(app)/admin/actions";
import { GroupDialog } from "@/components/admin/GroupDialog";
import { RowActions } from "@/components/admin/RowActions";
import { GroupName } from "@/components/ui/PlaceName";
import type { Place } from "@/lib/admin/data";

type Props = {
  group: { id: string; originId: string; destinationId: string; origin: string; destination: string };
  places: Place[];
  active: boolean;
  routeCount: number;
};

// Edit, hide / show, or delete a group — delete only when no route uses it
// (asks first, naming the group: docs/CANCELLATION-SPEC.md #8).
export function GroupActions({ group, places, active, routeCount }: Props) {
  const { origin, destination, ...ids } = group;
  return (
    <RowActions
      remove={
        routeCount === 0
          ? {
              label: "מחיקת הקבוצה",
              question: "למחוק את הקבוצה?",
              item: { title: <GroupName origin={origin} destination={destination} /> },
              note: "אי אפשר להחזיר אותה.",
              success: "הקבוצה נמחקה",
              action: () => deleteGroup(group.id),
            }
          : undefined
      }
    >
      {(run, pending) => (
        <>
          <GroupDialog group={ids} places={places} />
          <button className="btn btn-secondary" disabled={pending} onClick={() => run(() => setGroupActive(group.id, !active))}>
            {active ? "הסתרה" : "הצגה"}
          </button>
        </>
      )}
    </RowActions>
  );
}
