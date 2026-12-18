import clsx from "clsx";
import { CircleCheck, CircleMinus, CircleSlash2, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { RuleEvaluation } from "@ima/core";

/** An engine result, or a rule that governs another account than the snapshot covers. */
export type CheckStatus = RuleEvaluation["status"] | "OUT_OF_SCOPE";

export function statusLabel(status: CheckStatus): string {
  switch (status) {
    case "PASS":
      return "Pass";
    case "FAIL":
      return "Fail";
    case "APPROVAL_REQUIRED":
      return "Approval needed";
    case "NOT_EVALUABLE":
      return "Not evaluable";
    case "OUT_OF_SCOPE":
      return "Other account";
    default: {
      const unreachable: never = status;
      return String(unreachable);
    }
  }
}

function statusStyle(status: CheckStatus): { icon: LucideIcon; className: string } {
  switch (status) {
    case "PASS":
      return { icon: CircleCheck, className: "text-emerald-700" };
    case "FAIL":
      return { icon: CircleX, className: "text-rose-700" };
    case "APPROVAL_REQUIRED":
      return { icon: TriangleAlert, className: "text-amber-700" };
    case "NOT_EVALUABLE":
      return { icon: CircleMinus, className: "text-stone-500" };
    case "OUT_OF_SCOPE":
      return { icon: CircleSlash2, className: "text-stone-400" };
    default: {
      const unreachable: never = status;
      throw new Error(`unknown status ${String(unreachable)}`);
    }
  }
}

/** A check status as icon and words, never color alone. */
export function StatusLabel({ status, className }: { status: CheckStatus; className?: string }) {
  const { icon: Icon, className: tone } = statusStyle(status);
  return (
    <span className={clsx("inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap", tone, className)}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {statusLabel(status)}
    </span>
  );
}

export const CHECK_STATUSES: readonly CheckStatus[] = ["PASS", "FAIL", "APPROVAL_REQUIRED", "NOT_EVALUABLE", "OUT_OF_SCOPE"];
