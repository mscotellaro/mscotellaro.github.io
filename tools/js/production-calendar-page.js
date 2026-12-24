// Page code for tools/production-calendar.html: reads the form, calls computeProductionWindow, renders the result.
// The calculation lives in production-calendar.js (pure, reusable). Data: ../data/calendar-2027.json.

import { computeProductionWindow } from "./production-calendar.js";

const CAL_URL = new URL("../data/calendar-2027.json", import.meta.url);
const DAY = 86400000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = MONTHS.map((m) => m.slice(0, 3));
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const RISK_TYPES = ["post_holiday_slowdown", "monsoon", "china_supplier_slowdown", "china_new_year"];
const GROUPS = [
  ["BD_", "Bangladesh"],
  ["IN_", "India"],
  ["PK_", "Pakistan"],
  ["LK_", "Sri Lanka"],
  ["TR_", "Turkey"],
  ["CN_", "China"],
  ["_SCHED", "Transit"],
];

const $ = (id) => document.getElementById(id);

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

const link = (text, url) => el("a", { href: url, target: "_blank", rel: "noopener", text });

function parse(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
function dayLabel(t) {
  const d = new Date(t);
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function longDate(iso) {
  const d = new Date(parse(iso));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function shortRange(start, end) {
  const a = new Date(parse(start));
  const b = new Date(parse(end));
  const da = `${a.getUTCDate()} ${MON[a.getUTCMonth()]}`;
  if (start === end) return `${WD[a.getUTCDay()]} ${da} ${a.getUTCFullYear()}`;
  return `${da} to ${b.getUTCDate()} ${MON[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}
const num = (n) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });

function shortSource(src) {
  if (!src) return "";
  const parts = src.title.split(", ");
  let label = parts[0];
  if (label.length < 14 && parts.length > 1) label = parts.slice(0, 2).join(", ");
  return label;
}

function fillSelect(select, items, placeholder) {
  const keep = select.value;
  select.replaceChildren();
  if (placeholder !== null) select.append(el("option", { value: "", text: placeholder }));
  for (const it of items) select.append(el("option", { value: it.value, text: it.label }));
  if ([...select.options].some((o) => o.value === keep)) select.value = keep;
}

function direction() {
  const r = document.querySelector('input[name="pc-direction"]:checked');
  return r ? r.value : "from_order";
}

// Show or hide fields that depend on the country, area, direction and transport.
function syncForm(state) {
  const data = state.data;
  const country = data.countries.find((c) => c.code === $("pc-country").value);
  const hasClusters = !!(country && country.clusters && country.clusters.length);
  $("pc-cluster-field").hidden = !hasClusters;
  if (hasClusters) fillSelect($("pc-cluster"), country.clusters.map((c) => ({ value: c.id, label: c.label })), "Choose an area");
  const cluster = hasClusters ? country.clusters.find((c) => c.id === $("pc-cluster").value) : null;
  const multiState = !!(cluster && cluster.states.length > 1);
  $("pc-state-field").hidden = !multiState;
  const count = { 2: "two", 3: "three", 4: "four" }[cluster ? cluster.states.length : 0] || "the";
  if (multiState) fillSelect($("pc-state"), cluster.states.map((s) => ({ value: s.code, label: s.label })), `All ${count} states`);

  $("pc-date-label").textContent = direction() === "from_order" ? "Order date" : "Ex factory date needed";

  const transport = $("pc-transport");
  for (const opt of transport.options) if (opt.value !== "sea_container") opt.disabled = !country || country.code !== "TR";
  if ((!country || country.code !== "TR") && transport.value !== "sea_container") transport.value = "sea_container";
  const sea = transport.value === "sea_container";
  $("pc-from-field").hidden = !sea;
  $("pc-to-field").hidden = !sea;
  const ports = Object.entries(data.ports.from)
    .filter(([, p]) => country && p.country === country.code)
    .map(([id, p]) => ({ value: id, label: p.label }));
  fillSelect($("pc-from"), ports, "Choose a port");
}

function prefillTransit(state) {
  const hint = $("pc-transit-hint");
  const field = $("pc-transit");
  if ($("pc-transport").value !== "sea_container") {
    if (state.transitAuto) field.value = "";
    hint.textContent = "Enter your own transit time for truck or ro ro.";
    return;
  }
  const from = $("pc-from").value;
  const to = $("pc-to").value;
  if (!from || !to) {
    if (state.transitAuto) field.value = "";
    hint.textContent = "Choose both ports to see the transit time of the sailings read, or enter your own.";
    return;
  }
  const ref = state.data.transit_typical.find((x) => x.from === from && x.to_port === to && x.mode === "sea_container");
  if (ref) {
    if (state.transitAuto) field.value = String(ref.days);
    hint.textContent = `Median of the Maersk and MSC sailings read on ${longDate(ref.read_on)}: ${ref.days} days, from ${ref.days_min} to ${ref.days_max}. You can change it.`;
  } else {
    if (state.transitAuto) field.value = "";
    hint.textContent = "No published schedule was read for this port pair. Enter your own transit time.";
  }
}

function readForm() {
  return {
    country: $("pc-country").value,
    cluster: $("pc-cluster-field").hidden ? null : $("pc-cluster").value || null,
    state: $("pc-state-field").hidden ? null : $("pc-state").value || null,
    startDate: $("pc-date").value,
    productionDays: $("pc-days").value.trim() === "" ? NaN : Number($("pc-days").value),
    direction: direction(),
    transport: $("pc-transport").value,
    transitDays: $("pc-transit").value.trim(),
    fromPort: $("pc-from-field").hidden ? null : $("pc-from").value || null,
    toPort: $("pc-to-field").hidden ? null : $("pc-to").value || null,
  };
}

function kindOf(e) {
  if (e.factoryClosure && e.halfDay) return "Half day closure";
  if (e.factoryClosure) return "Factory closure";
  if (e.type === "public_holiday" && e.halfDay) return "Public holiday, half day";
  if (e.type === "public_holiday") return "Public holiday";
  if (e.type === "monsoon") return "Risk window: monsoon";
  if (e.type === "post_holiday_slowdown") return "Risk window: worker shortage";
  return "Risk window: China";
}

// One row per month, one cell per day: closure solid, half day split, public holiday ring,
// risk window stripes, weekly rest grey. Days outside the window are faded.
function renderStrip(state, result) {
  const rest = new Set(result.weeklyRest);
  const ws = parse(result.windowStart);
  const we = parse(result.windowEnd);
  const evs = result.events.map((e) => ({ ...e, s: parse(e.start), t: parse(e.end) }));
  const stateLabel = state.stateLabels;

  const strip = el("div", {
    className: "calendar-strip",
    role: "img",
    "aria-label": `Production window from ${dayLabel(ws)} to ${dayLabel(we)}, day by day. The table of events below lists the same days.`,
  });
  const head = el("div", { className: "cs-row cs-head", "aria-hidden": "true" }, [el("span", { className: "cs-month" })]);
  for (let d = 1; d <= 31; d++) head.append(el("span", { text: d === 1 || d % 5 === 0 ? String(d) : "" }));
  strip.append(head);

  const first = new Date(ws);
  const last = new Date(we);
  let y = first.getUTCFullYear();
  let m = first.getUTCMonth();
  while (y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth())) {
    const row = el("div", { className: "cs-row" }, [el("span", { className: "cs-month", text: `${MON[m]} ${y}` })]);
    const len = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= 31; d++) {
      if (d > len) {
        row.append(el("span", { className: "cs-day cs-none", "aria-hidden": "true" }));
        continue;
      }
      const t = Date.UTC(y, m, d);
      const isRest = rest.has(WD[new Date(t).getUTCDay()]);
      const on = evs.filter((e) => e.s <= t && t <= e.t);
      const full = on.some((e) => e.factoryClosure && !e.halfDay);
      const half = !full && on.some((e) => e.factoryClosure && e.halfDay);
      const holiday = on.some((e) => e.type === "public_holiday" && !e.factoryClosure);
      const risk = on.some((e) => RISK_TYPES.includes(e.type));
      const inside = t >= ws && t <= we;

      let base = "cs-work";
      let status = "working day";
      if (isRest) {
        base = "cs-rest";
        status = full || half ? "weekly rest, not counted" : "weekly rest";
      } else if (full) {
        base = "cs-closed";
        status = "factory closure, counted";
      } else if (half) {
        base = "cs-half";
        status = "half day closure, counted as half";
      } else if (holiday) {
        base = "cs-holiday";
        status = "public holiday, not counted";
      }
      const cls = ["cs-day", base];
      if (risk) cls.push("cs-risk");
      if (!inside) cls.push("cs-out");
      if (t === ws || t === we) cls.push("cs-mark");

      const names = on.map((e) => e.label + (e.state && stateLabel[e.state] ? ` (${stateLabel[e.state]})` : ""));
      let title = `${dayLabel(t)}: ${status}`;
      if (names.length) title += `. ${names.join("; ")}`;
      if (t === ws) title += result.direction === "from_order" ? ". Order date" : ". Latest order date";
      if (t === we) title += result.direction === "from_order" ? ". Adjusted ex factory date" : ". Ex factory date needed";
      if (!inside) title += ". Outside the window";
      row.append(el("span", { className: cls.join(" "), title }));
    }
    strip.append(row);
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }

  const legendItem = (cls, text) => el("span", {}, [el("i", { className: `cs-day ${cls}`, "aria-hidden": "true" }), text]);
  const legend = el("div", { className: "cs-legend" }, [
    legendItem("cs-closed", "Factory closure, counted"),
    legendItem("cs-half", "Half day, counted as half"),
    legendItem("cs-holiday", "Public holiday, not counted"),
    legendItem("cs-work cs-risk", "Risk window, not counted"),
    legendItem("cs-rest", "Weekly rest"),
    legendItem("cs-work", "Working day"),
    legendItem("cs-work cs-mark", "Start and end of the window"),
  ]);
  return [strip, legend];
}

function renderResult(state, input, r) {
  const data = state.data;
  const out = $("pc-result");
  out.replaceChildren();
  const country = data.countries.find((c) => c.code === input.country);
  const fromOrder = r.direction === "from_order";

  out.append(el("h2", { text: "Result" }));
  let where = country.label;
  if (input.cluster) {
    const cl = country.clusters.find((c) => c.id === input.cluster);
    where = `${cl.label}, India`;
    if (input.state) where = `${state.stateLabels[input.state]}, ${cl.label}, India`;
  }
  out.append(el("p", { className: "tool-result-lede", text: `${where}, production lead time ${input.productionDays} calendar days.` }));

  const table = el("table", { className: "result-table" });
  const body = el("tbody");
  const row = (label, value, opts = {}) => {
    const td = el("td", { className: "num" }, [opts.bold ? el("strong", { text: value }) : value]);
    if (opts.sub) td.append(el("span", { className: "sub", text: opts.sub }));
    body.append(el("tr", { className: opts.total ? "total" : null }, [el("th", { scope: "row", text: label }), td]));
  };
  const t0 = parse(input.startDate);
  if (fromOrder) {
    row("Order date", dayLabel(t0));
    row("Ex factory on the lead time alone", dayLabel(parse(r.nominalExFactory)));
    row("Working days lost to closures", num(r.workingDaysLost));
    row("Adjusted ex factory date", dayLabel(parse(r.adjustedExFactory)), {
      bold: true,
      total: true,
      sub: r.shiftDays ? `${r.shiftDays} calendar days later` : "No change",
    });
  } else {
    row("Ex factory date needed", dayLabel(t0));
    row("Order date on the lead time alone", dayLabel(t0 - input.productionDays * DAY));
    row("Working days lost to closures", num(r.workingDaysLost));
    row("Latest order date", dayLabel(parse(r.latestOrderDate)), {
      bold: true,
      total: true,
      sub: r.shiftDays ? `${r.shiftDays} calendar days earlier` : "No change",
    });
  }
  if (r.transitDaysUsed !== null) {
    const fromRef = !!r.transitReference && (input.transitDays === "" || Number(input.transitDays) === r.transitReference.days);
    row("Transit", `${r.transitDaysUsed} days`, { sub: fromRef ? "Median of the sailings read" : "Your figure" });
    const toName = input.toPort ? data.ports.to[input.toPort].label : null;
    row(toName ? `Estimated arrival in ${toName}` : "Estimated arrival", dayLabel(parse(r.arrivalEstimate)));
  }
  table.append(body);
  out.append(el("div", { className: "table-scroll" }, table));

  out.append(el("h3", { text: "Production window, day by day" }));
  out.append(...renderStrip(state, r));

  out.append(el("h3", { text: "Events in the window" }));
  if (r.events.length) {
    const et = el("table", { className: "result-table events-table" });
    et.append(
      el("thead", {}, el("tr", {}, ["Dates", "Event", "Kind", "Days lost", "Source"].map((h) => el("th", { scope: "col", text: h }))))
    );
    const eb = el("tbody");
    for (const e of r.events) {
      const src = data.sources.find((s) => s.id === e.sourceId);
      const name = e.label + (e.state && state.stateLabels[e.state] ? ` (${state.stateLabels[e.state]})` : "");
      const detail = [e.note, e.effect].filter(Boolean).join(" ");
      const dates = el("td", { className: "nowrap", text: shortRange(e.start, e.end) });
      if (e.estimated) dates.append(el("span", { className: "sub", text: "Estimated date" }));
      const ev = el("td", {}, [name]);
      if (detail) ev.append(el("span", { className: "sub", text: detail }));
      const lost = e.factoryClosure ? el("td", { className: "num", text: num(e.workingDaysLostInWindow) }) : el("td", { className: "num muted", text: "not counted" });
      let srcCell;
      const srcUrl = e.sourceUrl || (src && src.url);
      if (e.sourceId === "PRACT") srcCell = el("td", { text: "Field practice" });
      else if (src && srcUrl) {
        srcCell = el("td", {}, [link(shortSource(src), srcUrl)]);
        if (/third party/.test(src.read_status)) srcCell.append(el("span", { className: "sub", text: "Third party copy" }));
      } else srcCell = el("td", { text: src ? shortSource(src) : "" });
      eb.append(el("tr", {}, [dates, ev, el("td", { text: kindOf(e) }), lost, srcCell]));
    }
    et.append(eb);
    out.append(el("div", { className: "table-scroll" }, et));
  } else {
    out.append(el("p", { className: "tool-text", text: "No public holiday, closure or risk window in this window." }));
  }

  const notes = [...new Set(r.warnings)];
  if (country.holiday_note && country.list_published !== false) notes.push(country.holiday_note);
  if (country.weekly_rest_note) notes.push(`Weekly rest: ${country.weekly_rest_note}`);
  if (notes.length) {
    out.append(el("h3", { text: "Notes" }));
    out.append(el("ul", { className: "tool-list" }, notes.map((t) => el("li", { text: t }))));
  }

  if (r.transitReference) {
    const tr = r.transitReference;
    out.append(el("h3", { text: "Transit, port to port" }));
    const fromLabel = data.ports.from[tr.from].label;
    const toLabel = data.ports.to[tr.toPort].label;
    out.append(
      el("p", {
        className: "tool-text",
        text: `${fromLabel} to ${toLabel}: median ${tr.days} days, from ${tr.daysMin} to ${tr.daysMax}, ${tr.basis}. ${data.notes.transit}`,
      })
    );
    out.append(
      el(
        "ul",
        { className: "tool-list" },
        tr.carriers.map((c) => el("li", {}, [link(c.carrier, c.url), `: from ${c.daysMin} to ${c.daysMax} days, ${c.sailingsRead} sailings read.`]))
      )
    );
  }

  out.append(
    el("div", { className: "tool-note" }, [
      el("p", { text: `Indicative planning aid, not a delivery commitment. Holiday lists and schedules read on ${longDate(data.updated)}.` }),
      el("p", {}, ["Running this on your own styles? ", el("a", { href: "../index.html#contact", text: "Write to me." })]),
    ])
  );
}

function showError(message) {
  $("pc-result").replaceChildren(el("p", { className: "tool-error", role: "alert", text: message }));
}

function calculate(state) {
  const input = readForm();
  try {
    const r = computeProductionWindow(input, state.data);
    renderResult(state, input, r);
  } catch (err) {
    showError(err.message);
  }
}

function renderSources(data) {
  const box = $("pc-sources");
  box.replaceChildren(`Sources, read on ${longDate(data.updated)}. `);
  for (const [key, label] of GROUPS) {
    const list = data.sources.filter((s) => (key.startsWith("_") ? s.id.endsWith(key) : s.id.startsWith(key)));
    if (!list.length) continue;
    box.append(`${label}: `);
    list.forEach((s, i) => {
      if (i) box.append(" \u00b7 ");
      const text = s.title + (s.document_date ? `, ${longDate(s.document_date)}` : "");
      box.append(s.url ? link(text, s.url) : text);
    });
    box.append(". ");
  }
  box.append("Typical factory closures and worker shortages after holidays: estimate from field practice.");
}

async function init() {
  let data;
  try {
    const res = await fetch(CAL_URL);
    if (!res.ok) throw new Error("load");
    data = await res.json();
  } catch (e) {
    showError("The data could not be loaded. Reload the page.");
    return;
  }
  // Short state names for event rows and tooltips ("Haryana", not "Haryana (Gurugram)"); the select keeps the full label.
  const stateLabels = {};
  for (const c of data.countries) for (const cl of c.clusters || []) for (const s of cl.states) stateLabels[s.code] = s.label.replace(/\s*\(.*\)$/, "");
  const state = { data, stateLabels, live: false, transitAuto: true };

  fillSelect($("pc-country"), data.countries.map((c) => ({ value: c.code, label: c.label })), "Choose a country");
  fillSelect(
    $("pc-to"),
    Object.entries(data.ports.to).map(([id, p]) => ({ value: id, label: `${p.label} (${p.area})` })),
    "Choose a port"
  );
  renderSources(data);
  syncForm(state);
  prefillTransit(state);

  const form = $("pc-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    state.live = true;
    calculate(state);
  });
  const onChange = (e) => {
    const id = e.target && e.target.id;
    if (id === "pc-transit") state.transitAuto = $("pc-transit").value.trim() === "";
    if (["pc-country", "pc-cluster", "pc-direction", "pc-transport"].includes(id) || (e.target && e.target.name === "pc-direction")) syncForm(state);
    if (["pc-country", "pc-transport", "pc-from", "pc-to"].includes(id)) {
      state.transitAuto = true;
      prefillTransit(state);
    }
    if (state.live) calculate(state);
  };
  form.addEventListener("change", onChange);
  form.addEventListener("input", (e) => {
    if (e.target && e.target.id === "pc-transit") state.transitAuto = $("pc-transit").value.trim() === "";
    if (state.live && e.target && e.target.tagName === "INPUT" && e.target.type !== "radio") calculate(state);
  });
  $("pc-submit").disabled = false;
}

init();
