// Production window for 2027: holidays, factory closures, monsoon and Chinese New Year.
// Pure function, no DOM: used by tools/production-calendar.html and reusable outside the page (Node, PLM, T&A).
// Data: tools/data/calendar-2027.json. Sources: _Risorse/Sito_Web/_fonti_tools.md (not published).
//
// Method: the production lead time is in calendar days, as factories quote it, so weekly rest is already
// inside it. Working days lost are the days in the window when factories stop (by law or as a typical
// closure), counted once per date, never on the weekly rest day; a half day counts 0.5. The ex factory date
// then moves by the same number of working days. Public holidays of offices, monsoon and slowdowns are shown
// but not counted.

const DAY = 86400000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DIRECTIONS = ["from_order", "back_from_exfactory"];
const TRANSPORTS = ["sea_container", "truck", "roro"];
const MAX_EXTENSION_DAYS = 120;

function parseDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return t;
}
const fmt = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (t, n) => t + n * DAY;
const weekday = (t) => WEEKDAYS[new Date(t).getUTCDay()];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// "2027-03-21" -> "21 March 2027", for text shown to the reader.
const readable = (s) => {
  const d = new Date(parseDate(s));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

function eventApplies(ev, country, cluster, states) {
  if (ev.country === "CN") return ev.applies_to === "all";
  if (ev.country !== country) return false;
  if (!ev.cluster && !ev.state) return true;
  if (ev.cluster && ev.cluster !== cluster) return false;
  if (ev.state && !states.includes(ev.state)) return false;
  return true;
}

export function computeProductionWindow(input, calendarData) {
  const {
    country,
    cluster = null,
    state = null,
    startDate,
    productionDays,
    direction = "from_order",
    transport = "sea_container",
    transitDays,
    fromPort = null,
    toPort = null,
  } = input;

  const warnings = [];

  const countryInfo = calendarData.countries.find((c) => c.code === country);
  if (!countryInfo) throw new Error("Choose a country.");
  if (!DIRECTIONS.includes(direction)) throw new Error("Unknown direction.");
  if (!TRANSPORTS.includes(transport)) throw new Error("Unknown transport mode.");
  if (transport !== "sea_container" && country !== "TR") throw new Error("Truck and ro ro are available only from Turkey.");

  const t0 = parseDate(startDate);
  if (t0 === null) throw new Error("Enter a valid date.");
  const days = Number(productionDays);
  if (!Number.isInteger(days) || days <= 0 || days > 365) throw new Error("Enter a production lead time from 1 to 365 days.");

  // Location: India needs a cluster; Delhi NCR may narrow to one state.
  let states = [];
  if (countryInfo.clusters && countryInfo.clusters.length) {
    const cl = countryInfo.clusters.find((c) => c.id === cluster);
    if (!cl) throw new Error("Choose a production area.");
    const codes = cl.states.map((s) => s.code);
    if (state) {
      if (!codes.includes(state)) throw new Error("Choose a state in this area.");
      states = [state];
    } else {
      states = codes;
      if (codes.length > 1) {
        warnings.push(`Holidays of ${cl.states.map((s) => s.label).join(", ")} are all shown, each with its state. Choose a state for one list.`);
      }
    }
  }

  const rest = new Set(countryInfo.weekly_rest);
  const applicable = calendarData.events.filter((ev) => eventApplies(ev, country, cluster, states));

  // Lost value per date: 1 for a full closure, 0.5 for a half day, 0 on the weekly rest day.
  const closures = applicable.filter((ev) => ev.factory_closure);
  const lostByDate = new Map();
  for (const ev of closures) {
    for (let t = parseDate(ev.start); t <= parseDate(ev.end); t = addDays(t, 1)) {
      if (rest.has(weekday(t))) continue;
      const v = ev.half_day ? 0.5 : 1;
      lostByDate.set(t, Math.max(lostByDate.get(t) || 0, v));
    }
  }
  const lostOn = (t) => lostByDate.get(t) || 0;
  const workValue = (t) => (rest.has(weekday(t)) ? 0 : 1 - lostOn(t));
  const lostBetween = (a, b) => {
    let s = 0;
    for (let t = a; t <= b; t = addDays(t, 1)) s += lostOn(t);
    return s;
  };

  // Nominal window, then move the open end by the working days lost.
  let windowStart;
  let windowEnd;
  let nominalExFactory;
  if (direction === "from_order") {
    windowStart = t0;
    nominalExFactory = addDays(t0, days);
    const lost = lostBetween(addDays(windowStart, 1), nominalExFactory);
    let made = 0;
    let t = nominalExFactory;
    let guard = 0;
    while (made < lost && guard < MAX_EXTENSION_DAYS) {
      t = addDays(t, 1);
      made += workValue(t);
      guard += 1;
    }
    windowEnd = t;
  } else {
    windowEnd = t0;
    nominalExFactory = t0;
    const nominalStart = addDays(t0, -days);
    const lost = lostBetween(addDays(nominalStart, 1), windowEnd);
    let made = 0;
    let t = nominalStart;
    let guard = 0;
    while (made < lost && guard < MAX_EXTENSION_DAYS) {
      made += workValue(t);
      t = addDays(t, -1);
      guard += 1;
    }
    windowStart = t;
  }

  const workingDaysLost = lostBetween(addDays(windowStart, 1), windowEnd);
  const adjustedExFactory = windowEnd;

  // Events touching the window.
  const events = applicable
    .filter((ev) => parseDate(ev.start) <= windowEnd && parseDate(ev.end) >= windowStart)
    .map((ev) => {
      let lostInWindow = 0;
      if (ev.factory_closure) {
        const a = Math.max(parseDate(ev.start), addDays(windowStart, 1));
        const b = Math.min(parseDate(ev.end), windowEnd);
        for (let t = a; t <= b; t = addDays(t, 1)) if (!rest.has(weekday(t))) lostInWindow += ev.half_day ? 0.5 : 1;
      }
      return {
        id: ev.id,
        type: ev.type,
        label: ev.label,
        start: ev.start,
        end: ev.end,
        country: ev.country,
        state: ev.state || null,
        estimated: !!ev.estimated,
        factoryClosure: !!ev.factory_closure,
        halfDay: !!ev.half_day,
        workingDaysLostInWindow: lostInWindow,
        note: ev.note || null,
        effect: ev.effect || null,
        sourceId: ev.source_id,
        sourceUrl: ev.source_url || null,
      };
    })
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

  // Warnings.
  const year = calendarData.year;
  if (new Date(windowStart).getUTCFullYear() !== year || new Date(windowEnd).getUTCFullYear() !== year) {
    warnings.push(`The calendar covers ${year} only. Days outside ${year} are not checked.`);
  }
  if (events.some((e) => e.factoryClosure && e.estimated)) {
    warnings.push("Some closures in this window have estimated dates. They may move by one or two days.");
  }
  if (countryInfo.list_published === false) warnings.push(countryInfo.holiday_note);
  for (const e of events.filter((x) => x.type === "post_holiday_slowdown")) {
    warnings.push(`${e.label}, from ${readable(e.start)} to ${readable(e.end)}. ${e.effect}`);
  }
  if (events.some((x) => x.country === "CN")) {
    warnings.push("The window overlaps the Chinese New Year period. This concerns you only if fabric, yarn or trims come from China.");
  }

  // Transit: sea from the carrier schedules read; truck and ro ro only from the buyer.
  let transitReference = null;
  if (transport === "sea_container" && fromPort && toPort) {
    const ref = (calendarData.transit_typical || []).find((x) => x.from === fromPort && x.to_port === toPort && x.mode === "sea_container");
    const portInfo = calendarData.ports && calendarData.ports.from && calendarData.ports.from[fromPort];
    if (portInfo && portInfo.country !== country) throw new Error("Choose a port of loading in the country of production.");
    if (ref) {
      transitReference = {
        from: fromPort,
        toPort,
        toArea: ref.to_area,
        days: ref.days,
        daysMin: ref.days_min,
        daysMax: ref.days_max,
        basis: ref.basis,
        readOn: ref.read_on,
        carriers: (calendarData.transit_reference || [])
          .filter((x) => x.from === fromPort && x.to_port === toPort)
          .map((x) => ({ carrier: x.carrier, daysMin: x.days_min, daysMax: x.days_max, sailingsRead: x.sailings_read, url: x.source_url })),
      };
    } else {
      warnings.push("No published schedule was read for this port pair. Enter your own transit time.");
    }
  }
  const transitIn = transitDays === null || transitDays === undefined || transitDays === "" ? null : Number(transitDays);
  if (transitIn !== null && (!Number.isInteger(transitIn) || transitIn < 0 || transitIn > 120)) throw new Error("Enter a transit time from 0 to 120 days.");
  if (transport !== "sea_container" && transitIn === null) warnings.push("Enter your own transit time for truck or ro ro.");
  const transitUsed = transitIn !== null ? transitIn : transitReference ? transitReference.days : null;
  const arrivalEstimate = transitUsed === null ? null : fmt(addDays(adjustedExFactory, transitUsed));

  return {
    windowStart: fmt(windowStart),
    windowEnd: fmt(windowEnd),
    events,
    workingDaysLost,
    adjustedExFactory: fmt(adjustedExFactory),
    transitReference,
    warnings,
    // Extra fields for the page and for reuse.
    direction,
    nominalExFactory: fmt(nominalExFactory),
    latestOrderDate: direction === "back_from_exfactory" ? fmt(windowStart) : null,
    shiftDays: direction === "from_order" ? Math.round((windowEnd - nominalExFactory) / DAY) : Math.round((addDays(t0, -days) - windowStart) / DAY),
    weeklyRest: countryInfo.weekly_rest,
    transitDaysUsed: transitUsed,
    arrivalEstimate,
  };
}
