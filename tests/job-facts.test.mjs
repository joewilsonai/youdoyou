import assert from "node:assert/strict";
import { test } from "node:test";
import {
  extractSalary,
  factsToFill,
  isMissingFact,
  locationFromJsonLd,
  payFromJsonLd,
} from "../src/lib/job-facts.ts";
import { inEnglish, titleCloseness } from "../src/lib/direct-apply-utils.ts";
import { workdayApiUrl } from "../src/lib/jd-fetcher.ts";
import { sanitizeSavedJob } from "../src/lib/linkedin-queue.ts";

for (const [written, shown] of [
  ["Pay: $134,300.00 - $236,100.00\nBenefits", "$134,300 - $236,100"],
  ["Range: USD $180,000.00 - USD $220,000.00 /Yr.", "$180,000 - $220,000"],
  ["(average): $160,000 – $195,000. More", "$160,000 – $195,000"],
  ["a $100 gift card, then $200K–$300K base", "$200K–$300K"],
  ["typically run $250–$400 per hour", "$250–$400"],
  ["£60.000 to £75.000", "£60.000 to £75.000"],
]) {
  test(`pay is read from "${written.slice(0, 32)}"`, () =>
    assert.equal(extractSalary(written), shown));
}

test("no range means no pay", () => {
  assert.equal(extractSalary("we raised $40 million"), "");
  assert.equal(extractSalary(""), "");
});

test("placeholders count as missing, real values do not", () => {
  for (const v of [undefined, "", "See LinkedIn posting", "See posting", "Unknown", "Not listed", "Not listed in posting"])
    assert.ok(isMissingFact(v), String(v));
  for (const v of ["Remote", "St. Louis, MO", "$1 - $2"]) assert.ok(!isMissingFact(v), v);
});

const words = (seed, n) =>
  Array.from({ length: n }, (_, i) => `${seed}${i % 97}x${i}`).join(" ");
const text = words("train", 220);
const mine = { location: "See LinkedIn posting", salaryRange: "Not listed", rawText: text };
const posting = { location: "Denver, CO", salaryRange: "$100K - $120K", rawText: `Apply now. ${text} Equal opportunity.` };

test("the same description fills in what is missing", () =>
  assert.deepEqual(factsToFill(mine, [posting]), {
    location: "Denver, CO",
    salaryRange: "$100K - $120K",
  }));

test("what the job already says is never replaced", () =>
  assert.deepEqual(
    factsToFill({ ...mine, location: "Remote" }, [posting]),
    { salaryRange: "$100K - $120K" }
  ));

test("another job with the same title fills in nothing", () =>
  assert.deepEqual(factsToFill(mine, [{ ...posting, rawText: words("sell", 220) }]), {}));

test("too little text to compare fills in nothing", () =>
  assert.deepEqual(factsToFill({ ...mine, rawText: "AI Trainer at Acme" }, [posting]), {}));

test("the same job in several cities fills in the pay, not the city", () =>
  assert.deepEqual(factsToFill(mine, [posting, { ...posting, location: "Reno, NV" }]), {
    salaryRange: "$100K - $120K",
  }));

test("a posting without the facts fills in nothing", () =>
  assert.deepEqual(
    factsToFill(mine, [{ ...posting, location: "See posting", salaryRange: "Not listed in posting" }]),
    {}
  ));

test("location is read from what companies publish", () => {
  const at = (addressLocality, addressRegion) => ({ address: { addressLocality, addressRegion } });
  assert.equal(locationFromJsonLd({ jobLocation: at("Irvine", "CA") }), "Irvine, CA");
  assert.equal(locationFromJsonLd({ jobLocation: [at("Irvine", "CA"), at("Reno", "NV")] }), "Irvine, CA / Reno, NV");
  assert.equal(locationFromJsonLd({ jobLocationType: "TELECOMMUTE" }), "Remote");
  assert.equal(
    locationFromJsonLd({ jobLocationType: "TELECOMMUTE", applicantLocationRequirements: { name: "USA" } }),
    "Remote (USA)"
  );
  assert.equal(
    locationFromJsonLd({ jobLocationType: "TELECOMMUTE", jobLocation: at("San Francisco", "California"), applicantLocationRequirements: { name: "USA" } }),
    "San Francisco, California / Remote (USA)"
  );
  assert.equal(locationFromJsonLd({}), "");
});

test("the exact title wins over a similar one", () => {
  const mineIs = "Lead AI Strategist";
  const found = ["AI Strategist  (San Francisco)", "AI Strategist, Healthcare Solutions (San Francisco)", "Lead AI Strategist (San Francisco)"];
  found.sort((a, b) => titleCloseness(mineIs, b) - titleCloseness(mineIs, a));
  assert.equal(found[0], "Lead AI Strategist (San Francisco)");
  assert.equal(titleCloseness(mineIs, found[0]), 1);
});

