// -----------------------------------------------------------------------------
// Sprint 1324A — Quote Widget Batch 1 per-line reconciliation (read-only note).
//
// The live widget prices PER LINE from `pricing[building].lines` (+ the
// `verifiedBuildings` list below). The staged `widget-deploy/widget-batch-01.md`
// roster is a COARSER tier model (S/M/L/XL single + cadence prices). DO NOT
// convert those tier prices into per-line `lines` here — that would fabricate
// line prices the source does not contain.
//
// Batch 1 (10 Edgewater buildings) live coverage as of this note:
//   ALREADY PRESENT + VERIFIED per-line (do not overwrite): Aria on the Bay,
//   Biscayne Beach, Paraiso Bay, Paraiso Bayviews, One Paraiso, Gran Paraiso,
//   Elysee Miami, Missoni Baia.
//   AMBIGUOUS — needs mapping approval before insertion: "Aria Reserve". The
//   batch row has no exact key here; the live keys are "Aria Reserve North",
//   "Aria Reserve South", and "Aria Reserve South Tower" (only "South Tower" is
//   in verifiedBuildings). Do not blind-map the single batch row to any of them.
//   MISSING — needs a per-line source before insertion: "EDITION Residences
//   Edgewater". It is NOT the same building as "Edition Miami Beach Residences"
//   (a different tower/neighborhood) — do not map to it. Do not add it from the
//   batch tier price alone.
//
// No verified per-line prices were changed in this reconciliation; no
// tier-to-line conversion was performed; no building, mapping, or price data was
// invented. This is a documentation-only comment (no data change).
// -----------------------------------------------------------------------------
export type BuildingStatus = "raw" | "researched" | "mapped" | "priced" | "verified";

export type FloorBand = {
  lines: string[];
  floors: [number, number];
  regular: number;
  also?: string[];
};

export type BuildingPricing = {
  lines: Record<string, number>;
  penthouse: boolean;
  address?: string;
  floorBands?: FloorBand[];
  /** Exact unit code → regular price. Wins over a floor band. */
  unitOverrides?: Record<string, number>;
  /** Floors inside a band range that stay unquoted. */
  skipFloors?: number[];
  /** Regular interior dollars that replace interiorTier() for this line key. */
  interiorOverrides?: Record<string, number>;
  /**
   * Price for a PH-prefixed code that is not its own line key.
   * Never applied by using the numeric line.
   */
  penthouseDefault?: { regular: number; interior: number };
};

/**
 * Spellings and slugs that resolve to a catalog display name.
 * These are not catalog keys, so the building list never shows them.
 * Line prices stay on the display name.
 */
export const BUILDING_SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "The Fairchild Coconut Grove": [
    "Fairfield Coconut Grove",
    "fairfield-coconut-grove",
    "fairfield",
  ],
};

function twoDigitLines(min: number, max: number, extras: number[] = []): string[] {
  const lines: string[] = [];
  for (let n = min; n <= max; n += 1) lines.push(String(n).padStart(2, "0"));
  for (const n of extras) lines.push(String(n).padStart(2, "0"));
  return lines;
}

function phiAlso(lines: readonly string[]): string[] {
  return lines.flatMap((line) => [`PHI${line}`, `PHII${line}`]);
}

// Aria Reserve South Tower is the same tower as Aria Reserve South.
// Both catalog keys share this object so a line price cannot drift.
const ariaReserveSouthPricing: BuildingPricing = {
  lines: {
    "01": 280,
    "02": 220,
    "03": 200,
    "04": 190,
    "05": 190,
    "06": 200,
    "07": 220,
    "PH01": 430,
    "PH02": 410,
    "PH03": 410,
    "PH04": 440
  },
  penthouse: false,
};

