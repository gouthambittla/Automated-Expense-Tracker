/**
 * Expense Normalizer
 * Converts raw extracted values from the inference engine into
 * clean, DB-ready fields that match the expenses table schema.
 */

// ── Category mapping ──────────────────────────────────────────────────────────

const MERCHANT_CATEGORY_MAP = {
  swiggy: "Food",
  zomato: "Food",
  dominos: "Food",
  "pizza hut": "Food",
  mcdonalds: "Food",
  kfc: "Food",
  "uber eats": "Food",

  amazon: "Shopping",
  flipkart: "Shopping",
  myntra: "Shopping",
  meesho: "Shopping",
  nykaa: "Shopping",
  snapdeal: "Shopping",

  uber: "Travel",
  ola: "Travel",
  rapido: "Travel",
  irctc: "Travel",
  makemytrip: "Travel",
  goibibo: "Travel",
  redbus: "Travel",

  netflix: "Entertainment",
  hotstar: "Entertainment",
  spotify: "Entertainment",
  youtube: "Entertainment",
  "amazon prime": "Entertainment",

  airtel: "Utilities",
  jio: "Utilities",
  vodafone: "Utilities",
  bsnl: "Utilities",
  vi: "Utilities",
  electricity: "Utilities",
  "water board": "Utilities",
  gas: "Utilities",

  apollo: "Health",
  "1mg": "Health",
  practo: "Health",
  netmeds: "Health",
  hospital: "Health",
  clinic: "Health",
  pharmacy: "Health",

  bigbasket: "Groceries",
  blinkit: "Groceries",
  zepto: "Groceries",
  grofers: "Groceries",
  "d-mart": "Groceries",
  "more supermarket": "Groceries",
  reliance: "Groceries",
};

/**
 * Derive category from merchant name.
 * Falls back to "Uncategorized" if no match.
 */
function deriveCategory(merchant) {
  if (!merchant) return "Uncategorized";
  const lower = merchant.toLowerCase();
  for (const [keyword, category] of Object.entries(MERCHANT_CATEGORY_MAP)) {
    if (lower.includes(keyword)) return category;
  }
  return "Uncategorized";
}

// ── Payment method normalization ──────────────────────────────────────────────

const PAYMENT_METHOD_MAP = {
  upi: "UPI",
  phonepe: "UPI",
  gpay: "UPI",
  "google pay": "UPI",
  paytm: "UPI",
  bhim: "UPI",
  neft: "NEFT",
  imps: "IMPS",
  rtgs: "RTGS",
  "net banking": "NET_BANKING",
  netbanking: "NET_BANKING",
  "credit card": "CREDIT_CARD",
  "debit card": "DEBIT_CARD",
  card: "CARD",
  cash: "CASH",
  "amazon pay": "WALLET",
  freecharge: "WALLET",
  mobikwik: "WALLET",
};

function normalizePaymentMethod(raw) {
  if (!raw) return null;
  const lower = raw.toLowerCase().trim();
  for (const [keyword, normalized] of Object.entries(PAYMENT_METHOD_MAP)) {
    if (lower.includes(keyword)) return normalized;
  }
  return raw.toUpperCase();
}

// ── Transaction type → entry type ─────────────────────────────────────────────

function deriveEntryType(transactionType, merchant) {
  if (!transactionType) return "expense";
  const lower = transactionType.toLowerCase();
  if (lower.includes("credit") || lower.includes("received")) return "income";
  if (lower.includes("transfer") || lower.includes("sent")) {
    // If sent to a person (no category match), treat as paid_to_person
    if (merchant && deriveCategory(merchant) === "Uncategorized")
      return "paid_to_person";
    return "expense";
  }
  return "expense";
}

// ── Date normalization ────────────────────────────────────────────────────────

// Handles: "01-01-25", "01/01/2025", "01-Jan-25", "January 1 2025" etc.
const DATE_PATTERNS = [
  // DD-MM-YY or DD-MM-YYYY
  {
    re: /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/,
    parse: (m) => {
      const year = m[3].length === 2 ? `20${m[3]}` : m[3];
      return new Date(
        `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`,
      );
    },
  },
  // DD-Mon-YY  (e.g. 01-Jan-25)
  {
    re: /^(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{2,4})$/,
    parse: (m) => {
      const year = m[3].length === 2 ? `20${m[3]}` : m[3];
      return new Date(`${m[1]} ${m[2]} ${year}`);
    },
  },
  // ISO: YYYY-MM-DD
  {
    re: /^\d{4}-\d{2}-\d{2}$/,
    parse: (m) => new Date(m[0]),
  },
];

function normalizeDate(raw) {
  if (!raw) return new Date();

  for (const { re, parse } of DATE_PATTERNS) {
    const match = raw.trim().match(re);
    if (match) {
      const d = parse(match);
      if (!isNaN(d.getTime())) return d;
    }
  }

  // Last resort: try native Date parsing
  const fallback = new Date(raw);
  return isNaN(fallback.getTime()) ? new Date() : fallback;
}

// ── Currency normalization ────────────────────────────────────────────────────

const CURRENCY_MAP = {
  "₹": "INR",
  rs: "INR",
  inr: "INR",
  $: "USD",
  usd: "USD",
  "€": "EUR",
  eur: "EUR",
  "£": "GBP",
  gbp: "GBP",
};

function normalizeCurrency(raw) {
  if (!raw) return "INR";
  const lower = raw.toLowerCase().trim().replace(/\.$/, "");
  return CURRENCY_MAP[lower] || raw.toUpperCase();
}

// ── Main normalizer ───────────────────────────────────────────────────────────

/**
 * Normalize raw inference output into a DB-ready expense payload.
 *
 * @param {object} extracted - Output from smsExtractorClient.extractFromSMS()
 * @param {string} sourceText - Original raw SMS text
 * @param {object} metadata - Additional trace metadata
 * @returns {object} Normalized expense payload
 */
export function normalizeExtraction(extracted, sourceText, metadata = {}) {
  const {
    amount,
    currency,
    merchant,
    date,
    paymentMethod,
    transactionType,
    confidence,
    rawEntities,
  } = extracted;

  const entryType = deriveEntryType(transactionType, merchant);
  const category = entryType === "expense" ? deriveCategory(merchant) : null;
  const normalizedDate = normalizeDate(date);
  const normalizedCurrency = normalizeCurrency(currency);
  const normalizedPaymentMethod = normalizePaymentMethod(paymentMethod);

  return {
    entryType,
    sourceType: "sms_ai",
    amount: amount ?? null,
    currency: normalizedCurrency,
    title: merchant
      ? `${entryType === "income" ? "Received from" : "Paid to"} ${merchant}`
      : null,
    category,
    paidTo: entryType === "paid_to_person" ? merchant : null,
    paymentFor: null,
    paymentMethod: normalizedPaymentMethod,
    paymentDate: normalizedDate.toISOString(),
    notes: null,
    sourceText,
    aiConfidence: confidence,
    aiRawJson: rawEntities,
    metadata: {
      modelVersion: metadata.modelVersion || "distilbert-sms-v2",
      inferenceMs: extracted.inferenceMs,
      ...metadata,
    },
    isUserVerified: false,
  };
}