test("a Workday page leads to its public data", () => {
  const api = "https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Careers/job/Reno/AI-Lead_JR1";
  for (const page of ["/Careers/job/Reno/AI-Lead_JR1", "/en-US/Careers/job/Reno/AI-Lead_JR1/apply", "/zh-TW/Careers/job/Reno/AI-Lead_JR1/"])
    assert.equal(workdayApiUrl(new URL(`https://acme.wd1.myworkdayjobs.com${page}`)), api);
  assert.equal(workdayApiUrl(new URL("https://acme.wd1.myworkdayjobs.com/Careers")), null);
  assert.equal(workdayApiUrl(new URL("https://acme.com/Careers/job/x/y")), null);
});

test("a Workday link opens in English", () => {
  assert.equal(inEnglish("https://acme.wd3.myworkdayjobs.com/zh-TW/Jobs/job/x/y"), "https://acme.wd3.myworkdayjobs.com/en-US/Jobs/job/x/y");
  assert.equal(inEnglish("https://acme.com/zh-TW/job"), "https://acme.com/zh-TW/job");
});

test("pay is read from what companies publish", () => {
  const pay = (value, currency = "USD") => ({ baseSalary: { currency, value } });
  assert.equal(payFromJsonLd(pay({ minValue: 113000, maxValue: 150000, unitText: "YEAR" })), "$113,000 - $150,000");
  assert.equal(payFromJsonLd(pay({ minValue: 40, maxValue: 55, unitText: "HOUR" })), "$40 - $55 per hour");
  assert.equal(payFromJsonLd(pay({ minValue: 0, maxValue: 0 })), "");
  assert.equal(payFromJsonLd({}), "");
});

test("a saved job shows the pay its description gives", () => {
  const now = "2026-12-26T00:00:00.000Z";
  const saved = (more) => sanitizeSavedJob({ title: "Lead", company: "Acme", ...more }, now).salaryRange;
  assert.equal(saved({ salaryRange: "Not listed", rawText: "Pays $134,300.00 - $236,100.00" }), "$134,300 - $236,100");
  assert.equal(saved({ salaryRange: "$90K - $95K", rawText: "Pays $134,300.00 - $236,100.00" }), "$90K - $95K");
  assert.equal(saved({ rawText: "No numbers here" }), "Not listed");
});

test("LinkedIn location hints are blanks, but a real place with a note is kept", () => {
  const location = "Not specified in posting (check LinkedIn)";
  for (const value of [location, "Not specified", " Unspecified ", "N/A", "Not provided in posting"])
    assert.ok(isMissingFact(value), value);
  assert.ok(!isMissingFact("Denver, CO (check LinkedIn)"));
  assert.equal(factsToFill({ ...mine, location }, [posting]).location, "Denver, CO");
});

test("identical descriptions do not transfer facts across a city, country or pay conflict", () => {
  const australia = { ...posting, location: "Sydney, Australia", salaryRange: "AUD 100K - 120K" };
  assert.deepEqual(factsToFill({ ...mine, location: "United States" }, [australia]), {});
  assert.deepEqual(factsToFill({ ...mine, location: "Austin, TX" }, [posting]), {});
  assert.deepEqual(factsToFill({ ...mine, salaryRange: "$150K - $180K" }, [posting]), {});
  assert.deepEqual(factsToFill({ ...mine, salaryRange: "USD 100K - 120K" }, [australia]), {});
  assert.deepEqual(factsToFill({ ...mine, salaryRange: "$100,000 - $120,000" }, [
    { ...posting, location: "Seattle, WA", salaryRange: "$60,000 - $80,000" }, posting,
  ]), { location: "Denver, CO" });
});

test("a job's published country is preserved and missing pay units are not invented", () => {
  const location = (address) => locationFromJsonLd({ jobLocation: { address } });
  assert.equal(location({ addressCountry: { name: "Australia" } }), "Australia");
  assert.equal(location({ addressLocality: "London", addressCountry: "GB" }), "London, GB");
  assert.equal(payFromJsonLd({ baseSalary: { value: { minValue: 15, maxValue: 25 } } }), "");
  assert.equal(payFromJsonLd({ baseSalary: { currency: "USD", value: { minValue: 25, maxValue: 15 } } }), "");
  assert.equal(extractSalary("Hourly $18.50 - $21.75"), "$18.50 - $21.75");
  assert.equal(extractSalary("Compensation: AUD $140,000 - $160,000"), "AUD $140,000 - $160,000");
});

test("an unknown region cannot fill pay for a location-specific posting", () => {
  assert.deepEqual(factsToFill({ ...mine, location: "Seattle, WA" }, [{ ...posting, location: "Unknown" }]), {});
  assert.deepEqual(factsToFill({ ...mine, salaryRange: "$100k - $120k" }, [
    { ...posting, salaryRange: "Not specified" },
  ]), {});
});

test("JSON-LD salary numbers must be plain amounts", () => {
  for (const minValue of [true, [3], { toString: "100" }, "1e3"]) {
    assert.equal(payFromJsonLd({ baseSalary: { currency: "USD", value: { minValue, maxValue: 150000 } } }), "");
  }
});
