// Column shapes for the live preppy-crm-prod tables and read views.
// preppy_contacts_safe adds suppressed_codes and legacy_parity_active and
// strips first_touch_json.ops.internal_suppression_note.
// preppy_paid_attribution_export has no raw email or phone columns.

export const SAFE_CONTACT_COLUMNS = [
  "id",
  "kind",
  "display_name",
  "email_normalized",
  "phone_e164",
  "whatsapp_wa_id",
  "imessage_handle",
  "lang",
  "building_id",
  "unit_number",
  "is_existing_client",
  "membership_status",
  "jobber_client_id",
  "qbo_customer_id",
  "first_touch_json",
  "first_quote_request_id",
  "suppressed_at",
  "suppressed_reason",
  "created_at",
  "updated_at",
  "suppressed_codes",
  "legacy_parity_active",
] as const;

export const ATTRIBUTION_EXPORT_COLUMNS = [
  "order_id",
  "invoice_id",
  "gclid",
  "fbclid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "hashed_email",
  "hashed_email_meta",
  "hashed_phone",
  "hashed_phone_meta",
  "conversion_value",
  "currency",
  "conversion_time",
  "building_slug",
  "contact_kind",
  "service_line",
  "event_source",
  "data_manager_ready",
] as const;

export const INTERNAL_NOTE_KEY = "internal_suppression_note";

export type ContactKind =
  | "resident"
  | "property_manager"
  | "storefront"
  | "commercial"
  | "vendor"
  | "producer"
  | "other";

export type VendorStatus = "not_started" | "packet_sent" | "pending" | "approved" | "rejected" | "paused";

export type OutboxStatus =
  | "draft"
  | "preflight_failed"
  | "ready_for_joe"
  | "approved"
  | "sending"
  | "sent"
  | "failed"
  | "canceled";

export type MessageChannel =
  | "gmail"
  | "google_voice"
  | "whatsapp_business"
  | "imessage"
  | "whatsapp_personal_manual"
  | "web_form";

export type ParsedIntent =
  | "yes"
  | "member"
  | "photos"
  | "weekly"
  | "every_2_weeks"
  | "monthly"
  | "opt_out"
  | "which_unit"
  | "needs_human";

export type RevenueEventType =
  | "request_created"
  | "quote_sent"
  | "quote_approved"
  | "job_scheduled"
  | "visit_completed"
  | "invoice_issued"
  | "payment_received"
  | "refund";

export type ServiceLine = "balcony_glass" | "storefront" | "floor" | "other";

export type JsonObject = Record<string, unknown>;

export type SafeContact = {
  id: string;
  kind: string | null;
  display_name: string | null;
  email_normalized: string | null;
  phone_e164: string | null;
  whatsapp_wa_id: string | null;
  imessage_handle: string | null;
  lang: string | null;
  building_id: string | null;
  unit_number: string | null;
  is_existing_client: boolean | null;
  membership_status: string | null;
  jobber_client_id: string | null;
  qbo_customer_id: string | null;
  first_touch_json: JsonObject | null;
  first_quote_request_id: string | null;
  suppressed_at: string | null;
  suppressed_reason: string | null;
  created_at: string | null;
  updated_at: string | null;
  suppressed_codes: string[] | null;
  legacy_parity_active: boolean | null;
};

export type AttributionExportRow = {
  order_id: string | null;
  invoice_id: string | null;
  gclid: string | null;
  fbclid: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  hashed_email: string | null;
  hashed_email_meta: string | null;
  hashed_phone: string | null;
  hashed_phone_meta: string | null;
  conversion_value: number | null;
  currency: string | null;
  conversion_time: string | null;
  building_slug: string | null;
  contact_kind: string | null;
  service_line: string | null;
  event_source: string | null;
  data_manager_ready: boolean | null;
};

export type BuildingRow = {
  id: string;
  name: string;
  vendor_status: VendorStatus;
};

export type OutboxRow = {
  id: string;
  channel: string;
  recipient: string;
  sender: string | null;
  subject: string | null;
  body: string;
  attachments_json: unknown[];
  status: OutboxStatus;
  preflight_report_json: JsonObject | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  kind: string | null;
  contact_id: string | null;
  source_message_id: string | null;
  dedupe_key: string | null;
  send_after: string | null;
  approved_by: string | null;
  approved_at: string | null;
  approved_hash: string | null;
  sent_at: string | null;
  provider_message_id: string | null;
  last_error: string | null;
  /** Classifier intent and template identity. Absent on rows written before the column existed. */
  meta_json?: JsonObject | null;
};

