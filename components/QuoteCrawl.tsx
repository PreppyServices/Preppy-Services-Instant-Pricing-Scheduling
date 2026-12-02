import { pricing } from "../data/buildings";

const buildings = Object.keys(pricing).sort((a, b) => a.localeCompare(b, "en"));

/** Initial HTML for crawlers. The calculator still loads on the client. */
export default function QuoteCrawl() {
  return (
    <>
      <section className="quote-crawl" aria-label="Buildings">
        <h1>Miami balcony glass price by unit</h1>
        <p>
          Enter your building and unit to see your Miami balcony glass price. New balcony clients get 20% off
          the first service through December 31.
        </p>
        <ul aria-hidden="true">
          {buildings.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </section>
      <noscript>
        <p>Turn on JavaScript to see your price, or text 305-414-0305.</p>
      </noscript>
    </>
  );
}
