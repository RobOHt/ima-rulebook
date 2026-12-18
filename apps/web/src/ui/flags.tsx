import clsx from "clsx";
import { BadgeCheck, CircleDashed, CircleHelp, Copy, Flag, Scale, Split, TextSearch, type LucideIcon } from "lucide-react";

interface FlagInfo {
  readonly label: string;
  readonly description: string;
  readonly icon: LucideIcon;
}

/** What each rule flag set by validation and scope resolution means. Unknown flags show their name. */
export function flagInfo(flag: string): FlagInfo {
  if (flag.startsWith("REVIEWED:")) {
    const id = flag.slice("REVIEWED:".length);
    return { label: `Reviewed (${id})`, description: "A reviewer corrected this rule; the review note gives the reason and the words of the filing.", icon: BadgeCheck };
  }
  switch (flag) {
    case "AMBIGUITY_NOTED":
      return { label: "Ambiguity noted", description: "The extractor noted that the clause can be read more than one way.", icon: CircleHelp };
    case "SCOPE_SPLIT":
      return { label: "Split across accounts", description: "The clause names several accounts, so it became one rule per account.", icon: Split };
    case "UNKNOWN_SCOPE":
      return { label: "Account not in the account list", description: "The clause names an account that does not match the agreement's account list, so its text is kept as written.", icon: CircleDashed };
    case "DUPLICATE_KEY":
      return { label: "Shares a key", description: "Another restriction in the same instrument has the same canonical key, so this one carries a number suffix.", icon: Copy };
    case "THRESHOLD_QUOTE_NOT_FOUND":
      return { label: "Threshold words not found", description: "The words that carry the number were not found in the filing, so no threshold is highlighted.", icon: TextSearch };
    case "APPROVAL_LEVEL_RESCALED":
      return { label: "Approval level rescaled", description: "The approval level was converted to the unit of the limit.", icon: Scale };
    default:
      return { label: flag, description: flag, icon: Flag };
  }
}

/** Flag icons with accessible names; the label shows on hover and to screen readers. */
export function RuleFlags({ flags, withLabels = false, className }: { flags: readonly string[]; withLabels?: boolean; className?: string }) {
  if (flags.length === 0) return null;
  return (
    <span className={clsx("inline-flex flex-wrap items-center gap-1.5", className)}>
      {flags.map((flag) => {
        const info = flagInfo(flag);
        const Icon = info.icon;
        return withLabels ? (
          <span key={flag} className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900 ring-1 ring-amber-200 ring-inset" title={info.description}>
            <Icon aria-hidden className="size-3.5" />
            {info.label}
          </span>
        ) : (
          <span key={flag} title={`${info.label}. ${info.description}`} className="inline-flex text-amber-700">
            <Icon aria-hidden className="size-3.5" />
            <span className="sr-only">{info.label}</span>
          </span>
        );
      })}
    </span>
  );
}
