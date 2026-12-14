"use client";

import { deletePlace } from "@/app/(app)/admin/actions";
import { PlaceDialog } from "@/components/admin/PlaceDialog";
import { RowActions } from "@/components/admin/RowActions";

type Props = { place: { id: string; city: string; neighborhood: string }; groupCount: number };

// Edit or delete a place — delete only when no group uses it (asks first,
// naming the place: docs/CANCELLATION-SPEC.md #9).
export function PlaceActions({ place, groupCount }: Props) {
  return (
    <RowActions
      remove={
        groupCount === 0
          ? {
              label: "מחיקת המקום",
              question: "למחוק את המקום?",
              item: { title: `${place.city}, ${place.neighborhood}` },
              note: "אי אפשר להחזיר אותו.",
              success: "המקום נמחק",
              action: () => deletePlace(place.id),
            }
          : undefined
      }
    >
      {() => <PlaceDialog place={place} />}
    </RowActions>
  );
}
