/**
 * Opera Tower balcony prices. Every line is 180 regular and 144 first service.
 * Unit 3307 stays at 150 regular. No other building moves.
 */
import { pricing } from "../data/buildings.ts";
import { firstServicePrice, lineInteriorQuote } from "../lib/introPricing.ts";
import { resolveUnitQuote } from "../lib/lineResolver.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

function quote(unit: string) {
  const resolved = resolveUnitQuote("Opera Tower", unit, pricing);
  if (resolved.status !== "priced") return null;
  return { regular: resolved.regular, first: firstServicePrice(resolved.regular), source: resolved.source, line: resolved.line };
}

for (const [unit, line] of [["1203", "03"], ["1501", "01"], ["815", "15"]] as const) {
  const priced = quote(unit);
  check(priced?.line === line, `${unit} should be line ${line}, got ${priced?.line}`);
  check(priced?.regular === 180 && priced?.first === 144, `${unit} should be 180 regular and 144 first service, got ${priced?.regular}/${priced?.first}`);
}

const kept = quote("3307");
check(kept?.regular === 150 && kept?.source === "override" && kept?.line === "07", `#3307 should stay at 150 on line 07, got ${kept?.regular} ${kept?.source}`);

const lines = pricing["Opera Tower"]?.lines ?? {};
for (const [line, regular] of Object.entries(lines)) {
  check(regular === 180, `Opera Tower line ${line} is ${regular}, expected 180`);
  check(regular !== 150 && regular !== 160, `Opera Tower line ${line} still has a stale 150 or 160 rate`);
}

const opera = pricing["Opera Tower"];
check(lineInteriorQuote(opera, "03", 180, false) === 50, "former 150 lines keep the 50 interior add-on");
check(lineInteriorQuote(opera, "01", 180, false) === 100, "former 160 lines keep the 100 interior add-on");
check(pricing["Gran Paraiso"]?.lines.PH01 === 550, "Gran Paraiso PH01 changed");
check(pricing["Moon Bay"]?.lines["03"] === 150, "Moon Bay line 03 changed");
check(!JSON.stringify(pricing["Opera Tower"]).includes("1750"), "the street address is not stored on the quote card");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("opera tower prices passed");
