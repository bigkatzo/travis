/**
 * One link scheme for a specific trip item:
 * /t/<code>/explore?sub=stays&item=stay:<id>
 * /demo/madrid/tab?item=expense:<id>
 */
export const ITEM_KINDS = ["flight", "stay", "activity", "food", "date", "expense", "plan", "member"];

const LEGACY = {
  flight: "flight",
  stay: "stay",
  activity: "activity",
  food: "food",
  date: "date",
  expense: "expense",
  planItem: "plan",
  member: "member",
  vote: null,
  itemId: null,
};

/** @param {string | null | undefined} kind @param {string | number} id */
export function itemValue(kind, id) {
  return kind ? kind + ":" + String(id) : String(id);
}

/** @param {string | null | undefined} value @param {string | null} [hint] @returns {{kind: string | null, id: string} | null} */
export function parseItemValue(value, hint = null) {
  if (value == null || value === "") return null;
  const raw = String(value);
  if (hint) return { kind: hint, id: raw };
  const i = raw.indexOf(":");
  if (i > 0 && i < raw.length - 1 && ITEM_KINDS.includes(raw.slice(0, i))) {
    return { kind: raw.slice(0, i), id: raw.slice(i + 1) };
  }
  return { kind: null, id: raw };
}

/** @param {string | URLSearchParams} search */
export function parseItemLink(search) {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const item = parseItemValue(p.get("item"));
  if (item) return item;
  for (const [key, kind] of Object.entries(LEGACY)) {
    const parsed = parseItemValue(p.get(key), kind);
    if (parsed) return parsed;
  }
  return null;
}

/** @param {string} key */
export function isItemParam(key) {
  return key === "item" || Object.prototype.hasOwnProperty.call(LEGACY, key);
}

/** @param {string | null | undefined} category */
export function itemKindForCategory(category) {
  if (category === "flight" || category === "stay" || category === "food" || category === "activity") return category;
  if (category === "experience") return "activity";
  return null;
}

/** @param {{category?: string | null, provider?: string | null, id?: string | null}} row */
export function itemForExploreRow(row) {
  if (!row?.id) return null;
  return itemValue(row.provider === "date_proposal" ? "date" : itemKindForCategory(row.category), row.id);
}

/** Extract only the booked item; never expose the rest of the booking metadata. 
 * @param {{bookingType: string, metadataJson?: unknown}} booking */
export function itemForBooking(booking) {
  const meta = booking.metadataJson && typeof booking.metadataJson === "object"
    ? /** @type {Record<string, unknown>} */ (booking.metadataJson) : {};
  const id = typeof meta.exploreItemId === "string" ? meta.exploreItemId.trim() : "";
  return id ? itemValue(itemKindForCategory(booking.bookingType), id) : null;
}

/** @param {string} base @param {string | null | undefined} kind @param {string} id */
export function itemLinkPath(base, kind, id) {
  const p = new URLSearchParams();
  let path = base;
  if (kind === "flight" || kind === "stay" || kind === "activity" || kind === "food") {
    path += "/explore";
    if (kind === "stay") p.set("sub", "stays");
    else if (kind === "activity" || kind === "food") p.set("sub", "activities");
  } else if (kind === "date") path += "/votes";
  else if (kind === "expense") path += "/tab";
  else if (kind === "plan") path += "/plan";
  p.set("item", itemValue(kind, id));
  return path + "?" + p.toString();
}

/** Keep an item link across legacy redirects without forwarding unrelated parameters. 
 * @param {string} path @param {string} search */
export function forwardItemLink(path, search) {
  const item = parseItemLink(search);
  if (!item) return path;
  const u = new URL(path, "https://travis.run");
  u.searchParams.set("item", itemValue(item.kind, item.id));
  return u.pathname + u.search + u.hash;
}
