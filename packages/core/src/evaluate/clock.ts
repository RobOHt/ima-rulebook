// Deadlines from cure, notice and reporting provisions.
//
// A provision gives a number of days, whether they are business or calendar days, and what starts
// the clock. The caller supplies the start date (the occurrence, discovery or notice date the
// provision names) and the holiday calendar; nothing here reads the system clock or a built in
// calendar. Days are counted after the start date, so the start day itself is day zero. A provision
// that leaves the count or the kind of day open has no computable deadline.

import type { IsoDate, Provision } from "../rulebook/schema.ts";
import { addBusinessDays, addDays, isWeekend } from "../time/dates.ts";

export type Deadline =
  | {
      readonly status: "COMPUTED";
      readonly due: IsoDate;
      readonly basis: string; // for example "45 business days after 2026-03-02"
      readonly notes: readonly string[];
    }
  | { readonly status: "NOT_COMPUTABLE"; readonly reason: string };

const notComputable = (reason: string): Deadline => ({ status: "NOT_COMPUTABLE", reason });

function anchorNotes(anchor: Provision["anchor"]): string[] {
  switch (anchor) {
    case "OCCURRENCE":
      return ["The clock runs from the occurrence; the start date should be that date"];
    case "DISCOVERY":
      return ["The clock runs from discovery; the start date should be the date the breach became known"];
    case "NOTICE":
      return ["The clock runs from notice; the start date should be the date notice was given"];
    case "UNSTATED":
    case null:
      return ["The provision does not say what starts the clock; counted from the start date given"];
    default: {
      const unreachable: never = anchor;
      throw new Error(`unknown anchor ${String(unreachable)}`);
    }
  }
}

/** The due date of a CURE, NOTIFY or REPORT provision counted from `start`, with holidays supplied. */
export function deadline(start: IsoDate, provision: Provision, holidays: ReadonlySet<IsoDate>): Deadline {
  switch (provision.kind) {
    case "CURE":
    case "NOTIFY":
    case "REPORT":
      break;
    case "APPROVAL":
    case "PASSIVE_BREACH_EXCLUSION":
    case "MEASUREMENT_BASIS":
    case "EXCEPTION_PROCESS":
      return notComputable(`A ${provision.kind} provision sets no deadline`);
    default: {
      const unreachable: never = provision.kind;
      throw new Error(`unknown provision kind ${String(unreachable)}`);
    }
  }
  const { days, dayType } = provision;
  if (days === null) return notComputable("The provision states no number of days");
  if (dayType === null) return notComputable("The provision does not say whether the days are business or calendar days");
  switch (dayType) {
    case "BUSINESS":
      return {
        status: "COMPUTED",
        due: addBusinessDays(start, days, holidays),
        basis: `${days} business days after ${start}, skipping weekends and the holidays supplied`,
        notes: anchorNotes(provision.anchor),
      };
    case "CALENDAR": {
      const due = addDays(start, days);
      const unmoved = isWeekend(due) || holidays.has(due)
        ? [`${due} is a weekend day or holiday, and the provision states no roll convention, so the date is not moved`]
        : [];
      return { status: "COMPUTED", due, basis: `${days} calendar days after ${start}`, notes: [...anchorNotes(provision.anchor), ...unmoved] };
    }
    case "TRADING":
      return notComputable("Trading days need an exchange calendar, which is not supplied");
    case "UNSTATED":
      return notComputable("The provision does not say whether the days are business or calendar days");
    default: {
      const unreachable: never = dayType;
      throw new Error(`unknown day type ${String(unreachable)}`);
    }
  }
}