export type MessageRow = {
  id: string;
  channel: MessageChannel;
  direction: "inbound" | "outbound";
  provider_message_id: string;
  thread_key: string | null;
  mailbox: string | null;
  contact_id: string | null;
  from_handle: string | null;
  to_handle: string | null;
  body_text: string | null;
  received_at: string;
  is_real_human: boolean | null;
  parsed_intent: ParsedIntent | null;
  parser_json: JsonObject | null;
  outbox_id: string | null;
  handled_at: string | null;
  created_at: string;
};

export type ComplianceRow = {
  id: string;
  item_type: string;
  subject: string;
  building_id: string | null;
  vendor_name: string | null;
  status: string;
  owner_agent: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type RevenueRow = {
  id: string;
  source: "jobber" | "qbo" | "manual";
  source_event_id: string;
  event_type: RevenueEventType;
  occurred_at: string;
  contact_id: string | null;
  building_id: string | null;
  service_line: ServiceLine | null;
  amount_usd: number | null;
  jobber_client_id: string | null;
  jobber_job_id: string | null;
  jobber_invoice_id: string | null;
  attribution_json: JsonObject | null;
};

export type DraftFeedbackAction = "approved" | "edited" | "rejected" | "returned";

export type RejectReason = "wrong_intent" | "wrong_price" | "tone" | "facts_wrong" | "not_needed" | "other";

export type EditType = "typo" | "tone" | "facts" | "price" | "length" | "rewrite";

export type DraftOutcomeKind = "replied" | "quote_started" | "booked" | "revenue";

export type DraftFeedbackInsert = {
  outbox_id: string;
  kind: string | null;
  action: DraftFeedbackAction;
  subject_changed: boolean;
  body_changed: boolean;
  original_body: string;
  final_body: string;
  diff: string;
  chars_added: number;
  chars_removed: number;
  intent: string | null;
  template_id: string | null;
  template_version: string | null;
  reject_reason: RejectReason | null;
  edit_type: EditType | null;
};

export type DraftFeedbackRow = DraftFeedbackInsert & {
  id: string;
  created_at: string;
};

/** Counts for the weekly summary. Bodies and diffs stay out of this shape. */
export type DraftFeedbackStat = {
  kind: string | null;
  action: DraftFeedbackAction;
  chars_added: number;
  chars_removed: number;
  created_at: string;
};

export type DraftOutcomeInsert = {
  outbox_id: string;
  outcome: DraftOutcomeKind;
  amount_cents: number | null;
  occurred_at: string;
  source: string;
};

export type DraftOutcomeRow = DraftOutcomeInsert & {
  id: string;
  created_at: string;
};

/** Counts for the weekly summary. No amount and no recipient. */
export type DraftOutcomeStat = {
  outbox_id: string;
  outcome: DraftOutcomeKind;
  occurred_at: string;
};

export type QuoteLeadRow = {
  id: string;
  created_at: string;
  contact_normalized: string | null;
  contact_value: string | null;
  contact_kind: string | null;
  lead_id: string | null;
};

export type JobberVisitRow = {
  id: string;
  created_at: string;
  client_id: string | null;
  email: string | null;
};

/** A booked visit the desk can remind Joe about. Ids and the visit time only. */
export type BookingVisitInsert = {
  dedupe_key: string;
  jobber_visit_id: string | null;
  jobber_job_id: string | null;
  contact_id: string | null;
  building_id: string | null;
  visit_on: string;
  slot_start: string | null;
  access_cleared: boolean;
};

export type BookingVisitRow = BookingVisitInsert & {
  id: string;
  created_at: string;
};

export type ContactWrite = {
  id?: string;
  kind: ContactKind;
  display_name?: string | null;
  email_normalized?: string | null;
  phone_e164?: string | null;
  lang?: "en" | "es";
  building_id?: string | null;
  unit_number?: string | null;
  is_existing_client?: boolean;
  jobber_client_id?: string | null;
  first_touch_json?: JsonObject | null;
  first_quote_request_id?: string | null;
  suppressed_at?: string | null;
  suppressed_reason?: string | null;
};
