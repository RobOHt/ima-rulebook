// Ingest: every SEC exhibit in corpus/ becomes normalized text in data/text/<docId>.txt, and
// data/documents.json lists each document with its SEC metadata and the hashes that pin its text.
//
// Usage: npx tsx packages/pipeline/src/ingest/run.ts

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { htmlToText } from "./html-to-text.ts";

const ROOT = join(import.meta.dirname, "../../../..");

const ManifestEntry = z.object({
  doc_id: z.string(),
  relationship_id: z.string(),
  manager: z.string(),
  client: z.string(),
  document_type: z.string(),
  title_as_written: z.string(),
  sec_filing_url: z.string(),
  exhibit_url: z.string(),
  accession_number: z.string(),
  filing_date: z.string(),
  effective_date: z.string().nullable().optional(),
  local_path: z.string(),
  sha256: z.string(),
});

export interface IngestedDocument {
  docId: string;
  relationshipId: string;
  manager: string;
  client: string;
  manifestType: string;
  title: string;
  secFilingUrl: string;
  secExhibitUrl: string;
  accession: string;
  filedOn: string;
  sha256: string;
  textSha256: string;
  textChars: number;
  textPath: string;
}

function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function main(): void {
  const manifest = z.array(ManifestEntry).parse(JSON.parse(readFileSync(join(ROOT, "corpus/manifest.json"), "utf8")));
  const textDir = join(ROOT, "data/text");
  mkdirSync(textDir, { recursive: true });

  const documents: IngestedDocument[] = [];
  for (const entry of manifest) {
    const localPath = entry.local_path.replace(/^research\/raw\/corpus\//, "corpus/");
    const raw = readFileSync(join(ROOT, localPath));
    const fileHash = sha256(raw);
    if (fileHash !== entry.sha256) throw new Error(`${entry.doc_id}: file hash ${fileHash} does not match manifest ${entry.sha256}`);
    const text = htmlToText(raw.toString("utf8"));
    const textPath = `data/text/${entry.doc_id}.txt`;
    writeFileSync(join(ROOT, textPath), text, "utf8");
    documents.push({
      docId: entry.doc_id,
      relationshipId: entry.relationship_id,
      manager: entry.manager,
      client: entry.client,
      manifestType: entry.document_type,
      title: entry.title_as_written,
      secFilingUrl: entry.sec_filing_url,
      secExhibitUrl: entry.exhibit_url,
      accession: entry.accession_number,
      filedOn: entry.filing_date,
      sha256: fileHash,
      textSha256: sha256(text),
      textChars: text.length,
      textPath,
    });
  }
  writeFileSync(join(ROOT, "data/documents.json"), `${JSON.stringify(documents, null, 2)}\n`, "utf8");
  const total = documents.reduce((sum, d) => sum + d.textChars, 0);
  console.log(`ingested ${documents.length} documents, ${total.toLocaleString()} characters of text`);
  for (const d of documents) console.log(`${d.docId.padEnd(6)} ${String(d.textChars).padStart(8)}  ${d.title.slice(0, 70)}`);
}

main();
