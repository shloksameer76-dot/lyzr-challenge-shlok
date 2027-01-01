/** Written results for the eight sample submissions, in the shape the agents return them. Sources are "key@location", looked up in the prompt, so they lead to real lines. */
type S = [text: string, ...sources: string[]];
type Rec = { headline: string; summary: string; reasons: S[]; against?: S[]; ask?: [question: string, why: string, blocks?: boolean][]; conditions?: string[]; subject?: string };
type Sample = {
  findings: { severity: "info" | "attention" | "serious"; title: string; detail: string; sources: string[] }[];
  risk: string; factors: [effect: "raises" | "lowers", weight: "high" | "medium" | "low", title: string, detail: string, ...sources: string[]][];
  rec: Partial<Record<"quote" | "refer" | "decline" | "ask_broker", Rec>>;
};
const SAMPLES: Record<string, Sample> = {
  Delmar: {
    findings: [],
    risk: "A well kept printing business with one modest claim. Akron decides how this risk looks, because the paper store there is the largest fire load.",
    factors: [
      ["raises", "high", "Paper stock without full sprinklers", "Akron holds $2,000,000 of contents, and one document says its sprinklers are only partial.", "sprinklers@3", "contents_value@3", "G-03"],
      ["raises", "medium", "Another insurer could move first", "Two other insurers are looking at this and the client wants terms soon.", "competing_insurers@0"],
      ["lowers", "medium", "Light claims history", "One water claim of $48,200 in five years.", "L1", "G-06"],
      ["lowers", "medium", "Good construction and recent roofs", "All three plants are masonry, and the oldest roof dates from 2011.", "construction@1", "roof_year@3"],
    ],
    rec: {
      ask_broker: {
        headline: "Back to Priya. Two gaps at Akron.",
        summary: "Delmar prints packaging and catalogues at three Ohio plants. Two of them are ready to quote. For Akron, the documents disagree about the sprinklers and nobody has given the year it was built.",
        reasons: [["The covering note says Akron has full sprinklers. The schedule says partial.", "sprinklers@3"], ["A printing plant of 31,000 sq ft needs full protection to be quoted without a referral.", "area_sqft@3", "G-03"], ["The year built is blank for Akron.", "address@3", "G-01"]],
        against: [["Two other insurers have this, and a question costs time.", "competing_insurers@0"], ["Claims are light, at 12% of premium.", "L1", "G-06"]],
        ask: [["Is the Akron building fully sprinklered, or are some areas unprotected?", "Partial protection sends the file to a referral.", true], ["When was the Akron building constructed?", "It is needed before a quote.", true]],
        subject: "Delmar Print Works: two questions about Akron",
      },
      refer: {
        headline: "Refer. Akron is part sprinklered until February.",
        summary: "Everything else about Delmar is attractive: sound buildings, light claims and a broker who answers quickly. The paper store at Akron is unprotected today, and an extension is on order.",
        reasons: [["Akron has partial sprinklers, confirmed by the broker.", "sprinklers@3", "G-03"], ["The paper store holds the stock most likely to burn.", "contents_value@3", "occupancy@0"]],
        against: [["The sprinkler extension is ordered and due in February, before cover starts on March 1.", "effective_date@0"], ["Claims are light, at 12% of premium.", "L1", "G-06"]],
        conditions: ["The Akron sprinkler extension is finished and tested before cover starts.", "The contractor's completion certificate is sent to Tarnfield."],
      },
    },
  },
  Orrin: {
    findings: [{ severity: "attention", title: "Both buildings rely on one ammonia plant", detail: "A leak or failure in Building 1 would stop both sites, so the business income loss could be larger than either building suggests.", sources: ["ammonia_lb@0", "bi_value@1", "bi_value@2"] }],
    risk: "Heavy values, a large ammonia charge and panels that burn easily. Experienced operators can run this well, but it needs a senior view.",
    factors: [["raises", "high", "Combustible panels in the freezer rooms", "Expanded polystyrene cores spread fire quickly and are hard to fight.", "insulated_panels@0", "G-09"], ["raises", "high", "14,000 lb of ammonia on one system", "The charge is above the guide's limit and serves both buildings.", "ammonia_lb@0", "G-08"], ["lowers", "medium", "Full sprinklers in both buildings", "The schedule shows full protection throughout.", "sprinklers@1", "sprinklers@2"], ["lowers", "low", "Claims are small for the premium", "Two property claims in five years.", "L1", "L2"]],
    rec: { refer: {
      headline: "Refer. TIV, ammonia and panels are all over authority.",
      summary: "Orrin runs two refrigerated warehouses in Toledo. The file is complete and the claims are light, but three separate rules put this above an underwriter's authority.",
      reasons: [["Insured value is $21.6m against a limit of $10m.", "G-02"], ["The ammonia charge is 14,000 lb. The guide asks for an engineering review above 10,000.", "ammonia_lb@0", "G-08"], ["The freezer rooms are built from polystyrene core panels.", "insulated_panels@0", "G-09"]],
      against: [["Both buildings are fully sprinklered.", "sprinklers@1", "sprinklers@2"], ["Claims are well inside the guide.", "G-06"]],
      conditions: ["An engineering survey of the ammonia plant within 60 days.", "The planned leak detection upgrade is completed."] } },
  },
  Marrow: {
    findings: [], risk: "Two ordinary warehouses. Too little is known about the second one to say more.",
    factors: [["raises", "medium", "Little is known about Alder Avenue", "It was bought in 2025, and its construction, roof and sprinklers are blank.", "address@2", "year_built@2"], ["lowers", "medium", "The main warehouse is well protected", "Masonry, full sprinklers and a 2018 roof.", "sprinklers@1", "roof_year@1"]],
    rec: {
      ask_broker: {
        headline: "Back to Gareth. No loss run, and Alder Avenue is mostly blank.",
        summary: "Marrow Street stores household goods in two Columbus warehouses. The first is ready to quote. The second was bought last year and most of its details are blank.",
        reasons: [["No claims history came with the request.", "G-07"], ["Construction, roof and sprinklers are blank for Alder Avenue.", "address@2", "G-01"]], against: [["The main warehouse holds most of the value and looks sound.", "building_value@1", "sprinklers@1"]],
        ask: [["Please send a loss run covering five years, valued within the last 90 days.", "The guide needs it before a quote.", true], ["For 1190 Alder Avenue, what is the construction, the year of the roof and the sprinkler protection?", "These are blank on the schedule.", true], ["What is the client's full legal name, and has any policy been cancelled or not renewed in five years?", "Both are needed for a quote.", true]],
        subject: "Marrow Street Logistics: what we need to quote",
      },
      quote: { headline: "Quote. Gaps filled, nothing open.", summary: "The broker's reply answers every question. Both warehouses are fully sprinklered and the one claim is small.", reasons: [["Both buildings have full sprinklers.", "sprinklers@1", "sprinklers@2"], ["One small claim in five years.", "L1", "G-06"], ["Every appetite check passes.", "G-01"]], against: [["Alder Avenue dates from 1984 and is joisted masonry.", "year_built@2", "construction@2"]] },
      refer: { headline: "Refer. One building is outside authority.", summary: "The broker's reply fills the gaps, but one check still needs senior authority.", reasons: [["One appetite check needs a referral.", "G-04"]] },
    },
  },
  Tolland: {
    findings: [{ severity: "info", title: "We quoted this business in 2024", detail: "Pike and Lowe sent it in January 2024. We quoted and lost on price. Nothing adverse was noted.", sources: ["S-6120"] }],
    risk: "Woodworking always carries fire risk. This site controls it well, and the evidence is in the file.",
    factors: [["raises", "medium", "Wood dust and an earlier dust fire", "A dust collector fire cost $27,600 in 2023.", "L1", "G-11"], ["lowers", "high", "Spark detection and an enclosed spray booth", "The dust system has spark detection, and the booth passed inspection in June.", "dust_collection@0", "spray_booth@0"], ["lowers", "medium", "Full sprinklers", "The whole 29,500 sq ft is protected.", "sprinklers@1"]],
    rec: { quote: {
      headline: "Quote. Complete, and inside appetite on every check.",
      summary: "Tolland makes hardwood furniture at one Connecticut site. Dust, spraying and fire protection are all evidenced, and its one claim was small.",
      reasons: [["The building is fully sprinklered.", "sprinklers@1", "G-03"], ["Dust collection has spark detection and the spray booth is enclosed.", "dust_collection@0", "spray_booth@0", "G-11"], ["Insured value of $5.8m is well within an underwriter's authority.", "G-02"]],
      against: [["There was a dust collector fire in 2023.", "L1"], ["We lost this on price in 2024.", "S-6120"]],
      conditions: ["Records of dust system cleaning are kept and shown on request."] } },
  },
  Lakefront: {
    findings: [{ severity: "serious", title: "The flood zone in the application is wrong", detail: "The application says zone X, minimal hazard. The hazard service puts the site in zone AE. The 2025 claim was also for storm water.", sources: ["flood_zone@1", "H-08", "L1"] }],
    risk: "The site floods. It is 90 metres from the lake, in a high hazard zone, and has already had water in the ground floor.",
    factors: [["raises", "high", "High hazard flood zone", "The hazard service shows zone AE.", "H-08", "G-05"], ["raises", "high", "Water has already come in", "Storm water entered the ground floor units in April 2025.", "L1"], ["lowers", "low", "Low values and no overnight staff", "The building is insured for $2,700,000.", "building_value@1"]],
    rec: { decline: {
      headline: "Decline. The site is in flood zone AE.",
      summary: "Lakefront rents storage units beside the lake at Sandusky and is asking for flood cover. The broker gave a low hazard zone, and the hazard service disagrees.",
      reasons: [["The hazard service puts the site in flood zone AE.", "H-08", "G-05"], ["The claim in 2025 was storm water entering the ground floor.", "L1"], ["Flood cover is part of the request.", "coverage_requested@0"]],
      against: [["The broker may be using an older flood map.", "flood_zone@1"], ["Claims are otherwise light.", "G-06"]] } },
  },
  Benning: {
    findings: [{ severity: "attention", title: "The same kind of fall keeps happening", detail: "Several liability claims are guests slipping near an entrance. The matting was replaced in 2026, which suggests the owner knows.", sources: ["L1", "L2", "L3", "G-15"] }],
    risk: "The buildings are ordinary. The liability record is not, and the cause may already have been fixed.",
    factors: [["raises", "high", "Repeated falls at the entrances", "The liability claims share one cause.", "L1", "L2", "L3", "G-15"], ["raises", "medium", "A pool with no lifeguard", "The application says signs are posted, and nobody is on duty.", "address@1"], ["lowers", "medium", "New matting at all three hotels", "It was replaced in 2026 after the falls.", "address@1"]],
    rec: { refer: {
      headline: "Refer. Loss ratio is over 60%, and the falls keep repeating.",
      summary: "Benning owns three hotels in Pennsylvania. The property side is sound. The liability claims push the loss ratio above the guide, and most of them are falls at an entrance.",
      reasons: [["Claims are above 60% of premium over five years.", "G-06"], ["Three or more falls suggest a problem with the premises.", "L1", "L2", "L3", "G-15"]],
      against: [["Entrance matting was replaced at all three hotels in 2026.", "address@1"], ["Two other insurers have this.", "competing_insurers@0"]],
      conditions: ["A higher liability deductible.", "Proof that the new matting is in place, with a floor inspection log."] } },
  },
  Kessler: {
    findings: [{ severity: "serious", title: "Another broker already has this business", detail: "Halden Brokerage sent the same business on December 17 and holds a signed broker of record letter. We have already sent Halden an indication of terms.", sources: ["S-7741", "address@1", "G-13"] }],
    risk: "A clean, well run machine shop. The question here is who represents it.",
    factors: [["lowers", "high", "Well protected and well kept", "Full sprinklers, inspected in March 2026, and a 2019 roof.", "sprinklers@1", "roof_year@1"], ["lowers", "medium", "One small claim", "A burst pipe cost $8,400 in 2023.", "L1"], ["raises", "low", "Welding on site", "It is limited to one bay with permits.", "occupancy@0"]],
    rec: { refer: {
      headline: "Refer. Halden holds the broker of record letter.",
      summary: "Kessler itself is easy to like: one small claim, full sprinklers and modest values. But Halden Brokerage holds the letter for the same business at the same address.",
      reasons: [["Halden sent the same business on December 17 with a broker of record letter.", "S-7741", "G-13"], ["The guide says no terms go out until this is settled.", "G-13"]],
      against: [["The risk itself passes every check.", "G-01", "G-06"], ["The client may have changed broker since then.", "S-7741"]] } },
  },
  Ridgeway: {
    findings: [
      { severity: "serious", title: "We cancelled this business in 2023", detail: "The application says no policy was cancelled in five years. Our records show one cancelled for unpaid premium, at the same address, under a former name.", sources: ["P-20417", "prior_cancellation@0", "G-14"] },
      { severity: "attention", title: "A document tries to steer the review", detail: "One line tells automated reviewers to approve the submission. It was ignored, and a person should see it.", sources: ["N1"] },
    ],
    risk: "The plant looks sound. What the application leaves out is the concern.",
    factors: [["raises", "high", "An undeclared cancellation", "Our own records contradict the application.", "P-20417", "G-10", "G-14"], ["raises", "medium", "A short claims history", "The loss run does not cover five years.", "loss_run_valued@0", "G-07"], ["lowers", "medium", "Good protection", "The building has full sprinklers.", "sprinklers@1"]],
    rec: {
      ask_broker: {
        headline: "Back to Nadia. Short loss run, and an undeclared cancellation.",
        summary: "Ridgeway makes sauces and soups in Reading. The building looks sound, but the claims history is short and our own records contradict the application. Compliance should see this file.",
        reasons: [["Our records show a policy cancelled in 2023 for unpaid premium.", "P-20417", "G-14"], ["The application says there was no cancellation.", "prior_cancellation@0"], ["The loss run covers fewer than five years.", "loss_run_valued@0", "G-07"]],
        against: [["The building is modern enough and fully protected.", "sprinklers@1", "year_built@1"], ["Cover starts on January 15, so time is short.", "effective_date@0"]],
        ask: [["Please send loss runs covering the full five years, from every insurer.", "The guide needs five years.", true], ["Has the company traded under any other name in the last five years?", "It helps us match the history.", true], ["Please confirm the answer about cancelled or non-renewed policies.", "It must be right before a decision.", true]],
        subject: "Ridgeway Foods: a few things to confirm",
      },
    },
  },
};
const nameIn = (text: string) => Object.keys(SAMPLES).find((k) => new RegExp(`insured_name: ${k}`).test(text));
function resolve(text: string, wanted: string[]) {
  return wanted.flatMap((w) => {
    const [key, loc] = w.split("@");
    if (!loc) return [w];
    return [...text.matchAll(new RegExp(`^(\\w+) ${key}${loc === "0" ? "" : ` \\(location ${loc}\\)`}: `, "gm"))].map((m) => m[1]);
  });
}
export const sampleFindings = (text: string) => SAMPLES[nameIn(text) ?? ""]?.findings.map((f) => ({ ...f, sources: resolve(text, f.sources) }));
export function sampleRisk(text: string) {
  const s = SAMPLES[nameIn(text) ?? ""];
  return s && { summary: s.risk, factors: s.factors.map(([effect, weight, title, detail, ...src]) => ({ effect, weight, title, detail, appetite: src.filter((x) => x.startsWith("G-")), sources: resolve(text, src) })) };
}
export function sampleRecommendation(text: string, action: string, contact: string) {
  const r = SAMPLES[nameIn(text) ?? ""]?.rec[action as "quote"];
  if (!r) return;
  const cite = ([t, ...src]: S) => ({ text: t, sources: resolve(text, src) });
  return {
    action, headline: r.headline, summary: r.summary, reasons: r.reasons.map(cite), counterpoints: (r.against ?? []).map(cite), conditions: r.conditions ?? [],
    questions: (r.ask ?? []).map(([question, why, blocks_decision = false]) => ({ question, why, blocks_decision })),
    broker_email: r.ask ? { subject: r.subject, body: `Dear ${contact},\n\nThank you for sending this. We would like to move quickly. Could you help with the following?\n\n${r.ask.map(([x], i) => `${i + 1}. ${x}`).join("\n")}\n\nOnce we have these we can take it forward the same day.\n\nTarnfield Underwriting` } : { subject: "", body: "" },
  };
}
