// Confirmed widget bookings can create a Jobber job and a lead request.
// The switch defaults to off. A missing credential skips the write.

export type BookingWriteStatus = "ok" | "error" | "timeout";

export type JobberWriteEnv = {
  JOBBER_BOOKING_WRITE_ENABLED?: string;
  JOBBER_CLIENT_ID?: string;
  JOBBER_CLIENT_SECRET?: string;
  JOBBER_REFRESH_TOKEN?: string;
  JOBBER_API_VERSION?: string;
};

export type BookingWriteSource = {
  bookingId: string | null;
  status: BookingWriteStatus;
  building: string;
  unit: string;
  line: string;
  services: string;
  priceShown: string;
  slot: string;
  start: string;
  phone: string;
  email: string;
  name: string;
  notes: string;
  accessNotes: string;
  intro: boolean;
  leadId?: string | null;
  leadSource?: string | null;
  leadCampaign?: string | null;
};

export type JobberVisitWrite = {
  record: "job" | "lead";
  bookingId: string | null;
  building: string;
  unit: string;
  line: string;
  services: string;
  priceAsBooked: string;
  window: string;
  windowStart: string;
  phone: string;
  email: string;
  name: string;
  accessNotes: string;
  intro: boolean;
  leadId?: string | null;
  leadSource?: string | null;
  leadCampaign?: string | null;
};

export type JobberBookingWritePayload = {
  job: JobberVisitWrite;
  lead: JobberVisitWrite;
};

export type JobberBookingWriteClient = {
  write(payload: JobberBookingWritePayload): Promise<void>;
};

export type JobberWriteResult = "sent" | "failed";

function present(value: string | undefined): boolean {
  return !!value && value.trim().length > 0;
}

export function jobberBookingWriteReady(env: JobberWriteEnv): boolean {
  return (
    env.JOBBER_BOOKING_WRITE_ENABLED?.trim() === "true" &&
    present(env.JOBBER_CLIENT_ID) &&
    present(env.JOBBER_CLIENT_SECRET) &&
    present(env.JOBBER_REFRESH_TOKEN)
  );
}

function confirmed(status: BookingWriteStatus): boolean {
  switch (status) {
    case "ok":
      return true;
    case "error":
    case "timeout":
      return false;
    default: {
      const neverStatus: never = status;
      return neverStatus;
    }
  }
}

export function mapJobberBookingWrite(source: BookingWriteSource): JobberBookingWritePayload {
  const accessNotes = source.accessNotes.trim() ? source.accessNotes : source.notes;
  const shared = {
    bookingId: source.bookingId,
    building: source.building,
    unit: source.unit,
    line: source.line,
    services: source.services,
    priceAsBooked: source.priceShown,
    window: source.slot,
    windowStart: source.start,
    phone: source.phone,
    email: source.email,
    name: source.name,
    accessNotes,
    intro: source.intro,
    leadId: source.leadId ?? null,
    leadSource: source.leadSource ?? null,
    leadCampaign: source.leadCampaign ?? null,
  };
  return {
    job: { ...shared, record: "job" },
    lead: { ...shared, record: "lead" },
  };
}

function logWrite(
  log: (line: string) => void,
  bookingId: string | null,
  building: string,
  jobberWrite: JobberWriteResult
) {
  switch (jobberWrite) {
    case "sent":
    case "failed":
      log(JSON.stringify({ bookingId, building, jobberWrite }));
      return;
    default: {
      const neverResult: never = jobberWrite;
      log(JSON.stringify({ bookingId, building, jobberWrite: neverResult }));
    }
  }
}

export async function attemptConfirmedJobberWrite(
  source: BookingWriteSource,
  deps: {
    env: JobberWriteEnv;
    client?: JobberBookingWriteClient;
    log: (line: string) => void;
  }
): Promise<void> {
  if (!confirmed(source.status)) return;
  if (!jobberBookingWriteReady(deps.env)) return;
  if (!deps.client) return;
  try {
    await deps.client.write(mapJobberBookingWrite(source));
    logWrite(deps.log, source.bookingId, source.building, "sent");
  } catch {
    logWrite(deps.log, source.bookingId, source.building, "failed");
  }
}
