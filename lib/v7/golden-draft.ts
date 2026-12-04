import { coiFactsBody, draftTemplate, replyDraftBody, replyDraftBodyEs } from "./copy";
import { detectOptOut, isCoiIntake, parseReplyIntent } from "./gmail-reply-loop";
import { automatedSkipReason, detectInboundLang, isAngryOrDispute, isSpamOrPitch, withoutHistoricalPrices } from "./inbound-guard";
import { runPreflight } from "./preflight";

export type GoldenInbound = {
  subject: string;
  body: string;
  from?: string;
  headers?: Record<string, string>;
};

export type OfflineDraft = {
  intent: string;
  subject: string | null;
  body: string | null;
  preflight: "PASS" | "BLOCK";
  templateId: string | null;
  templateVersion: string | null;
};

/** Classifier plus draft builder with no network and no contact record. */
export function classifyAndDraftOffline(inbound: GoldenInbound): OfflineDraft {
  const skip = automatedSkipReason({
    from: inbound.from ?? "",
    subject: inbound.subject,
    headers: inbound.headers,
  });
  if (skip) return skipped(skip);
  if (isSpamOrPitch(inbound.subject, inbound.body)) return skipped("spam");
  if (detectOptOut(inbound.body).optOut) return skipped("opt_out");
  if (isAngryOrDispute(inbound.subject, inbound.body)) return skipped("needs_human");
  const lang = detectInboundLang(`${inbound.subject}\n${inbound.body}`);
  if (isCoiIntake(inbound.subject, inbound.body)) {
    const subject = "Certificate request";
    const body = withoutHistoricalPrices(coiFactsBody([], lang), inbound.body);
    const meta = draftTemplate("coi", lang, "coi_facts");
    return {
      intent: "coi",
      subject,
      body,
      preflight: runPreflight({ body, subject }).status,
      templateId: meta.template_id,
      templateVersion: meta.template_version,
    };
  }
  const intent = parseReplyIntent(inbound.body);
  const subject = "Preppy Services";
  const raw = lang === "es" ? replyDraftBodyEs(intent) : replyDraftBody(intent);
  const body = withoutHistoricalPrices(raw, inbound.body);
  const meta = draftTemplate(intent, lang, "reply");
  return {
    intent,
    subject,
    body,
    preflight: runPreflight({ body, subject }).status,
    templateId: meta.template_id,
    templateVersion: meta.template_version,
  };
}

function skipped(intent: string): OfflineDraft {
  return { intent, subject: null, body: null, preflight: "BLOCK", templateId: null, templateVersion: null };
}
