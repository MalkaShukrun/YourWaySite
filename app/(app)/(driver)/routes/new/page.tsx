import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { format } from "date-fns";
import { requireUser } from "@/lib/auth/session";
import { israelNow } from "@/lib/utils/dates";
import { getRideGroups } from "@/lib/rides/data";
import { getRouteForEdit } from "@/lib/driver/data";
import { isCurrentRoute } from "@/lib/driver/pairs";
import { RouteEditor } from "@/components/driver/RouteEditor";
import { iconProps } from "@/components/ui/icon";
import { isUuid } from "@/lib/validation/patterns";

export const metadata: Metadata = { title: "מסלול חדש" };

// A new route, or with `?copy=<id>` a new one that starts from another of her
// routes — active, a ride that took place, or one cancelled for its date.
// Copying a leg of a return trip copies both legs: the outbound into the route,
// the return into section 5 (docs/RETURN-TRIP-SPEC.md §5.4). With
// `?opposite=<id>`, the other direction of that route, linked to it (§5.5).
export default function NewRoutePage({ searchParams }: PageProps<"/routes/new">) {
  return (
    <main className="page-content">
      <Link className="back-link" href="/routes"><ArrowLeft {...iconProps} size={17} /> חזרה למסלולים</Link>
      <Suspense fallback={<div className="editor-layout" aria-busy="true" />}>
        <Editor searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Editor({ searchParams }: Pick<PageProps<"/routes/new">, "searchParams">) {
  const user = await requireUser();
  const { copy, opposite } = await searchParams;
  const routeId = (id: unknown) => (typeof id === "string" && isUuid(id) ? getRouteForEdit(user.id, id) : null);
  const [groups, now, copied, existing] = await Promise.all([getRideGroups(), israelNow(), routeId(copy), routeId(opposite)]);
  const today = format(now, "yyyy-MM-dd");

  if (existing) {
    // Not for a route that already has a partner, or a one-time ride that departed or was cancelled.
    if (existing.pair_id || !isCurrentRoute(existing, format(now, "yyyy-MM-dd HH:mm"))) redirect("/routes");
    return <RouteEditor key={`opposite-${existing.id}`} groups={groups} route={null} opposite={existing} today={today} />;
  }

  const partner = copied?.partner_id ? await getRouteForEdit(user.id, copied.partner_id) : null;
  const [copyFrom, copyReturn] = partner && copied?.leg === "return" ? [partner, copied] : [copied, partner];
  // Next keeps this page's client state when only the query changes, and the
  // form reads its values once, so each source needs its own editor.
  return (
    <RouteEditor
      key={copyFrom?.id ?? "new"}
      groups={groups}
      route={null}
      copyFrom={copyFrom}
      copyReturn={copyReturn}
      today={today}
    />
  );
}
