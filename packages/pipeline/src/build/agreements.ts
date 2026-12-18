// Agreements (accounts): which instruments govern the same account, from corpus/agreements.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../../../..");

export interface AgreementInfo {
  id: string;
  relationship: string;
  title: string;
  documents: string[];
  reason: string;
  accounts?: Array<{ scope: string; aliases: string[] }>;
  wholeMandateNames?: string[];
}

export function loadAgreements(): AgreementInfo[] {
  const file = JSON.parse(readFileSync(join(ROOT, "corpus/agreements.json"), "utf8")) as { agreements: AgreementInfo[] };
  return file.agreements;
}
