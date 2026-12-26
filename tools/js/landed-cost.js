// EU landed cost per garment: customs value (CIF at the EU border), duty and landed cost.
// Pure function, no DOM: used by tools/eu-landed-cost.html and reusable outside the page (Node, PLM).
// Data: tools/data/duty-rates.json. Sources: _Risorse/Sito_Web/_fonti_tools.md (not published).
// No rounding inside the calculation; outputs are rounded to two decimals.

const SCENARIOS = ["today", "after_fta"];
const TRANSPORTS = ["sea_container", "truck", "roro"];
const FREIGHT_MODES = ["per_piece", "per_load"];

const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

function toNumber(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function rateCoversGarment(rate, garment) {
  if (rate.hs === "all") return true;
  const codes = Array.isArray(rate.hs) ? rate.hs : [rate.hs];
  return garment.hs.every((h) => codes.includes(h.code));
}

export function computeLandedCost(input, dutyData) {
  const {
    garmentId,
    country,
    fabricOrigin,
    scenario = "today",
    fobUsd,
    transport = "sea_container",
    freightMode = "per_piece",
    freightUsd,
    piecesPerLoad,
    insurancePct,
    insuranceUsd,
    destinationChargesEur,
    fxUsdEur,
  } = input;

  const warnings = [];

  const garment = dutyData.garments.find((g) => g.id === garmentId);
  if (!garment) throw new Error("Choose a garment.");
  const countryInfo = dutyData.countries.find((c) => c.code === country);
  if (!countryInfo) throw new Error("Choose a country.");
  if (!dutyData.fabric_origins.some((f) => f.id === fabricOrigin)) throw new Error("Choose where the fabric is knitted or woven.");
  if (!SCENARIOS.includes(scenario)) throw new Error("Unknown scenario.");
  if (!TRANSPORTS.includes(transport)) throw new Error("Unknown transport mode.");
  if (transport !== "sea_container" && country !== "TR") throw new Error("Truck and ro ro are available only from Turkey.");
  if (!FREIGHT_MODES.includes(freightMode)) throw new Error("Unknown freight mode.");

  const fob = toNumber(fobUsd);
  if (!(fob > 0)) throw new Error("Enter an FOB price per piece above zero.");

  const fxIn = toNumber(fxUsdEur);
  const fx = fxIn === null ? dutyData.fx.usd_eur : fxIn;
  if (!(fx > 0)) throw new Error("Enter an exchange rate above zero.");

  let pieces = null;
  if (freightMode === "per_load") {
    pieces = toNumber(piecesPerLoad);
    if (!(pieces > 0)) throw new Error("Enter the number of pieces per load.");
  }
  const perPiece = (v) => (freightMode === "per_load" ? v / pieces : v);

  const freightIn = toNumber(freightUsd);
  if (Number.isNaN(freightIn) || (freightIn !== null && freightIn < 0)) throw new Error("Enter freight as a number, zero or more.");
  const freightPerPiece = perPiece(freightIn === null ? 0 : freightIn);

  const insAmount = toNumber(insuranceUsd);
  const insPct = toNumber(insurancePct);
  if (Number.isNaN(insAmount) || (insAmount !== null && insAmount < 0)) throw new Error("Enter insurance as a number, zero or more.");
  if (Number.isNaN(insPct) || (insPct !== null && insPct < 0)) throw new Error("Enter the insurance rate as a number, zero or more.");
  let insurancePerPiece = 0;
  if (insAmount !== null) insurancePerPiece = perPiece(insAmount);
  else if (insPct !== null) insurancePerPiece = ((fob + freightPerPiece) * insPct) / 100;

  const destIn = toNumber(destinationChargesEur);
  if (Number.isNaN(destIn) || (destIn !== null && destIn < 0)) throw new Error("Enter destination charges as a number, zero or more.");
  const destEur = destIn === null ? 0 : destIn;

  // Customs value: FOB plus freight and insurance to the EU border.
  const cifUsd = fob + freightPerPiece + insurancePerPiece;
  const cifEur = cifUsd / fx;

  // Regime: the lowest preferential rate whose origin rule the fabric meets, otherwise third country duty.
  const effectiveScenario = country === "IN" ? scenario : "today";
  const rule = (id) => dutyData.origin_rules.find((o) => o.id === id);
  const preferential = dutyData.rates
    .filter((r) => r.country === country && r.scenarios.includes(effectiveScenario) && rateCoversGarment(r, garment))
    .sort((a, b) => a.rate_pct - b.rate_pct);
  const met = preferential.filter((r) => rule(r.origin_rule_id).fabric_ok.includes(fabricOrigin));
  const mfn = dutyData.rates.find((r) => r.regime === "mfn" && (r.country === "*" || r.country === country));
  const chosen = met.length ? met[0] : mfn;
  const best = preferential[0];

  if (!met.length && best) {
    warnings.push(`This fabric origin does not meet the origin rule of ${best.regime_label}, so third country duty applies.`);
  } else if (best && chosen !== best) {
    warnings.push(`This fabric origin does not meet the origin rule of ${best.regime_label}. ${chosen.regime_label} applies instead.`);
  }
  if (chosen.regime === "eu_india_fta") {
    warnings.push("The EU India agreement is not yet in force. The Commission aims at provisional application around the summer of 2027.");
  }
  if (chosen.regime === "gsp_standard" && effectiveScenario === "after_fta") {
    warnings.push(chosen.note);
  }
  const chosenRule = rule(chosen.origin_rule_id);
  if (fabricOrigin === "cumulation" && chosenRule.cumulation_note) warnings.push(chosenRule.cumulation_note);
  if ((freightIn === null || freightIn === 0) && chosen.rate_pct > 0) {
    warnings.push("No freight entered. The customs value includes freight to the EU border, so the duty shown is lower than it will be.");
  }

  const ratePct = chosen.rate_pct;
  const dutyUsd = (cifUsd * ratePct) / 100;
  const dutyEur = (cifEur * ratePct) / 100;
  const landedEur = cifEur + dutyEur + destEur;
  const landedUsd = landedEur * fx;

  const shownRule = !met.length && best ? rule(best.origin_rule_id) : chosenRule;

  return {
    cifUsd: round2(cifUsd),
    cifEur: round2(cifEur),
    regime: chosen.regime === "mfn" ? "MFN" : chosen.regime,
    regimeLabel: chosen.regime_label,
    ratePct,
    originRuleText: shownRule.plain_text,
    originRuleSource: { label: shownRule.source_label, url: shownRule.source_url },
    dutyEur: round2(dutyEur),
    dutyUsd: round2(dutyUsd),
    dutyPctOfFob: round2((dutyUsd / fob) * 100),
    landedEur: round2(landedEur),
    landedUsd: round2(landedUsd),
    warnings,
    // Extra fields for the result table and for reuse.
    fobUsd: round2(fob),
    fobEur: round2(fob / fx),
    freightPerPieceUsd: round2(freightPerPiece),
    insurancePerPieceUsd: round2(insurancePerPiece),
    destinationChargesEur: round2(destEur),
    fxUsdEur: fx,
    hsCodes: garment.hs.map((h) => h.code),
    regimeNote: chosen.note,
    guaranteedUntil: chosen.guaranteed_until || null,
    taricUrl: chosen.taric_url,
    rateReadOn: chosen.read_on,
  };
}