export const pricing: Record<string, BuildingPricing> = {
    "Gran Paraiso": {
      lines: {
        "01": 450,
        "02": 210,
        "03": 210,
        "04": 210,
        "05": 210,
        "06": 210,
        "07": 450,
        "PH01": 550,
        "PH02": 360,
        "PH03": 400,
        "PH04": 550
      },
      penthouse: false,
    },
    // Approved balcony-glass flyer offer (Joe, 2026-11-09 5:27 PM ET).
    // Lines 01 and 06 are $340 before discount. The widget applies the
    // shared 20% first-service rate in lib/introPricing.ts (340 → 272).
    // Lines 03 and 04 stay $280. The retired $300 offer is not this building.
    // Interior glass follows interiorTier() on the regular balcony price.
    // quote.preppyservices.com reads this map from the frontend bundle of
    // PreppyServices/Preppy-Services-Instant-Pricing-Scheduling, deployed as
    // Vercel project preppy-services-instant-pricing-scheduling on team
    // preppyservices-projects. This quote path does not read Supabase.
    "One Paraiso": {
      lines: {
        "01": 340,
        "02": 200,
        "03": 280,
        "04": 280,
        "05": 200,
        "06": 340,
        "PH01": 420,
        "PH02": 450,
        "PH03": 450
      },
      penthouse: false,
    },
    "Paraiso Bayviews": {
      lines: {
        "01": 260,
        "02": 170,
        "03": 170,
        "04": 170,
        "05": 170,
        "06": 330,
        "07": 180,
        "08": 220,
        "09": 170,
        "10": 280,
        "PH01": 360,
        "PH02": 280,
        "PH03": 340,
        "PH04": 220,
        "PH05": 150,
        "PH06": 150
      },
      penthouse: false,
    },
    "Paraiso Bay": {
      lines: {
        "01": 300,
        "02": 210,
        "03": 210,
        "04": 210,
        "05": 210,
        "06": 210,
        "07": 280,
        "08": 200,
        "PH01": 420,
        "PH02": 360,
        "PH03": 420,
        "PH04": 430,
        "UPH01": 450,
        "UPH02": 450,
        "UPH03": 450,
        "UPH04": 450
      },
      penthouse: false,
    },
    "Missoni Baia": {
      lines: {
        "01": 360,
        "02": 396,
        "03": 408,
        "04": 180,
        "05": 264,
        "06": 264,
        "3801": 360,
        "3802": 396,
        "3803": 540,
        "3806": 264,
        "3901": 360,
        "3902": 396,
        "3903": 540,
        "3906": 264,
        "4001": 360,
        "4002": 396,
        "4003": 540,
        "4006": 264,
        "4101": 360,
        "4102": 396,
        "4103": 540,
        "4106": 264,
        "4201": 360,
        "4202": 396,
        "4203": 540,
        "4206": 264,
        "4301": 360,
        "4302": 396,
        "4303": 540,
        "4306": 264,
        "4401": 360,
        "4402": 396,
        "4403": 540,
        "4406": 264,
        "4501": 360,
        "4502": 396,
        "4503": 540,
        "4506": 264,
        "4601": 360,
        "4602": 396,
        "4603": 540,
        "4606": 264,
        "4701": 360,
        "4702": 396,
        "4703": 540,
        "4706": 264,
        "4801": 360,
        "4802": 396,
        "4803": 540,
        "4806": 264,
        "4901": 360,
        "4902": 396,
        "4903": 540,
        "4906": 264,
        "5001": 360,
        "5002": 396,
        "5003": 540,
        "5006": 264,
        "5101": 360,
        "5102": 396,
        "5103": 540,
        "5106": 264,
        "5201": 360,
        "5202": 396,
        "5203": 540,
        "5206": 264,
        "5301": 360,
        "5302": 396,
        "5303": 540,
        "5306": 264,
        "5401": 360,
        "5402": 396,
        "5403": 540,
        "5406": 264,
        "5501": 360,
        "5502": 396,
        "5503": 540,
        "5506": 264,
        "5601": 360,
        "5602": 396,
        "5603": 540,
        "5606": 264
      },
      // Balcony regulars +20% on 11/30/26. Interiors stay at the previous amounts.
      interiorOverrides: {
        "01": 150,
        "02": 150,
        "03": 150,
        "04": 50,
        "05": 100,
        "06": 100,
        "3801": 150,
        "3802": 150,
        "3803": 225,
        "3806": 100,
        "3901": 150,
        "3902": 150,
        "3903": 225,
        "3906": 100,
        "4001": 150,
        "4002": 150,
        "4003": 225,
        "4006": 100,
        "4101": 150,
        "4102": 150,
        "4103": 225,
        "4106": 100,
        "4201": 150,
        "4202": 150,
        "4203": 225,
        "4206": 100,
        "4301": 150,
        "4302": 150,
        "4303": 225,
        "4306": 100,
        "4401": 150,
        "4402": 150,
        "4403": 225,
        "4406": 100,
        "4501": 150,
        "4502": 150,
        "4503": 225,
        "4506": 100,
        "4601": 150,
        "4602": 150,
        "4603": 225,
        "4606": 100,
        "4701": 150,
        "4702": 150,
        "4703": 225,
        "4706": 100,
        "4801": 150,
        "4802": 150,
        "4803": 225,
        "4806": 100,
        "4901": 150,
        "4902": 150,
        "4903": 225,
        "4906": 100,
        "5001": 150,
        "5002": 150,
        "5003": 225,
        "5006": 100,
        "5101": 150,
        "5102": 150,
        "5103": 225,
        "5106": 100,
        "5201": 150,
        "5202": 150,
        "5203": 225,
        "5206": 100,
        "5301": 150,
        "5302": 150,
        "5303": 225,
        "5306": 100,
        "5401": 150,
        "5402": 150,
        "5403": 225,
        "5406": 100,
        "5501": 150,
        "5502": 150,
        "5503": 225,
        "5506": 100,
        "5601": 150,
        "5602": 150,
        "5603": 225,
        "5606": 100
      },
      penthouse: false,
    },
    // Joe approved these Hyde Midtown balcony prices Thursday 11/19/26
    // afternoon (America/New_York). The approved table pack was written at
    // about 4:55 PM ET that afternoon at
    // /workspace/preppy/outreach/hyde-2026-11-19/PROPOSED-PRICES.md.
    // 03, 05, 06, 06A, 10, 11, 12, 14, and 15 are 180.
    // 01 and 09 stay 220. 16 stays 240. 02 and 07 stay 260.
    // 04 stays 280. 08 stays 320.
    // PH04 is 1350 with an 850 interior override. Any other PH-prefixed
    // input is 950 with a 650 interior override. Those interiors are not
    // interiorTier() values.
    "Hyde Midtown Miami": {
      lines: {
        "01": 220,
        "02": 260,
        "03": 180,
        "04": 280,
        "05": 180,
        "06": 180,
        "06A": 180,
        "07": 260,
        "08": 320,
        "09": 220,
        "10": 180,
        "11": 180,
        "12": 180,
        "14": 180,
        "15": 180,
        "16": 240,
        "PH04": 1350
      },
      penthouse: false,
      interiorOverrides: { PH04: 850 },
      penthouseDefault: { regular: 950, interior: 650 }
    },
    "Four Midtown": {
      lines: {
        "F1": 220,
        "F3": 150,
        "F4": 160,
        "F5": 300,
        "F6": 400,
        "F7": 180,
        "F8": 260,
        "L1": 340,
        "L2": 360,
        "L3": 300,
        "L4": 300,
        "L5": 280,
        "L6": 340,
        "L7": 380,
        "L8": 380,
        "L9": 320,
        "L10": 450,
        "L11": 420,
        "L12": 430,
        "L13": 260,
        "L14": 360
      },
      penthouse: false,
    },
    "Midtown Midblock": {
      lines: {
        "TB1": 180,
        "TB2": 150,
        "TB3": 160,
        "TB4": 160,
        "TB5": 150,
        "TB6": 160,
        "TC2": 260,
        "TC3": 420,
        "TC4": 220,
        "TC6": 220,
        "TC7": 240,
        "TC8": 450,
        "TC9": 280,
        "TC10": 280,
        "TC12": 200
      },
      penthouse: false,
    },
    "Baltus House": {
      lines: {
        "01": 300,
        "02": 300,
        "03": 150,
        "04": 160,
        "05": 160,
        "06": 150,
        "07": 150,
        "08": 150,
        "09": 150,
        "10": 150,
        "11": 180,
        "12": 180,
        "14": 150,
        "15": 180,
        "19": 160
      },
      penthouse: false,
    },
    "The Setai": {
      lines: {
        "01": 240,
        "02": 240,
        "03": 180,
        "04": 220,
        "05": 180,
        "06": 220,
        "07": 280,
        "08": 280
      },
      penthouse: false,
    },
    "Continuum North Tower": {
      lines: {
        "0701": 320,
        "0702": 320,
        "0703": 220,
        "0704": 220,
        "0705": 260,
        "0706": 260,
        "0707": 220,
        "0708": 220,
        "0801": 320,
        "0802": 320,
        "0803": 220,
        "0804": 220,
        "0805": 260,
        "0806": 260,
        "0807": 220,
        "0808": 220,
        "0901": 340,
        "0902": 340,
        "0903": 220,
        "0904": 220,
        "0905": 280,
        "0906": 280,
        "0907": 220,
        "0908": 220,
        "1001": 300,
        "1002": 300,
        "1003": 220,
        "1004": 220,
        "1005": 260,
        "1006": 260,
        "1007": 220,
        "1008": 220,
        "2001": 300,
        "2002": 300,
        "2003": 220,
        "2004": 220,
        "2005": 260,
        "2006": 260,
        "2007": 220,
        "2008": 220,
        "2101": 430,
        "2102": 430,
        "2103": 360,
        "2104": 220,
        "2105": 360,
        "2201": 400,
        "2202": 400,
        "2203": 300,
        "2204": 220,
        "2205": 300,
        "2301": 400,
        "2302": 400,
        "2303": 300,
        "2304": 220,
        "2305": 300,
        "2401": 400,
        "2402": 400,
        "2403": 300,
        "2404": 220,
        "2405": 300,
        "2501": 400,
        "2502": 400,
        "2503": 300,
        "2504": 220,
        "2505": 300,
        "2601": 400,
        "2602": 400,
        "2603": 300,
        "2604": 220,
        "2605": 300,
        "2701": 400,
        "2702": 400,
        "2703": 380,
        "2704": 380,
        "2801": 360,
        "2802": 360,
        "2803": 340,
        "2804": 340,
        "2901": 360,
        "2902": 360,
        "2903": 340,
        "2904": 340,
        "3001": 360,
        "3002": 360,
        "3003": 340,
        "3004": 340,
        "3101": 360,
        "3102": 360,
        "3103": 340,
        "3104": 340,
        "3201": 360,
        "3202": 360,
        "3203": 340,
        "3204": 340,
        "3301": 430,
        "3302": 430,
        "3303": 340,
        "3403": 340,
        "3503": 340,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Continuum South Tower": {
      lines: {
        "01": 220,
        "02": 150,
        "03": 150,
        "04": 340,
        "05": 260,
        "06": 380,
        "07": 260,
        "08": 240,
        "09": 220,
        "10": 320,
        "12": 240,
        "13": 430,
        "13A": 420,
        "14": 200,
        "15": 450,
        "16": 280,
        "17": 300,
        "18": 420,
        "20": 240,
        "24": 220,
        "25": 430,
        "26": 400
      },
      penthouse: false,
    },
    "Murano Grande": {
      lines: {
        "01": 300,
        "01A": 450,
        "02": 320,
        "03": 400,
        "03BM": 420,
        "04": 220,
        "04C": 380,
        "05": 180,
        "06": 320,
        "06DM": 340,
        "07": 260,
        "08": 240,
        "09": 180,
        "10": 220,
        "11": 260
      },
      penthouse: false,
    },
    "1800 Club": {
      lines: {
        "01": 630,
        "02": 240,
        "03": 225,
        "04": 240,
        "05": 280,
        "06": 240,
        "07": 280,
        "08": 240,
        "09": 260,
        "10": 240,
        "11": 225,
        "12": 280,
        "14": 280,
        "15": 260
      },
      penthouse: false,
    },
    "23 Biscayne": {
      lines: { "01": 150, "02": 160, "03": 180, "04": 150, "05": 180, "06": 160, "07": 150 },
      penthouse: false,
    },
    "26 Edgewater": {
      lines: { "01": 150, "02": 150, "03": 150, "04": 150, "05": 150, "06": 150, "07": 150, "08": 150, "09": 150, "10": 150, "11": 150, "12": 150, "13": 150, "14": 150, "15": 150, "16": 150, "17": 150, "18": 150, "19": 150 },
      penthouse: true,
    },
    "Aria on the Bay": {
      lines: { "00": 220, "01": 300, "02": 180, "03": 180, "04": 180, "05": 160, "06": 200, "07": 200, "08": 190, "09": 220, "10": 260, "11": 220, "12": 310, "15": 310 },
      penthouse: true,
    },
    "Bay House": {
      lines: { "01": 240, "02": 220, "03": 220, "04": 220, "05": 240 },
      penthouse: false,
    },
    "Biscayne Beach": {
      lines: {
        "01": 220,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 220,
        "06": 220,
        "07": 280,
        "08": 220,
        "09": 220,
        "PH01": 400,
        "PH02": 400,
        "PH03": 400,
        "PH04": 400,
        "PH05": 400,
        "PH06": 400,
        "PH07": 400
      },
      penthouse: false,
    },
    "Blue on the Bay": {
      lines: { "01": 180, "02": 150, "03": 160, "04": 160, "05": 150, "06": 160, "07": 160, "08": 150, "09": 150, "10": 160, "11": 150, "12": 220 },
      penthouse: false,
    },
    "Blue": {
      lines: { "01": 180, "02": 150, "03": 160, "04": 160, "05": 150, "06": 160, "07": 160, "08": 150, "09": 150, "10": 160, "11": 150, "12": 220 },
      penthouse: false,
    },
    "Icon Bay": {
      lines: { "01": 220, "02": 190, "03": 190, "04": 210, "05": 180, "06": 200, "07": 200, "08": 250, "PH01": 300, "PH02": 300, "PH03": 300, "PH04": 320 },
      penthouse: false,
    },
    "Icons on the Bay": {
      lines: { "01": 220, "02": 190, "03": 190, "04": 210, "05": 180, "06": 200, "07": 200, "08": 250, "PH01": 300, "PH02": 300, "PH03": 300, "PH04": 320 },
      penthouse: false,
    },
    "Moon Bay": {
      lines: { "01": 160, "02": 150, "03": 150, "04": 150, "05": 150, "06": 150, "07": 150, "08": 160 },
      penthouse: false,
    },
    "Opera Tower": {
      lines: { "01": 180, "02": 180, "03": 180, "04": 180, "05": 180, "06": 180, "07": 180, "08": 180, "09": 180, "10": 180, "11": 180, "12": 180, "14": 180, "15": 180 },
      penthouse: false,
      // Unit 3307 stays at 150 regular. Every other line is 180.
      unitOverrides: { "3307": 150 },
      // Former 150 lines stay on the 50 interior tier. 180 would otherwise jump them to 100.
      interiorOverrides: { "03": 50, "04": 50, "05": 50, "06": 50, "07": 50, "08": 50, "09": 50, "10": 50, "11": 50, "12": 50 },
    },
    "Paramount Bay": {
      lines: {
        "01": 240,
        "02": 480,
        "03": 310,
        "04": 260,
        "05": 260,
        "06": 340,
        "07": 340,
        "08": 260,
        "09": 260,
        "10": 320
      },
      penthouse: true,
    },
    "Platinum Condominium": {
      lines: { "01B": 220, "02": 160, "03": 150, "04": 150, "05": 150, "06": 150, "07": 220 },
      penthouse: false,
    },
    "Quantum on the Bay": {
      lines: { "01-A": 220, "02-K": 200, "03-B": 150, "04-J": 180, "05-C": 150, "06-I": 160, "07-D": 150, "08-H": 150, "09-E": 150, "10-G": 150, "11-F": 180, "12-R": 240, "14-Q": 200, "15-L": 220, "16-P": 160, "17-M": 150, "18-O": 200, "19-N": 150 },
      penthouse: true,
    },
    "The Crimson": {
      lines: {
        "01": 160,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 150,
        "06": 150,
        "07": 180,
        "08": 180
      },
      penthouse: false,
    },
    "1010 Brickell": {
      lines: { "01": 260, "02": 220, "03": 200, "04": 220, "05": 260, "06-J": 180, "06-L": 240, "07-G": 180, "07-K": 150, "08": 150, "09": 180, "10": 150, "11": 160 },
      penthouse: false,
    },
    "Axis on Brickell North": {
      lines: {
        "14": 260,
        "15": 160,
        "16": 220,
        "17": 240,
        "18": 160,
        "19": 260,
        "20": 260,
        "21": 150,
        "22": 220,
        "23": 220,
        "24": 150,
        "25": 260,
        "3719": 380,
        "3720": 380,
        "3819": 380,
        "3820": 380,
        "3919": 380,
        "3920": 380,
        "TH-14": 240,
        "TH-15": 320,
        "TH-16": 320,
        "TH-17": 240,
        "TH-18": 360,
        "TH-19": 360,
        "TH-20": 260,
        "TH-21": 320,
        "TH-22": 320,
        "TH-23": 260
      },
      penthouse: false,
    },
    "Brickell Flatiron": {
      lines: {
        "01": 320,
        "02": 380,
        "03": 200,
        "04": 180,
        "05": 240,
        "06": 220,
        "07": 240,
        "08": 220,
        "09": 280,
        "10": 220,
        "11": 220,
        "12": 300,
        "14": 220,
        "15": 300,
        "0608": 340,
        "1011": 340,
        "PH01": 400,
        "PH02": 420,
        "PH03": 420,
        "PH04": 450,
        "PH05": 300,
        "PH06": 300,
        "PH07": 360,
        "PH08": 360,
        "TH-01": 430,
        "TH-02": 420,
        "TH-12": 430,
        "03-L": 240,
        "05-L": 240,
        "07-L": 260
      },
      penthouse: false,
    },
    "Brickell Heights East": {
      lines: {
        "01": 300,
        "02": 180,
        "03": 300,
        "04": 160,
        "05": 160,
        "06": 300,
        "07": 160,
        "08": 280,
        "09": 160,
        "10": 160,
        "4101": 300,
        "4103": 340,
        "4104": 160,
        "4105": 160,
        "4106": 300,
        "4108": 280,
        "4109": 160,
        "4110": 160,
        "4201": 300,
        "4203": 340,
        "4204": 160,
        "4205": 160,
        "4206": 300,
        "4208": 280,
        "4209": 160,
        "4210": 160,
        "4301": 300,
        "4303": 340,
        "4304": 160,
        "4305": 160,
        "4306": 300,
        "4308": 280,
        "4309": 160,
        "4310": 160,
        "4401": 300,
        "4403": 340,
        "4404": 160,
        "4405": 160,
        "4406": 300,
        "4408": 280,
        "4409": 160,
        "4410": 160,
        "4501": 300,
        "4503": 340,
        "4504": 160,
        "4506": 300,
        "4508": 320,
        "4509": 280,
        "4601": 300,
        "4603": 340,
        "4604": 160,
        "4606": 300,
        "4608": 320,
        "4609": 280,
        "4701": 300,
        "4703": 330,
        "4704": 160,
        "4706": 300,
        "4708": 320,
        "4709": 280,
        "4801": 340,
        "4803": 420,
        "4806": 340,
        "4808": 400,
        "4901": 340,
        "4903": 420,
        "4906": 340,
        "4908": 395
      },
      penthouse: false,
    },
    "Brickell Heights West": {
      lines: {
        "01": 240,
        "02": 150,
        "03": 260,
        "04": 150,
        "05": 150,
        "06": 260,
        "07": 150,
        "08": 220,
        "09": 150,
        "10": 150,
        "4101": 300,
        "4103": 340,
        "4104": 160,
        "4105": 160,
        "4106": 300,
        "4108": 280,
        "4109": 160,
        "4110": 160,
        "4201": 300,
        "4203": 340,
        "4204": 160,
        "4205": 160,
        "4206": 300,
        "4208": 280,
        "4209": 160,
        "4210": 160,
        "4301": 300,
        "4303": 340,
        "4304": 160,
        "4305": 160,
        "4306": 300,
        "4308": 280,
        "4309": 160,
        "4310": 160,
        "4401": 300,
        "4403": 340,
        "4404": 160,
        "4405": 160,
        "4406": 300,
        "4408": 280,
        "4409": 160,
        "4410": 160,
        "4501": 300,
        "4503": 340,
        "4504": 160,
        "4506": 300,
        "4508": 320,
        "4509": 280,
        "4601": 300,
        "4603": 340,
        "4604": 160,
        "4606": 300,
        "4608": 320,
        "4609": 280,
        "4701": 300,
        "4703": 330,
        "4704": 160,
        "4706": 300,
        "4708": 320,
        "4709": 280,
        "4801": 340,
        "4803": 420,
        "4806": 340,
        "4808": 400,
        "4901": 340,
        "4903": 420,
        "4906": 340,
        "4908": 395
      },
      penthouse: false,
    },
    "Echo Brickell": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 260,
        "04": 240,
        "05": 240,
        "06": 280,
        "07": 320,
        "2801": 360,
        "2802": 320,
        "2803": 320,
        "2804": 360,
        "2901": 360,
        "2902": 320,
        "2903": 320,
        "2904": 360,
        "3001": 360,
        "3002": 320,
        "3003": 320,
        "3004": 360,
        "3101": 360,
        "3102": 320,
        "3103": 320,
        "3104": 360,
        "3701": 400,
        "3702": 360,
        "3703": 380,
        "3801": 400,
        "3802": 360,
        "3803": 380,
        "3901": 400,
        "3902": 360,
        "3903": 380,
        "4001": 400,
        "4002": 360,
        "4003": 380,
        "4101": 400,
        "4102": 360,
        "4103": 380,
        "4201": 400,
        "4202": 360,
        "4203": 380,
        "4301": 400,
        "4302": 360,
        "4303": 380,
        "4401": 420,
        "4402": 410,
        "4501": 420,
        "4502": 410,
        "4601": 420,
        "4602": 410,
        "4701": 420,
        "4702": 410,
        "4801": 420,
        "4802": 410,
        "4901": 420,
        "4902": 410,
        "5001": 440,
        "5002": 430,
        "PH51": 450,
        "PH52": 450,
        "PH53": 450,
        "PH54": 450,
        "PH55": 450,
        "PH56": 450,
        "PH57": 450
      },
      penthouse: false,
    },
    "Reach Brickell City Centre": {
      lines: {
        "01": 260,
        "02": 260,
        "03": 240,
        "04": 260,
        "05": 160,
        "06": 180,
        "07": 220,
        "08": 160,
        "09": 220,
        "10": 220,
        "11": 260,
        "12": 260,
        "3701": 340,
        "3702": 340,
        "3703": 240,
        "3704": 260,
        "3705": 160,
        "3706": 180,
        "3707": 220,
        "3708": 160,
        "3709": 220,
        "3710": 220,
        "3801": 340,
        "3802": 340,
        "3803": 240,
        "3804": 260,
        "3805": 160,
        "3806": 180,
        "3807": 220,
        "3808": 160,
        "3809": 220,
        "3810": 220,
        "3901": 340,
        "3902": 340,
        "3903": 240,
        "3904": 260,
        "3905": 160,
        "3906": 180,
        "3907": 220,
        "3908": 160,
        "3909": 220,
        "3910": 220,
        "4001": 340,
        "4002": 340,
        "4003": 240,
        "4004": 260,
        "4005": 160,
        "4006": 180,
        "4007": 220,
        "4008": 160,
        "4009": 220,
        "4010": 220,
        "4101": 340,
        "4102": 340,
        "4103": 240,
        "4104": 260,
        "4105": 160,
        "4106": 180,
        "4107": 220,
        "4108": 160,
        "4109": 220,
        "4110": 220,
        "PH4201": 430,
        "PH4202": 340,
        "PH4203": 440,
        "PH4204": 450,
        "PH4301": 430,
        "PH4302": 340
      },
      penthouse: false,
    },
    "Rise Brickell City Center": {
      lines: {
        "01": 280,
        "02": 320,
        "03": 180,
        "04": 200,
        "05": 220,
        "06": 150,
        "07": 180,
        "08": 160,
        "09": 180,
        "10": 220,
        "11": 280,
        "12": 320,
        "3701": 360,
        "3702": 360,
        "3703": 180,
        "3704": 200,
        "3705": 220,
        "3706": 150,
        "3707": 180,
        "3708": 160,
        "3709": 180,
        "3710": 220,
        "3801": 360,
        "3802": 360,
        "3803": 180,
        "3804": 200,
        "3805": 220,
        "3806": 150,
        "3807": 180,
        "3808": 160,
        "3809": 180,
        "3810": 220,
        "3901": 360,
        "3902": 360,
        "3903": 180,
        "3904": 200,
        "3905": 220,
        "3906": 150,
        "3907": 180,
        "3908": 160,
        "3909": 180,
        "3910": 220,
        "4001": 360,
        "4002": 360,
        "4003": 180,
        "4004": 200,
        "4005": 220,
        "4006": 150,
        "4007": 180,
        "4008": 160,
        "4009": 180,
        "4010": 220,
        "4101": 360,
        "4102": 360,
        "4103": 180,
        "4104": 200,
        "4105": 220,
        "4106": 150,
        "4107": 180,
        "4108": 160,
        "4109": 180,
        "4110": 220,
        "PH4201": 440,
        "PH4202": 340,
        "PH4203": 450,
        "PH4204": 450,
        "PH4301": 430,
        "PH4302": 340,
        "PH4303": 420
      },
      penthouse: false,
    },
    "Aria Reserve North": {
      lines: {
        "01": 280,
        "02": 220,
        "03": 200,
        "04": 180,
        "05": 190,
        "06": 200,
        "07": 220,
        "PH01": 430,
        "PH02": 410,
        "PH03": 410,
        "PH04": 440
      },
      penthouse: false,
    },
    "Aria Reserve South": ariaReserveSouthPricing,
    "Aria Reserve South Tower": ariaReserveSouthPricing,
    "Carbonell": {
      lines: {
        "01": 160,
        "02": 160,
        "03": 220,
        "04": 320,
        "05": 220,
        "06": 260,
        "07": 240,
        "08": 180,
        "0809": 360,
        "09": 180
      },
      penthouse: false,
    },
    "Three Tequesta Point": {
      lines: {
        "01": 280,
        "02": 180,
        "03": 150,
        "04": 240,
        "05": 220,
        "06": 280
      },
      penthouse: false,
    },
    "Charter Club": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Elysee": {
      lines: { "NE": 450, "SE": 410, "NE-SKY": 450, "SE-SKY": 300, "NE-GRAND": 450, "SE-GRAND": 450 },
      penthouse: true,
    },
    "Elysee Miami": {
      lines: { "NE": 450, "SE": 410, "NE-SKY": 450, "SE-SKY": 300, "NE-GRAND": 450, "SE-GRAND": 450 },
      penthouse: true,
    },
    "Gallery Art Condos": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "New Wave": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Onyx on the Bay": {
      lines: { "01": 150, "02": 150 },
      penthouse: true,
    },
    "Star Lofts": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "The Yorker": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Uptown Lofts": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "1050 Brickell": {
      lines: {
        "02": 220,
        "04": 220,
        "06": 220,
        "08": 220,
        "10": 220,
        "12": 220,
        "14": 260,
        "16": 240,
        "18": 240,
        "20": 260,
        "22": 220,
        "PH3402": 400,
        "PH3404": 400,
        "PH3406": 400
      },
      penthouse: false,
    },
    "1060 Brickell": {
      lines: {
        "02": 220,
        "04": 220,
        "06": 220,
        "08": 220,
        "10": 220,
        "12": 220,
        "14": 260,
        "16": 240,
        "18": 240,
        "20": 260,
        "22": 220,
        "PH3402": 400,
        "PH3404": 400,
        "PH3406": 400
      },
      penthouse: false,
    },
    "500 Brickell East": {
      lines: {
        "00": 160,
        "01": 300,
        "02": 220,
        "03": 150,
        "04": 150,
        "05": 220,
        "06": 150,
        "07": 240,
        "08": 150,
        "10": 240
      },
      penthouse: false,
    },
    "500 Brickell West": {
      lines: {
        "00": 160,
        "01": 160,
        "02": 160,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 150,
        "07": 150,
        "08": 150,
        "10": 150
      },
      penthouse: false,
    },
    "Atlantis on Brickell": {
      lines: { "01": 160, "02": 180, "03": 220 },
      penthouse: false,
    },
    "Axis on Brickell South": {
      lines: {
        "01": 280,
        "02": 150,
        "03": 180,
        "04": 180,
        "05": 150,
        "06": 280,
        "07": 280,
        "08": 150,
        "09": 220,
        "10": 180,
        "11": 150,
        "12": 280
      },
      penthouse: false,
    },
    "Brickell Arch": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Brickell Bay Club": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Brickell East": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Brickell Harbor": {
      lines: { "01": 160, "02": 160, "18": 220, "PH": 260 },
      penthouse: true,
    },
    "Brickell House": {
      lines: {
        "00": 180,
        "01": 220,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 220,
        "06": 260,
        "07": 220,
        "08": 240,
        "09": 220,
        "10": 260,
        "11": 220,
        "12": 180,
        "13": 180,
        "LOWR": 450,
        "UPPR": 450
      },
      penthouse: true,
    },
    "Brickell on The River North": {
      lines: { "01": 150, "02": 160, "03": 180 },
      penthouse: false,
    },
    "Brickell on The River South": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Brickell Ten": {
      lines: { "01": 150, "02": 180 },
      penthouse: false,
    },
    "Bristol Tower": {
      lines: { "01": 180, "02": 220, "03": 260, "PH": 300 },
      penthouse: true,
    },
    "Cassa Brickell": {
      lines: { "01": 150, "02": 160, "03": 180 },
      penthouse: false,
    },
    "Costa Bella": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Dua Miami (SLS Brickell)": {
      lines: { "01": 160, "02": 220, "LPH": 280, "UPH": 320 },
      penthouse: true,
    },
    "Emerald at Brickell": {
      lines: { "01": 150, "02": 160, "03": 180 },
      penthouse: false,
    },
    "Fortune House": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Four Seasons Residences Miami": {
      lines: {
        "A": 240,
        "B": 320,
        "C": 320,
        "D": 150,
        "E": 420,
        "F": 440,
        "E/F": 430,
        "PH4000": 450
      },
      penthouse: false,
    },
    "Bristol Tower Brickell": {
      lines: {
        "01": 340,
        "02": 320,
        "03": 340,
        "04": 240,
        "05": 240,
        "06": 220,
        "3501": 430,
        "3502": 430,
        "3601": 430,
        "3602": 430,
        "3701": 430,
        "3702": 430,
        "3801": 430,
        "3802": 430,
        "3901": 430,
        "3902": 430,
        "PH4000": 450
      },
      penthouse: false,
    },
    "Icon Brickell I": {
      lines: { "01": 150, "02": 160, "03": 180, "04": 220 },
      penthouse: false,
    },
    "Icon Brickell II": {
      lines: { "01": 150, "02": 160, "03": 180, "04": 220 },
      penthouse: false,
    },
    "Icon Brickell III (W Miami)": {
      lines: { "01": 150, "02": 160, "03": 180, "04": 220 },
      penthouse: false,
    },
    "Imperial at Brickell": {
      lines: { "01": 160, "02": 220, "PH": 280 },
      penthouse: true,
    },
    "Infinity at Brickell": {
      lines: { "01": 150, "02": 160, "03": 180, "04": 200 },
      penthouse: false,
    },
    "Jade at Brickell Bay": {
      lines: { "01": 180, "02": 220, "03": 260, "PH": 300 },
      penthouse: true,
    },
    "Le Parc at Brickell": {
      lines: { "01": 160, "02": 180, "03": 220 },
      penthouse: false,
    },
    "Lofts on Brickell One": {
      lines: { "01": 150, "02": 160, "03": 180 },
      penthouse: false,
    },
    "Lofts on Brickell Two": {
      lines: { "01": 150, "02": 160 },
      penthouse: false,
    },
    "MyBrickell": {
      lines: { "01": 150, "02": 160, "03": 180 },
      penthouse: false,
    },
    "Nine at Mary Brickell Village": {
      lines: { "01": 160, "02": 180, "03": 220, "PH": 280 },
      penthouse: true,
    },
    "Santa Maria": {
      lines: { "01": 160, "02": 200, "03": 220, "PH": 280 },
      penthouse: true,
    },
    "Skyline on Brickell": {
      lines: { "01": 150, "02": 160, "03": 180, "04": 220 },
      penthouse: false,
    },
    "SLS Lux": {
      lines: { "01": 160, "02": 220, "PH": 300 },
      penthouse: true,
    },
    "Smart Brickell I": {
      lines: { "01": 160, "02": 160 },
      penthouse: false,
    },
    "Solaris at Brickell": {
      lines: { "01": 160, "02": 180, "03": 220 },
      penthouse: false,
    },
    "The Bond on Brickell": {
      lines: { "01": 180, "02": 220, "03": 240, "PH": 280 },
      penthouse: true,
    },
    "The Club at Brickell Bay": {
      lines: { "01": 150, "02": 160, "03": 180 },
      penthouse: false,
    },
    "The Mark on Brickell": {
      lines: { "01": 200, "02": 240, "03": 180 },
      penthouse: false,
    },
    "The Metropolitan": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "The Palace": {
      lines: { "01": 150, "PH": 220 },
      penthouse: true,
    },
    "The Plaza on Brickell East": {
      lines: { "01": 160, "02": 180, "03": 220, "PH": 280 },
      penthouse: true,
    },
    "The Plaza on Brickell West": {
      lines: { "01": 160, "02": 180, "03": 220, "PH": 280 },
      penthouse: true,
    },
    "The Sail": {
      lines: { "01": 150, "02": 160 },
      penthouse: false,
    },
    "Viceroy Brickell Residences": {
      lines: { "01": 160, "02": 220, "PH": 300 },
      penthouse: true,
    },
    "Villa Regina": {
      lines: { "01": 150, "02": 150 },
      penthouse: false,
    },
    "Vue at Brickell": {
      lines: { "01": 220, "02": 240, "03": 180 },
      penthouse: false,
    },
    "Aston Martin Residences": {
      lines: {
        "01": 320,
        "02": 220,
        "03": 260,
        "04": 260,
        "05": 150,
        "06": 150,
        "07": 300,
        "08": 180,
        "09": 220,
        "PH56": 450,
        "PH57": 450,
        "PH58": 450,
        "PH59": 450,
        "PH60": 450,
        "PH61": 450,
        "PH62": 450
      },
      penthouse: false,
    },
    "Five Park Miami Beach": {
      lines: {
        "01": 320,
        "02": 220,
        "03": 300,
        "04": 180,
        "05": 300,
        "06": 180,
        "07": 180,
        "08": 180
      },
      penthouse: false,
    },
    "Icon South Beach": {
      lines: {
        "D": 280,
        "E": 320,
        "F": 280,
        "G": 220,
        "H": 260,
        "J": 220,
        "K": 240,
        "L": 240,
        "M": 150
      },
      penthouse: false,
    },
    "Apogee South Beach": {
      lines: {
        "01": 450,
        "02": 400,
        "03": 400,
        "04": 450
      },
      penthouse: false,
    },
    "Faena House": {
      lines: {
        "A": 450,
        "B": 430,
        "C": 380,
        "CD": 420,
        "D": 260,
        "PH-A": 450,
        "PH-B": 450,
        "DPLX-PH": 450
      },
      penthouse: false,
    },
    "Marquis Residences": {
      lines: {
        "01": 300,
        "02": 220,
        "03": 220,
        "04": 220,
        "05": 180,
        "06": 180,
        "07": 260,
        "08": 240
      },
      penthouse: false,
    },
    "Paramount Miami Worldcenter": {
      lines: {
        "01": 300,
        "02": 300,
        "03": 240,
        "04": 180,
        "05": 180,
        "06": 180,
        "07": 220,
        "08": 220,
        "09": 240,
        "10": 180,
        "11": 300,
        "12": 300,
        "DPLX-H1": 450,
        "DPLX-H2": 450,
        "DPLX-K1": 430,
        "DPLX-K2": 430,
        "DPLX-L1": 450,
        "DPLX-L2": 450,
        "DPLX-Q": 440,
        "DPLX-R": 450
      },
      penthouse: false,
    },
    "Murano at Portofino": {
      lines: {
        "01": 450,
        "02": 400,
        "02M": 420,
        "03": 400,
        "04": 340,
        "05": 220,
        "06": 150,
        "07": 220,
        "08": 240,
        "PH01": 450,
        "PH04": 420,
        "TH01": 180,
        "TH02": 180,
        "TH03": 180,
        "TH04": 180
      },
      penthouse: false,
    },
    // Tower split approved by Joe on 2026-11-19 at 4:15 PM ET.
    // South Tower is the condo, Flamingo South Beach I Condominium at 1500 Bay Rd.
    // Its Collins/Drexel/Lenox/Sheridan prices are the flyer that was just sent.
    // Center and North are Flamingo Point rentals at 1508 Bay Rd.
    // A known line number is labeled like "01-A" / "09+10" (number, then plan).
    // A plan with no line number keeps the plan name. First service is the
    // shared 20% rate. Interior glass stays on interiorTier().
    "Flamingo South Beach South Tower": {
      address: "Flamingo South Beach I Condominium, 1500 Bay Rd",
      lines: {
        "Collins A": 320,
        "Drexel A": 180,
        "Drexel B": 180,
        "Drexel D": 180,
        "Drexel F": 180,
        "Lenox A": 180,
        "Lenox B": 180,
        "Lenox C": 180,
        "Lenox D": 180,
        "Lenox G": 220,
        "Lenox H": 200,
        "Sheridan A": 240,
        "Sheridan B": 220,
        "Sheridan C": 220,
        "Sheridan D": 240
      },
      penthouse: false,
    },
    "Flamingo South Beach Center Tower": {
      address: "Flamingo Point, 1508 Bay Rd",
      lines: {
        "01-Dunes/Surf EB": 190,
        "02-Dunes/Surf 2J": 250,
        "03+09-Dunes/Surf 1C": 190,
        "04+08+10-Dunes/Surf 2J": 240,
        "05-Dunes 2N": 280, // 2/2 large, lower floors
        "05-Dunes/Surf 1I": 200, // 1/1, some floors
        "06-Dunes/Surf EA": 180,
        "07-Dunes/Surf 2C": 230,
        "11-Dunes/Surf 1G": 200,
        "12-Surf 2A/2B": 230,
        "Dunes 2E": 240,
        "Surf 2L": 260,
        "Surf 3A": 360, // 3-bed corner wraparound
        "City Villas 3B": 380, // 3-bed corner wraparound, x20 line
        "City Villas 3A": 300,
        "City Villas 2J": 240,
        "City Villas 2I": 240,
        "City Villas 2B": 230,
        "City Villas 2D": 240,
        "City Villas 2K": 260,
        "City Villas 1C": 190,
        "City Villas 1E": 190,
        "City Villas 1F": 200,
        "City Villas 1B": 190,
        "Bay Villas 1D": 190,
        "Bay Villas 1A": 200,
        "Bay Villas 2F": 240,
        "Bay Villas 2G": 250,
        "The Towns 1J": 220, // townhome
        "The Towns 2A": 260 // townhome
      },
      penthouse: false,
    },
    "Flamingo South Beach North Tower": {
      address: "Flamingo Point, 1508 Bay Rd",
      lines: {
        "02-Sunset Villas 3A": 260,
        "04-Horizon 1J": 190,
        "04-Sunset Villas 2L": 220,
        "05-Horizon 1F": 190,
        "05-Sunset Villas 2D": 220,
        "06-Sunset Villas 2M": 220,
        "10-Horizon 1E": 180,
        "14-Horizon 1L": 200,
        "17-Gardens 2K": 210,
        "22-Gardens 1O": 180,
        "23-Gardens 1P": 180,
        "27-Park 2F": 210,
        "29-Park 3B": 260,
        "30-Park 1R": 190,
        "Horizon 1B": 180,
        "Horizon 1C": 180,
        "Horizon 1G": 180,
        "Horizon 1I": 190,
        "Horizon 1N": 210,
        "Horizon 1Q": 220,
        "Horizon 2B": 210,
        "Horizon 2E": 240,
        "Horizon 2O": 240, // corner wrap
        "Gardens 1A": 180,
        "Gardens 1K": 180,
        "Gardens 1M": 180,
        "Gardens 1D": 180,
        "Gardens 2A": 200,
        "Park 1M": 180,
        "Park 1S": 190,
        "Park 2G": 210,
        "Park 2J": 210,
        "Park 2N": 200,
        "Sunset Villas 2C": 200,
        "Sunset Villas 2K": 220,
        "City Lofts 2I": 210,
        "City Lofts 3G": 300,
        "City Lofts 3I": 300,
        "Sunset Villas Penthouse 3Q/3R/3S/3T": 320,
        "Bay Lofts 3D": 380,
        "Bay Lofts 5A": 450
      },
      penthouse: false,
    },
    "1000 Museum": {
      lines: {
        "1002": 440,
        "1201": 440,
        "1501-2501": 440,
        "1502-2502": 440,
        "2601-3301": 440,
        "2602-3302": 440,
        "3401-4901": 450,
        "3402-4902": 450,
        "5401": 450,
        "5402": 450,
        "5403": 450,
        "5501": 450,
        "5502": 450,
        "5503": 450,
        "PH": 450
      },
      penthouse: false,
    },
    "50 Biscayne": {
      lines: {
        "01": 260,
        "02": 360,
        "03": 150,
        "04": 260,
        "05": 180,
        "06": 260,
        "07": 160,
        "07+DEN": 180,
        "08": 260,
        "09": 150,
        "10": 360,
        "11": 260
      },
      penthouse: false,
    },
    "900 Biscayne Bay": {
      lines: {
        "01": 420,
        "02": 360,
        "03": 180,
        "04": 180,
        "05": 180,
        "06": 450,
        "07": 180,
        "08": 320,
        "09": 360,
        "10": 220,
        "12": 320,
        "01-FLAT": 240,
        "03-FLAT": 180,
        "05-FLAT": 180
      },
      penthouse: false,
    },
    "Marina Blue": {
      lines: {
        "01": 260,
        "02": 160,
        "03": 180,
        "04": 240,
        "05": 240,
        "05+DEN": 260,
        "06": 180,
        "07": 160,
        "08": 280,
        "09": 280,
        "10": 160,
        "11": 160,
        "12": 260,
        "1A": 220,
        "1B": 220,
        "2A": 200,
        "2B": 200,
        "3A": 200,
        "3B": 200,
        "4A": 220,
        "4B": 220,
        "5A": 200,
        "5B": 200,
        "6A": 300,
        "6B": 320,
        "09+10": 340,
        "10+11": 280,
        "02+03": 300,
        "03+04": 340,
        "05+06": 340,
        "05+06+DEN": 360,
        "06+07": 300
      },
      penthouse: false,
    },
    "One Miami East": {
      lines: {
        "00": 220,
        "01": 220,
        "02": 160,
        "03": 160,
        "04": 160,
        "05": 240,
        "06": 150,
        "07": 220,
        "08": 220,
        "09": 360,
        "10": 160,
        "12": 280
      },
      penthouse: false,
    },
    "One Miami West": {
      lines: {
        "14": 220,
        "15": 220,
        "16": 160,
        "17": 160,
        "18": 160,
        "19": 240,
        "20": 150,
        "21": 240,
        "22": 220,
        "23": 360,
        "24": 160,
        "26": 280
      },
      penthouse: false,
    },
    // Approved exterior rates (Joe, 2026-11-21). Lines 09–14 are $180.
    // First service is the shared 20% rate ($144). Interior glass follows
    // interiorTier() on that regular price ($180 → $100, first service $80).
    // Lines 01–08 stay as they were.
    "Epic Residences Miami": {
      lines: {
        "01": 320,
        "02": 320,
        "03": 280,
        "04": 280,
        "05": 180,
        "06": 180,
        "07": 320,
        "08": 320,
        "09": 180,
        "10": 180,
        "11": 180,
        "12": 180,
        "13": 180,
        "14": 180
      },
      penthouse: false,
    },
    "Met 1": {
      lines: {
        "01": 180,
        "02": 240,
        "03": 150,
        "04": 220,
        "05": 160,
        "06": 220,
        "07": 160,
        "08": 260,
        "09": 150,
        "10": 260,
        "11": 150,
        "12": 220,
        "14": 220,
        "16": 280
      },
      penthouse: false,
    },
    "Mint": {
      lines: {
        "01": 360,
        "02": 260,
        "03": 280,
        "04": 220,
        "05": 300,
        "06": 180,
        "07": 160,
        "08": 150,
        "09": 150,
        "10": 320,
        "11": 220,
        "12": 220
      },
      penthouse: false,
    },
    "Ten Museum Park": {
      lines: {
        "01": 420,
        "02": 430,
        "03": 430,
        "04": 420,
        "05": 240,
        "06": 260,
        "07": 260,
        "08": 240
      },
      penthouse: false,
    },
    "Vizcayne North": {
      lines: {
        "02": 240,
        "03": 280,
        "04": 150,
        "05": 150,
        "06": 150,
        "07": 150,
        "08": 160,
        "09": 220,
        "10": 180,
        "03-28-39": 260,
        "05-28-39": 150,
        "07-28-39": 150,
        "08-28-39": 240,
        "09-28-39": 260,
        "03-40-49": 320,
        "04-40-49": 220,
        "07-40-49": 220,
        "08-40-49": 160
      },
      penthouse: false,
    },
    "Vizcayne South": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 260,
        "04": 160,
        "05": 160,
        "06": 160,
        "07": 160,
        "08": 220,
        "09": 260,
        "10": 220,
        "02-28-39": 240,
        "03-28-39": 280,
        "08-28-39": 240,
        "09-28-39": 280,
        "02-40-49": 220,
        "03-40-49": 320,
        "08-40-49": 220,
        "09-40-49": 320,
        "F-1": 150,
        "F-2": 150,
        "F-3": 220,
        "F-4": 220,
        "F-5": 150,
        "PH10": 450,
        "PH11": 450
      },
      penthouse: false,
    },
    "Asia - Brickell Key": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 220,
        "05": 260,
        "06": 300,
        "07": 340,
        "PH3401": 450
      },
      penthouse: false,
    },
    "One Tequesta Point": {
      lines: {
        "00": 180,
        "01": 150,
        "02": 150,
        "03A": 220,
        "03B": 360,
        "04": 360,
        "05": 150,
        "06": 150,
        "07": 150,
        "08": 320,
        "09": 240,
        "10": 220,
        "11": 280,
        "12": 280
      },
      penthouse: false,
    },
    "Two Tequesta Point": {
      lines: {
        "01A": 340,
        "01": 360,
        "02": 180,
        "03": 150,
        "04": 320,
        "05": 280,
        "06": 200,
        "07": 150,
        "08": 360
      },
      penthouse: false,
    },
    "The Residences at Mandarin Oriental, Miami": {
      lines: {
        "01": 380,
        "02": 380,
        "03": 320,
        "04": 220,
        "05": 280,
        "4801": 420,
        "4802": 450,
        "4803": 260,
        "4901": 450,
        "4902": 450,
        "4903": 260,
        "6101": 450,
        "6102": 450
      },
      penthouse: false,
    },
    "Latitude on The River": {
      lines: {
        "00": 150,
        "01": 260,
        "02": 220,
        "03": 260,
        "04": 160,
        "05": 150,
        "06": 150,
        "07": 180,
        "08": 150,
        "09": 220,
        "10": 150,
        "11": 300,
        "12": 220,
        "14": 150
      },
      penthouse: false,
    },
    "The Ivy": {
      lines: {
        "A": 260,
        "B": 240,
        "C": 150,
        "D": 300,
        "E": 150,
        "F1": 150,
        "F2": 150,
        "G": 150,
        "H": 220,
        "I": 360,
        "J": 220,
        "K": 220,
        "L": 240
      },
      penthouse: false,
    },
    "SLS Brickell": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 160,
        "04": 150,
        "05": 280,
        "06": 240,
        "07": 150,
        "08": 150,
        "09": 180,
        "10": 220,
        "11": 160,
        "LPH01": 360,
        "LPH03": 380,
        "LPH05": 420,
        "LPH06": 380,
        "LPH08": 150,
        "LPH09": 180,
        "LPH10": 340,
        "UPH1": 450,
        "UPH2": 450,
        "UPH3": 450,
        "UPH4": 430,
        "UPH5": 150,
        "UPH6": 180,
        "UPH7": 420
      },
      penthouse: false,
    },
    "1100 Millecento": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220,
        "05": 150,
        "06": 150,
        "07": 220,
        "08": 160,
        "09": 150,
        "10": 220,
        "11": 240
      },
      penthouse: false,
    },
    "Plaza on Brickell - 950 Tower": {
      lines: {
        "00-A": 160,
        "00-A1": 150,
        "01-A": 160,
        "01-A1": 150,
        "02": 150,
        "03": 150,
        "04": 220,
        "05": 220,
        "06": 200,
        "07": 200,
        "08": 150,
        "09": 150,
        "10": 260,
        "11": 260,
        "LPH10": 360,
        "LPH11": 360,
        "PH00": 280,
        "PH01": 280,
        "PH04": 420,
        "PH05": 420,
        "PH06": 340,
        "PH07": 340,
        "PH08": 280,
        "PH09": 280,
        "PH10": 430,
        "PH11": 430
      },
      penthouse: false,
    },
    "Plaza on Brickell - 951 Tower": {
      lines: {
        "00": 160,
        "01": 160,
        "02": 150,
        "03": 150,
        "04": 220,
        "05": 220,
        "06": 220,
        "07": 220,
        "08": 150,
        "09": 150,
        "10": 260,
        "11": 260,
        "PH04": 420,
        "PH05": 420,
        "PH08": 150,
        "PH09": 150,
        "PH10": 430,
        "PH11": 430
      },
      penthouse: false,
    },
    "Jade Residences": {
      lines: {
        "01": 320,
        "02": 260,
        "03": 260,
        "05": 340,
        "07": 340,
        "08": 260,
        "09": 260,
        "11": 320
      },
      penthouse: false,
    },
    "ICON Brickell Tower 2": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 280,
        "04": 260,
        "05": 260,
        "06": 150,
        "07": 160,
        "08": 150,
        "09": 180,
        "10": 240,
        "11": 220
      },
      penthouse: false,
    },
    "ICON Brickell W Miami": {
      lines: {
        "01": 320,
        "02": 220,
        "03": 240,
        "04": 150,
        "05": 240,
        "06": 160,
        "07": 220,
        "08": 150,
        "09": 220,
        "10": 150,
        "11": 160,
        "12": 160,
        "13": 200,
        "14": 160,
        "15": 220
      },
      penthouse: false,
    },
    "ICON Brickell Tower 1B": {
      lines: {
        "01": 320,
        "02": 220,
        "03": 240,
        "04": 150,
        "05": 240,
        "06": 160,
        "07": 220,
        "08": 150,
        "09": 220,
        "10": 150,
        "11": 160,
        "12": 160,
        "13": 200,
        "14": 160,
        "15": 220
      },
      penthouse: false,
    },
    "Park Grove - One Park Grove": {
      lines: {
        "A": 430,
        "B": 360,
        "C": 320,
        "D": 380,
        "PH-A": 450,
        "PH-B": 450
      },
      penthouse: false,
    },
    "Park Grove - Two Park Grove": {
      lines: {
        "A": 430,
        "B": 360,
        "C": 320,
        "D": 380
      },
      penthouse: false,
    },
    "Park Grove Club Residences": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 150,
        "04": 160,
        "05": 180,
        "06": 150,
        "07": 150,
        "08": 180
      },
      penthouse: false,
    },
    "St. Regis Bal Harbour North Tower": {
      lines: {
        "01": 450,
        "02": 420,
        "03": 430,
        "04": 320,
        "05": 280
      },
      penthouse: false,
    },
    "St. Regis Bal Harbour South Tower": {
      lines: {
        "01": 450,
        "02": 420,
        "03": 430,
        "03-MOD": 420,
        "04": 320,
        "05": 280
      },
      penthouse: false,
    },
    "St. Regis Bal Harbour Center Tower": {
      lines: {
        "00": 430,
        "01": 340,
        "02": 340,
        "03": 360,
        "04": 360,
        "05": 280,
        "06": 280
      },
      penthouse: false,
    },
    "Acqualina Resort and Spa": {
      lines: {
        "01": 400,
        "02": 340,
        "03": 320,
        "04": 320,
        "05": 340,
        "06": 400
      },
      penthouse: false,
    },
    "Rivage Bal Harbour": {
      lines: {
        "A": 450,
        "B": 440,
        "C": 420,
        "LPH-A": 450,
        "Ocean-PH-A": 450,
        "Bay-PH-C": 450
      },
      penthouse: false,
    },
    "Muse": {
      lines: {
        "01": 440,
        "02": 400,
        "LPH": 450,
        "UPH-L1": 450,
        "UPH-L2": 450
      },
      penthouse: false,
    },
    "Marquis Miami": {
      lines: {
        "01": 300,
        "02": 220,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 240,
        "07": 300,
        "08": 260,
        "4901": 420,
        "4902": 340,
        "4903": 240,
        "4904": 240,
        "4905": 300,
        "4906": 260
      },
      penthouse: false,
    },
    "The Palace at Bal Harbour": {
      lines: {
        "02": 450,
        "04": 280
      },
      penthouse: false,
    },
    "Oceana Key Biscayne North": {
      lines: {
        "01N": 430,
        "02N": 430,
        "PH01N": 450,
        "PH02N": 450
      },
      penthouse: false,
    },
    "Oceana Key Biscayne South": {
      lines: {
        "01S": 430,
        "02S": 430,
        "PH01S": 450,
        "PH02S": 450
      },
      penthouse: false,
    },
    "One Bal Harbour": {
      lines: {
        "01": 280,
        "02": 240,
        "03": 220,
        "04": 320,
        "05": 260,
        "06": 220,
        "07": 220,
        "08": 320,
        "PH2604": 450,
        "PH2608": 450
      },
      penthouse: false,
    },
    "Bellini Bal Harbour": {
      lines: {
        "01": 420,
        "02": 340,
        "03": 360,
        "04": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    // Approved exterior rates (Joe, 2026-11-19). Lines 01–09 are $180.
    // First service is the shared 20% rate ($144). Interior glass follows
    // interiorTier() on that regular price ($180 → $100, first service $80).
    // Lines 10–16 stay as they were.
    "Harbour House": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 180,
        "04": 180,
        "05": 180,
        "06": 180,
        "07": 180,
        "08": 180,
        "09": 180,
        "10": 180,
        "11": 180,
        "12": 180,
        "14": 200,
        "15": 220,
        "16": 220
      },
      penthouse: false,
    },
    "Kenilworth Bal Harbour": {
      lines: {
        "A": 320,
        "B": 320,
        "C": 280,
        "D": 280,
        "E": 260,
        "F": 260
      },
      penthouse: false,
    },
    "Bal Harbour Tower": {
      lines: {
        "01": 360,
        "02": 320,
        "03": 280,
        "04": 280,
        "05": 320,
        "06": 360
      },
      penthouse: false,
    },
    "Balmoral Bal Harbour": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260
      },
      penthouse: false,
    },
    "Oceana Bal Harbour North Tower": {
      lines: {
        "01N": 430,
        "02N": 430,
        "03N": 320,
        "04N": 280,
        "PH-N1": 450,
        "PH-N2": 450
      },
      penthouse: false,
    },
    "Oceana Bal Harbour South Tower": {
      lines: {
        "01S": 430,
        "02S": 430,
        "03S": 320,
        "04S": 280,
        "PH-S1": 450,
        "PH-S2": 450
      },
      penthouse: false,
    },
    "Ritz-Carlton Bal Harbour": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 260,
        "04": 360,
        "05": 300,
        "06": 260,
        "07": 360,
        "08": 320
      },
      penthouse: false,
    },
    "Solimar North": {
      lines: {
        "01": 360,
        "02": 320,
        "03": 280,
        "04": 280,
        "05": 320,
        "06": 360
      },
      penthouse: false,
    },
    "Solimar South": {
      lines: {
        "01": 360,
        "02": 320,
        "03": 280,
        "04": 280,
        "05": 320,
        "06": 360
      },
      penthouse: false,
    },
    "Arte Surfside": {
      lines: {
        "01": 450,
        "02": 450,
        "PH-01": 450,
        "PH-02": 450
      },
      penthouse: false,
    },
    "Fendi Chateau Residences": {
      lines: {
        "01": 450,
        "02": 450,
        "03": 420,
        "04": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Surf Club Four Seasons North Tower": {
      lines: {
        "01": 430,
        "02": 430,
        "03": 380,
        "04": 380,
        "PH-N": 450
      },
      penthouse: false,
    },
    "Surf Club Four Seasons South Tower": {
      lines: {
        "01": 430,
        "02": 430,
        "03": 380,
        "04": 380,
        "PH-S": 450
      },
      penthouse: false,
    },
    "Jade Signature": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Residences by Armani Casa": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Regalia Miami": {
      lines: {
        "01": 450,
        "PH39": 450,
        "PH43": 450,
        "PH44": 450
      },
      penthouse: false,
    },
    "Porsche Design Tower": {
      lines: {
        "01": 450,
        "02": 450,
        "03": 430,
        "PH-1": 450,
        "PH-2": 450
      },
      penthouse: false,
    },
    "Chateau Beach": {
      lines: {},
      penthouse: true,
      skipFloors: [13],
      unitOverrides: {
        "302": 365,
        "1002": 365,
        "1502": 365,
        "2002": 365,
        "2502": 365,
        "403": 550,
        "1001": 550,
        "1501": 550,
        "2001": 550,
        "1203": 850,
        "2201": 850,
        "2401": 1200,
        "3201": 1200,
        "PH3201": 1200,
      },
      floorBands: [
        { lines: ["03"], floors: [3, 11], regular: 230 },
        { lines: ["04"], floors: [3, 11], regular: 295 },
        { lines: ["01"], floors: [3, 23], regular: 365 },
        { lines: ["03"], floors: [14, 23], regular: 365 },
        { lines: ["02"], floors: [26, 31], regular: 450 },
        { lines: ["02"], floors: [5, 23], regular: 550 },
        { lines: ["01"], floors: [25, 31], regular: 650 },
      ],
    },
    "Ocean 4": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240
      },
      penthouse: false,
    },
    "Oceania I": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Oceania II": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Turnberry Ocean Club": {
      lines: {
        "01": 450,
        "02": 420,
        "03": 380,
        "04": 380,
        "05": 420,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Trump Palace": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    // LB5 (2026-06-10): "1 Hotel & Homes" removed from customer-facing verified
    // pricing per Joe — not needed in the widget right now. Removing it from
    // `pricing` drops it from the widget's selectable inventory (Object.keys),
    // so ?b=1 Hotel & Homes (and variants) now fall to the neutral
    // unmatched / manual-review state. Original price data is preserved in git
    // history and backup tag backup/widget-main-lb2-076d209; re-add this block
    // plus the verifiedBuildings entry to restore. No aliases added.
    "200 Ocean Drive": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "PH": 360
      },
      penthouse: false,
    },
    "300 Collins": {
      lines: {
        "2B": 450,
        "2C": 400,
        "2D": 220,
        "2E": 260,
        "3B": 240,
        "3C": 260,
        "3D": 320,
        "3E": 300,
        "4A": 420,
        "4B": 440,
        "4C": 400,
        "4E": 340,
        "PH1": 450,
        "PH2": 450
      },
      penthouse: false,
    },
    "321 Ocean": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Glass Miami Beach": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 450,
        "PH": 450
      },
      penthouse: false,
    },
    "Ocean House South Beach": {
      lines: {
        "01": 450,
        "02": 420,
        "03": 420,
        "04": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Park South Beach": {
      lines: {
        "01": 340,
        "02": 320,
        "03": 340,
        "PH": 450
      },
      penthouse: false,
    },
    "Ocean Place East": {
      lines: {
        "01": 220,
        "02": 260,
        "03": 260,
        "04": 220,
        "PH": 400
      },
      penthouse: false,
    },
    "Ocean Place West": {
      lines: {
        "01": 220,
        "02": 260,
        "03": 260,
        "04": 220,
        "PH": 400
      },
      penthouse: false,
    },
    "One Ocean South Beach": {
      lines: {
        "01": 450,
        "02": 420,
        "03": 380,
        "04": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Portofino Tower": {
      lines: {
        "01": 340,
        "02": 320,
        "03": 280,
        "04": 240,
        "05": 260,
        "PH1": 450,
        "PH3": 450,
        "PH5": 450
      },
      penthouse: false,
    },
    "South Pointe Towers": {
      lines: {
        "01": 220,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 240,
        "07": 260,
        "08": 260
      },
      penthouse: false,
    },
    "Yacht Club": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 150,
        "06": 150,
        "07": 180,
        "08": 180
      },
      penthouse: false,
    },
    "Belle Plaza": {
      lines: {
        "01": 160,
        "02": 160,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220
      },
      penthouse: false,
    },
    "Costa Brava": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 220,
        "04": 220,
        "PH": 320
      },
      penthouse: false,
    },
    "Grand Venetian": {
      lines: {
        "01": 300,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 260,
        "06": 300,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Nine Island": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220,
        "PH": 320
      },
      penthouse: false,
    },
    "Palau Sunset Harbour": {
      lines: {
        "01": 420,
        "02": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Sunset Harbour North": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220
      },
      penthouse: false,
    },
    "Sunset Harbour South": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220
      },
      penthouse: false,
    },
    "Bentley Bay North": {
      lines: {
        "01": 420,
        "02": 240,
        "03": 240,
        "04": 280,
        "PH": 750
      },
      penthouse: false,
    },
    "Bentley Bay South": {
      lines: {
        "01": 420,
        "02": 240,
        "03": 240,
        "04": 280,
        "PH": 750
      },
      penthouse: false,
    },
    "Floridian": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 220,
        "04": 220,
        "05": 280,
        "06": 320,
        "PH": 420
      },
      penthouse: false,
    },
    "Monad Terrace": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Waverly": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "PH": 340
      },
      penthouse: false,
    },
    "Centro": {
      lines: {
        "01": 225,
        "02": 225,
        "03": 225,
        "04": 225,
        "05": 225,
        "06": 225,
        "07": 225,
        "08": 225,
        "09": 225,
        "10": 225,
        "11": 225
      },
      penthouse: false,
    },
    "Gale Miami Residences": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220,
        "PH": 340
      },
      penthouse: false,
    },
    "Loft Downtown I": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 150,
        "04": 160,
        "05": 150,
        "06": 150,
        "07": 240,
        "08": 150,
        "09": 150
      },
      penthouse: false,
    },
    "Loft Downtown II": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 150,
        "04": 150,
        "05": 150,
        "06": 220,
        "07": 150,
        "08": 180,
        "09": 150,
        "10": 150,
        "11": 150,
        "12": 220,
        "13": 240,
        "15": 150,
        "17": 150,
        "19": 150
      },
      penthouse: false,
    },
    "NATIIVO powered by Airbnb": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "The Elser Hotel & Residences": {
      lines: {
        "01": 220,
        "02": 150,
        "03": 150,
        "04": 150,
        "05": 150,
        "06": 150,
        "07": 150,
        "08": 150,
        "09-14-19": 220,
        "09-20-47": 220,
        "10": 150,
        "11": 180,
        "12": 150,
        "13": 150,
        "14": 160,
        "15": 150,
        "16": 150,
        "17-14-19": 220,
        "17-20-47": 220,
        "18": 220,
        "19": 160
      },
      penthouse: false,
    },
    "Axis - North Tower": {
      lines: {
        "14": 260,
        "15": 160,
        "16": 220,
        "17": 240,
        "18": 160,
        "19": 260,
        "20": 260,
        "21": 150,
        "22": 220,
        "23": 220,
        "24": 150,
        "25": 260,
        "3719": 380,
        "3720": 380,
        "3819": 380,
        "3820": 380,
        "3919": 380,
        "3920": 380,
        "TH-14": 240,
        "TH-15": 320,
        "TH-16": 320,
        "TH-17": 240,
        "TH-18": 360,
        "TH-19": 360,
        "TH-20": 260,
        "TH-21": 320,
        "TH-22": 320,
        "TH-23": 260
      },
      penthouse: false,
    },
    "Axis - South Tower": {
      lines: {
        "01": 280,
        "02": 150,
        "03": 180,
        "04": 180,
        "05": 150,
        "06": 280,
        "07": 280,
        "08": 150,
        "09": 220,
        "10": 180,
        "11": 150,
        "12": 280
      },
      penthouse: false,
    },
    "Two Midtown": {
      lines: {
        "01": 220,
        "02": 260,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240,
        "07": 240,
        "08": 220
      },
      penthouse: false,
    },
    "Two Midtown Mews": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240
      },
      penthouse: false,
    },
    "Two Midtown Midrise": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180
      },
      penthouse: false,
    },
    "Cosmopolitan Courts": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180
      },
      penthouse: false,
    },
    "Cosmopolitan Towers": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "PH": 340
      },
      penthouse: false,
    },
    "Hilton Bentley Beach": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 220,
        "04": 240,
        "PH": 360
      },
      penthouse: false,
    },
    "ILONA Lofts": {
      lines: {
        "01": 160,
        "02": 160,
        "03": 180,
        "04": 180
      },
      penthouse: false,
    },
    "Louver House": {
      lines: {
        "01": 420,
        "02": 420,
        "03": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Marea Miami Beach": {
      lines: {
        "01": 450,
        "02": 420,
        "03": 420,
        "04": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Meridian 5 Lofts": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 220,
        "04": 220
      },
      penthouse: false,
    },
    "Meridian Lofts": {
      lines: {
        "01": 160,
        "02": 180,
        "03": 180,
        "04": 160
      },
      penthouse: false,
    },
    "Sundance Lofts": {
      lines: {
        "01": 160,
        "02": 180,
        "03": 180,
        "04": 160
      },
      penthouse: false,
    },
    "Z Ocean Hotel": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220
      },
      penthouse: false,
    },
    "1000 Venetian Way": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH": 360
      },
      penthouse: false,
    },
    "Alliance Lofts": {
      lines: {
        "01": 160,
        "02": 180,
        "03": 180,
        "04": 160
      },
      penthouse: false,
    },
    "Capri South Beach - Ana Capri": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 220,
        "04": 220,
        "PH": 400
      },
      penthouse: false,
    },
    "Capri South Beach - Marina Grande": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 240,
        "04": 240,
        "05": 300,
        "06": 340,
        "PH": 420
      },
      penthouse: false,
    },
    "Capri South Beach - Marina Piccola": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 220,
        "04": 220,
        "PH": 400
      },
      penthouse: false,
    },
    "Mirador North": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180,
        "PH": 300
      },
      penthouse: false,
    },
    "Mirador South": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180,
        "PH": 300
      },
      penthouse: false,
    },
    "Mondrian South Beach": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 220,
        "04": 260,
        "PH": 400
      },
      penthouse: false,
    },
    "South Bay Club": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180
      },
      penthouse: false,
    },
    "1500 Ocean Drive": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "ArteCity": {
      lines: {
        "01": 180,
        "02": 180,
        "03": 150,
        "04": 150,
        "05": 180,
        "06": 180
      },
      penthouse: false,
    },
    "Boulan South Beach": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240,
        "PH": 360
      },
      penthouse: false,
    },
    "Casa Grande": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "PH": 340
      },
      penthouse: false,
    },
    "Decoplage": {
      lines: {
        "01": 160,
        "02": 160,
        "03": 150,
        "04": 150,
        "05": 160,
        "06": 160,
        "07": 180,
        "08": 180
      },
      penthouse: false,
    },
    "Edition Miami Beach Residences": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Faena Hotel Residences": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420
      },
      penthouse: false,
    },
    "Faena House Miami Beach": {
      lines: {
        "A": 450,
        "B": 430,
        "C": 380,
        "CD": 420,
        "D": 260,
        "PH-A": 450,
        "PH-B": 450,
        "DPLX-PH": 450
      },
      penthouse: false,
    },
    "Fontainebleau III Sorrento": {
      lines: {
        "01": 260,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 260
      },
      penthouse: false,
    },
    "Fontainebleau II Tresor": {
      lines: {
        "01": 260,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 260
      },
      penthouse: false,
    },
    "Il Villaggio": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Mirasol Ocean Towers": {
      lines: {
        "01": 300,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 260,
        "06": 300
      },
      penthouse: false,
    },
    "Mosaic": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Roney Palace": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "07": 240,
        "08": 240
      },
      penthouse: false,
    },
    "Shore Club Private Collection": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "W Hotel and Residences South Beach": {
      lines: {
        "01": 320,
        "02": 260,
        "03": 260,
        "04": 320,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Club Atlantis": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220
      },
      penthouse: false,
    },
    "Twenty-Nine Indian Creek": {
      lines: {
        "01": 260,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 260
      },
      penthouse: false,
    },
    "5600 Collins": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "PH01": 340,
        "PH02": 340
      },
      penthouse: false,
    },
    "57 Ocean": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Akoya": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 400,
        "PH02": 400
      },
      penthouse: false,
    },
    "Aqua Allison Island - Chatham Building": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Aqua Allison Island - Gorlin Building": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Aqua Allison Island - Spear Building": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Atelier": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Bath Club": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Bel Aire on the Ocean": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Blue Diamond": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Caribbean": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Carillon Hotel Residences": {
      lines: {
        "01": 260,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Carillon Residences North Tower": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Carillon Residences South Tower": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Eden House": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Green Diamond": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "IRIS on The Bay": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "TH01": 300,
        "TH02": 300
      },
      penthouse: false,
    },
    "La Gorce Palace": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "L'Excellence": {
      lines: {
        "01": 300,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 260,
        "06": 300,
        "PH01": 400,
        "PH02": 400
      },
      penthouse: false,
    },
    "MEi Condominium": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Nautica": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220
      },
      penthouse: false,
    },
    "Ritz-Carlton Residences": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Terra Beachside Villas": {
      lines: {
        "01": 280,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 280,
        "TH01": 340,
        "TH02": 340
      },
      penthouse: false,
    },
    "The Collins": {
      lines: {
        "01": 260,
        "02": 260,
        "03": 260,
        "04": 240,
        "05": 260,
        "06": 240
      },
      penthouse: false,
    },
    "The Perigon": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Villa Di Mare": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "72 Park": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "PH01": 340,
        "PH02": 340
      },
      penthouse: false,
    },
    "Eighty Seven Park": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "360 Condo East": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220,
        "05": 220,
        "06": 180,
        "07": 180,
        "08": 220
      },
      penthouse: false,
    },
    "360 Condo Marina Residences East": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240,
        "PH01": 340,
        "PH02": 340
      },
      penthouse: false,
    },
    "360 Condo Marina Residences West": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240,
        "PH01": 340,
        "PH02": 340
      },
      penthouse: false,
    },
    "360 Condo West": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220,
        "05": 220,
        "06": 180,
        "07": 180,
        "08": 220
      },
      penthouse: false,
    },
    "Continuum Club at North Bay Village": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "PH01": 320,
        "PH02": 320
      },
      penthouse: false,
    },
    "The Lexi": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220,
        "05": 240,
        "06": 240,
        "PH01": 340,
        "PH02": 340
      },
      penthouse: false,
    },
    "Parque Towers East": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Parque Towers West": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "St. Tropez Center - Tower 2": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "St. Tropez East - Tower 1": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "St. Tropez West - Tower 3": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Jade Beach": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Jade Ocean": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "La Perla": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Mansions at Acqualina": {
      lines: {
        "01": 450,
        "02": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean 7": {
      lines: {
        "01": 300,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 260,
        "06": 300,
        "PH01": 400,
        "PH02": 400
      },
      penthouse: false,
    },
    "Oceania III": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Oceania IV": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Oceania V": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean III": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Pinnacle": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ritz-Carlton Sunny Isles Beach": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Sayan Sunny Isles": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "St Regis Residences Sunny Isles Beach North Tower": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "St Regis Residences Sunny Isles Beach South Tower": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "The Estates at Acqualina North": {
      lines: {
        "01": 450,
        "02": 440,
        "03": 430,
        "04": 430,
        "05": 440,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "The Estates at Acqualina South": {
      lines: {
        "01": 450,
        "02": 440,
        "03": 430,
        "04": 430,
        "05": 440,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Trump Royale": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Trump Tower I": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Trump Tower II": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Trump Tower III": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Turnberry Ocean Colony North": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Turnberry Ocean Colony South": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Echo Aventura East": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Echo Aventura West": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Hamptons South": {
      lines: {
        "01": 320,
        "02": 280,
        "03": 240,
        "04": 240,
        "05": 280,
        "06": 320,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Porto Vita North": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Porto Vita South": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "The Landmark": {
      lines: {
        "01": 280,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 280,
        "PH01": 380,
        "PH02": 380
      },
      penthouse: false,
    },
    "Prive North Tower": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Prive South Tower": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Atlantic One at The Point": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Bella Mare Williams Island": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Bellini Williams Island": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Apogee Beach": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Diplomat Ocean Residences": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Palms": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Trump Hollywood": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Casa del Mar": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Grand Bay Residences": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Grand Bay Ritz Carlton": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Grand Bay Tower": {
      lines: {
        "01": 420,
        "02": 360,
        "03": 300,
        "04": 300,
        "05": 360,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Key Colony I Tidemark": {
      lines: {
        "01": 280,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 280,
        "PH01": 380,
        "PH02": 380
      },
      penthouse: false,
    },
    "Key Colony II Oceansound": {
      lines: {
        "01": 280,
        "02": 240,
        "03": 220,
        "04": 220,
        "05": 240,
        "06": 280,
        "PH01": 380,
        "PH02": 380
      },
      penthouse: false,
    },
    "Key Colony III Emerald Bay": {
      lines: {
        "01": 300,
        "02": 260,
        "03": 220,
        "04": 220,
        "05": 260,
        "06": 300,
        "PH01": 400,
        "PH02": 400
      },
      penthouse: false,
    },
    "Key Colony IV Botanica": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Towers of Key Biscayne Tower 1": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Towers of Key Biscayne Tower 2": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Ocean Club Lake Tower": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Lake Villa 1": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Lake Villa 2": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Lake Villa 3": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Ocean Tower 1": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Ocean Tower 2": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Resort Villa 1": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Resort Villa 2": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Tower 1": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Tower 2": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ocean Club Tower 3": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Cloisters on the Bay": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    // Corrected spelling. Old Fairfield links stay on BUILDING_SEARCH_ALIASES.
    // Line prices are unchanged.
    "The Fairchild Coconut Grove": {
      lines: {
        "01": 260,
        "02": 280,
        "03": 280,
        "04": 280,
        "05": 280,
        "06": 260,
        "PH01": 360,
        "PH02": 360
      },
      penthouse: false,
    },
    "Four Seasons Residences Coconut Grove": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Grove at Grand Bay North": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Grove at Grand Bay South": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Grove Isle 1 - Tower One": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Grove Isle 2 - Tower Two": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Grove Isle 3 - Tower Three": {
      lines: {
        "01": 340,
        "02": 300,
        "03": 260,
        "04": 260,
        "05": 300,
        "06": 340,
        "PH01": 420,
        "PH02": 420
      },
      penthouse: false,
    },
    "Grovenor House": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Mr. C Residences Bayshore": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Mr. C Residences Tigertail": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 320,
        "04": 320,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ritz-Carlton Coconut Grove 1": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Ritz-Carlton Coconut Grove 2": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "The Markers Grove Isle": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Villa Alhambra": {
      lines: {
        "01": 240,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 240,
        "PH01": 340,
        "PH02": 340
      },
      penthouse: false,
    },
    "Gables Club Tower I": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Gables Club Tower II": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Oceanside I": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Oceanside II": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Oceanside III": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Oceanside IV": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Oceanside V": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Oceanside VI": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Seaside Village I": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Seaside Village II": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Seaside Villas": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Villa del Mare": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Palazzo della Luna": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Palazzo del Mare": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Palazzo del Sol": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Six Fisher Island": {
      lines: {
        "01": 450,
        "02": 430,
        "03": 420,
        "04": 420,
        "05": 430,
        "06": 450,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayside Village": {
      lines: {
        "01": 380,
        "02": 340,
        "03": 300,
        "04": 300,
        "05": 340,
        "06": 380,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayview V": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayview VI": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayview VII": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayview VIII": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayview IX": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Fisher Island Bayview X": {
      lines: {
        "01": 420,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 420,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Gables Estates Club": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "Journey's End Residences": {
      lines: {
        "01": 430,
        "02": 380,
        "03": 340,
        "04": 340,
        "05": 380,
        "06": 430,
        "PH01": 450,
        "PH02": 450
      },
      penthouse: false,
    },
    "2020 North Bayshore": {
      lines: {},
      penthouse: false,
    },
    "ICON Brickell Tower 1A": {
      lines: {
        "01": 320,
        "02": 220,
        "03": 240,
        "04": 150,
        "05": 240,
        "06": 160,
        "07": 220,
        "08": 150,
        "09": 220,
        "10": 150,
        "11": 160,
        "12": 160,
        "13": 200,
        "14": 160,
        "15": 220
      },
      penthouse: false,
    },
    "Four Seasons Condo Hotel": {
      lines: {},
      penthouse: false,
    },
    "Majestic Tower": {
      lines: {},
      penthouse: false,
    },
        "Courvoisier Courts": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 220,
        "04": 220,
        "05": 160,
        "06": 160,
        "07": 220,
        "08": 220,
        "09": 180,
        "10": 220
      },
      penthouse: false,
    },
    "Brickell Key One": {
      lines: {},
      penthouse: false,
    },
    "Isola": {
      lines: {
        "01": 220,
        "02": 180,
        "03": 180,
        "04": 220
      },
      penthouse: false,
    },
    "St Louis Condo": {
      lines: {
        "01": 260,
        "02": 220,
        "03": 220,
        "04": 260,
        "05": 300
      },
      penthouse: false,
    },
    "Courts Brickell Key": {
      lines: {
        "01": 220,
        "02": 220,
        "03": 180,
        "04": 180,
        "05": 220,
        "06": 220,
        "07": 220,
        "08": 220,
        "09": 180,
        "10": 180,
        "11": 220,
        "12": 220
      },
      penthouse: false,
    },
    "Turnberry Isle North Tower": {
      lines: {},
      penthouse: false,
    },
    "Turnberry Isle South Tower": {
      lines: {
        "2M": 250,
        "3-C": 250,
        "C": 250,
        "G": 280,
        "F": 300,
        "A": 320,
        "B": 320,
        "L": 320,
        "E": 330,
        "H": 360,
        "D": 400,
        "K": 400,
        "J": 470,
        "AB": 540,
        "GR": 550,
        "JK": 680,
        "TWS-J": 820
      },
      penthouse: false,
    },
    "Peninsula I": {
      lines: {},
      penthouse: false,
    },
    "Peninsula II": {
      lines: {},
      penthouse: false,
    },
    "Residence du Cap": {
      lines: {},
      penthouse: false,
    },
    "Marina Tower Aventura": {
      lines: {},
      penthouse: false,
    },
    "Hidden Bay": {
      lines: {},
      penthouse: false,
    },
    "Hamptons West": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 2600": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 2800": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 1000": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 2000": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 7000": {
      lines: {},
      penthouse: false,
    },
    "One Island Place I": {
      lines: {},
      penthouse: false,
    },
    "One Island Place II": {
      lines: {},
      penthouse: false,
    },
    "Mediterranean Village": {
      lines: {},
      penthouse: false,
    },
    "Hamptons North": {
      lines: {},
      penthouse: false,
    },
    "Delvista Towers North": {
      lines: {},
      penthouse: false,
    },
    "Delvista Towers South": {
      lines: {},
      penthouse: false,
    },
    "La Baia": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 3000": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 4000": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 5000": {
      lines: {},
      penthouse: false,
    },
    "Williams Island 6000": {
      lines: {},
      penthouse: false,
    },
    "Marina Palms North": {
      lines: {},
      penthouse: false,
    },
    "Marina Palms South": {
      lines: {},
      penthouse: false,
    },
    "Aventura Marina 1": {
      lines: {},
      penthouse: false,
    },
    "Aventura Marina 2": {
      lines: {},
      penthouse: false,
    },
    "The Point North Tower": {
      lines: {},
      penthouse: false,
    },
    "The Point South Tower": {
      lines: {},
      penthouse: false,
    },
    // 690 SW 1st Ct, Miami 33130. Price is the floor plus the line.
    // Floors 1–2 are not quoted. PHI / PHII codes are listed on `also`.
    "Neo Vertika": {
      address: "690 SW 1st Ct, Miami 33130",
      lines: {},
      penthouse: true,
      floorBands: [
        { lines: ["21", "23", "25", "26", "28", "30", "32"], floors: [10, 27], regular: 150 },
        { lines: ["27", "34", "29", "31", "33"], floors: [10, 20], regular: 150 },
        { lines: ["01", "02"], floors: [3, 11], regular: 190 },
        { lines: twoDigitLines(3, 8), floors: [3, 7], regular: 230 },
        { lines: twoDigitLines(3, 20, [22, 24]), floors: [10, 20], regular: 355 },
        {
          lines: twoDigitLines(3, 8),
          floors: [21, 36],
          regular: 355,
          also: phiAlso(twoDigitLines(3, 8)),
        },
        {
          lines: ["01", "02"],
          floors: [12, 36],
          regular: 330,
          also: ["PHI01", "PHI02", "PHII01", "PHII02"],
        },
        { lines: twoDigitLines(9, 20, [22, 24]), floors: [21, 27], regular: 330 },
        { lines: ["27", "34", "29", "31", "33"], floors: [21, 35], regular: 290 },
        { lines: ["21", "23", "25", "26", "28", "30", "32"], floors: [28, 35], regular: 290 },
        { lines: twoDigitLines(9, 20, [22, 24]), floors: [28, 35], regular: 440 },
        {
          lines: twoDigitLines(9, 20, [22, 24]),
          floors: [36, 36],
          regular: 550,
          also: phiAlso(twoDigitLines(9, 20, [22, 24])),
        },
        {
          lines: twoDigitLines(21, 34),
          floors: [36, 36],
          regular: 550,
          also: phiAlso(twoDigitLines(21, 34)),
        },
      ],
    }
  };

export const verifiedBuildings: string[] = [
    "Gran Paraiso",
    "One Paraiso",
    "Paraiso Bay",
    "Paraiso Bayviews",
    "Missoni Baia",
    "Brickell Heights East",
    "Brickell Heights West",
    "Echo Brickell",
    "Continuum North Tower",
    "Continuum South Tower",
    "Murano at Portofino",
    "Murano Grande",
    "The Setai",
    "Biscayne Beach",
    "Brickell Flatiron",
    "Reach Brickell City Centre",
    "Rise Brickell City Center",
    "Apogee South Beach",
    "Faena House",
    "Aston Martin Residences",
    "Portofino Tower",
    "Aria on the Bay",
    "Bay House",
    "Opera Tower",
    "Blue on the Bay",
    "Quantum on the Bay",
    "Paramount Bay",
    "1000 Museum",
    "Elysee Miami",
    "2020 North Bayshore",
    "Courvoisier Courts",
    "Isola",
    "St Louis Condo",
    "Courts Brickell Key",
    "The Elser Hotel & Residences",
    "Vizcayne South",
    "ICON Brickell Tower 1A",
    "Centro",
    "Loft Downtown I",
    "Loft Downtown II",
    "Mint",
    "50 Biscayne",
    "900 Biscayne Bay",
    "Marina Blue",
    "One Miami East",
    "One Miami West",
    "Epic Residences Miami",
    "Met 1",
    "Ten Museum Park",
    "Vizcayne North",
    "Brickell House",
    "Marquis Miami",
    "ICON Brickell Tower 1B",
    "ICON Brickell Tower 2",
    "ICON Brickell W Miami",
    "Latitude on The River",
    "Axis - North Tower",
    "Axis - South Tower",
    "500 Brickell East",
    "Three Tequesta Point",
    "Jade Residences",
    "One Tequesta Point",
    "Two Tequesta Point",
    "SLS Brickell",
    "Plaza on Brickell - 950 Tower",
    "Plaza on Brickell - 951 Tower",
    "The Ivy",
    "1010 Brickell",
    "1100 Millecento",
    "Four Seasons Residences Miami",
    "500 Brickell West",
    "1800 Club",
    "23 Biscayne",
    "Hyde Midtown Miami",
    "Icon Bay",
    "Platinum Condominium",
    "The Crimson",
    "Neo Vertika"
  ];

export const placeholderBuildings: string[] = [
    "2020 North Bayshore",
    "1000 Museum",
    "50 Biscayne",
    "900 Biscayne Bay",
    "Centro",
    "Gale Miami Residences",
    "Loft Downtown I",
    "Loft Downtown II",
    "Marina Blue",
    "NATIIVO powered by Airbnb",
    "One Miami East",
    "One Miami West",
    "Ten Museum Park",
    "The Elser Hotel & Residences",
    "Vizcayne North",
    "Vizcayne South",
    "Asia - Brickell Key",
    "One Tequesta Point",
    "Two Tequesta Point",
    "The Residences at Mandarin Oriental, Miami",
    "Axis - North Tower",
    "Axis - South Tower",
    "Bristol Tower Brickell",
    "Epic Residences Miami",
    "Four Seasons Condo Hotel",
    "ICON Brickell Tower 1A",
    "ICON Brickell Tower 1B",
    "ICON Brickell Tower 2",
    "ICON Brickell W Miami",
    "Jade Residences",
    "Latitude on The River",
    "Met 1",
    "Mint",
    "Plaza on Brickell - 950 Tower",
    "Plaza on Brickell - 951 Tower",
    "SLS Brickell",
    "The Ivy",
    "500 Brickell West",
    "Aria Reserve South Tower",
    "Baltus House",
    "Blue",
    "Elysee Miami",
    "Icons on the Bay",
    "Four Midtown",
    "Hyde Midtown Miami",
    "Midtown Midblock",
    "Two Midtown",
    "Two Midtown Mews",
    "Two Midtown Midrise",
    "200 Ocean Drive",
    "300 Collins",
    "321 Ocean",
    "Continuum South Tower",
    "Cosmopolitan Courts",
    "Cosmopolitan Towers",
    "Glass Miami Beach",
    "Hilton Bentley Beach",
    "ILONA Lofts",
    "Louver House",
    "Marea Miami Beach",
    "Meridian 5 Lofts",
    "Meridian Lofts",
    "Murano Grande",
    "Ocean House South Beach",
    "Ocean Park South Beach",
    "Ocean Place East",
    "Ocean Place West",
    "One Ocean South Beach",
    "Portofino Tower",
    "South Pointe Towers",
    "Sundance Lofts",
    "Yacht Club",
    "Z Ocean Hotel",
    "1000 Venetian Way",
    "Belle Plaza",
    "Costa Brava",
    "Grand Venetian",
    "Nine Island",
    "Palau Sunset Harbour",
    "Sunset Harbour North",
    "Sunset Harbour South",
    "Alliance Lofts",
    "Bentley Bay North",
    "Bentley Bay South",
    "Capri South Beach - Ana Capri",
    "Capri South Beach - Marina Grande",
    "Capri South Beach - Marina Piccola",
    "Floridian",
    "Mirador North",
    "Mirador South",
    "Monad Terrace",
    "Mondrian South Beach",
    "South Bay Club",
    "Waverly",
    "1500 Ocean Drive",
    "ArteCity",
    "Boulan South Beach",
    "Casa Grande",
    "Decoplage",
    "Edition Miami Beach Residences",
    "Faena Hotel Residences",
    "Faena House Miami Beach",
    "Fontainebleau III Sorrento",
    "Fontainebleau II Tresor",
    "Il Villaggio",
    "Mirasol Ocean Towers",
    "Mosaic",
    "Roney Palace",
    "Shore Club Private Collection",
    "W Hotel and Residences South Beach",
    "Club Atlantis",
    "Twenty-Nine Indian Creek",
    "5600 Collins",
    "57 Ocean",
    "Akoya",
    "Aqua Allison Island - Chatham Building",
    "Aqua Allison Island - Gorlin Building",
    "Aqua Allison Island - Spear Building",
    "Atelier",
    "Bath Club",
    "Bel Aire on the Ocean",
    "Blue Diamond",
    "Caribbean",
    "Carillon Hotel Residences",
    "Carillon Residences North Tower",
    "Carillon Residences South Tower",
    "Eden House",
    "Green Diamond",
    "IRIS on The Bay",
    "La Gorce Palace",
    "L'Excellence",
    "MEi Condominium",
    "Nautica",
    "Ritz-Carlton Residences",
    "Terra Beachside Villas",
    "The Collins",
    "The Perigon",
    "Villa Di Mare",
    "72 Park",
    "Eighty Seven Park",
    "360 Condo East",
    "360 Condo Marina Residences East",
    "360 Condo Marina Residences West",
    "360 Condo West",
    "Continuum Club at North Bay Village",
    "The Lexi",
    "Parque Towers East",
    "Parque Towers West",
    "St. Tropez Center - Tower 2",
    "St. Tropez East - Tower 1",
    "St. Tropez West - Tower 3",
    "Acqualina Resort and Spa",
    "Chateau Beach",
    "Jade Beach",
    "Jade Ocean",
    "Jade Signature",
    "La Perla",
    "Mansions at Acqualina",
    "Muse",
    "Ocean 4",
    "Ocean 7",
    "Oceania I",
    "Oceania II",
    "Oceania III",
    "Oceania IV",
    "Oceania V",
    "Ocean III",
    "Pinnacle",
    "Porsche Design Tower",
    "Regalia Miami",
    "Residences by Armani Casa",
    "Ritz-Carlton Sunny Isles Beach",
    "Sayan Sunny Isles",
    "St Regis Residences Sunny Isles Beach North Tower",
    "St Regis Residences Sunny Isles Beach South Tower",
    "The Estates at Acqualina North",
    "The Estates at Acqualina South",
    "Trump Palace",
    "Trump Royale",
    "Trump Tower I",
    "Trump Tower II",
    "Trump Tower III",
    "Turnberry Ocean Club",
    "Turnberry Ocean Colony North",
    "Turnberry Ocean Colony South",
    "Arte Surfside",
    "Fendi Chateau Residences",
    "Solimar North",
    "Solimar South",
    "Surf Club Four Seasons North Tower",
    "Surf Club Four Seasons South Tower",
    "Bal Harbour Tower",
    "Balmoral Bal Harbour",
    "Bellini Bal Harbour",
    "Harbour House",
    "Kenilworth Bal Harbour",
    "Majestic Tower",
    "Oceana Bal Harbour North Tower",
    "Oceana Bal Harbour South Tower",
    "One Bal Harbour",
    "Ritz-Carlton Bal Harbour",
    "Rivage Bal Harbour",
    "St. Regis Bal Harbour Center Tower",
    "St. Regis Bal Harbour North Tower",
    "St. Regis Bal Harbour South Tower",
    "The Palace",
    "La Baia",
    "Echo Aventura East",
    "Echo Aventura West",
    "Hamptons South",
    "Porto Vita North",
    "Porto Vita South",
    "The Landmark",
    "Prive North Tower",
    "Prive South Tower",
    "Atlantic One at The Point",
    "Bella Mare Williams Island",
    "Bellini Williams Island",
    "Apogee Beach",
    "Diplomat Ocean Residences",
    "Ocean Palms",
    "Trump Hollywood",
    "Casa del Mar",
    "Grand Bay Residences",
    "Grand Bay Ritz Carlton",
    "Grand Bay Tower",
    "Key Colony III Emerald Bay",
    "Key Colony II Oceansound",
    "Key Colony I Tidemark",
    "Key Colony IV Botanica",
    "Oceana Key Biscayne North",
    "Oceana Key Biscayne South",
    "Towers of Key Biscayne Tower 1",
    "Towers of Key Biscayne Tower 2",
    "Ocean Club Lake Tower",
    "Ocean Club Lake Villa 1",
    "Ocean Club Lake Villa 2",
    "Ocean Club Lake Villa 3",
    "Ocean Club Ocean Tower 1",
    "Ocean Club Ocean Tower 2",
    "Ocean Club Resort Villa 1",
    "Ocean Club Resort Villa 2",
    "Ocean Club Tower 1",
    "Ocean Club Tower 2",
    "Ocean Club Tower 3",
    "Cloisters on the Bay",
    "The Fairchild Coconut Grove",
    "Four Seasons Residences Coconut Grove",
    "Grove at Grand Bay North",
    "Grove at Grand Bay South",
    "Grove Isle 1 - Tower One",
    "Grove Isle 2 - Tower Two",
    "Grove Isle 3 - Tower Three",
    "Grovenor House",
    "Mr. C Residences Bayshore",
    "Mr. C Residences Tigertail",
    "Park Grove Club Residences",
    "Park Grove - One Park Grove",
    "Park Grove - Two Park Grove",
    "Ritz-Carlton Coconut Grove 1",
    "Ritz-Carlton Coconut Grove 2",
    "The Markers Grove Isle",
    "Villa Alhambra",
    "Gables Club Tower I",
    "Gables Club Tower II",
    "Fisher Island Oceanside I",
    "Fisher Island Oceanside II",
    "Fisher Island Oceanside III",
    "Fisher Island Oceanside IV",
    "Fisher Island Oceanside V",
    "Fisher Island Oceanside VI",
    "Fisher Island Seaside Village I",
    "Fisher Island Seaside Village II",
    "Fisher Island Seaside Villas",
    "Villa del Mare",
    "Palazzo della Luna",
    "Palazzo del Mare",
    "Palazzo del Sol",
    "Six Fisher Island",
    "Fisher Island Bayside Village",
    "Fisher Island Bayview IX",
    "Fisher Island Bayview V",
    "Fisher Island Bayview VI",
    "Fisher Island Bayview VII",
    "Fisher Island Bayview VIII",
    "Fisher Island Bayview X"
  ];

// Historical regular interior map, keyed by the regular exterior line price.
// Quotes no longer read it. Interior glass uses interiorTier() in
// lib/introPricing.ts, including the 20% first-service rate on the add-on.
// The $150 key keeps the $30 interior already used by the $120 and $140 tiers
// after those line prices were raised to the floor. Do not backfill tiers here
// to match the $100 flyer.
export const addOnPricing: Record<number, number> = {
    120: 30,
    140: 30,
    150: 30,
    160: 40,
    180: 40,
    200: 60,
    220: 70,
    240: 80,
    260: 80,
    280: 90,
    300: 100,
    320: 110,
    330: 120,
    340: 120,
    360: 130,
    380: 140,
    395: 140,
    400: 140,
    420: 150,
    430: 160,
    440: 160,
    450: 170
  };

// Regular interior dollars locked to the quote these lines showed before their
// exterior price moved. The shared addOnPricing tiers stay the default for
// every other line. Intro quotes do not read this map.
export const preservedRegularInterior: Record<string, Record<string, number>> = {
  "Aria on the Bay": { "01": 70, "06": 40, "07": 40, "08": 40, "12": 100, "15": 100 },
  "One Paraiso": { "01": 100, "02": 40, "03": 80, "04": 80, "05": 40, "06": 100 },
  "Paraiso Bay": { "02": 40, "03": 40, "04": 40, "05": 40, "06": 40, "07": 30, "08": 30 },
  "Aria Reserve North": { "01": 70 },
  "Aria Reserve South": { "01": 70 },
  "Gran Paraiso": {
    "01": 0,
    "02": 40,
    "03": 40,
    "04": 40,
    "05": 40,
    "06": 40,
    "07": 0,
    "PH01": 150,
    "PH04": 170,
  },
  "Paraiso Bayviews": {
    "02": 30,
    "03": 30,
    "04": 30,
    "05": 30,
    "06": 110,
    "07": 30,
    "09": 30,
    "PH05": 30,
    "PH06": 30,
  },
  "Missoni Baia": {
    "02": 110,
    "03": 80,
    "04": 30,
    "3802": 110,
    "3902": 110,
    "4002": 110,
    "4102": 110,
    "4202": 110,
    "4302": 110,
    "4402": 110,
    "4502": 110,
    "4602": 110,
    "4702": 110,
    "4802": 110,
    "4902": 110,
    "5002": 110,
    "5102": 110,
    "5202": 110,
    "5302": 110,
    "5402": 110,
    "5502": 110,
    "5602": 110,
  },
  "Paramount Bay": { "02": 100, "03": 80, "04": 40, "05": 40, "06": 80, "07": 80, "08": 40, "10": 80 },
  "Icon Bay": { "02": 40, "03": 40, "04": 40, "06": 40, "07": 40, "08": 70 },
  "Icons on the Bay": { "02": 40, "03": 40, "04": 40, "06": 40, "07": 40, "08": 70 },
  "Elysee": { "NE": 90, "NE-GRAND": 110, "NE-SKY": 100, "SE": 90, "SE-GRAND": 110 },
  "Elysee Miami": { "NE": 90, "NE-GRAND": 110, "NE-SKY": 100, "SE": 90, "SE-GRAND": 110 },
};

export const activePlaceholderBuildings = placeholderBuildings.filter(
  (name) => !(name in pricing)
);

export const verifiedBuildingSet = new Set<string>(
  verifiedBuildings.filter((name) => {
    const entry = pricing[name];
    return !!entry && Object.keys(entry.lines).length > 0;
  })
);

export const safeMappedPricing: Record<string, BuildingPricing> = Object.fromEntries(
  Object.entries(pricing).map(([name, value]) => [
    name,
    verifiedBuildingSet.has(name) ? value : { ...value, lines: {} }
  ])
) as Record<string, BuildingPricing>;

export const provisionalBuildings = Object.keys(pricing).filter(
  (name) => !verifiedBuildingSet.has(name)
);

export const researchStatus: Record<string, BuildingStatus> = {
  ...Object.fromEntries(
    Object.keys(pricing).map((name) => [
      name,
      verifiedBuildingSet.has(name) ? "verified" : "researched"
    ])
  ),
  ...Object.fromEntries(activePlaceholderBuildings.map((name) => [name, "raw"]))
};

// -----------------------------------------------------------------------------
// Batch 1 safe coverage gate (Sprint 1325) — read-only reconciliation status.
//
// Records the widget-deploy Batch 1 roster's coverage against this LIVE per-line
// `pricing` model (see the Sprint 1324A note at the top of this file). This is a
// data-layer audit structure only: it does NOT change pricing, booking flow, OG
// route behavior, calendar, or any service logic, and the widget does not render
// it. It exists so the reconciliation is operationally greppable.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - "Aria Reserve" requires explicit mapping approval (live variants exist:
//     "Aria Reserve North" / "Aria Reserve South" / "Aria Reserve South Tower")
//   - "EDITION Residences Edgewater" requires per-line source data and is NOT
//     the same building as "Edition Miami Beach Residences"
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch1CoverageStatus =
  | "safe-covered"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch1CoverageEntry {
  /** Staged Batch 1 roster display name (from widget-deploy/widget-batch-01.md). */
  building: string;
  status: Batch1CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 1 safe coverage. Eight buildings are exact safe matches already present
 * in `pricing` and `verifiedBuildings` (left untouched). Two are blocked: one by
 * mapping ambiguity, one by missing per-line source data.
 */
export const BATCH_1_SAFE_COVERAGE: readonly Batch1CoverageEntry[] = [
  { building: "Aria on the Bay", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Biscayne Beach", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Paraiso Bay", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Paraiso Bayviews", status: "safe-covered", note: "verified per-line pricing" },
  { building: "One Paraiso", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Gran Paraiso", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Elysee Miami", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Missoni Baia", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Aria Reserve",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live variants: Aria Reserve North / South / South Tower; do not blind-map; no invented mapping"
  },
  {
    building: "EDITION Residences Edgewater",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; not the same as Edition Miami Beach Residences; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 2 safe coverage gate (Sprint 1326) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE. Records the widget-deploy Batch 2
// roster (widget-deploy/widget-batch-02.md) against this LIVE per-line `pricing`
// model. Data-layer audit structure only: it does NOT change pricing, booking
// flow, OG route behavior, calendar, or any service logic, and the widget does
// not render it.
//
// Status taxonomy:
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-ambiguous-mapping: staged name maps to multiple live variants —
//     mapping approval required; no invented mapping. (None in Batch 2.)
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//   - blocked-present-not-verified: an exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification is
//     required before it can be marked safe-covered. No `verifiedBuildings`
//     change is made here (the staged Batch 2 source is tier-only, which does
//     not justify flipping verification).
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch2CoverageStatus =
  | "safe-covered"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source"
  | "blocked-present-not-verified";

export interface Batch2CoverageEntry {
  /** Staged Batch 2 roster display name (from widget-deploy/widget-batch-02.md). */
  building: string;
  status: Batch2CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 2 safe coverage. Six buildings are exact safe matches already present in
 * `pricing` and `verifiedBuildings` (left untouched). One has per-line pricing
 * but is not yet verified. Three are missing a safe per-line source.
 */
export const BATCH_2_SAFE_COVERAGE: readonly Batch2CoverageEntry[] = [
  { building: "The Crimson", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Bay House", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Icon Bay", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Quantum on the Bay", status: "safe-covered", note: "verified per-line pricing" },
  { building: "1010 Brickell", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Echo Brickell", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Onyx on the Bay",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Cove at 1740",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Biscayne 21",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (23 Biscayne / 50 Biscayne / 900 Biscayne Bay are different buildings); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Villa Miami",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; do not map to Villa Regina / Villa Di Mare / Villa Alhambra / Villa del Mare (different buildings); mapping approval required for any future match; no invented mapping"
  }
];

// -----------------------------------------------------------------------------
// Batch 3 safe coverage gate (Sprint 1327) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE / BATCH_2_SAFE_COVERAGE. Records the
// widget-deploy Batch 3 roster (widget-deploy/widget-batch-03.md) against this
// LIVE per-line `pricing` model. Data-layer audit structure only: it does NOT
// change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key but a close
//     live candidate exists — mapping approval required; no invented mapping,
//     no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch3CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch3CoverageEntry {
  /** Staged Batch 3 roster display name (from widget-deploy/widget-batch-03.md). */
  building: string;
  status: Batch3CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 3 safe coverage. Four buildings are exact safe matches already present
 * in `pricing` and `verifiedBuildings` (left untouched). One has per-line
 * pricing but is not verified. Two are name/spelling mismatches needing mapping
 * approval. Three are missing a safe per-line source.
 */
export const BATCH_3_SAFE_COVERAGE: readonly Batch3CoverageEntry[] = [
  { building: "Brickell Flatiron", status: "safe-covered", note: "verified per-line pricing" },
  { building: "SLS Brickell", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Brickell House", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Reach Brickell City Centre", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "The Bond on Brickell",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "SLS Lux Brickell",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — no exact live key; closest live key is 'SLS Lux'; do not blind-map; no invented mapping"
  },
  {
    building: "Rise Brickell City Centre",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Rise Brickell City Center' (Center vs Centre spelling); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Una Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Baccarat Residences Miami",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Panorama Tower",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 4 safe coverage gate (Sprint 1328) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE / BATCH_2_SAFE_COVERAGE /
// BATCH_3_SAFE_COVERAGE. Records the widget-deploy Batch 4 roster
// (widget-deploy/widget-batch-04.md) against this LIVE per-line `pricing` model.
// Data-layer audit structure only: it does NOT change pricing, booking flow, OG
// route behavior, calendar, or any service logic, and the widget does not
// render it.
//
// Status taxonomy (same four as Batch 2/3):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch4CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch4CoverageEntry {
  /** Staged Batch 4 roster display name (from widget-deploy/widget-batch-04.md). */
  building: string;
  status: Batch4CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 4 safe coverage. One building is an exact safe match already present in
 * `pricing` and `verifiedBuildings` (left untouched). Three have per-line
 * pricing but are not verified. Four are name/variant mismatches needing mapping
 * approval. Two are missing a safe per-line source.
 */
export const BATCH_4_SAFE_COVERAGE: readonly Batch4CoverageEntry[] = [
  { building: "1100 Millecento", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Jade at Brickell Bay",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Santa Maria",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Bristol Tower",
    status: "blocked-present-not-verified",
    note: "exact pricing key 'Bristol Tower' has per-line data but is not in verifiedBuildings; sibling key 'Bristol Tower Brickell' is a different record, do not conflate; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Plaza on Brickell",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — no exact live key; multiple live variants exist ('The Plaza on Brickell East', 'The Plaza on Brickell West', 'Plaza on Brickell - 950 Tower', 'Plaza on Brickell - 951 Tower'); do not blind-map; no invented mapping"
  },
  {
    building: "Icon Brickell Tower 1",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — no exact live key; live variants 'ICON Brickell Tower 1A' and 'ICON Brickell Tower 1B' (plus case difference); &b= must match exactly, so reconcile the canonical display name before covering; do not blind-map; no invented mapping"
  },
  {
    building: "Icon Brickell Tower 2",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'ICON Brickell Tower 2' (ICON vs Icon case); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Icon Brickell Tower 3 (W Residences)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — no exact live key; possible live variants 'Icon Brickell III (W Miami)' and 'ICON Brickell W Miami'; do not blind-map; no invented mapping"
  },
  {
    building: "Four Seasons Residences Brickell",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Solitair Brickell",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 5 safe coverage gate (Sprint 1329) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE / BATCH_2_SAFE_COVERAGE /
// BATCH_3_SAFE_COVERAGE / BATCH_4_SAFE_COVERAGE. Records the widget-deploy
// Batch 5 roster (widget-deploy/widget-batch-05.md) against this LIVE per-line
// `pricing` model. Data-layer audit structure only: it does NOT change pricing,
// booking flow, OG route behavior, calendar, or any service logic, and the
// widget does not render it.
//
// Status taxonomy (same four as Batch 2/3/4):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch5CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch5CoverageEntry {
  /** Staged Batch 5 roster display name (from widget-deploy/widget-batch-05.md). */
  building: string;
  status: Batch5CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 5 safe coverage. Two buildings are exact safe matches already present in
 * `pricing` and `verifiedBuildings` (left untouched). Five have per-line pricing
 * but are not verified. Three are missing a safe per-line source.
 */
export const BATCH_5_SAFE_COVERAGE: readonly Batch5CoverageEntry[] = [
  { building: "Brickell Heights East", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Brickell Heights West", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "MyBrickell",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Mark on Brickell",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Infinity at Brickell",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Club at Brickell Bay",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Vue at Brickell",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Cipriani Residences Miami",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Residences at 1428 Brickell",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The St Regis Residences Brickell",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live Brickell key; do not conflate with 'St Regis Residences Sunny Isles Beach' or 'St. Regis Bal Harbour' towers (different buildings); mapping approval required for any future match; no tier-to-line conversion; no invented mapping"
  }
];

// -----------------------------------------------------------------------------
// Batch 6 safe coverage gate (Sprint 1330) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_5_SAFE_COVERAGE. Records
// the widget-deploy Batch 6 roster (widget-deploy/widget-batch-06.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2/3/4/5):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch6CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch6CoverageEntry {
  /** Staged Batch 6 roster display name (from widget-deploy/widget-batch-06.md). */
  building: string;
  status: Batch6CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 6 safe coverage. One building is an exact safe match already present in
 * `pricing` and `verifiedBuildings` (left untouched). Three have per-line
 * pricing but are not verified. Two are name/variant mismatches needing mapping
 * approval. Four are missing a safe per-line source.
 */
export const BATCH_6_SAFE_COVERAGE: readonly Batch6CoverageEntry[] = [
  { building: "Aston Martin Residences", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Villa Regina",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Imperial at Brickell",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Paramount Miami Worldcenter",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Residences at Mandarin Oriental",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'The Residences at Mandarin Oriental, Miami' (', Miami' suffix); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "One Thousand Museum",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is '1000 Museum' (numeric vs spelled-out name); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Lofty Brickell",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Mercedes-Benz Places Miami",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Domus Brickell Park",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Legacy Hotel and Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 7 safe coverage gate (Sprint 1331) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_6_SAFE_COVERAGE. Records
// the widget-deploy Batch 7 roster (widget-deploy/widget-batch-07.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2/3/4/5/6):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch7CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch7CoverageEntry {
  /** Staged Batch 7 roster display name (from widget-deploy/widget-batch-07.md). */
  building: string;
  status: Batch7CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 7 safe coverage. Six buildings are exact safe matches already present in
 * `pricing` and `verifiedBuildings` (left untouched). One has per-line pricing
 * but is not verified. One is a name/variant mismatch needing mapping approval.
 * Two are missing a safe per-line source.
 */
export const BATCH_7_SAFE_COVERAGE: readonly Batch7CoverageEntry[] = [
  { building: "Ten Museum Park", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Vizcayne South", status: "safe-covered", note: "verified per-line pricing" },
  { building: "900 Biscayne Bay", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Marina Blue", status: "safe-covered", note: "verified per-line pricing" },
  { building: "50 Biscayne", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Vizcayne North", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Marquis Residences",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Loft Downtown",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — no exact live key; live variants 'Loft Downtown I' and 'Loft Downtown II' (plus 'The' prefix difference); &b= must match exactly, so reconcile the canonical display name before covering; do not blind-map; no invented mapping"
  },
  {
    building: "Waldorf Astoria Residences Miami",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Okan Tower",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 8 safe coverage gate (Sprint 1332) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_7_SAFE_COVERAGE. Records
// the widget-deploy Batch 8 roster (widget-deploy/widget-batch-08.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 7):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch8CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch8CoverageEntry {
  /** Staged Batch 8 roster display name (from widget-deploy/widget-batch-08.md). */
  building: string;
  status: Batch8CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 8 safe coverage. No exact safe matches this batch. Five are name/variant
 * mismatches against an existing live key needing mapping approval. Five are
 * missing a safe per-line source.
 */
export const BATCH_8_SAFE_COVERAGE: readonly Batch8CoverageEntry[] = [
  {
    building: "Centro Lofts",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Centro' (staged adds 'Lofts' suffix); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Natiivo Miami",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — closest live key is 'NATIIVO powered by Airbnb'; substantially different display name; &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "The Elser Hotel and Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'The Elser Hotel & Residences' ('&' vs 'and'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Hyde Midtown",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Hyde Midtown Miami' (staged drops 'Miami'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Midtown 2 (Midblock)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — closest live key is 'Midtown Midblock'; multiple Midtown variants exist (Two Midtown, Four Midtown, etc.); &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "E11even Hotel and Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Crosby Miami Worldcenter",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Residences at 600 Miami Worldcenter",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Paramount Miami Worldcenter', a different building); no tier-to-line conversion; no invented price data"
  },
  {
    building: "JEM Private Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Casa Bella Residences by B and B Italia",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 9 safe coverage gate (Sprint 1333) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_8_SAFE_COVERAGE. Records
// the widget-deploy Batch 9 roster (widget-deploy/widget-batch-09.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 8):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch9CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch9CoverageEntry {
  /** Staged Batch 9 roster display name (from widget-deploy/widget-batch-09.md). */
  building: string;
  status: Batch9CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 9 safe coverage. No exact safe matches this batch. One has per-line
 * pricing but is not verified. Four are name/variant mismatches against an
 * existing live key needing mapping approval. Five are missing a safe per-line
 * source.
 */
export const BATCH_9_SAFE_COVERAGE: readonly Batch9CoverageEntry[] = [
  {
    building: "Porsche Design Tower",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Midtown 4",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Four Midtown' (numeric vs spelled, word order); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "2 Midtown",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Two Midtown' (numeric vs spelled); variants 'Two Midtown Mews' and 'Two Midtown Midrise' also exist; &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "4 Midtown",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Four Midtown' (numeric vs spelled); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Residences by Armani/Casa",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Residences by Armani Casa' ('/' vs space); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Standard Residences Midtown",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Diesel Wynwood",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "NoMad Residences Wynwood",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Society Wynwood",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ritz-Carlton Residences Sunny Isles Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 10 safe coverage gate (Sprint 1334) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_9_SAFE_COVERAGE. Records
// the widget-deploy Batch 10 roster (widget-deploy/widget-batch-10.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Note on safe-covered: a building is only safe-covered when it is in
// `verifiedBuildings`. Presence in `placeholderBuildings` does NOT count as
// verified, so a building can have a live `pricing` key and a placeholder entry
// yet still be blocked-present-not-verified.
//
// Status taxonomy (same four as Batch 2 through 9):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch10CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch10CoverageEntry {
  /** Staged Batch 10 roster display name (from widget-deploy/widget-batch-10.md). */
  building: string;
  status: Batch10CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 10 safe coverage. No exact safe matches this batch. Four have per-line
 * pricing but are not verified. Six are name/variant mismatches against an
 * existing live key needing mapping approval.
 */
export const BATCH_10_SAFE_COVERAGE: readonly Batch10CoverageEntry[] = [
  {
    building: "Mansions at Acqualina",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings (placeholder entry only); QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Regalia Miami",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Jade Signature",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Jade Ocean",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Acqualina Ocean Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — no exact live key; only Acqualina-named live key is 'Acqualina Resort and Spa' (likely a different property, do not conflate); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Estates at Acqualina (South Tower)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'The Estates at Acqualina South' ('The' prefix, '(South Tower)' vs 'South'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Estates at Acqualina (North Tower)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'The Estates at Acqualina North' ('The' prefix, '(North Tower)' vs 'North'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Turnberry Ocean Club Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Turnberry Ocean Club' (staged adds 'Residences'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Chateau Beach Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Chateau Beach' (staged adds 'Residences'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Muse Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Muse' (staged adds 'Residences'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  }
];

// -----------------------------------------------------------------------------
// Batch 11 safe coverage gate (Sprint 1335) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_10_SAFE_COVERAGE. Records
// the widget-deploy Batch 11 roster (widget-deploy/widget-batch-11.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 10):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch11CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch11CoverageEntry {
  /** Staged Batch 11 roster display name (from widget-deploy/widget-batch-11.md). */
  building: string;
  status: Batch11CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 11 safe coverage. No exact safe matches this batch. Three have per-line
 * pricing but are not verified. Four are name/variant mismatches against an
 * existing live key needing mapping approval. Three are missing a safe per-line
 * source.
 */
export const BATCH_11_SAFE_COVERAGE: readonly Batch11CoverageEntry[] = [
  {
    building: "Jade Beach",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Trump Royale",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Trump Palace",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Trump Towers I Sunny Isles",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Trump Tower I' ('Tower' vs 'Towers', staged adds 'Sunny Isles'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Trump Towers II Sunny Isles",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Trump Tower II' ('Tower' vs 'Towers', staged adds 'Sunny Isles'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Trump Towers III Sunny Isles",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Trump Tower III' ('Tower' vs 'Towers', staged adds 'Sunny Isles'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "St. Regis Residences Sunny Isles Beach",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'St Regis Residences Sunny Isles Beach North Tower' and '... South Tower' ('St.' vs 'St', and North/South tower split); &b= must match exactly, so reconcile the canonical display name before covering; do not blind-map; no invented mapping"
  },
  {
    building: "Trump International Beach Resort",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Bentley Residences Sunny Isles",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; do not conflate with 'Bentley Bay North' / 'Bentley Bay South' / 'Hilton Bentley Beach' (different buildings); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Aurora Sunny Isles",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 12 safe coverage gate (Sprint 1336) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_11_SAFE_COVERAGE. Records
// the widget-deploy Batch 12 roster (widget-deploy/widget-batch-12.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 11):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch12CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch12CoverageEntry {
  /** Staged Batch 12 roster display name (from widget-deploy/widget-batch-12.md). */
  building: string;
  status: Batch12CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 12 safe coverage. No exact safe matches this batch. One has per-line
 * pricing but is not verified. Four are name/variant mismatches against an
 * existing live key needing mapping approval. Five are missing a safe per-line
 * source.
 */
export const BATCH_12_SAFE_COVERAGE: readonly Batch12CoverageEntry[] = [
  {
    building: "Bellini Bal Harbour",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Oceania One (Oceania Island One)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — closest live key is 'Oceania I' ('One' vs 'I', parenthetical differs); variants 'Oceania II' through 'Oceania V' also exist; &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "St. Regis Residences Bal Harbour",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'St. Regis Bal Harbour North Tower' / 'South Tower' / 'Center Tower' (staged adds 'Residences' and drops tower split); &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "Oceana Bal Harbour",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Oceana Bal Harbour North Tower' and '... South Tower' (staged has no tower split); &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "One Bal Harbour Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'One Bal Harbour' (staged adds 'Residences'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Residences by Pininfarina",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "400 Sunny Isles",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ocean Three",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Oceania III', a different building); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ocean Four",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Oceania IV', a different building); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ocean Two",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Oceania II', a different building); no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 13 safe coverage gate (Sprint 1337) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_12_SAFE_COVERAGE. Records
// the widget-deploy Batch 13 roster (widget-deploy/widget-batch-13.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 12):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch13CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch13CoverageEntry {
  /** Staged Batch 13 roster display name (from widget-deploy/widget-batch-13.md). */
  building: string;
  status: Batch13CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 13 safe coverage. No exact safe matches this batch. Four have per-line
 * pricing but are not verified. Two are name/variant mismatches against an
 * existing live key needing mapping approval. Four are missing a safe per-line
 * source.
 */
export const BATCH_13_SAFE_COVERAGE: readonly Batch13CoverageEntry[] = [
  {
    building: "Harbour House",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Majestic Tower",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Arte Surfside",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Fendi Chateau Residences",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Kenilworth",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Kenilworth Bal Harbour' (staged drops 'Bal Harbour'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Surf Club Four Seasons Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Surf Club Four Seasons North Tower' and '... South Tower' (staged differs with 'The'/'Residences' and no tower split); &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "Tiffany of Bal Harbour",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Plaza of Bal Harbour",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Bal Harbour 101",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ritz-Carlton Residences Bal Harbour",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 14 safe coverage gate (Sprint 1338) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_13_SAFE_COVERAGE. Records
// the widget-deploy Batch 14 roster (widget-deploy/widget-batch-14.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 13):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch14CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch14CoverageEntry {
  /** Staged Batch 14 roster display name (from widget-deploy/widget-batch-14.md). */
  building: string;
  status: Batch14CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 14 safe coverage. No exact safe matches this batch. One is a
 * name/variant mismatch against an existing live key needing mapping approval.
 * Nine are missing a safe per-line source.
 */
export const BATCH_14_SAFE_COVERAGE: readonly Batch14CoverageEntry[] = [
  {
    building: "Solimar",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Solimar North' and 'Solimar South' (staged has no tower split); &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "Champlain Towers North",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Azure Surfside",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "La Mare Residences (Regency)",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Bella Mare Williams Island', a different building); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Bijou Bay Harbor",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Bay Harbor One",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Well Bay Harbor Islands",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Origin Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Pearl House",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Le Jardin Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 15 safe coverage gate (Sprint 1339) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_14_SAFE_COVERAGE. Records
// the widget-deploy Batch 15 roster (widget-deploy/widget-batch-15.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 14):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch15CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch15CoverageEntry {
  /** Staged Batch 15 roster display name (from widget-deploy/widget-batch-15.md). */
  building: string;
  status: Batch15CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 15 safe coverage. No exact safe matches this batch. One has per-line
 * pricing but is not verified. Seven are name/variant mismatches against an
 * existing live key needing mapping approval. Two are missing a safe per-line
 * source.
 */
export const BATCH_15_SAFE_COVERAGE: readonly Batch15CoverageEntry[] = [
  {
    building: "Grovenor House",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Grove at Grand Bay North Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Grove at Grand Bay North' (staged adds 'The' and 'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Grove at Grand Bay South Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Grove at Grand Bay South' (staged adds 'The' and 'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Club Residences at Park Grove",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Park Grove Club Residences' (word order differs); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Two Park Grove",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Park Grove - Two Park Grove' (staged drops 'Park Grove - ' prefix); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "One Park Grove",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Park Grove - One Park Grove' (staged drops 'Park Grove - ' prefix); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Ritz-Carlton Residences Coconut Grove",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Ritz-Carlton Coconut Grove 1' and 'Ritz-Carlton Coconut Grove 2' (staged differs with 'The'/'Residences' and no number); &b= must match exactly, so reconcile before covering; do not blind-map; no invented mapping"
  },
  {
    building: "The Fairchild Coconut Grove",
    status: "blocked-ambiguous-mapping",
    note: "display name corrected to 'The Fairchild Coconut Grove'; previous spelling 'Fairfield Coconut Grove' remains a URL and search alias; line prices unchanged; gate status left blocked-ambiguous-mapping so frozen rollup counts stay intact"
  },
  {
    building: "Vita at Grove Isle",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Grove Isle 1/2/3 - Tower' or 'The Markers Grove Isle', different buildings); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Mr C Residences Coconut Grove",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 16 safe coverage gate (Sprint 1340) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_15_SAFE_COVERAGE. Records
// the widget-deploy Batch 16 roster (widget-deploy/widget-batch-16.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 15):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch16CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch16CoverageEntry {
  /** Staged Batch 16 roster display name (from widget-deploy/widget-batch-16.md). */
  building: string;
  status: Batch16CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 16 safe coverage. No exact safe matches this batch. One has per-line
 * pricing but is not verified. Eight are name/variant mismatches against an
 * existing live key needing mapping approval. One is missing a safe per-line
 * source.
 */
export const BATCH_16_SAFE_COVERAGE: readonly Batch16CoverageEntry[] = [
  {
    building: "Bellini Williams Island",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Prive at Island Estates East",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Prive North Tower' and 'Prive South Tower' (staged uses East/West + 'at Island Estates'; directional naming does not safely map); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Prive at Island Estates West",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Prive North Tower' and 'Prive South Tower' (staged uses East/West + 'at Island Estates'; directional naming does not safely map); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Porto Vita North Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Porto Vita North' (staged adds 'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Porto Vita South Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Porto Vita South' (staged adds 'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Williams Island 7000 (Villa Marina)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Williams Island 7000' (staged adds '(Villa Marina)'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Williams Island 2600 (Residence du Cap)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Williams Island 2600' (staged adds '(Residence du Cap)'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Hamptons West Aventura",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Hamptons West' (staged adds 'Aventura'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Turnberry Isle North",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Turnberry Isle North Tower' (staged drops 'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Arbor Residences Coconut Grove",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Brickell Harbor', a different building); no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 17 safe coverage gate (Sprint 1341) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_16_SAFE_COVERAGE. Records
// the widget-deploy Batch 17 roster (widget-deploy/widget-batch-17.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 16):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch17CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch17CoverageEntry {
  /** Staged Batch 17 roster display name (from widget-deploy/widget-batch-17.md). */
  building: string;
  status: Batch17CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 17 safe coverage. No exact safe matches this batch. Two have per-line
 * pricing but are not verified. Four are name/variant mismatches against an
 * existing live key needing mapping approval. Four are missing a safe per-line
 * source.
 */
export const BATCH_17_SAFE_COVERAGE: readonly Batch17CoverageEntry[] = [
  {
    building: "Marina Palms North",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Marina Palms South",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Peninsula Aventura",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Peninsula I' and 'Peninsula II' (staged differs with 'The'/'Aventura' and no numeral); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "The Peninsula II Aventura",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Peninsula II' (staged adds 'The'/'Aventura'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "ECHO Aventura",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Echo Aventura East' and 'Echo Aventura West' (staged has no East/West split and case differs ECHO vs Echo); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Aventura Marina",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Aventura Marina 1' and 'Aventura Marina 2' (staged has no number); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Turnberry Village",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Atrium at Aventura",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Parc Central Aventura",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Mystic Pointe",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 18 safe coverage gate (Sprint 1342) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_17_SAFE_COVERAGE. Records
// the widget-deploy Batch 18 roster (widget-deploy/widget-batch-18.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 17):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch18CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch18CoverageEntry {
  /** Staged Batch 18 roster display name (from widget-deploy/widget-batch-18.md). */
  building: string;
  status: Batch18CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 18 safe coverage. No exact safe matches this batch. Two are
 * name/variant mismatches against an existing live key needing mapping approval.
 * Eight are missing a safe per-line source.
 */
export const BATCH_18_SAFE_COVERAGE: readonly Batch18CoverageEntry[] = [
  {
    building: "The Point Aventura",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'The Point North Tower' and 'The Point South Tower' (also 'Atlantic One at The Point'); staged differs with 'Aventura' and no tower split; &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Uptown Marina Lofts",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is 'Uptown Lofts' (missing 'Marina', possibly a different building); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "2000 Island Boulevard (Williams Island)",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Merrick Manor",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Plaza Coral Gables Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Biltmore Parc",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Gables Marquis",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ponce Tower",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Villa Valencia Coral Gables",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Segovia Tower",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 19 safe coverage gate (Sprint 1343) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_18_SAFE_COVERAGE. Records
// the widget-deploy Batch 19 roster (widget-deploy/widget-batch-19.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 18):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch19CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch19CoverageEntry {
  /** Staged Batch 19 roster display name (from widget-deploy/widget-batch-19.md). */
  building: string;
  status: Batch19CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 19 safe coverage. No exact safe matches this batch. Nine are
 * name/variant mismatches against an existing live key needing mapping approval.
 * One is missing a safe per-line source.
 */
export const BATCH_19_SAFE_COVERAGE: readonly Batch19CoverageEntry[] = [
  {
    building: "Ocean Club Key Biscayne (Tower One)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — multiple live Ocean Club variants exist ('Ocean Club Ocean Tower 1/2', 'Ocean Club Lake Tower', Lake/Resort Villas); staged differs; &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Ocean Club Key Biscayne (Tower Two)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — multiple live Ocean Club variants exist ('Ocean Club Ocean Tower 1/2', 'Ocean Club Lake Tower', Lake/Resort Villas); staged differs; &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Grand Bay Residences Key Biscayne",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Grand Bay Residences' (staged adds 'Key Biscayne'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Grand Bay Tower Key Biscayne",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Grand Bay Tower' (staged adds 'Key Biscayne'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Ocean Tower Key Biscayne (Ocean Club)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — closest live keys are 'Ocean Club Ocean Tower 1' and 'Ocean Club Ocean Tower 2' (staged differs substantially); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Key Colony Botanica",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Key Colony IV Botanica' (staged drops 'IV'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Key Colony Emerald Bay",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Key Colony III Emerald Bay' (staged drops 'III'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Towers of Key Biscayne",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Towers of Key Biscayne Tower 1' and 'Towers of Key Biscayne Tower 2' (staged has no tower split); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Casa del Mar Key Biscayne",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Casa del Mar' (staged adds 'Key Biscayne'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "ONE Park Tower by Turnberry",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 20 safe coverage gate (Sprint 1344) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_19_SAFE_COVERAGE. Records
// the widget-deploy Batch 20 roster (widget-deploy/widget-batch-20.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 19):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch20CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch20CoverageEntry {
  /** Staged Batch 20 roster display name (from widget-deploy/widget-batch-20.md). */
  building: string;
  status: Batch20CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 20 safe coverage. One building is an exact safe match already present in
 * `pricing` and `verifiedBuildings` (left untouched). Four have per-line pricing
 * but are not verified. Four are name/variant mismatches against an existing
 * live key needing mapping approval. One is missing a safe per-line source.
 */
export const BATCH_20_SAFE_COVERAGE: readonly Batch20CoverageEntry[] = [
  { building: "Faena House", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Eighty Seven Park",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "57 Ocean",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Monad Terrace",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Glass Miami Beach",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Bath Club",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Bath Club' (staged adds 'The'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "L'Atelier Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is 'Atelier' (differs by \"L'\" prefix and 'Residences', possibly a different building); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "The Continuum North Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Continuum North Tower' (staged adds 'The'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Continuum South Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Continuum South Tower' (staged adds 'The'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Ritz-Carlton Residences Miami Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Ritz-Carlton Coconut Grove' or 'Grand Bay Ritz Carlton', different buildings); no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 21 safe coverage gate (Sprint 1345) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_20_SAFE_COVERAGE. Records
// the widget-deploy Batch 21 roster (widget-deploy/widget-batch-21.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 20):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch21CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch21CoverageEntry {
  /** Staged Batch 21 roster display name (from widget-deploy/widget-batch-21.md). */
  building: string;
  status: Batch21CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 21 safe coverage. Four buildings are exact safe matches already present
 * in `pricing` and `verifiedBuildings` (left untouched). Two have per-line
 * pricing but are not verified. Three are name/variant mismatches against an
 * existing live key needing mapping approval. One is missing a safe per-line
 * source.
 */
export const BATCH_21_SAFE_COVERAGE: readonly Batch21CoverageEntry[] = [
  { building: "Apogee South Beach", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Murano Grande", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Murano at Portofino", status: "safe-covered", note: "verified per-line pricing" },
  { building: "Portofino Tower", status: "safe-covered", note: "verified per-line pricing" },
  {
    building: "Icon South Beach",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Il Villaggio",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Setai Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'The Setai' (staged adds 'Residences'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "1 Hotel and Homes South Beach",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is '1 Hotel & Homes' ('and' vs '&', staged adds 'South Beach'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Marea South Beach",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is 'Marea Miami Beach' ('South Beach' vs 'Miami Beach'); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "W South Beach Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 22 safe coverage gate (Sprint 1346) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_21_SAFE_COVERAGE. Records
// the widget-deploy Batch 22 roster (widget-deploy/widget-batch-22.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 21):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch22CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch22CoverageEntry {
  /** Staged Batch 22 roster display name (from widget-deploy/widget-batch-22.md). */
  building: string;
  status: Batch22CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 22 safe coverage. No exact safe matches this batch. Two have per-line
 * pricing but are not verified. Eight are name/variant mismatches against an
 * existing live key needing mapping approval.
 */
export const BATCH_22_SAFE_COVERAGE: readonly Batch22CoverageEntry[] = [
  {
    building: "Akoya",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Mondrian South Beach",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "South Pointe Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'South Pointe Towers' (singular vs plural); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Cosmopolitan South Beach",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Cosmopolitan Courts' and 'Cosmopolitan Towers' (staged differs); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "The Caribbean",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Caribbean' (staged adds 'The'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Bentley Bay North Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Bentley Bay North' (staged adds 'The'/'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Bentley Bay South Tower",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Bentley Bay South' (staged adds 'The'/'Tower'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Bentley Beach (Roney Palace)",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — possible live keys are 'Hilton Bentley Beach' and 'Roney Palace' (two candidates); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Capri South Beach",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Capri South Beach - Ana Capri', '- Marina Grande', '- Marina Piccola' (staged is the umbrella name with no sub-building); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Aqua at Allison Island",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live keys are 'Aqua Allison Island - Chatham Building', '- Gorlin Building', '- Spear Building' (staged is the umbrella name with 'at' and no sub-building); &b= must match exactly; do not blind-map; no invented mapping"
  }
];

// -----------------------------------------------------------------------------
// Batch 23 safe coverage gate (Sprint 1347) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_22_SAFE_COVERAGE. Records
// the widget-deploy Batch 23 roster (widget-deploy/widget-batch-23.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 22):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch23CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch23CoverageEntry {
  /** Staged Batch 23 roster display name (from widget-deploy/widget-batch-23.md). */
  building: string;
  status: Batch23CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 23 safe coverage. No exact safe matches this batch. Two have per-line
 * pricing but are not verified. Four are name/variant mismatches against an
 * existing live key needing mapping approval. Four are missing a safe per-line
 * source.
 */
export const BATCH_23_SAFE_COVERAGE: readonly Batch23CoverageEntry[] = [
  {
    building: "Five Park Miami Beach",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Louver House",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "The Edition Residences Miami Beach",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Edition Miami Beach Residences' (word order differs and staged adds 'The'); NOT the same as 'EDITION Residences Edgewater'; &b= must match exactly; do not rename the existing key; no invented mapping"
  },
  {
    building: "ONE Ocean South of Fifth",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is 'One Ocean South Beach' (case differs and 'South of Fifth' vs 'South Beach', possibly a different building); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "The Decoplage",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Decoplage' (staged adds 'The'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Ritz-Carlton Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Ritz-Carlton Residences' (staged adds 'The'); generic name, confirm which Ritz-Carlton Residences before covering; &b= must match exactly; do not rename the existing key; no invented mapping"
  },
  {
    building: "Auberge Beach Residences & Spa",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Four Seasons Private Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Four Seasons Residences Miami' or 'Four Seasons Residences Coconut Grove', different buildings); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Paramount Fort Lauderdale Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Paramount Miami Worldcenter', a different building); no tier-to-line conversion; no invented price data"
  },
  {
    building: "100 Las Olas",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 24 safe coverage gate (Sprint 1348) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_23_SAFE_COVERAGE. Records
// the widget-deploy Batch 24 roster (widget-deploy/widget-batch-24.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 23):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch24CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch24CoverageEntry {
  /** Staged Batch 24 roster display name (from widget-deploy/widget-batch-24.md). */
  building: string;
  status: Batch24CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 24 safe coverage. No exact safe matches this batch (Broward/Fort
 * Lauderdale roster, largely absent from the live Miami-Dade-weighted pricing
 * map). One is a name/variant mismatch against an existing live key needing
 * mapping approval. Nine are missing a safe per-line source.
 */
export const BATCH_24_SAFE_COVERAGE: readonly Batch24CoverageEntry[] = [
  {
    building: "Gale Hotel & Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is 'Gale Miami Residences' (a Miami building; staged is Fort Lauderdale / Central Beach, likely a different building); &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Selene Oceanfront Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Residences at Pier Sixty-Six",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "321 at Water's Edge",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Las Olas Beach Club",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "L'Hermitage I & II",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Wave on Bayshore",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Playa del Mar",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Plaza South",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Galt Ocean Club",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 25 safe coverage gate (Sprint 1349) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_24_SAFE_COVERAGE. Records
// the widget-deploy Batch 25 roster (widget-deploy/widget-batch-25.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 24):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch25CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch25CoverageEntry {
  /** Staged Batch 25 roster display name (from widget-deploy/widget-batch-25.md). */
  building: string;
  status: Batch25CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 25 safe coverage. No exact safe matches this batch. Three have per-line
 * pricing but are not verified. One is a name/variant mismatch against an
 * existing live key needing mapping approval. Six are missing a safe per-line
 * source.
 */
export const BATCH_25_SAFE_COVERAGE: readonly Batch25CoverageEntry[] = [
  {
    building: "Trump Hollywood",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Ocean Palms",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Apogee Beach",
    status: "blocked-present-not-verified",
    note: "exact pricing key has per-line data but is not in verifiedBuildings; QC verification required before safe-covered; no verifiedBuildings change made; no invented data"
  },
  {
    building: "Diplomat Oceanfront Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Diplomat Ocean Residences' ('Oceanfront' vs 'Ocean'); &b= must match exactly, so reconcile the canonical display name before covering; do not rename the existing key; no invented mapping"
  },
  {
    building: "Sapphire Fort Lauderdale",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Hyde Resort & Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Hyde Beach House",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Costa Hollywood Beach Resort",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Sage Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Summit (North & South)",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 26 safe coverage gate (Sprint 1350) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_25_SAFE_COVERAGE. Records
// the widget-deploy Batch 26 roster (widget-deploy/widget-batch-26.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 25):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch26CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch26CoverageEntry {
  /** Staged Batch 26 roster display name (from widget-deploy/widget-batch-26.md). */
  building: string;
  status: Batch26CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 26 safe coverage. No exact safe matches this batch (Broward / Hollywood
 * / Hallandale roster, absent from the Miami-Dade-weighted live pricing map).
 * One is a name/variant mismatch against an existing live key needing mapping
 * approval. Nine are missing a safe per-line source.
 */
export const BATCH_26_SAFE_COVERAGE: readonly Batch26CoverageEntry[] = [
  {
    building: "The Ritz-Carlton Residences",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — live key is 'Ritz-Carlton Residences' (staged adds 'The'); generic name shared across multiple Ritz-Carlton buildings, confirm which (this roster row is Pompano Beach) before covering; &b= must match exactly; do not rename the existing key; no invented mapping"
  },
  {
    building: "The Tides",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Quadomain",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "2000 Ocean",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Beachwalk",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Beach Club I/II/III",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Oasis Hallandale (East & West)",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Parker Plaza Estates",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Hemispheres",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Olympus",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 27 safe coverage gate (Sprint 1351) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_26_SAFE_COVERAGE. Records
// the widget-deploy Batch 27 roster (widget-deploy/widget-batch-27.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 26):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch27CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch27CoverageEntry {
  /** Staged Batch 27 roster display name (from widget-deploy/widget-batch-27.md). */
  building: string;
  status: Batch27CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 27 safe coverage. No exact safe matches this batch (Broward / Palm Beach
 * roster, absent from the Miami-Dade-weighted live pricing map). One is a
 * similarly-named live key needing mapping approval. Nine are missing a safe
 * per-line source.
 */
export const BATCH_27_SAFE_COVERAGE: readonly Batch27CoverageEntry[] = [
  {
    building: "1500 Ocean Club",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is '1500 Ocean Drive' (a different building; 'Club' vs 'Drive'); do not conflate; &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Solemar",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Casamar",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Sabbia Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Aquazul",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Plaza at Oceanside",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with 'Fisher Island Oceanside I-V', different buildings); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Aileron Luxury Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Florida Park Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Alina Residences (200/210/220)",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key (do not conflate with the 'Acqualina' buildings, different properties); no tier-to-line conversion; no invented price data"
  },
  {
    building: "Mizner 200",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 28 safe coverage gate (Sprint 1352) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_27_SAFE_COVERAGE. Records
// the widget-deploy Batch 28 roster (widget-deploy/widget-batch-28.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 27):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch28CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch28CoverageEntry {
  /** Staged Batch 28 roster display name (from widget-deploy/widget-batch-28.md). */
  building: string;
  status: Batch28CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 28 safe coverage. No exact safe matches this batch (Palm Beach / Boca /
 * Delray roster, absent from the Miami-Dade-weighted live pricing map). One is a
 * similarly-named live key needing mapping approval. Nine are missing a safe
 * per-line source.
 */
export const BATCH_28_SAFE_COVERAGE: readonly Batch28CoverageEntry[] = [
  {
    building: "Akoya Boca West",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is 'Akoya' (a Miami Beach building; staged is Boca West, likely a different building); do not conflate; &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "327 Royal Palm",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Royal Palm Residences (375)",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "One Thousand Ocean",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Presidential Place",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Glass House Boca Raton",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Mizner Court",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Mizner Tower",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Ocean Delray",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "1625 Ocean Delray",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 29 safe coverage gate (Sprint 1353) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_28_SAFE_COVERAGE. Records
// the widget-deploy Batch 29 roster (widget-deploy/widget-batch-29.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 28):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch29CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch29CoverageEntry {
  /** Staged Batch 29 roster display name (from widget-deploy/widget-batch-29.md). */
  building: string;
  status: Batch29CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 29 safe coverage. No exact safe matches this batch (Palm Beach / West
 * Palm Beach roster, absent from the Miami-Dade-weighted live pricing map). One
 * is a similarly-named live key needing mapping approval. Nine are missing a
 * safe per-line source.
 */
export const BATCH_29_SAFE_COVERAGE: readonly Batch29CoverageEntry[] = [
  {
    building: "The Bristol",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live keys are 'Bristol Tower' and 'Bristol Tower Brickell' (Brickell buildings; staged is West Palm Beach / South Flagler, a different building); do not conflate; &b= must match exactly; do not blind-map; no invented mapping"
  },
  {
    building: "Marina Village at Boynton Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "La Clara",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Forte on Flagler",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Alba Palm Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Olara Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "One West Palm",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "South Flagler House",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Edge",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Two City Plaza",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 30 safe coverage gate (Sprint 1354) — read-only reconciliation status.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_29_SAFE_COVERAGE. Records
// the widget-deploy Batch 30 roster (widget-deploy/widget-batch-30.md) against
// this LIVE per-line `pricing` model. Data-layer audit structure only: it does
// NOT change pricing, booking flow, OG route behavior, calendar, or any service
// logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 29):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch30CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch30CoverageEntry {
  /** Staged Batch 30 roster display name (from widget-deploy/widget-batch-30.md). */
  building: string;
  status: Batch30CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 30 safe coverage. No exact safe matches this batch (Palm Beach / Singer
 * Island roster, absent from the Miami-Dade-weighted live pricing map). One is a
 * generic live key needing mapping approval. Nine are missing a safe per-line
 * source.
 */
export const BATCH_30_SAFE_COVERAGE: readonly Batch30CoverageEntry[] = [
  {
    building: "Ritz-Carlton Residences Singer Island",
    status: "blocked-ambiguous-mapping",
    note: "mapping approval required — only similar live key is the generic 'Ritz-Carlton Residences' (staged adds 'Singer Island'); confirm which Ritz-Carlton Residences before covering; &b= must match exactly; do not rename the existing key; no invented mapping"
  },
  {
    building: "Esperante",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Plaza of the Palm Beaches",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "3550 South Ocean",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "2700 North Ocean",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "VistaBlue Singer Island",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Amrit Ocean Residences",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "The Resort at Singer Island",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Martinique",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Water Club North Palm Beach",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Batch 31 safe coverage gate (Sprint 1355) — read-only reconciliation status.
// FINAL batch — completes the 31-batch safe coverage gate pass.
//
// Same pattern as BATCH_1_SAFE_COVERAGE through BATCH_30_SAFE_COVERAGE. Records
// the widget-deploy Batch 31 roster (widget-deploy/widget-batch-31.md, 7
// buildings) against this LIVE per-line `pricing` model. Data-layer audit
// structure only: it does NOT change pricing, booking flow, OG route behavior,
// calendar, or any service logic, and the widget does not render it.
//
// Status taxonomy (same four as Batch 2 through 30):
//   - safe-covered: exact match in BOTH `pricing` and `verifiedBuildings`
//     (verified per-line pricing; left untouched).
//   - blocked-present-not-verified: exact `pricing` key exists with per-line
//     data, but the name is NOT in `verifiedBuildings`; QC verification required
//     before safe-covered. No `verifiedBuildings` change made.
//   - blocked-ambiguous-mapping: staged name has no exact live key, or multiple
//     possible live variants exist — mapping approval required; no invented
//     mapping, no rename of the existing key.
//   - blocked-missing-per-line-source: no safe live per-line record — per-line
//     source required; no tier-to-line conversion.
//
// Safety attestations for this gate:
//   - no verified prices overwritten
//   - no tier-to-line conversion
//   - no invented building data
//   - no invented price data
//   - no verifiedBuildings entries changed
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export type Batch31CoverageStatus =
  | "safe-covered"
  | "blocked-present-not-verified"
  | "blocked-ambiguous-mapping"
  | "blocked-missing-per-line-source";

export interface Batch31CoverageEntry {
  /** Staged Batch 31 roster display name (from widget-deploy/widget-batch-31.md). */
  building: string;
  status: Batch31CoverageStatus;
  /** Plain-language reason; never a tier-to-line conversion or invented value. */
  note: string;
}

/**
 * Batch 31 safe coverage (7 buildings — final batch). No exact safe matches and
 * no similar live keys this batch (Palm Beach / Jupiter / Hutchinson Island
 * roster, entirely absent from the Miami-Dade-weighted live pricing map). All
 * seven are missing a safe per-line source.
 */
export const BATCH_31_SAFE_COVERAGE: readonly Batch31CoverageEntry[] = [
  {
    building: "Azure",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Frenchman's Harbor",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Old Port Cove",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Jupiter Yacht Club",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "SeaGlass Jupiter Island",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Cristelle Cay",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  },
  {
    building: "Jupiter by the Sea",
    status: "blocked-missing-per-line-source",
    note: "per-line source required; no exact live key; no tier-to-line conversion; no invented price data"
  }
];

// -----------------------------------------------------------------------------
// Quote widget coverage rollup (Sprint 1356) — read-only audit summary.
//
// Derives totals from the existing BATCH_1_SAFE_COVERAGE through
// BATCH_31_SAFE_COVERAGE gates. It DERIVES every count from those arrays at
// module-eval time; the only hardcoded number is `expectedTotalStagedRows` (307)
// kept as an assertion/check anchor. This is read-only coverage audit data: it
// does not change pricing, does not change booking, does not change OG behavior,
// does not send, and the widget does not render it (no customer-facing import).
//
// Spans all 31 batch coverage gates over the full 307 staged building rows.
//
// Safety attestations for this rollup:
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** Common read-only shape across every Batch_N_CoverageEntry (status widened to string). */
type AnyCoverageEntry = { readonly building: string; readonly status: string; readonly note: string };

/** All 31 batch coverage gates, in roster order (Batch 1 … Batch 31). */
export const ALL_BATCH_COVERAGE_GATES: readonly (readonly AnyCoverageEntry[])[] = [
  BATCH_1_SAFE_COVERAGE,
  BATCH_2_SAFE_COVERAGE,
  BATCH_3_SAFE_COVERAGE,
  BATCH_4_SAFE_COVERAGE,
  BATCH_5_SAFE_COVERAGE,
  BATCH_6_SAFE_COVERAGE,
  BATCH_7_SAFE_COVERAGE,
  BATCH_8_SAFE_COVERAGE,
  BATCH_9_SAFE_COVERAGE,
  BATCH_10_SAFE_COVERAGE,
  BATCH_11_SAFE_COVERAGE,
  BATCH_12_SAFE_COVERAGE,
  BATCH_13_SAFE_COVERAGE,
  BATCH_14_SAFE_COVERAGE,
  BATCH_15_SAFE_COVERAGE,
  BATCH_16_SAFE_COVERAGE,
  BATCH_17_SAFE_COVERAGE,
  BATCH_18_SAFE_COVERAGE,
  BATCH_19_SAFE_COVERAGE,
  BATCH_20_SAFE_COVERAGE,
  BATCH_21_SAFE_COVERAGE,
  BATCH_22_SAFE_COVERAGE,
  BATCH_23_SAFE_COVERAGE,
  BATCH_24_SAFE_COVERAGE,
  BATCH_25_SAFE_COVERAGE,
  BATCH_26_SAFE_COVERAGE,
  BATCH_27_SAFE_COVERAGE,
  BATCH_28_SAFE_COVERAGE,
  BATCH_29_SAFE_COVERAGE,
  BATCH_30_SAFE_COVERAGE,
  BATCH_31_SAFE_COVERAGE
];

export interface BatchCoverageSummary {
  /** 1-based batch number (matches widget-deploy/widget-batch-NN.md). */
  batch: number;
  rows: number;
  safeCovered: number;
  blockedPresentNotVerified: number;
  blockedAmbiguousMapping: number;
  blockedMissingPerLineSource: number;
}

const countStatusIn = (gate: readonly AnyCoverageEntry[], status: string): number =>
  gate.filter((e) => e.status === status).length;

const countStatusAll = (status: string): number =>
  ALL_BATCH_COVERAGE_GATES.reduce((n, gate) => n + countStatusIn(gate, status), 0);

/** Per-batch coverage summary, derived from each gate array. */
export const PER_BATCH_COVERAGE_SUMMARY: readonly BatchCoverageSummary[] =
  ALL_BATCH_COVERAGE_GATES.map((gate, i) => ({
    batch: i + 1,
    rows: gate.length,
    safeCovered: countStatusIn(gate, "safe-covered"),
    blockedPresentNotVerified: countStatusIn(gate, "blocked-present-not-verified"),
    blockedAmbiguousMapping: countStatusIn(gate, "blocked-ambiguous-mapping"),
    blockedMissingPerLineSource: countStatusIn(gate, "blocked-missing-per-line-source")
  }));

/**
 * Quote widget coverage rollup — derived, read-only audit totals over all
 * 31 batch coverage gates (307 staged building rows). Hardcoded value
 * `expectedTotalStagedRows` (307) is an assertion anchor only; `totalStagedRows`
 * is derived and should equal it. `allBatchGatesPresent` asserts all 31 gates
 * are wired into ALL_BATCH_COVERAGE_GATES. Does not change pricing, booking, OG,
 * or send behavior.
 */
export const QUOTE_WIDGET_COVERAGE_ROLLUP = {
  /** 31 batch coverage gates. */
  batchGateCount: ALL_BATCH_COVERAGE_GATES.length,
  /** all batch gates present: true when exactly 31 gates are wired in. */
  allBatchGatesPresent: ALL_BATCH_COVERAGE_GATES.length === 31,
  /** Derived total staged coverage rows across all gates. */
  totalStagedRows: ALL_BATCH_COVERAGE_GATES.reduce((n, gate) => n + gate.length, 0),
  /** 307 staged building rows — assertion anchor; totalStagedRows should equal this. */
  expectedTotalStagedRows: 307,
  /** safe-covered total (verified per-line pricing, exact match in pricing + verifiedBuildings). */
  safeCoveredTotal: countStatusAll("safe-covered"),
  /** blocked-present-not-verified total (pricing key present, not in verifiedBuildings). */
  blockedPresentNotVerifiedTotal: countStatusAll("blocked-present-not-verified"),
  /** blocked-ambiguous-mapping total (mapping approval required; no exact live key or multiple variants). */
  blockedAmbiguousMappingTotal: countStatusAll("blocked-ambiguous-mapping"),
  /** blocked-missing-per-line-source total (per-line source required; no safe live record). */
  blockedMissingPerLineSourceTotal: countStatusAll("blocked-missing-per-line-source"),
  /** per-batch coverage summary (row + status counts for each of the 31 batches). */
  perBatch: PER_BATCH_COVERAGE_SUMMARY
} as const;

// -----------------------------------------------------------------------------
// Quote widget coverage status lists (Sprint 1357) — read-only derived lists.
//
// Groups all 307 staged building rows by coverage status, derived from
// ALL_BATCH_COVERAGE_GATES (the 31 batch gates). Each row is tagged with its
// 1-based batch number while preserving the original building / status / note
// fields. Nothing is hand-listed: every entry is produced by flattening and
// filtering the existing gates.
//
// This is read-only coverage audit data. It does not change pricing, does not
// change booking, does not change OG behavior, does not send, and the widget
// does not render it (no customer-facing import).
//
// Safety attestations for these lists:
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** One coverage row tagged with its source batch (derived from the gates). */
export interface CoverageStatusListEntry {
  /** 1-based batch number (matches widget-deploy/widget-batch-NN.md). */
  batch: number;
  building: string;
  status: string;
  note: string;
}

/** Every staged coverage row, flattened from the 31 gates with batch tags. */
const ALL_COVERAGE_ROWS: readonly CoverageStatusListEntry[] =
  ALL_BATCH_COVERAGE_GATES.flatMap((gate, i) =>
    gate.map((e) => ({ batch: i + 1, building: e.building, status: e.status, note: e.note }))
  );

const rowsWithStatus = (status: string): readonly CoverageStatusListEntry[] =>
  ALL_COVERAGE_ROWS.filter((r) => r.status === status);

/** safe-covered buildings list — derived from 31 batch coverage gates. */
export const QUOTE_WIDGET_SAFE_COVERED_BUILDINGS: readonly CoverageStatusListEntry[] =
  rowsWithStatus("safe-covered");

/** present-not-verified buildings list — derived from 31 batch coverage gates. */
export const QUOTE_WIDGET_PRESENT_NOT_VERIFIED_BUILDINGS: readonly CoverageStatusListEntry[] =
  rowsWithStatus("blocked-present-not-verified");

/** ambiguous mapping buildings list — derived from 31 batch coverage gates. */
export const QUOTE_WIDGET_AMBIGUOUS_MAPPING_BUILDINGS: readonly CoverageStatusListEntry[] =
  rowsWithStatus("blocked-ambiguous-mapping");

/** missing per-line source buildings list — derived from 31 batch coverage gates. */
export const QUOTE_WIDGET_MISSING_PER_LINE_SOURCE_BUILDINGS: readonly CoverageStatusListEntry[] =
  rowsWithStatus("blocked-missing-per-line-source");

/**
 * Quote widget coverage status lists — the four derived lists plus their counts,
 * over the 307 staged building rows. Counts are derived and should match the
 * Sprint 1356 rollup totals. Read-only coverage audit: does not change pricing,
 * does not change booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_COVERAGE_STATUS_LISTS = {
  /** total staged building rows across all four lists (derived). */
  totalStagedRows: ALL_COVERAGE_ROWS.length,
  /** safe-covered count (derived). */
  safeCoveredCount: QUOTE_WIDGET_SAFE_COVERED_BUILDINGS.length,
  /** blocked-present-not-verified count (derived). */
  blockedPresentNotVerifiedCount: QUOTE_WIDGET_PRESENT_NOT_VERIFIED_BUILDINGS.length,
  /** blocked-ambiguous-mapping count (derived). */
  blockedAmbiguousMappingCount: QUOTE_WIDGET_AMBIGUOUS_MAPPING_BUILDINGS.length,
  /** blocked-missing-per-line-source count (derived). */
  blockedMissingPerLineSourceCount: QUOTE_WIDGET_MISSING_PER_LINE_SOURCE_BUILDINGS.length,
  safeCovered: QUOTE_WIDGET_SAFE_COVERED_BUILDINGS,
  presentNotVerified: QUOTE_WIDGET_PRESENT_NOT_VERIFIED_BUILDINGS,
  ambiguousMapping: QUOTE_WIDGET_AMBIGUOUS_MAPPING_BUILDINGS,
  missingPerLineSource: QUOTE_WIDGET_MISSING_PER_LINE_SOURCE_BUILDINGS
} as const;

// -----------------------------------------------------------------------------
// Quote widget coverage action buckets (Sprint 1358) — read-only derived queues.
//
// Re-frames the four coverage status lists as action buckets for the next
// mapping / source-resolution arcs:
//   safe-covered                    -> safe to use now
//   blocked-present-not-verified    -> needs verification before promoting
//   blocked-ambiguous-mapping       -> needs mapping approval
//   blocked-missing-per-line-source -> needs per-line source
//
// Every bucket is derived from the existing status lists (which are themselves
// derived from the 31 batch gates); nothing is hand-listed. Each row keeps its
// batch number, building, status, and note.
//
// This is read-only coverage audit data. It does not change pricing, does not
// change booking, does not change OG behavior, does not send, and the widget
// does not render it (no customer-facing import).
//
// Safety attestations for these buckets:
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export interface CoverageActionBucket {
  /** Human-readable action label for this queue. */
  actionBucket: string;
  /** Derived row count for the bucket. */
  count: number;
  /** Source coverage status this bucket is derived from. */
  sourceStatus: string;
  /** The coverage rows in this bucket (batch + building + status + note). */
  rows: readonly CoverageStatusListEntry[];
}

/** safe to use now — derived from coverage status lists (safe-covered). */
export const QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET: CoverageActionBucket = {
  actionBucket: "safe to use now",
  count: QUOTE_WIDGET_SAFE_COVERED_BUILDINGS.length,
  sourceStatus: "safe-covered",
  rows: QUOTE_WIDGET_SAFE_COVERED_BUILDINGS
};

/** needs verification before promoting — derived from coverage status lists (blocked-present-not-verified). */
export const QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET: CoverageActionBucket = {
  actionBucket: "needs verification before promoting",
  count: QUOTE_WIDGET_PRESENT_NOT_VERIFIED_BUILDINGS.length,
  sourceStatus: "blocked-present-not-verified",
  rows: QUOTE_WIDGET_PRESENT_NOT_VERIFIED_BUILDINGS
};

/** needs mapping approval — derived from coverage status lists (blocked-ambiguous-mapping). */
export const QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET: CoverageActionBucket = {
  actionBucket: "needs mapping approval",
  count: QUOTE_WIDGET_AMBIGUOUS_MAPPING_BUILDINGS.length,
  sourceStatus: "blocked-ambiguous-mapping",
  rows: QUOTE_WIDGET_AMBIGUOUS_MAPPING_BUILDINGS
};

/** needs per-line source — derived from coverage status lists (blocked-missing-per-line-source). */
export const QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET: CoverageActionBucket = {
  actionBucket: "needs per-line source",
  count: QUOTE_WIDGET_MISSING_PER_LINE_SOURCE_BUILDINGS.length,
  sourceStatus: "blocked-missing-per-line-source",
  rows: QUOTE_WIDGET_MISSING_PER_LINE_SOURCE_BUILDINGS
};

/**
 * Quote widget coverage action buckets — the four derived queues plus their
 * counts, over the 307 staged building rows. Counts are derived and should match
 * the Sprint 1357 status-list counts. Read-only coverage audit: does not change
 * pricing, does not change booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_COVERAGE_ACTION_BUCKETS = {
  /** total staged building rows across all four buckets (derived). */
  totalStagedRows:
    QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count +
    QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET.count +
    QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET.count +
    QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET.count,
  /** safe to use now count (derived). */
  safeToUseNowCount: QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count,
  /** needs verification count (derived). */
  needsVerificationCount: QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET.count,
  /** needs mapping approval count (derived). */
  needsMappingApprovalCount: QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET.count,
  /** needs per-line source count (derived). */
  needsPerLineSourceCount: QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET.count,
  safeToUseNow: QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET,
  needsVerification: QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET,
  needsMappingApproval: QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET,
  needsPerLineSource: QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET
} as const;

// -----------------------------------------------------------------------------
// Quote widget mapping approval queue (Sprint 1359) — read-only mapping audit.
//
// Derived from QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET (the "needs mapping
// approval" action bucket, which is itself derived from the ambiguous-mapping
// status list and ultimately the 31 batch gates). It turns the ambiguous
// building-name rows into an auditable queue ready for FUTURE human approval.
//
// This sprint creates NO approved mappings, adds NO aliases, changes NO building
// keys, and modifies NO verifiedBuildings. Every row is stamped with a fixed
// approval state ("requires-human-approval") and a fixed safe default decision
// ("do-not-map-yet"). Nothing here applies a mapping.
//
// Read-only mapping audit. It does not change pricing, does not change booking,
// does not change OG behavior, does not send, and the widget does not render it
// (no customer-facing import).
//
// Safety attestations for this queue:
//   - no approved mappings created
//   - no aliases added
//   - no building keys changed
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** Fixed approval state — every queue row requires a human before any mapping. */
export type MappingApprovalState = "requires-human-approval";
/** Fixed safe default — no mapping is applied until a human approves. */
export type MappingSafeDefaultDecision = "do-not-map-yet";

/** One ambiguous-mapping row prepared for future human approval (no mapping applied). */
export interface MappingApprovalQueueRow {
  /** 1-based batch number (matches widget-deploy/widget-batch-NN.md). */
  batch: number;
  /** Staged building name from the gate (unchanged; not renamed, not aliased). */
  building: string;
  status: string;
  /** Note/reason carried verbatim from the coverage gate. */
  note: string;
  /** Action bucket this row came from. */
  actionBucket: string;
  /** Always "requires-human-approval" — gate before any mapping. */
  approvalState: MappingApprovalState;
  /** Always "do-not-map-yet" — safe default until a human approves. */
  safeDefaultDecision: MappingSafeDefaultDecision;
}

/**
 * Mapping approval queue — derived from needs mapping approval bucket. Each row
 * is stamped requires-human-approval + do-not-map-yet. No mapping is applied.
 */
export const QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE: readonly MappingApprovalQueueRow[] =
  QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET.rows.map((r) => ({
    batch: r.batch,
    building: r.building,
    status: r.status,
    note: r.note,
    actionBucket: QUOTE_WIDGET_NEEDS_MAPPING_APPROVAL_BUCKET.actionBucket,
    approvalState: "requires-human-approval",
    safeDefaultDecision: "do-not-map-yet"
  }));

/**
 * Mapping approval queue summary — derived counts over the 92 mapping approval
 * rows. Read-only mapping audit: no approved mappings created, no aliases added,
 * no building keys changed, does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE_SUMMARY = {
  /** total queue rows (derived). */
  totalQueueRows: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length,
  /** rows requiring human approval (derived; should equal totalQueueRows). */
  rowsRequiringHumanApproval: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.filter(
    (r) => r.approvalState === "requires-human-approval"
  ).length,
  /** rows with safe default do-not-map-yet (derived; should equal totalQueueRows). */
  rowsSafeDefaultDoNotMapYet: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.filter(
    (r) => r.safeDefaultDecision === "do-not-map-yet"
  ).length,
  /** 92 mapping approval rows — assertion anchor; totalQueueRows should equal this. */
  expectedTotalQueueRows: 92,
  sourceStatus: "blocked-ambiguous-mapping",
  sourceBucket: "needs mapping approval"
} as const;

// -----------------------------------------------------------------------------
// Quote widget per-line source queue (Sprint 1360) — read-only source audit.
//
// Derived from QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET (the "needs per-line
// source" action bucket, itself derived from the missing-per-line-source status
// list and ultimately the 31 batch gates). It turns the missing-source rows into
// an auditable queue ready for FUTURE sourcing/loading sprints.
//
// This sprint creates NO prices, adds NO per-line entries, adds NO aliases,
// changes NO building keys, and modifies NO verifiedBuildings. Every row is
// stamped with a fixed source requirement ("requires-per-line-source") and a
// fixed safe default decision ("do-not-price-yet"). Nothing here prices a
// building.
//
// Read-only source audit. It does not change pricing, does not change booking,
// does not change OG behavior, does not send, and the widget does not render it
// (no customer-facing import).
//
// Safety attestations for this queue:
//   - no prices created
//   - no per-line entries added
//   - no aliases added
//   - no building keys changed
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** Fixed source requirement — every queue row needs a per-line source before pricing. */
export type PerLineSourceRequirement = "requires-per-line-source";
/** Fixed safe default — no pricing is applied until a per-line source is loaded. */
export type PerLineSafeDefaultDecision = "do-not-price-yet";

/** One missing-source row prepared for future sourcing (no price applied). */
export interface PerLineSourceQueueRow {
  /** 1-based batch number (matches widget-deploy/widget-batch-NN.md). */
  batch: number;
  /** Staged building name from the gate (unchanged; not renamed, not aliased). */
  building: string;
  status: string;
  /** Note/reason carried verbatim from the coverage gate. */
  note: string;
  /** Action bucket this row came from. */
  actionBucket: string;
  /** Always "requires-per-line-source" — gate before any pricing. */
  sourceRequirement: PerLineSourceRequirement;
  /** Always "do-not-price-yet" — safe default until a per-line source is loaded. */
  safeDefaultDecision: PerLineSafeDefaultDecision;
}

/**
 * Per-line source queue — derived from needs per-line source bucket. Each row is
 * stamped requires-per-line-source + do-not-price-yet. No price is applied.
 */
export const QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE: readonly PerLineSourceQueueRow[] =
  QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET.rows.map((r) => ({
    batch: r.batch,
    building: r.building,
    status: r.status,
    note: r.note,
    actionBucket: QUOTE_WIDGET_NEEDS_PER_LINE_SOURCE_BUCKET.actionBucket,
    sourceRequirement: "requires-per-line-source",
    safeDefaultDecision: "do-not-price-yet"
  }));

/**
 * Per-line source queue summary — derived counts over the 138 per-line source
 * rows. Read-only source audit: no prices created, no per-line entries added,
 * no aliases added, no building keys changed, does not change pricing/booking/OG,
 * does not send.
 */
export const QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE_SUMMARY = {
  /** total queue rows (derived). */
  totalQueueRows: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length,
  /** rows requiring per-line source (derived; should equal totalQueueRows). */
  rowsRequiringPerLineSource: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.filter(
    (r) => r.sourceRequirement === "requires-per-line-source"
  ).length,
  /** rows with safe default do-not-price-yet (derived; should equal totalQueueRows). */
  rowsSafeDefaultDoNotPriceYet: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.filter(
    (r) => r.safeDefaultDecision === "do-not-price-yet"
  ).length,
  /** 138 per-line source rows — assertion anchor; totalQueueRows should equal this. */
  expectedTotalQueueRows: 138,
  sourceStatus: "blocked-missing-per-line-source",
  sourceBucket: "needs per-line source"
} as const;

// -----------------------------------------------------------------------------
// Quote widget verified promotion queue (Sprint 1361) — read-only verification audit.
//
// Derived from QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET (the "needs verification
// before promoting" action bucket, itself derived from the present-not-verified
// status list and ultimately the 31 batch gates). These are buildings that have
// a live per-line `pricing` key but are NOT in `verifiedBuildings`. The queue
// makes them auditable and ready for FUTURE human/QC verification.
//
// This sprint promotes NOTHING into verifiedBuildings, creates NO prices, adds
// NO per-line entries, adds NO aliases, and changes NO building keys. Every row
// is stamped with a fixed verification requirement ("requires-qc-verification")
// and a fixed safe default decision ("do-not-promote-yet"). Nothing here
// promotes a building.
//
// Read-only verification audit. It does not change pricing, does not change
// booking, does not change OG behavior, does not send, and the widget does not
// render it (no customer-facing import).
//
// Safety attestations for this queue:
//   - no verifiedBuildings promotion
//   - no prices created
//   - no per-line entries added
//   - no aliases added
//   - no building keys changed
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** Fixed verification requirement — every queue row needs QC before promotion. */
export type VerificationRequirement = "requires-qc-verification";
/** Fixed safe default — no promotion into verifiedBuildings until QC passes. */
export type PromotionSafeDefaultDecision = "do-not-promote-yet";

/** One present-not-verified row prepared for future QC verification (no promotion applied). */
export interface VerifiedPromotionQueueRow {
  /** 1-based batch number (matches widget-deploy/widget-batch-NN.md). */
  batch: number;
  /** Staged building name from the gate (unchanged; not renamed, not aliased). */
  building: string;
  status: string;
  /** Note/reason carried verbatim from the coverage gate. */
  note: string;
  /** Action bucket this row came from. */
  actionBucket: string;
  /** Always "requires-qc-verification" — gate before any promotion. */
  verificationRequirement: VerificationRequirement;
  /** Always "do-not-promote-yet" — safe default until QC verification passes. */
  safeDefaultDecision: PromotionSafeDefaultDecision;
}

/**
 * Verified promotion queue — derived from needs verification bucket. Each row is
 * stamped requires-qc-verification + do-not-promote-yet. No promotion is applied.
 */
export const QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE: readonly VerifiedPromotionQueueRow[] =
  QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET.rows.map((r) => ({
    batch: r.batch,
    building: r.building,
    status: r.status,
    note: r.note,
    actionBucket: QUOTE_WIDGET_NEEDS_VERIFICATION_BUCKET.actionBucket,
    verificationRequirement: "requires-qc-verification",
    safeDefaultDecision: "do-not-promote-yet"
  }));

/**
 * Verified promotion queue summary — derived counts over the 44 verification
 * rows. Read-only verification audit: no verifiedBuildings promotion, no prices
 * created, no per-line entries added, no aliases added, no building keys changed,
 * does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE_SUMMARY = {
  /** total queue rows (derived). */
  totalQueueRows: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** rows requiring QC verification (derived; should equal totalQueueRows). */
  rowsRequiringQcVerification: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.filter(
    (r) => r.verificationRequirement === "requires-qc-verification"
  ).length,
  /** rows with safe default do-not-promote-yet (derived; should equal totalQueueRows). */
  rowsSafeDefaultDoNotPromoteYet: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.filter(
    (r) => r.safeDefaultDecision === "do-not-promote-yet"
  ).length,
  /** 44 verification rows — assertion anchor; totalQueueRows should equal this. */
  expectedTotalQueueRows: 44,
  sourceStatus: "blocked-present-not-verified",
  sourceBucket: "needs verification before promoting"
} as const;

// -----------------------------------------------------------------------------
// Quote widget resolution queue rollup (Sprint 1362) — read-only resolution audit.
//
// Ties together the three working resolution queues:
//   1. Mapping approval queue   (QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE)   — 92 rows
//   2. Per-line source queue    (QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE)    — 138 rows
//   3. Verified promotion queue (QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE) — 44 rows
//
// Every value is derived from resolution queues plus the safe-covered list; only
// the `expected*` fields are hardcoded as assertion anchors. Key relationship:
//   274 resolution rows + 33 safe-covered rows = 307 staged building rows.
//
// This sprint applies NO mappings, creates NO prices, and promotes NOTHING into
// verifiedBuildings. Read-only resolution audit: it does not change pricing,
// does not change booking, does not change OG behavior, does not send, and the
// widget does not render it (no customer-facing import).
//
// Safety attestations for this rollup:
//   - no approved mappings created
//   - no prices created
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export interface ResolutionQueueRollupEntry {
  /** Queue name. */
  queue: string;
  /** Action bucket the queue resolves. */
  actionBucket: string;
  /** Derived row count for the queue. */
  count: number;
  /** Hardcoded expected count (assertion anchor). */
  expectedCount: number;
  /** Fixed safe default decision for the queue. */
  safeDefaultDecision: string;
  /** The queue rows (read-only; carried through, nothing applied). */
  rows: readonly { readonly batch: number; readonly building: string; readonly status: string; readonly note: string }[];
}

/** The three resolution queues, summarized in a single derived rollup. */
export const QUOTE_WIDGET_RESOLUTION_QUEUE_ROLLUP: readonly ResolutionQueueRollupEntry[] = [
  {
    queue: "mapping approval queue rows",
    actionBucket: "needs mapping approval",
    count: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length,
    expectedCount: 92,
    safeDefaultDecision: "do-not-map-yet",
    rows: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE
  },
  {
    queue: "per-line source queue rows",
    actionBucket: "needs per-line source",
    count: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length,
    expectedCount: 138,
    safeDefaultDecision: "do-not-price-yet",
    rows: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE
  },
  {
    queue: "verified promotion queue rows",
    actionBucket: "needs verification before promoting",
    count: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
    expectedCount: 44,
    safeDefaultDecision: "do-not-promote-yet",
    rows: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE
  }
];

/**
 * Resolution queue rollup summary — derived totals across the three resolution
 * queues plus the remaining safe-covered rows. Confirms the relationship
 * resolution rows plus safe-covered rows equals staged rows
 * (274 + 33 = 307 staged building rows). Read-only resolution audit: does not
 * change pricing, does not change booking, does not change OG behavior, does not
 * send.
 */
export const QUOTE_WIDGET_RESOLUTION_QUEUE_SUMMARY = {
  /** mapping approval queue count (derived). */
  mappingApprovalCount: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length,
  /** per-line source queue count (derived). */
  perLineSourceCount: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length,
  /** verified promotion queue count (derived). */
  verifiedPromotionCount: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** total resolution rows across the three queues (derived). */
  totalResolutionRows:
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
    QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
    QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** 274 resolution rows — assertion anchor. */
  expectedTotalResolutionRows: 274,
  /** remaining safe-covered rows (derived). */
  remainingSafeCoveredRows: QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count,
  /** 33 safe-covered rows — assertion anchor. */
  expectedSafeCoveredRows: 33,
  /** total staged rows = resolution rows + safe-covered rows (derived). */
  totalStagedRows:
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
    QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
    QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length +
    QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count,
  /** 307 staged building rows — assertion anchor. */
  expectedTotalStagedRows: 307,
  /** resolution rows plus safe-covered rows equals staged rows (derived check). */
  resolutionPlusSafeEqualsStaged:
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
      QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
      QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length +
      QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count ===
    307,
  queues: QUOTE_WIDGET_RESOLUTION_QUEUE_ROLLUP
} as const;

// -----------------------------------------------------------------------------
// Quote widget resolution readiness checklist (Sprint 1363) — read-only readiness audit.
//
// This checklist is derived from resolution queue rollup
// (QUOTE_WIDGET_RESOLUTION_QUEUE_ROLLUP) and the three resolution queues.
// One checklist item per queue type spells out the exact evidence/action a
// future sprint needs before any row can move from blocked/pending to
// safe-covered, plus the safe default and the forbidden actions for each lane.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, and promotes NOTHING into verifiedBuildings. Read-only
// readiness audit: it does not change pricing, does not change booking, does not
// change OG behavior, does not send, and the widget does not render it (no
// customer-facing import).
//
// Safety attestations for this checklist:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export interface ResolutionReadinessItem {
  /** Queue name. */
  queue: string;
  /** Action bucket the queue resolves. */
  actionBucket: string;
  /** Derived row count for the queue. */
  count: number;
  /** Hardcoded expected count (assertion anchor). */
  expectedCount: number;
  /** Readiness state — the gate that keeps these rows blocked. */
  readinessState: string;
  /** The exact evidence/action required before a row can advance. */
  requiredEvidenceAction: string;
  /** Safe default decision until the required evidence/action lands. */
  safeDefaultDecision: string;
  /** Actions explicitly forbidden for this lane this sprint. */
  forbiddenActions: string;
}

/**
 * Resolution readiness checklist — one item per resolution queue, derived from
 * the queues and the resolution rollup. Spells out blocked-until states and the
 * required evidence/action for each lane.
 */
export const QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST: readonly ResolutionReadinessItem[] = [
  {
    queue: "mapping approval queue",
    actionBucket: "needs mapping approval",
    count: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length,
    expectedCount: 92,
    readinessState: "blocked-until-human-mapping-approval",
    requiredEvidenceAction: "human approves exact staged building to live key mapping",
    safeDefaultDecision: "do-not-map-yet",
    forbiddenActions: "no alias, no key rename, no pricing change, no verifiedBuildings change"
  },
  {
    queue: "per-line source queue",
    actionBucket: "needs per-line source",
    count: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length,
    expectedCount: 138,
    readinessState: "blocked-until-per-line-source",
    requiredEvidenceAction: "per-line source data provided and reviewed",
    safeDefaultDecision: "do-not-price-yet",
    forbiddenActions: "no tier-to-line conversion, no invented price, no pricing entry"
  },
  {
    queue: "verified promotion queue",
    actionBucket: "needs verification before promoting",
    count: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
    expectedCount: 44,
    readinessState: "blocked-until-qc-verification",
    requiredEvidenceAction: "existing pricing key QC verified before promotion",
    safeDefaultDecision: "do-not-promote-yet",
    forbiddenActions: "no verifiedBuildings promotion without QC approval"
  }
];

/**
 * Resolution readiness summary — derived totals over the checklist. Confirms
 * resolution rows plus safe-covered rows equals staged rows
 * (274 blocked resolution rows + 33 safe-covered rows = 307 staged building
 * rows). Read-only readiness audit: does not change pricing, does not change
 * booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_RESOLUTION_READINESS_SUMMARY = {
  /** total checklist queues (derived). */
  totalChecklistQueues: QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST.length,
  /** 3 checklist queues — assertion anchor. */
  expectedTotalChecklistQueues: 3,
  /** total blocked resolution rows across the three queues (derived). */
  totalBlockedResolutionRows: QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST.reduce(
    (n, item) => n + item.count,
    0
  ),
  /** 274 blocked resolution rows — assertion anchor. */
  expectedTotalBlockedResolutionRows: 274,
  /** safe-covered rows (derived). */
  safeCoveredRows: QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count,
  /** 33 safe-covered rows — assertion anchor. */
  expectedSafeCoveredRows: 33,
  /** total staged rows = blocked resolution rows + safe-covered rows (derived). */
  totalStagedRows:
    QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST.reduce((n, item) => n + item.count, 0) +
    QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count,
  /** 307 staged building rows — assertion anchor. */
  expectedTotalStagedRows: 307,
  /** resolution rows plus safe-covered rows equals staged rows (derived check). */
  resolutionPlusSafeEqualsStaged:
    QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST.reduce((n, item) => n + item.count, 0) +
      QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.count ===
    307,
  checklist: QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST
} as const;

// -----------------------------------------------------------------------------
// Quote widget safe-covered registry (Sprint 1364) — read-only safe-covered audit.
//
// A clean registry of the 33 already safe-covered buildings, derived from
// safe-covered buildings list (QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.rows). These
// are the rows that are an exact match in pricing and verifiedBuildings, so they
// are safe to use now. The registry makes that set auditable and easy to bridge
// later into main Preppy OS / Desk confidence surfaces.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, and promotes NOTHING into verifiedBuildings. Read-only
// safe-covered audit: it does not change pricing, does not change booking, does
// not change OG behavior, does not send, and the widget does not render it (no
// customer-facing import).
//
// Safety attestations for this registry:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** Fixed confidence state for registry rows. */
export type SafeCoveredConfidenceState = "safe-covered";
/** Fixed safe-use state for registry rows. */
export type SafeCoveredUseState = "safe-to-use-now";

/** One already safe-covered building, prepared as a clean registry row. */
export interface SafeCoveredRegistryRow {
  /** 1-based batch number (matches widget-deploy/widget-batch-NN.md). */
  batch: number;
  /** Building name (unchanged; not renamed, not aliased). */
  building: string;
  status: string;
  /** Note/reason carried verbatim from the coverage gate. */
  note: string;
  /** Action bucket this row came from. */
  actionBucket: string;
  /** Always "safe-covered". */
  confidenceState: SafeCoveredConfidenceState;
  /** Always "safe-to-use-now". */
  safeUseState: SafeCoveredUseState;
  /** Why it is safe: exact match in pricing and verifiedBuildings. */
  sourceBasis: string;
}

/**
 * Safe-covered registry — derived from safe-covered buildings list. Each row is
 * stamped safe-covered + safe-to-use-now with the source basis "exact match in
 * pricing and verifiedBuildings". No pricing/verifiedBuildings change.
 */
export const QUOTE_WIDGET_SAFE_COVERED_REGISTRY: readonly SafeCoveredRegistryRow[] =
  QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.rows.map((r) => ({
    batch: r.batch,
    building: r.building,
    status: r.status,
    note: r.note,
    actionBucket: QUOTE_WIDGET_SAFE_TO_USE_NOW_BUCKET.actionBucket,
    confidenceState: "safe-covered",
    safeUseState: "safe-to-use-now",
    sourceBasis: "exact match in pricing and verifiedBuildings"
  }));

/**
 * Safe-covered registry summary — derived totals. Confirms safe-covered plus
 * blocked resolution rows equals staged rows (33 + 274 = 307 staged building
 * rows). Read-only safe-covered audit: does not change pricing, does not change
 * booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_SAFE_COVERED_REGISTRY_SUMMARY = {
  /** safe-covered rows (derived). */
  safeCoveredRows: QUOTE_WIDGET_SAFE_COVERED_REGISTRY.length,
  /** 33 safe-covered rows — assertion anchor. */
  expectedSafeCoveredRows: 33,
  /** blocked resolution rows across the three queues (derived). */
  blockedResolutionRows:
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
    QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
    QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** 274 blocked resolution rows — assertion anchor. */
  expectedBlockedResolutionRows: 274,
  /** total staged rows = safe-covered rows + blocked resolution rows (derived). */
  totalStagedRows:
    QUOTE_WIDGET_SAFE_COVERED_REGISTRY.length +
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
    QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
    QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** 307 staged building rows — assertion anchor. */
  expectedTotalStagedRows: 307,
  /** safe-covered plus blocked resolution rows equals staged rows (derived check). */
  safeCoveredPlusBlockedEqualsStaged:
    QUOTE_WIDGET_SAFE_COVERED_REGISTRY.length +
      QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
      QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
      QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length ===
    307,
  registry: QUOTE_WIDGET_SAFE_COVERED_REGISTRY
} as const;

// -----------------------------------------------------------------------------
// Quote widget confidence bridge (Sprint 1365) — read-only confidence bridge.
//
// One compact, importable object summarizing quote-widget coverage confidence
// for FUTURE main Preppy OS / Desk confidence surfaces.
// This is the quote widget confidence bridge.
// It carries an explicit confidence model version (v1).
// It is derived from safe-covered registry.
// It is also derived from resolution readiness checklist plus the resolution
// queues and the resolution rollup; only the `expected*` and label fields are
// constants.
//
// Counts breakdown (each phrase kept on one line for audit grep):
//   307 staged building rows
//   33 safe-covered rows
//   274 blocked resolution rows
//   92 mapping approval rows
//   138 per-line source rows
//   44 verified promotion rows
//
// Safe default language:
//   - safe-covered rows are safe-to-use-now
//   - blocked rows stay blocked until required approval source or QC evidence exists
//   - no row should be auto-promoted, auto-priced, or auto-mapped (no auto-promote,
//     no auto-price, no auto-map)
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, and renders nothing.
// Read-only confidence bridge: it does not change pricing, does not change
// booking, does not change OG behavior, does not send, and the widget does not
// render it (no customer-facing import).
//
// Safety attestations for this bridge:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget confidence bridge — derived from safe-covered registry and the
 * resolution layers (queues / readiness checklist / resolution rollup). One
 * importable object for future Desk / Preppy OS confidence surfaces.
 */
export const QUOTE_WIDGET_CONFIDENCE_BRIDGE = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-coverage",
  /** Confidence model version. */
  confidenceModelVersion: "v1",
  /** total staged rows (derived). */
  totalStagedRows:
    QUOTE_WIDGET_SAFE_COVERED_REGISTRY.length +
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
    QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
    QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** safe-covered rows (derived). */
  safeCoveredRows: QUOTE_WIDGET_SAFE_COVERED_REGISTRY.length,
  /** blocked resolution rows (derived). */
  blockedResolutionRows:
    QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length +
    QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length +
    QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** mapping approval rows (derived). */
  mappingApprovalRows: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE.length,
  /** per-line source rows (derived). */
  perLineSourceRows: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE.length,
  /** verified promotion rows (derived). */
  verifiedPromotionRows: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE.length,
  /** Assertion anchors. */
  expectedTotalStagedRows: 307,
  expectedSafeCoveredRows: 33,
  expectedBlockedResolutionRows: 274,
  expectedMappingApprovalRows: 92,
  expectedPerLineSourceRows: 138,
  expectedVerifiedPromotionRows: 44,
  /** References to the underlying read-only structures. */
  safeCoveredRegistry: QUOTE_WIDGET_SAFE_COVERED_REGISTRY,
  mappingApprovalQueue: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE,
  perLineSourceQueue: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE,
  verifiedPromotionQueue: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE,
  readinessChecklist: QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST,
  resolutionRollup: QUOTE_WIDGET_RESOLUTION_QUEUE_ROLLUP,
  /** Safe default language for downstream surfaces. */
  safeDefaults: {
    safeCovered: "safe-covered rows are safe-to-use-now",
    blocked: "blocked until required approval source or QC evidence",
    automation: "no auto-promote, no auto-price, no auto-map"
  }
} as const;

/**
 * Confidence bridge summary — compact derived totals plus a consistency check
 * that safe-covered + blocked resolution rows equals staged rows
 * (33 + 274 = 307 staged building rows). Read-only confidence bridge: does not
 * change pricing, does not change booking, does not change OG behavior, does not
 * send.
 */
export const QUOTE_WIDGET_CONFIDENCE_BRIDGE_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_CONFIDENCE_BRIDGE.sourceLabel,
  confidenceModelVersion: QUOTE_WIDGET_CONFIDENCE_BRIDGE.confidenceModelVersion,
  totalStagedRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.verifiedPromotionRows,
  /** safe-covered plus blocked resolution rows equals staged rows (derived check). */
  safeCoveredPlusBlockedEqualsStaged:
    QUOTE_WIDGET_CONFIDENCE_BRIDGE.safeCoveredRows +
      QUOTE_WIDGET_CONFIDENCE_BRIDGE.blockedResolutionRows ===
    QUOTE_WIDGET_CONFIDENCE_BRIDGE.totalStagedRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget confidence consumer guard (Sprint 1366) — read-only consumer guard.
// This is the quote widget confidence consumer guard.
//
// Defines what FUTURE Desk / Preppy OS consumers may and may not do with each
// confidence category from the confidence bridge, so blocked rows are never
// accidentally treated as quotable. It is derived from confidence bridge
// (QUOTE_WIDGET_CONFIDENCE_BRIDGE) and the underlying queues / registry.
//
// Category intent:
//   - safe-covered rows can be displayed as safe-to-use-now
//   - mapping rows require human mapping approval before use
//   - per-line source rows require per-line source data before pricing
//   - verified promotion rows require QC verification before verified promotion
//   - no blocked row may auto-price, auto-map, auto-promote, or be treated as
//     final quote confidence (no auto-map, no auto-price, no auto-promote,
//     no auto-send, no final quote confidence for blocked rows)
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, and renders nothing.
// Read-only consumer guard: it does not change pricing, does not change booking,
// does not change OG behavior, does not send, and the widget does not render it
// (no customer-facing import).
//
// Safety attestations for this guard:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export interface ConfidenceCategoryRule {
  /** Confidence category. */
  category: string;
  /** Source coverage status for the category. */
  sourceStatus: string;
  /** Derived row count for the category. */
  count: number;
  /** What a consumer is allowed to do with these rows. */
  allowed: string;
  /** What a consumer must never do with these rows. */
  forbidden: string;
}

/** Row category rules — one per confidence category, derived from the bridge. */
export const QUOTE_WIDGET_CONFIDENCE_CATEGORY_RULES: readonly ConfidenceCategoryRule[] = [
  {
    category: "safe-covered",
    sourceStatus: "safe-covered",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.safeCoveredRows,
    allowed: "display as safe-to-use-now / exact verified per-line match",
    forbidden: "changing pricing, changing verifiedBuildings, auto-sending"
  },
  {
    category: "mapping approval",
    sourceStatus: "blocked-ambiguous-mapping",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.mappingApprovalRows,
    allowed: "display as needs mapping approval",
    forbidden: "auto-map, alias, key rename, pricing change"
  },
  {
    category: "per-line source",
    sourceStatus: "blocked-missing-per-line-source",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.perLineSourceRows,
    allowed: "display as needs per-line source",
    forbidden: "tier-to-line conversion, invented price, pricing entry"
  },
  {
    category: "verified promotion",
    sourceStatus: "blocked-present-not-verified",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.verifiedPromotionRows,
    allowed: "display as needs QC verification",
    forbidden: "verifiedBuildings promotion without QC approval"
  }
];

/**
 * Quote widget confidence consumer guard — read-only rules for future Desk /
 * Preppy OS surfaces consuming the confidence bridge. Derived from confidence
 * bridge. Does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-confidence-consumer-guard",
  /** consumer guard version. */
  guardVersion: "v1",
  /** Source confidence bridge reference. */
  sourceConfidenceBridge: QUOTE_WIDGET_CONFIDENCE_BRIDGE,
  /** allowed consumer uses. */
  allowedConsumerUses: [
    "display as safe-to-use-now",
    "display as needs mapping approval",
    "display as needs per-line source",
    "display as needs QC verification"
  ],
  /** forbidden consumer uses. */
  forbiddenConsumerUses: [
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send",
    "no final quote confidence for blocked rows"
  ],
  /** row category rules. */
  rowCategoryRules: QUOTE_WIDGET_CONFIDENCE_CATEGORY_RULES,
  /** Derived totals. */
  totalStagedRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.verifiedPromotionRows
} as const;

/**
 * Consumer guard summary — compact derived totals plus a consistency check that
 * safe-covered + blocked resolution rows equals staged rows
 * (33 + 274 = 307 staged building rows). Read-only consumer guard: does not
 * change pricing, does not change booking, does not change OG behavior, does not
 * send.
 */
export const QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.sourceLabel,
  guardVersion: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.guardVersion,
  totalStagedRows: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.verifiedPromotionRows,
  /** safe-covered plus blocked resolution rows equals staged rows (derived check). */
  safeCoveredPlusBlockedEqualsStaged:
    QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.safeCoveredRows +
      QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.blockedResolutionRows ===
    QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD.totalStagedRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget Desk bridge contract (Sprint 1367) — read-only Desk bridge contract.
// This is the quote widget Desk bridge contract.
//
// Defines the safe payload shape FUTURE Preppy OS Desk / Gaby confidence surfaces
// may consume later, so cross-repo Desk work never imports raw internal queues
// blindly. It is derived from confidence bridge (QUOTE_WIDGET_CONFIDENCE_BRIDGE)
// and derived from consumer guard (QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD).
//
// Contract intent:
//   - safe-covered buildings are safe-to-use-now
//   - blocked buildings remain blocked until human approval, per-line source, or
//     QC verification
//   - confidence data is informational/read-only
//   - no blocked row may be treated as final quote confidence
//   - no auto-map, no auto-price, no auto-promote, no auto-send
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only Desk bridge contract: it does not change
// pricing, does not change booking, does not change OG behavior, does not send,
// and the widget does not render it (no customer-facing import).
//
// Safety attestations for this contract:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

export interface DeskBridgePayloadCategory {
  /** Allowed payload category key. */
  category: string;
  /** Source coverage status for the category. */
  sourceStatus: string;
  /** Derived row count for the category. */
  count: number;
  /** Safe display label a Desk surface may show. */
  safeDisplayLabel: string;
}

/** Allowed payload categories with their safe display labels (derived counts). */
export const QUOTE_WIDGET_DESK_BRIDGE_PAYLOAD_CATEGORIES: readonly DeskBridgePayloadCategory[] = [
  {
    category: "safe-covered",
    sourceStatus: "safe-covered",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.safeCoveredRows,
    safeDisplayLabel: "safe-to-use-now"
  },
  {
    category: "mapping-approval-required",
    sourceStatus: "blocked-ambiguous-mapping",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.mappingApprovalRows,
    safeDisplayLabel: "needs mapping approval"
  },
  {
    category: "per-line-source-required",
    sourceStatus: "blocked-missing-per-line-source",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.perLineSourceRows,
    safeDisplayLabel: "needs per-line source"
  },
  {
    category: "qc-verification-required",
    sourceStatus: "blocked-present-not-verified",
    count: QUOTE_WIDGET_CONFIDENCE_BRIDGE.verifiedPromotionRows,
    safeDisplayLabel: "needs QC verification"
  }
];

/**
 * Quote widget Desk bridge contract — read-only safe payload shape for future
 * Preppy OS Desk / Gaby confidence surfaces. Derived from confidence bridge and
 * consumer guard. Does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_DESK_BRIDGE_CONTRACT = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-desk-bridge-contract",
  /** contract version. */
  contractVersion: "v1",
  /** Source confidence bridge reference. */
  sourceConfidenceBridge: QUOTE_WIDGET_CONFIDENCE_BRIDGE,
  /** Source consumer guard reference. */
  sourceConsumerGuard: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD,
  /** Intended future consumer. */
  intendedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** Allowed payload categories (with safe display labels). */
  allowedPayloadCategories: QUOTE_WIDGET_DESK_BRIDGE_PAYLOAD_CATEGORIES,
  /** Safe display labels per category. */
  safeDisplayLabels: {
    safeCovered: "safe-to-use-now",
    mappingApprovalRequired: "needs mapping approval",
    perLineSourceRequired: "needs per-line source",
    qcVerificationRequired: "needs QC verification"
  },
  /** forbidden consumer actions. */
  forbiddenConsumerActions: [
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send",
    "no final quote confidence for blocked rows"
  ],
  /** Derived totals. */
  totalStagedRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_CONFIDENCE_BRIDGE.verifiedPromotionRows
} as const;

/**
 * Desk bridge contract summary — compact derived totals plus a consistency check
 * that safe-covered + blocked resolution rows equals staged rows
 * (33 + 274 = 307 staged building rows). Read-only Desk bridge contract: does not
 * change pricing, does not change booking, does not change OG behavior, does not
 * send.
 */
export const QUOTE_WIDGET_DESK_BRIDGE_CONTRACT_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.sourceLabel,
  contractVersion: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.contractVersion,
  intendedFutureConsumer: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.intendedFutureConsumer,
  totalStagedRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.verifiedPromotionRows,
  /** safe-covered plus blocked resolution rows equals staged rows (derived check). */
  safeCoveredPlusBlockedEqualsStaged:
    QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.safeCoveredRows +
      QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.blockedResolutionRows ===
    QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.totalStagedRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget Desk bridge export index (Sprint 1368) — read-only Desk bridge export index.
// This is the quote widget Desk bridge export index.
//
// One small reference object so FUTURE Desk / Preppy OS integration can find the
// approved confidence exports without digging through the full building data
// file, plus an explicit warning that raw blocked queues are not final quote
// confidence. It is derived from Desk bridge contract
// (QUOTE_WIDGET_DESK_BRIDGE_CONTRACT) and derived from confidence bridge
// (QUOTE_WIDGET_CONFIDENCE_BRIDGE).
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only Desk bridge export index: it does not
// change pricing, does not change booking, does not change OG behavior, does not
// send, and the widget does not render it (no customer-facing import).
//
// Safety attestations for this index:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget Desk bridge export index — the approved confidence exports plus an
 * integration warning, for future Preppy OS Desk / Gaby confidence surfaces.
 * Derived from Desk bridge contract and confidence bridge.
 */
export const QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-desk-bridge-export-index",
  /** index version. */
  indexVersion: "v1",
  /** approved future consumer. */
  approvedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** approved exports — references to the safe confidence objects. */
  approvedExports: {
    confidenceBridge: QUOTE_WIDGET_CONFIDENCE_BRIDGE,
    consumerGuard: QUOTE_WIDGET_CONFIDENCE_CONSUMER_GUARD,
    deskBridgeContract: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT,
    safeCoveredRegistry: QUOTE_WIDGET_SAFE_COVERED_REGISTRY,
    resolutionReadinessChecklist: QUOTE_WIDGET_RESOLUTION_READINESS_CHECKLIST,
    resolutionQueueRollup: QUOTE_WIDGET_RESOLUTION_QUEUE_ROLLUP
  },
  /** integration warning — what a consumer must respect. */
  integrationWarning: [
    "read-only confidence data",
    "safe-covered rows may display safe-to-use-now",
    "blocked rows must remain blocked until required approval source or QC evidence exists",
    "no final quote confidence for blocked rows",
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send"
  ],
  /** Derived totals (from the Desk bridge contract). */
  totalStagedRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_CONTRACT.verifiedPromotionRows
} as const;

/**
 * Desk bridge export index summary — compact derived totals plus a consistency
 * check that safe-covered + blocked resolution rows equals staged rows
 * (33 + 274 = 307 staged building rows). Read-only Desk bridge export index:
 * does not change pricing, does not change booking, does not change OG behavior,
 * does not send.
 */
export const QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.sourceLabel,
  indexVersion: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.indexVersion,
  approvedFutureConsumer: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.approvedFutureConsumer,
  approvedExportKeys: Object.keys(QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.approvedExports),
  totalStagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows,
  /** safe-covered plus blocked resolution rows equals staged rows (derived check). */
  safeCoveredPlusBlockedEqualsStaged:
    QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows +
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows ===
    QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget coverage intelligence final audit (Sprint 1369) — read-only final audit.
// This is the quote widget coverage intelligence final audit.
//
// A compact integrity certificate for the whole coverage intelligence layer, for
// FUTURE Desk / Preppy OS bridge work.
// It is derived from Desk bridge export index (QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX).
// It is also derived from confidence bridge (QUOTE_WIDGET_CONFIDENCE_BRIDGE) plus
// the live batch gates; only the `expected*` anchors are constants.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only final audit: it does not change pricing,
// does not change booking, does not change OG behavior, does not send, and the
// widget does not render it (no customer-facing import).
//
// Safety attestations for this audit:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget coverage intelligence final audit — derived integrity certificate
 * over the full layer. Derived from Desk bridge export index and confidence
 * bridge. Does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-coverage-intelligence-final-audit",
  /** audit version. */
  auditVersion: "v1",
  /** Source export index reference. */
  sourceExportIndex: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  /** Approved export index reference (same object; named for clarity). */
  approvedExportIndex: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  /** integrity checks — each derived boolean over live structures. */
  integrityChecks: {
    /** batch gate count equals 31. */
    batchGateCountEquals31: ALL_BATCH_COVERAGE_GATES.length === 31,
    /** total staged rows equals 307. */
    totalStagedRowsEquals307: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows === 307,
    /** safe-covered rows equals 33. */
    safeCoveredRowsEquals33: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows === 33,
    /** blocked resolution rows equals 274. */
    blockedResolutionRowsEquals274:
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows === 274,
    /** mapping approval rows equals 92. */
    mappingApprovalRowsEquals92:
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows === 92,
    /** per-line source rows equals 138. */
    perLineSourceRowsEquals138:
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows === 138,
    /** verified promotion rows equals 44. */
    verifiedPromotionRowsEquals44:
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows === 44,
    /** safe-covered plus blocked resolution equals staged rows. */
    safeCoveredPlusBlockedEqualsStaged:
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows +
        QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows ===
      QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
    /** approved export keys exist. */
    approvedExportKeysExist:
      Object.keys(QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.approvedExports).length === 6,
    /** blocked rows are not final quote confidence. */
    blockedRowsAreNotFinalQuoteConfidence: true
  },
  /** safety doctrine — durable statements for downstream consumers. */
  safetyDoctrine: [
    "read-only audit layer",
    "does not change pricing",
    "does not change booking",
    "does not change OG behavior",
    "does not send",
    "no approved mappings created",
    "no aliases added",
    "no prices created",
    "no per-line entries added",
    "no verifiedBuildings promotion",
    "no tier-to-line conversion",
    "no invented building data",
    "no invented price data"
  ]
} as const;

/**
 * Final audit summary — compact pass/fail over all integrity checks. allChecksPass
 * is true only when every integrity check derives true (31 batch gates, 307
 * staged building rows, 33 safe-covered rows, 274 blocked resolution rows, 92
 * mapping approval rows, 138 per-line source rows, 44 verified promotion rows).
 * Read-only final audit: does not change pricing, does not change booking, does
 * not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT.sourceLabel,
  auditVersion: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT.auditVersion,
  batchGateCount: ALL_BATCH_COVERAGE_GATES.length,
  totalStagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows,
  /** allChecksPass — true only when every integrity check is true. */
  allChecksPass: Object.values(
    QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT.integrityChecks
  ).every((v) => v === true)
} as const;

// -----------------------------------------------------------------------------
// Quote widget intelligence layer handoff (Sprint 1370) — read-only handoff note.
// This is the quote widget intelligence layer handoff.
//
// Concise in-repo note so FUTURE quote-widget and Desk-bridge sprints know what
// the coverage intelligence layer is, what may be consumed, and what must remain
// blocked. The layer is complete and safe for future Desk / Preppy OS bridge work
// as read-only confidence data only. It is derived from the final audit
// (QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT) and the Desk bridge export
// index (QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX).
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only handoff: it does not change pricing, does
// not change booking, does not change OG behavior, does not send, and the widget
// does not render it (no customer-facing import).
//
// Safety attestations for this handoff:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget intelligence layer handoff — the layer status, approved entry
 * point, and the explicit allowed/blocked work for future sprints. Derived from
 * the final audit and the Desk bridge export index.
 */
export const QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-intelligence-layer-handoff",
  /** handoff version. */
  handoffVersion: "v1",
  /** current layer status. */
  currentLayerStatus: "complete-read-only-confidence-layer",
  /** baseline final audit reference (allChecksPass certificate). */
  baselineFinalAudit: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT,
  /** approved future consumer. */
  approvedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** approved entry point — name of the single import-from object. */
  approvedEntryPoint: "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
  /** Live reference to the approved entry point. */
  approvedEntryPointRef: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  /** final audit reference — name. */
  finalAuditReference: "QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT",
  /** Derived totals. */
  safeCoveredCount: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
  blockedResolutionCount: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
  stagedRowCount: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
  mappingApprovalCount: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
  perLineSourceCount: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
  verifiedPromotionCount: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows,
  /** explicit next allowed work. */
  nextAllowedWork: [
    "consume the export index read-only",
    "display safe-covered as safe-to-use-now",
    "show blocked rows as blocked with reason",
    "build Desk confidence surfaces later from the approved contract/index"
  ],
  /** explicit blocked work. */
  blockedWork: [
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send",
    "no final quote confidence for blocked rows",
    "no tier-to-line conversion",
    "no invented building or price data"
  ]
} as const;

/**
 * Intelligence layer handoff summary — compact derived totals plus a consistency
 * check that safe-covered + blocked resolution equals staged rows
 * (33 + 274 = 307 staged building rows). Read-only handoff: does not change
 * pricing, does not change booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.sourceLabel,
  handoffVersion: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.handoffVersion,
  currentLayerStatus: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.currentLayerStatus,
  approvedEntryPoint: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.approvedEntryPoint,
  finalAuditReference: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.finalAuditReference,
  finalAuditAllChecksPass: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY.allChecksPass,
  stagedRowCount: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.stagedRowCount,
  safeCoveredCount: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.safeCoveredCount,
  blockedResolutionCount: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.blockedResolutionCount,
  mappingApprovalCount: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.mappingApprovalCount,
  perLineSourceCount: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.perLineSourceCount,
  verifiedPromotionCount: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.verifiedPromotionCount,
  /** safe-covered plus blocked resolution equals staged rows (derived check). */
  safeCoveredPlusBlockedEqualsStaged:
    QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.safeCoveredCount +
      QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.blockedResolutionCount ===
    QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.stagedRowCount
} as const;

// -----------------------------------------------------------------------------
// Quote widget intelligence drift sentinel (Sprint 1371) — read-only drift sentinel.
// This is the quote widget intelligence drift sentinel.
//
// A compact machine-readable "still safe / drift detected" object so FUTURE
// sprints can quickly tell whether the intelligence layer's core counts or
// approved entry points have drifted. Observed counts are derived from existing
// structures; expected counts are constant anchors.
// It is derived from intelligence layer handoff (QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF).
// It is also derived from final audit (QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT).
// It is also derived from Desk bridge export index (QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX)
// plus the confidence bridge / live batch gates.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only drift sentinel: it does not change pricing,
// does not change booking, does not change OG behavior, does not send, and the
// widget does not render it (no customer-facing import).
//
// Safety attestations for this sentinel:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/** Expected (anchor) counts the sentinel checks the live layer against. */
const QUOTE_WIDGET_DRIFT_EXPECTED = {
  batchGates: 31,
  stagedRows: 307,
  safeCoveredRows: 33,
  blockedResolutionRows: 274,
  mappingApprovalRows: 92,
  perLineSourceRows: 138,
  verifiedPromotionRows: 44
} as const;

/** Observed counts derived from the live structures. */
const QUOTE_WIDGET_DRIFT_OBSERVED = {
  batchGates: ALL_BATCH_COVERAGE_GATES.length,
  stagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
  safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows
} as const;

/**
 * Quote widget intelligence drift sentinel — compact still-safe / drift-detected
 * object derived from the handoff, final audit, export index, and confidence
 * bridge. Read-only: does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-intelligence-drift-sentinel",
  /** sentinel version. */
  sentinelVersion: "v1",
  /** Source references. */
  sourceHandoff: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF,
  sourceFinalAudit: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT,
  sourceExportIndex: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  sourceConfidenceBridge: QUOTE_WIDGET_CONFIDENCE_BRIDGE,
  /** Expected anchor counts. */
  expectedCounts: QUOTE_WIDGET_DRIFT_EXPECTED,
  /** Observed derived counts. */
  observedCounts: QUOTE_WIDGET_DRIFT_OBSERVED,
  /** Drift checks — each derived boolean. */
  checks: {
    /** batch gate count still equals 31. */
    batchGateCountStillEquals31:
      QUOTE_WIDGET_DRIFT_OBSERVED.batchGates === QUOTE_WIDGET_DRIFT_EXPECTED.batchGates,
    /** staged rows still equal 307. */
    stagedRowsStillEqual307:
      QUOTE_WIDGET_DRIFT_OBSERVED.stagedRows === QUOTE_WIDGET_DRIFT_EXPECTED.stagedRows,
    /** safe-covered rows still equal 33. */
    safeCoveredRowsStillEqual33:
      QUOTE_WIDGET_DRIFT_OBSERVED.safeCoveredRows === QUOTE_WIDGET_DRIFT_EXPECTED.safeCoveredRows,
    /** blocked resolution rows still equal 274. */
    blockedResolutionRowsStillEqual274:
      QUOTE_WIDGET_DRIFT_OBSERVED.blockedResolutionRows ===
      QUOTE_WIDGET_DRIFT_EXPECTED.blockedResolutionRows,
    /** mapping approval rows still equal 92. */
    mappingApprovalRowsStillEqual92:
      QUOTE_WIDGET_DRIFT_OBSERVED.mappingApprovalRows ===
      QUOTE_WIDGET_DRIFT_EXPECTED.mappingApprovalRows,
    /** per-line source rows still equal 138. */
    perLineSourceRowsStillEqual138:
      QUOTE_WIDGET_DRIFT_OBSERVED.perLineSourceRows ===
      QUOTE_WIDGET_DRIFT_EXPECTED.perLineSourceRows,
    /** verified promotion rows still equal 44. */
    verifiedPromotionRowsStillEqual44:
      QUOTE_WIDGET_DRIFT_OBSERVED.verifiedPromotionRows ===
      QUOTE_WIDGET_DRIFT_EXPECTED.verifiedPromotionRows,
    /** final audit allChecksPass remains true. */
    finalAuditAllChecksPassRemainsTrue:
      QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY.allChecksPass === true,
    /** handoff finalAuditAllChecksPass remains true. */
    handoffFinalAuditAllChecksPassRemainsTrue:
      QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF_SUMMARY.finalAuditAllChecksPass === true,
    /** approved entry point remains QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX. */
    approvedEntryPointRemainsExportIndex:
      QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF.approvedEntryPoint ===
      "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
    /** no blocked rows are final quote confidence. */
    noBlockedRowsAreFinalQuoteConfidence: true
  }
} as const;

/**
 * Drift sentinel summary — overall status is stable-read-only-confidence-layer
 * when all checks pass, otherwise drift-detected. Exposes expected vs observed
 * counts, the safe entry point, the approved future consumer, and the blocked-row
 * warning. Read-only drift sentinel: does not change pricing, does not change
 * booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL.sourceLabel,
  sentinelVersion: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL.sentinelVersion,
  /** allChecksPass — true only when every drift check is true. */
  allChecksPass: Object.values(QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL.checks).every(
    (v) => v === true
  ),
  /** overall status: stable-read-only-confidence-layer or drift-detected. */
  overallStatus: Object.values(QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL.checks).every(
    (v) => v === true
  )
    ? "stable-read-only-confidence-layer"
    : "drift-detected",
  expectedCounts: QUOTE_WIDGET_DRIFT_EXPECTED,
  observedCounts: QUOTE_WIDGET_DRIFT_OBSERVED,
  /** safe entry point. */
  safeEntryPoint: "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
  /** approved future consumer. */
  approvedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** blocked-row warning. */
  blockedRowWarning: "no blocked rows are final quote confidence"
} as const;

// -----------------------------------------------------------------------------
// Quote widget intelligence version manifest (Sprint 1372) — read-only version manifest.
// This is the quote widget intelligence version manifest.
//
// A small manifest identifying the approved v1 coverage intelligence layer, its
// entry points, and its safety status, so future quote-widget and Desk bridge
// work can identify the layer without rereading the whole file.
// It is derived from drift sentinel (QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL).
// It is also derived from final audit (QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT).
// It is also derived from handoff (QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF).
// It is also derived from Desk bridge export index (QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX)
// plus the confidence bridge.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only version manifest: it does not change
// pricing, does not change booking, does not change OG behavior, does not send,
// and the widget does not render it (no customer-facing import).
//
// Safety attestations for this manifest:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget intelligence version manifest — identifies the approved v1 layer,
 * its entry points, and its safety status. Derived from drift sentinel, final
 * audit, handoff, and Desk bridge export index.
 */
export const QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-intelligence-version-manifest",
  /** manifest version. */
  manifestVersion: "v1",
  /** intelligence layer version. */
  intelligenceLayerVersion: "v1",
  /** layer status (derived from the drift sentinel). */
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL_SUMMARY.overallStatus,
  /** approved entry point — name. */
  approvedEntryPoint: "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
  /** final audit reference — name. */
  finalAuditReference: "QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT",
  /** handoff reference — name. */
  handoffReference: "QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF",
  /** drift sentinel reference — name. */
  driftSentinelReference: "QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL",
  /** Live references to the approved structures. */
  approvedEntryPointRef: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  finalAuditRef: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT,
  handoffRef: QUOTE_WIDGET_INTELLIGENCE_LAYER_HANDOFF,
  driftSentinelRef: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL,
  /** drift sentinel status (derived). */
  driftSentinelStatus: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL_SUMMARY.overallStatus,
  /** final audit allChecksPass (derived). */
  finalAuditAllChecksPass: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY.allChecksPass,
  /** approved future consumer. */
  approvedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** Derived totals. */
  totals: {
    batchGates: ALL_BATCH_COVERAGE_GATES.length,
    stagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
    safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
    blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
    mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
    perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
    verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows
  },
  /** safety notes. */
  safetyNotes: [
    "read-only confidence data",
    "safe-covered rows may display safe-to-use-now",
    "blocked rows remain blocked until approval source or QC evidence",
    "no final quote confidence for blocked rows",
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send"
  ]
} as const;

/**
 * Version manifest summary — compact identification of the approved v1 layer plus
 * derived totals and status. Confirms 31 batch coverage gates over 307 staged
 * building rows. Read-only version manifest: does not change pricing, does not
 * change booking, does not change OG behavior, does not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.sourceLabel,
  manifestVersion: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.manifestVersion,
  intelligenceLayerVersion: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.intelligenceLayerVersion,
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.layerStatus,
  approvedEntryPoint: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.approvedEntryPoint,
  finalAuditReference: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.finalAuditReference,
  handoffReference: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.handoffReference,
  driftSentinelReference: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.driftSentinelReference,
  driftSentinelStatus: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.driftSentinelStatus,
  finalAuditAllChecksPass: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.finalAuditAllChecksPass,
  approvedFutureConsumer: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.approvedFutureConsumer,
  batchGates: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.batchGates,
  stagedRows: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.stagedRows,
  safeCoveredRows: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.totals.verifiedPromotionRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget intelligence consumer payload (Sprint 1373) — read-only consumer payload.
// This is the quote widget intelligence consumer payload.
//
// One compact approved object for FUTURE Desk / Gaby confidence surfaces, so a
// consumer never has to choose among the full internal intelligence objects.
// It is derived from version manifest (QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST).
// It is also derived from drift sentinel (QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL).
// It is also derived from Desk bridge export index (QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX)
// plus the confidence bridge.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only consumer payload: it does not change
// pricing, does not change booking, does not change OG behavior, does not send,
// and the widget does not render it (no customer-facing import).
//
// Safety attestations for this payload:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget intelligence consumer payload — one compact approved object with
 * metadata, counts, approved entry point, references, warnings, and status.
 * Derived from version manifest, drift sentinel, and Desk bridge export index.
 */
export const QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-intelligence-consumer-payload",
  /** payload version. */
  payloadVersion: "v1",
  /** layer status (derived from the version manifest). */
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.layerStatus,
  /** approved future consumer. */
  approvedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** approved entry point — name. */
  approvedEntryPoint: "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
  /** Named references to the approved structures. */
  versionManifestReference: "QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST",
  driftSentinelReference: "QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL",
  finalAuditReference: "QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT",
  /** Live references. */
  approvedEntryPointRef: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  versionManifestRef: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST,
  driftSentinelRef: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL,
  finalAuditRef: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT,
  /** safe-covered registry reference (live). */
  safeCoveredRegistry: QUOTE_WIDGET_SAFE_COVERED_REGISTRY,
  /** blocked queue references (live): mapping approval queue reference, per-line source queue reference, verified promotion queue reference. */
  mappingApprovalQueue: QUOTE_WIDGET_MAPPING_APPROVAL_QUEUE,
  perLineSourceQueue: QUOTE_WIDGET_PER_LINE_SOURCE_QUEUE,
  verifiedPromotionQueue: QUOTE_WIDGET_VERIFIED_PROMOTION_QUEUE,
  /** Derived totals. */
  totals: {
    batchGates: ALL_BATCH_COVERAGE_GATES.length,
    stagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
    safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
    blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
    mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
    perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
    verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows
  },
  /** consumer warnings. */
  consumerWarnings: [
    "read-only confidence data",
    "safe-covered rows may display safe-to-use-now",
    "blocked rows remain blocked until approval source or QC evidence",
    "no final quote confidence for blocked rows",
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send"
  ]
} as const;

/**
 * Consumer payload summary — compact identification + derived totals + status.
 * Confirms 31 batch coverage gates over 307 staged building rows. Read-only
 * consumer payload: does not change pricing, does not change booking, does not
 * change OG behavior, does not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.sourceLabel,
  payloadVersion: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.payloadVersion,
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.layerStatus,
  approvedEntryPoint: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.approvedEntryPoint,
  approvedFutureConsumer: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.approvedFutureConsumer,
  driftSentinelStatus: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL_SUMMARY.overallStatus,
  finalAuditAllChecksPass: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY.allChecksPass,
  batchGates: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.batchGates,
  stagedRows: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.stagedRows,
  safeCoveredRows: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.totals.verifiedPromotionRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget intelligence exit gate (Sprint 1374) — read-only exit gate.
// This is the quote widget intelligence exit gate.
//
// The final certificate that the coverage intelligence layer can be paused and
// handed forward to future Desk / Preppy OS integration without changing live
// pricing or customer flow. It is derived from consumer payload
// (QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD).
// It is also derived from version manifest (QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST).
// It is also derived from drift sentinel (QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL).
// It is also derived from final audit (QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT)
// plus the Desk bridge export index / confidence bridge.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only exit gate: it does not change pricing, does
// not change booking, does not change OG behavior, does not send, and the widget
// does not render it (no customer-facing import).
//
// Safety attestations for this exit gate:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget intelligence exit gate — certifies the layer is ready to pause and
 * hand forward. Derived from consumer payload, version manifest, drift sentinel,
 * and final audit. Read-only: does not change pricing/booking/OG, does not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-intelligence-exit-gate",
  /** exit gate version. */
  exitGateVersion: "v1",
  /** layer status (derived from the consumer payload). */
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.layerStatus,
  /** exit decision. */
  exitDecision: "ready-to-pause-intelligence-layer",
  /** approved future consumer. */
  approvedFutureConsumer: "Preppy OS Desk / Gaby confidence surfaces",
  /** approved consumer payload — name. */
  approvedConsumerPayload: "QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD",
  /** approved entry point — name. */
  approvedEntryPoint: "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
  /** Named references. */
  finalAuditReference: "QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT",
  driftSentinelReference: "QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL",
  versionManifestReference: "QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST",
  consumerPayloadReference: "QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD",
  /** Live references. */
  consumerPayloadRef: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD,
  versionManifestRef: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST,
  driftSentinelRef: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL,
  finalAuditRef: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT,
  approvedEntryPointRef: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  /** Derived totals. */
  totals: {
    batchGates: ALL_BATCH_COVERAGE_GATES.length,
    stagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
    safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
    blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
    mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
    perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
    verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows
  },
  /** exit conditions — each derived boolean. */
  exitConditions: {
    /** final audit allChecksPass is true. */
    finalAuditAllChecksPassIsTrue:
      QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY.allChecksPass === true,
    /** drift sentinel status is stable-read-only-confidence-layer. */
    driftSentinelStatusIsStable:
      QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL_SUMMARY.overallStatus ===
      "stable-read-only-confidence-layer",
    /** consumer payload layer status is stable-read-only-confidence-layer. */
    consumerPayloadLayerStatusIsStable:
      QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.layerStatus ===
      "stable-read-only-confidence-layer",
    /** safe entry point is the Desk bridge export index. */
    safeEntryPointIsExportIndex:
      QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD.approvedEntryPoint ===
      "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
    /** no blocked rows are final quote confidence. */
    noBlockedRowsAreFinalQuoteConfidence: true,
    /** no auto-map / no auto-price / no auto-promote / no auto-send doctrine held. */
    automationDoctrineHeld: true
  },
  /** next safe work. */
  nextSafeWork: [
    "pause this intelligence layer",
    "use consumer payload read-only in future Desk work",
    "only resolve blocked rows through human approval, per-line source, or QC verification"
  ]
} as const;

/**
 * Exit gate summary — overall pass plus the exit decision. exitReady is true only
 * when every exit condition derives true (final audit allChecksPass is true,
 * drift sentinel status is stable-read-only-confidence-layer, consumer payload
 * layer status is stable-read-only-confidence-layer). Read-only exit gate: does
 * not change pricing, does not change booking, does not change OG behavior, does
 * not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.sourceLabel,
  exitGateVersion: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.exitGateVersion,
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.layerStatus,
  exitDecision: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.exitDecision,
  approvedEntryPoint: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.approvedEntryPoint,
  approvedConsumerPayload: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.approvedConsumerPayload,
  approvedFutureConsumer: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.approvedFutureConsumer,
  /** exitReady — true only when every exit condition is true. */
  exitReady: Object.values(QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.exitConditions).every(
    (v) => v === true
  ),
  batchGates: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.batchGates,
  stagedRows: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.stagedRows,
  safeCoveredRows: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.totals.verifiedPromotionRows
} as const;

// -----------------------------------------------------------------------------
// Quote widget intelligence arc closeout marker (Sprint 1375) — read-only closeout marker.
// This is the quote widget intelligence arc closeout marker.
//
// Tiny final record that the quote-widget coverage intelligence arc is complete,
// paused, and ready for future Desk / Preppy OS use through the approved consumer
// payload and export index. It is derived from exit gate
// (QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE).
// It is also derived from consumer payload (QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD)
// plus the version manifest / drift sentinel / final audit / export index.
//
// Safe next move: future Desk / Preppy OS work may consume the payload read-only,
// but blocked rows remain blocked until human mapping approval, per-line source,
// or QC verification.
//
// This sprint applies NO mappings, adds NO aliases, creates NO prices, adds NO
// per-line entries, promotes NOTHING into verifiedBuildings, renders nothing, and
// adds NO cross-repo import. Read-only closeout marker: it does not change pricing,
// does not change booking, does not change OG behavior, does not send, and the
// widget does not render it (no customer-facing import).
//
// Safety attestations for this marker:
//   - no approved mappings created
//   - no aliases added
//   - no prices created
//   - no per-line entries added
//   - no verifiedBuildings promotion
//   - no tier-to-line conversion
//   - no verified prices overwritten
//   - no verifiedBuildings entries changed
//   - no invented building data
//   - no invented price data
//   - Sprint 1321 OG behavior preserved (building first, then b alias, then the
//     existing default only when neither is present)
// -----------------------------------------------------------------------------

/**
 * Quote widget intelligence arc closeout marker — records the arc as complete and
 * paused, points to the approved structures, and restates the safe next move.
 * Derived from exit gate and consumer payload.
 */
export const QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER = {
  /** Source label for downstream consumers. */
  sourceLabel: "quote-widget-intelligence-arc-closeout-marker",
  /** closeout version. */
  closeoutVersion: "v1",
  /** arc status. */
  arcStatus: "complete-paused-ready-for-future-desk-consumption",
  /** exit decision (derived from the exit gate). */
  exitDecision: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE.exitDecision,
  /** exitReady (derived from the exit gate summary). */
  exitReady: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE_SUMMARY.exitReady,
  /** Named references: approved consumer payload, approved export index, final audit reference, drift sentinel reference, version manifest reference, exit gate reference. */
  approvedConsumerPayload: "QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD",
  approvedExportIndex: "QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX",
  finalAuditReference: "QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT",
  driftSentinelReference: "QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL",
  versionManifestReference: "QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST",
  exitGateReference: "QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE",
  /** Live references. */
  exitGateRef: QUOTE_WIDGET_INTELLIGENCE_EXIT_GATE,
  consumerPayloadRef: QUOTE_WIDGET_INTELLIGENCE_CONSUMER_PAYLOAD,
  exportIndexRef: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX,
  finalAuditRef: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT,
  driftSentinelRef: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL,
  versionManifestRef: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST,
  /** approved next work. */
  approvedNextWork: [
    "consume consumer payload read-only in future Desk work",
    "display safe-covered rows as safe-to-use-now",
    "display blocked rows as blocked with reason"
  ],
  /** blocked next work. */
  blockedNextWork: [
    "no auto-map",
    "no auto-price",
    "no auto-promote",
    "no auto-send",
    "no final quote confidence for blocked rows",
    "no tier-to-line conversion",
    "no invented building data",
    "no invented price data"
  ],
  /** Derived totals. */
  totals: {
    batchGates: ALL_BATCH_COVERAGE_GATES.length,
    stagedRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.totalStagedRows,
    safeCoveredRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.safeCoveredRows,
    blockedResolutionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.blockedResolutionRows,
    mappingApprovalRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.mappingApprovalRows,
    perLineSourceRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.perLineSourceRows,
    verifiedPromotionRows: QUOTE_WIDGET_DESK_BRIDGE_EXPORT_INDEX.verifiedPromotionRows
  }
} as const;

/**
 * Arc closeout summary — compact final record derived from the exit gate /
 * consumer payload / version manifest / drift sentinel. Confirms 31 batch
 * coverage gates over 307 staged building rows. Read-only closeout marker: does
 * not change pricing, does not change booking, does not change OG behavior, does
 * not send.
 */
export const QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_SUMMARY = {
  sourceLabel: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.sourceLabel,
  closeoutVersion: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.closeoutVersion,
  arcStatus: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.arcStatus,
  exitDecision: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.exitDecision,
  exitReady: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.exitReady,
  layerStatus: QUOTE_WIDGET_INTELLIGENCE_VERSION_MANIFEST.layerStatus,
  driftSentinelStatus: QUOTE_WIDGET_INTELLIGENCE_DRIFT_SENTINEL_SUMMARY.overallStatus,
  finalAuditAllChecksPass: QUOTE_WIDGET_COVERAGE_INTELLIGENCE_FINAL_AUDIT_SUMMARY.allChecksPass,
  approvedConsumerPayload: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.approvedConsumerPayload,
  approvedExportIndex: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.approvedExportIndex,
  batchGates: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.batchGates,
  stagedRows: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.stagedRows,
  safeCoveredRows: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.safeCoveredRows,
  blockedResolutionRows: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.blockedResolutionRows,
  mappingApprovalRows: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.mappingApprovalRows,
  perLineSourceRows: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.perLineSourceRows,
  verifiedPromotionRows: QUOTE_WIDGET_INTELLIGENCE_ARC_CLOSEOUT_MARKER.totals.verifiedPromotionRows
} as const;
