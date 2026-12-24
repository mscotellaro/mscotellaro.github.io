// Page code for tools/eu-landed-cost.html: reads the form, calls computeLandedCost, renders the result.
// The calculation lives in landed-cost.js (pure, reusable). Data: ../data/duty-rates.json, ../data/freight-reference.json.

import { computeLandedCost } from "./landed-cost.js";

const DUTY_URL = new URL("../data/duty-rates.json", import.meta.url);
const FREIGHT_URL = new URL("../data/freight-reference.json", import.meta.url);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SCENARIO_LABEL = { today: "Today", after_fta: "After the EU India agreement" };

const $ = (id) => document.getElementById(id);

// Pieces per load handed over by conversions.html as #pieces=N: the part after # never leaves the browser.
// Anything but a whole number from 1 to 9,999,999 is ignored. The address is cleaned at once.
const PIECES = /^#pieces=([1-9]\d{0,6})$/.exec(location.hash)?.[1] ?? null;
if (location.hash.startsWith("#pieces=")) history.replaceState(null, "", location.pathname + location.search);

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "className") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function link(text, url) {
  return el("a", { href: url, target: "_blank", rel: "noopener", text });
}

function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function monthName(ym) {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

const money = (n) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = (n) => n.toLocaleString("en-GB", { maximumFractionDigits: 0 });
const pct = (n) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;

function fillSelect(select, items, placeholder) {
  select.replaceChildren();
  if (placeholder) select.append(el("option", { value: "", text: placeholder }));
  for (const it of items) select.append(el("option", { value: it.value, text: it.label }));
}

// The EU customs rate of the current month, if it is in the data; otherwise the closest earlier one.
function pickFx(fx) {
  const entries = [
    { usd_eur: fx.usd_eur, month: fx.month, ecb_date: fx.ecb_date, status: null },
    fx.next ? { usd_eur: fx.next.usd_eur, month: fx.next.month, ecb_date: fx.next.ecb_date, status: fx.next.status } : null,
  ].filter(Boolean);
  const now = new Date();
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const usable = entries.filter((e) => e.month <= current);
  return usable.length ? usable[usable.length - 1] : entries[0];
}

function readForm() {
  const insMode = $("lc-ins-mode").value;
  const insValue = $("lc-ins-value").value.trim();
  return {
    garmentId: $("lc-garment").value,
    country: $("lc-country").value,
    fabricOrigin: $("lc-fabric").value,
    fobUsd: $("lc-fob").value.trim(),
    transport: $("lc-transport").value,
    freightMode: $("lc-freight-mode").value,
    freightUsd: $("lc-freight").value.trim(),
    piecesPerLoad: $("lc-pieces").value.trim(),
    insurancePct: insMode === "pct" ? insValue : "",
    insuranceUsd: insMode === "usd" ? insValue : "",
    destinationChargesEur: $("lc-dest").value.trim(),
    fxUsdEur: $("lc-fx").value.trim(),
  };
}

function syncForm(state) {
  const country = $("lc-country").value;
  const transport = $("lc-transport");
  for (const opt of transport.options) {
    if (opt.value !== "sea_container") opt.disabled = country !== "TR";
  }
  if (country !== "TR" && transport.value !== "sea_container") transport.value = "sea_container";

  const perLoad = $("lc-freight-mode").value === "per_load";
  $("lc-pieces-field").hidden = !perLoad;
  $("lc-freight-label").textContent = perLoad ? "Freight to the EU border, USD per load" : "Freight to the EU border, USD per piece";

  const insMode = $("lc-ins-mode").value;
  $("lc-ins-value-field").hidden = insMode === "none";
  $("lc-ins-value-label").textContent =
    insMode === "pct" ? "Insurance rate, % of FOB plus freight" : perLoad ? "Insurance, USD per load" : "Insurance, USD per piece";

  renderFreightReference(state, country);
}

function renderFreightReference(state, country) {
  const box = $("lc-freight-ref");
  box.replaceChildren();
  if (!country) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const f = state.freight;
  const base = f.carrier_base_rates;
  const src = f.sources[base.source];
  const lanes = base.lanes.filter((l) => l.countries.includes(country));
  const details = el("details", { className: "tool-reference" });
  details.append(el("summary", { text: "Freight reference for this country" }));

  if (lanes.length) {
    details.append(
      el("p", {
        text: `${base.carrier}, base rate per ${base.container} container, USD. ${base.valid_from_note}`,
      })
    );
    const ul = el("ul");
    for (const l of lanes) {
      ul.append(el("li", { text: `${l.from_label} to ${l.to_label}: USD ${whole(l.usd)}, previously USD ${whole(l.previous_usd)}` }));
    }
    details.append(ul);
    details.append(el("p", { text: `${base.excludes} ${f.caveat}` }));
    details.append(el("p", {}, ["Source: ", link(`${src.publisher}, ${longDate(src.document_date)}`, src.url), `, read on ${longDate(src.read_date)}.`]));
  } else if (base.not_covered[country]) {
    details.append(el("p", { text: base.not_covered[country] }));
  }

  const ew = f.east_west_context;
  const ewSrc = f.sources[ew.source];
  const values = ew.values.map((v) => `${v.label} USD ${whole(v.usd)}`).join("; ");
  details.append(
    el("p", {}, [
      `${ew.label}, ${ew.container} container, ${longDate(ew.assessment_date)}: ${values}. ${ew.note} Source: `,
      link(`Drewry World Container Index`, ewSrc.url),
      ".",
    ])
  );
  box.append(details);
}

function taricCodeUrl(baseUrl, code) {
  return baseUrl.replace(/Taric=\d+/, `Taric=${code}`);
}

function cell(usd, eur, bold) {
  const td = el("td", { className: "num" });
  const main = el(bold ? "strong" : "span", { text: usd !== null ? `USD ${money(usd)}` : `EUR ${money(eur)}` });
  td.append(main);
  if (usd !== null && eur !== null) td.append(el("span", { className: "sub", text: `EUR ${money(eur)}` }));
  return td;
}

function textCell(text) {
  return el("td", { className: "num", text });
}

function renderResult(state, input, results) {
  const out = $("lc-result");
  out.replaceChildren();
  const scenarios = Object.keys(results);
  const many = scenarios.length > 1;
  const first = results[scenarios[0]];
  const garment = state.duty.garments.find((g) => g.id === input.garmentId);
  const country = state.duty.countries.find((c) => c.code === input.country);

  out.append(el("h2", { text: "Result per piece" }));
  out.append(el("p", { className: "tool-result-lede", text: `${garment.label}, made in ${country.label}, imported into the EU.` }));

  const table = el("table", { className: "result-table" });
  const head = el("tr", {}, [el("th", { scope: "col", text: "" })]);
  for (const s of scenarios) head.append(el("th", { scope: "col", className: "num", text: many ? SCENARIO_LABEL[s] : "Per piece" }));
  table.append(el("thead", {}, head));
  const body = el("tbody");

  const row = (label, makeCell, className) => {
    const tr = el("tr", { className }, [el("th", { scope: "row", text: label })]);
    for (const s of scenarios) tr.append(makeCell(results[s]));
    body.append(tr);
  };

  row("FOB price", (r) => cell(r.fobUsd, r.fobEur));
  row("Freight to the EU border", (r) => cell(r.freightPerPieceUsd, null));
  row("Insurance", (r) => cell(r.insurancePerPieceUsd, null));
  row("Customs value (CIF at the EU border)", (r) => cell(r.cifUsd, r.cifEur));
  row("Regime", (r) => el("td", { className: "num wrap", text: r.regimeLabel }));
  row("Duty rate", (r) => textCell(pct(r.ratePct)));
  row("Duty", (r) => cell(r.dutyUsd, r.dutyEur));
  row("Duty as a share of FOB", (r) => textCell(pct(r.dutyPctOfFob)));
  if (first.destinationChargesEur > 0) row("Destination charges", (r) => cell(null, r.destinationChargesEur));
  row("Landed cost, import VAT excluded", (r) => cell(r.landedUsd, r.landedEur, true), "total");
  table.append(body);
  out.append(el("div", { className: "table-scroll" }, table));

  out.append(el("p", { className: "tool-small", text: `Exchange rate used: ${input.fxUsdEur || first.fxUsdEur} USD per EUR.` }));

  // Origin rule of the regime shown, with its source.
  out.append(el("h3", { text: "Origin rule" }));
  const seenRules = new Set();
  for (const s of scenarios) {
    const r = results[s];
    if (seenRules.has(r.originRuleText)) continue;
    seenRules.add(r.originRuleText);
    out.append(el("p", { className: "tool-text" }, [r.originRuleText, " Source: ", link(r.originRuleSource.label, r.originRuleSource.url), "."]));
  }
  if (input.garmentId === "fully_fashioned_knit") out.append(el("p", { className: "tool-text", text: state.duty.knit_note }));

  // Notes: regime notes and warnings, once each, with the scenario when it applies to one only.
  const notes = new Map();
  for (const s of scenarios) {
    const r = results[s];
    const items = [];
    if (r.regimeNote && r.regime !== "gsp_standard") items.push(r.regimeNote);
    items.push(...r.warnings);
    for (const t of items) {
      if (!notes.has(t)) notes.set(t, new Set());
      notes.get(t).add(s);
    }
  }
  if (notes.size) {
    out.append(el("h3", { text: "Notes" }));
    const ul = el("ul", { className: "tool-list" });
    for (const [t, set] of notes) {
      const prefix = many && set.size < scenarios.length ? `${SCENARIO_LABEL[[...set][0]]}: ` : "";
      ul.append(el("li", { text: prefix + t }));
    }
    out.append(ul);
  }

  // Tariff codes, each linked to its TARIC page for the country.
  const taricBase = scenarios.map((s) => results[s].taricUrl).find(Boolean);
  const codes = el("p", { className: "tool-small" }, ["Tariff codes: "]);
  garment.hs.forEach((h, i) => {
    if (i) codes.append("; ");
    codes.append(taricBase ? link(h.code, taricCodeUrl(taricBase, h.code)) : h.code, ` (${h.label})`);
  });
  codes.append(". The rate is the same on each code listed.");
  out.append(codes);

  // Disclaimer and invite.
  const readOn = longDate(first.rateReadOn);
  let disclaimer = `Indicative calculation, not customs advice. Rates read on TARIC on ${readOn}.`;
  if (scenarios.includes("after_fta")) disclaimer += " The rate under the EU India agreement is read in the agreement's EU tariff schedule.";
  out.append(
    el("div", { className: "tool-note" }, [
      el("p", { text: disclaimer }),
      el("p", {}, ["Running this on your own styles? ", el("a", { href: "../index.html#contact", text: "Write to me." })]),
    ])
  );
}

function showError(message) {
  const out = $("lc-result");
  out.replaceChildren(el("p", { className: "tool-error", role: "alert", text: message }));
}

function calculate(state) {
  const input = readForm();
  const scenarios = input.country === "IN" ? ["today", "after_fta"] : ["today"];
  try {
    const results = {};
    for (const s of scenarios) results[s] = computeLandedCost({ ...input, scenario: s }, state.duty);
    renderResult(state, input, results);
  } catch (err) {
    showError(err.message);
  }
}

function renderSources(state) {
  const box = $("lc-sources");
  box.replaceChildren("Sources: ");
  const items = [];
  const mfn = state.duty.origin_rules.find((o) => o.id === "mfn");
  items.push(link(`TARIC, EU duty rates for 2027 read on ${longDate(mfn.read_on)}`, mfn.source_url));
  // One link per document; when two rules cite the same document, keep the fuller reference.
  const byUrl = new Map();
  for (const o of state.duty.origin_rules) {
    if (o.id === "mfn") continue;
    const prev = byUrl.get(o.source_url);
    if (!prev || o.source_label.length > prev.length) byUrl.set(o.source_url, o.source_label);
  }
  for (const [url, label] of byUrl) items.push(link(label, url));
  const fx = state.duty.fx;
  items.push(link(`European Central Bank, USD per EUR reference rate, read on ${longDate(fx.read_on)}`, fx.source_url));
  for (const s of Object.values(state.freight.sources)) {
    items.push(link(`${s.publisher}, ${longDate(s.document_date)}`, s.url));
  }
  items.forEach((a, i) => {
    if (i) box.append(" \u00b7 ");
    box.append(a);
  });
}

async function init() {
  let duty;
  let freight;
  try {
    const [a, b] = await Promise.all([fetch(DUTY_URL), fetch(FREIGHT_URL)]);
    if (!a.ok || !b.ok) throw new Error("load");
    [duty, freight] = await Promise.all([a.json(), b.json()]);
  } catch (e) {
    $("lc-result").replaceChildren(el("p", { className: "tool-error", role: "alert", text: "The data could not be loaded. Reload the page." }));
    return;
  }
  const state = { duty, freight, live: false };

  fillSelect($("lc-garment"), duty.garments.map((g) => ({ value: g.id, label: g.label })), "Choose a garment");
  fillSelect($("lc-country"), duty.countries.map((c) => ({ value: c.code, label: c.label })), "Choose a country");
  fillSelect($("lc-fabric"), duty.fabric_origins.map((f) => ({ value: f.id, label: f.label })), "Choose where the fabric is made");

  const fx = pickFx(duty.fx);
  $("lc-fx").value = String(fx.usd_eur);
  $("lc-fx-hint").textContent =
    `EU customs rate for ${monthName(fx.month)}, from the ECB rate of ${longDate(fx.ecb_date)}` +
    (fx.status ? ", before the customs table for the month was published" : "") +
    ". You can change it.";

  if (PIECES) {
    $("lc-freight-mode").value = "per_load";
    $("lc-pieces").value = PIECES;
  }

  renderSources(state);
  syncForm(state);

  const form = $("lc-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    state.live = true;
    calculate(state);
  });
  const onChange = () => {
    syncForm(state);
    if (state.live) calculate(state);
  };
  form.addEventListener("input", onChange);
  form.addEventListener("change", onChange);
  $("lc-submit").disabled = false;
}

init();
