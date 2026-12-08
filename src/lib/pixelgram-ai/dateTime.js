// Phone ki local ghadi + Bharat ke bade tyohar. Koi API key ya website mic change nahi.
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_HI = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_HI = ["जनवरी", "फरवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];

// Chanda par depend karne wali Eid ki tarikh chand dikhne ke hisaab se ek din aage-peeche ho sakti hai.
// Main movable dates: India government/panchang calendars, 2026-2030.
const FESTIVALS = [
  { id: "holi", name: "Holi", aliases: ["holi", "होली"], dates: { 2026: "2026-03-04", 2027: "2027-03-22", 2028: "2028-03-12", 2029: "2029-03-01", 2030: "2030-03-20" } },
  { id: "raksha-bandhan", name: "Raksha Bandhan", aliases: ["raksha bandhan", "rakhi", "रक्षा बंधन", "राखी"], dates: { 2026: "2026-08-28", 2027: "2027-08-17", 2028: "2028-08-05", 2029: "2029-08-24", 2030: "2030-08-13" } },
  { id: "janmashtami", name: "Krishna Janmashtami", aliases: ["janmashtami", "krishna janmashtami", "जन्माष्टमी"], dates: { 2026: "2026-09-04", 2027: "2027-08-25", 2028: "2028-08-13", 2029: "2029-09-01", 2030: "2030-08-21" } },
  { id: "ganesh-chaturthi", name: "Ganesh Chaturthi", aliases: ["ganesh chaturthi", "ganesh puja", "गणेश चतुर्थी"], dates: { 2026: "2026-09-14", 2027: "2027-09-04", 2028: "2028-08-23", 2029: "2029-09-11", 2030: "2030-09-01" } },
  { id: "dussehra", name: "Dussehra", aliases: ["dussehra", "dussera", "vijayadashami", "vijaya dashami", "दशहरा", "विजयादशमी"], dates: { 2026: "2026-10-20", 2027: "2027-10-09", 2028: "2028-09-27", 2029: "2029-10-16", 2030: "2030-10-06" } },
  { id: "diwali", name: "Diwali", aliases: ["diwali", "deepavali", "deepawali", "दिवाली", "दीपावली"], dates: { 2026: "2026-11-08", 2027: "2027-10-29", 2028: "2028-10-17", 2029: "2029-11-05", 2030: "2030-10-26" } },
  { id: "eid-fitr", name: "Eid-ul-Fitr", aliases: ["eid ul fitr", "eid al fitr", "eid fitr", "ramzan eid", "meethi eid", "ईद उल फित्र", "मीठी ईद"], moon: true, dates: { 2026: "2026-03-21", 2027: "2027-03-10", 2028: "2028-02-27", 2029: "2029-02-15", 2030: "2030-02-04" } },
  { id: "eid-adha", name: "Eid-ul-Adha (Bakrid)", aliases: ["eid ul adha", "eid al adha", "bakrid", "bakri eid", "eid zuha", "eid ul zuha", "बकरीद", "बकरी ईद"], moon: true, dates: { 2026: "2026-05-27", 2027: "2027-05-17", 2028: "2028-05-06", 2029: "2029-04-25", 2030: "2030-04-14" } },
  { id: "good-friday", name: "Good Friday", aliases: ["good friday", "गुड फ्राइडे"], dates: { 2026: "2026-04-03", 2027: "2027-03-26", 2028: "2028-04-14", 2029: "2029-03-30", 2030: "2030-04-19" } },
  { id: "mahavir-jayanti", name: "Mahavir Jayanti", aliases: ["mahavir jayanti", "महावीर जयंती"], dates: { 2026: "2026-03-31", 2027: "2027-04-19", 2028: "2028-04-07", 2029: "2029-04-26", 2030: "2030-04-16" } },
  { id: "buddha-purnima", name: "Buddha Purnima", aliases: ["buddha purnima", "बुद्ध पूर्णिमा"], dates: { 2026: "2026-05-01", 2027: "2027-05-20", 2028: "2028-05-08", 2029: "2029-05-27", 2030: "2030-05-17" } },
  { id: "guru-nanak", name: "Guru Nanak Jayanti", aliases: ["guru nanak", "guru nanak jayanti", "gurpurab", "गुरु नानक जयंती", "गुरुपर्व"], dates: { 2026: "2026-11-24", 2027: "2027-11-14", 2028: "2028-11-02", 2029: "2029-11-21", 2030: "2030-11-10" } },
  { id: "maha-shivaratri", name: "Maha Shivaratri", aliases: ["maha shivaratri", "mahashivratri", "shivratri", "महाशिवरात्रि", "शिवरात्रि"], dates: { 2026: "2026-02-15", 2027: "2027-03-06" } },
  { id: "ram-navami", name: "Ram Navami", aliases: ["ram navami", "राम नवमी"], dates: { 2026: "2026-03-26", 2027: "2027-04-15" } },
  { id: "chaitra-navratri", name: "Chaitra Navratri", aliases: ["chaitra navratri", "चैत्र नवरात्रि"], dates: { 2026: "2026-03-19", 2027: "2027-04-07" } },
  { id: "sharad-navratri", name: "Sharad Navratri", aliases: ["sharad navratri", "navratri", "नवरात्रि"], dates: { 2026: "2026-10-11", 2027: "2027-09-30" } },
  { id: "hanuman-jayanti", name: "Hanuman Jayanti", aliases: ["hanuman jayanti", "हनुमान जयंती"], dates: { 2026: "2026-04-02", 2027: "2027-04-20" } },
  { id: "akshaya-tritiya", name: "Akshaya Tritiya", aliases: ["akshaya tritiya", "akha teej", "अक्षय तृतीया"], dates: { 2026: "2026-04-19", 2027: "2027-05-09" } },
  { id: "rath-yatra", name: "Jagannath Rath Yatra", aliases: ["rath yatra", "jagannath yatra", "रथ यात्रा"], dates: { 2026: "2026-07-16", 2027: "2027-07-05" } },
  { id: "guru-purnima", name: "Guru Purnima", aliases: ["guru purnima", "गुरु पूर्णिमा"], dates: { 2026: "2026-07-29", 2027: "2027-07-18" } },
  { id: "nag-panchami", name: "Nag Panchami", aliases: ["nag panchami", "नाग पंचमी"], dates: { 2026: "2026-08-17", 2027: "2027-08-06" } },
  { id: "onam", name: "Onam", aliases: ["onam", "ओणम"], dates: { 2026: "2026-08-26", 2027: "2027-09-12" } },
  { id: "karwa-chauth", name: "Karwa Chauth", aliases: ["karwa chauth", "karva chauth", "करवा चौथ"], dates: { 2026: "2026-10-29", 2027: "2027-10-18" } },
  { id: "dhanteras", name: "Dhanteras", aliases: ["dhanteras", "धनतेरस"], dates: { 2026: "2026-11-06", 2027: "2027-10-27" } },
  { id: "bhai-dooj", name: "Bhai Dooj", aliases: ["bhai dooj", "bhaiya dooj", "भाई दूज"], dates: { 2026: "2026-11-11", 2027: "2027-10-31" } },
  { id: "chhath", name: "Chhath Puja", aliases: ["chhath", "chhath puja", "chath puja", "छठ पूजा"], dates: { 2026: "2026-11-15", 2027: "2027-11-04" } },
  { id: "easter", name: "Easter", aliases: ["easter", "ईस्टर"], dates: { 2026: "2026-04-05", 2027: "2027-03-28" } },
  { id: "muharram", name: "Muharram", aliases: ["muharram", "मुहर्रम"], moon: true, dates: { 2026: "2026-06-26" } },
  { id: "milad", name: "Eid-e-Milad", aliases: ["eid e milad", "milad un nabi", "ईद ए मिलाद"], moon: true, dates: { 2026: "2026-08-26" } },
];

const FIXED = [
  { id: "new-year", name: "New Year", aliases: ["new year", "naya saal", "नया साल"], month: 1, day: 1 },
  { id: "lohri", name: "Lohri", aliases: ["lohri", "लोहड़ी"], month: 1, day: 13 },
  { id: "makar-sankranti", name: "Makar Sankranti", aliases: ["makar sankranti", "मकर संक्रांति"], month: 1, day: 14, overrides: { 2027: "2027-01-15", 2028: "2028-01-15" } },
  { id: "pongal", name: "Pongal", aliases: ["pongal", "पोंगल"], month: 1, day: 14, overrides: { 2027: "2027-01-15", 2028: "2028-01-15" } },
  { id: "vasant-panchami", name: "Vasant Panchami", aliases: ["vasant panchami", "basant panchami", "saraswati puja", "बसंत पंचमी", "सरस्वती पूजा"], dates: { 2026: "2026-01-23", 2027: "2027-02-11" } },
  { id: "republic-day", name: "Republic Day", aliases: ["republic day", "26 january", "गणतंत्र दिवस"], month: 1, day: 26 },
  { id: "ambedkar-jayanti", name: "Ambedkar Jayanti", aliases: ["ambedkar jayanti", "अंबेडकर जयंती"], month: 4, day: 14 },
  { id: "baisakhi", name: "Baisakhi", aliases: ["baisakhi", "vaisakhi", "बैसाखी"], month: 4, day: 14 },
  { id: "independence-day", name: "Independence Day", aliases: ["independence day", "15 august", "स्वतंत्रता दिवस"], month: 8, day: 15 },
  { id: "gandhi-jayanti", name: "Gandhi Jayanti", aliases: ["gandhi jayanti", "2 october", "गांधी जयंती"], month: 10, day: 2 },
  { id: "christmas", name: "Christmas", aliases: ["christmas", "क्रिसमस"], month: 12, day: 25 },
];

const ALL_FESTIVALS = [...FESTIVALS, ...FIXED];
const WHEN = /\b(kab|kab hai|when|date|tarikh|tareekh|kis din|which day)\b|कब|तारीख|तिथि|किस दिन/i;

function norm(text) {
  return String(text || "").toLowerCase().replace(/[?!.,;:'"()[\]{}|/\\]+/g, " ").replace(/\s+/g, " ").trim();
}

function language(text, lang) {
  if (lang) return lang;
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return /\b(kab|kya|hai|aaj|abhi|ka|ki|konsa|kaunsa|batao|kitne)\b/i.test(text) ? "hinglish" : "en";
}

function parts(date, lang) {
  const hindi = lang === "hi";
  return {
    day: (hindi ? DAYS_HI : DAYS_EN)[date.getDay()],
    date: date.getDate(),
    month: (hindi ? MONTHS_HI : MONTHS_EN)[date.getMonth()],
    year: date.getFullYear(),
  };
}

function pad(value) { return String(value).padStart(2, "0"); }
function localDayNumber(date) { return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate(); }
function fromIso(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}
function fullDate(date, lang) {
  const p = parts(date, lang);
  return `${p.day}, ${p.date} ${p.month} ${p.year}`;
}
function clock(date) {
  const hour = date.getHours() % 12 || 12;
  return `${pad(hour)}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${date.getHours() >= 12 ? "PM" : "AM"}`;
}
function yearFor(festival, now, q) {
  const explicit = q.match(/\b(20\d{2})\b/);
  if (explicit) return Number(explicit[1]);
  if (/\b(agle saal|agle saal|next year)\b|अगले साल/.test(q)) return now.getFullYear() + 1;
  if (/\b(pichle saal|pichhle saal|last year)\b|पिछले साल/.test(q)) return now.getFullYear() - 1;
  if (/\b(is saal|iss saal|this year)\b|इस साल/.test(q)) return now.getFullYear();
  const today = localDayNumber(now);
  const years = Object.keys(festival.dates || {}).map(Number).sort((a, b) => a - b);
  if (festival.month) {
    const thisDate = festival.overrides?.[now.getFullYear()] || `${now.getFullYear()}-${pad(festival.month)}-${pad(festival.day)}`;
    return localDayNumber(fromIso(thisDate)) >= today ? now.getFullYear() : now.getFullYear() + 1;
  }
  return years.find((year) => localDayNumber(fromIso(festival.dates[year])) >= today) || now.getFullYear();
}
function festivalIso(festival, year) {
  if (festival.dates?.[year]) return festival.dates[year];
  if (festival.overrides?.[year]) return festival.overrides[year];
  if (festival.month) return `${year}-${pad(festival.month)}-${pad(festival.day)}`;
  return null;
}
function findFestival(q) {
  // Lamba naam pehle: "chaitra navratri" ko plain "navratri" na kha jaye.
  return [...ALL_FESTIVALS].sort((a, b) => Math.max(...b.aliases.map((x) => x.length)) - Math.max(...a.aliases.map((x) => x.length)))
    .find((festival) => festival.aliases.some((alias) => q.includes(alias)));
}
function festivalAnswer(q, now, lang) {
  const festival = findFestival(q);
  if (!festival) return null;
  const exactOnly = festival.aliases.some((alias) => q === alias);
  if (!WHEN.test(q) && !exactOnly) return null;
  const year = yearFor(festival, now, q);
  const iso = festivalIso(festival, year);
  if (!iso) return null;
  const date = fromIso(iso);
  const past = localDayNumber(date) < localDayNumber(now);
  const moonNote = festival.moon ? (lang === "en" ? " (subject to moon sighting)" : lang === "hi" ? " (चांद दिखने के अनुसार)" : " (chand dikhne ke hisaab se)") : "";
  if (lang === "en") return `${festival.name} ${year} ${past ? "was" : "is"} on ${fullDate(date, lang)}${moonNote}.`;
  if (lang === "hi") return `${festival.name} ${year} ${past ? "था" : "है"} ${fullDate(date, lang)} को${moonNote}।`;
  return `${festival.name} ${year} mein ${fullDate(date, lang)} ko ${past ? "tha" : "hai"}${moonNote}.`;
}

/** Exact local date/time answer, or null when this is not a date/time question. */
export function answerDateTime(question, now = new Date(), lang) {
  const q = norm(question);
  if (!q) return null;
  const lang2 = language(question, lang);
  const festival = festivalAnswer(q, now, lang2);
  if (festival) return festival;

  const asksTime = /\b(time|samay|kitne baje|kya baje|kya baj|baj rahe|baj raha|clock)\b|समय|बजे|बज रहे/.test(q);
  const asksDate = /\b(date|tarikh|tareekh|aaj ki date)\b|तारीख|तिथि/.test(q);
  const asksDay = /\b(day|din|kaunsa din|konsa din)\b|दिन/.test(q);
  const asksMonth = /\b(month|mahina|mahine|konsa mahina|kaunsa mahina)\b|महीना|माह/.test(q);
  const asksYear = /\b(year|saal|konsa saal|kaunsa saal|varsh)\b|साल|वर्ष/.test(q);
  if (!asksTime && !asksDate && !asksDay && !asksMonth && !asksYear) return null;
  // "Diwali 2026 mein kaunsa din hai" ka jawab upar festival se; doosra future din invent mat karo.
  if (!asksTime && !asksDate && !asksMonth && !asksYear && asksDay && !/\b(aaj|today|abhi)\b|आज/.test(q)) return null;

  const p = parts(now, lang2);
  if (asksTime && (asksDate || asksDay || asksMonth || asksYear)) {
    if (lang2 === "en") return `Today is ${fullDate(now, lang2)} and the time is ${clock(now)}.`;
    if (lang2 === "hi") return `आज ${fullDate(now, lang2)} है और अभी ${clock(now)} बज रहे हैं।`;
    return `Aaj ${fullDate(now, lang2)} hai aur abhi ${clock(now)} baj rahe hain.`;
  }
  if (asksTime) {
    if (lang2 === "en") return `The time is ${clock(now)}.`;
    if (lang2 === "hi") return `अभी ${clock(now)} बज रहे हैं।`;
    return `Abhi ${clock(now)} baj rahe hain.`;
  }
  if (asksDate) {
    if (lang2 === "en") return `Today's date is ${fullDate(now, lang2)}.`;
    if (lang2 === "hi") return `आज की तारीख ${fullDate(now, lang2)} है।`;
    return `Aaj ki date ${fullDate(now, lang2)} hai.`;
  }
  if (asksDay) {
    if (lang2 === "en") return `Today is ${p.day}.`;
    if (lang2 === "hi") return `आज ${p.day} है।`;
    return `Aaj ${p.day} hai.`;
  }
  if (asksMonth) return lang2 === "en" ? `The current month is ${p.month} ${p.year}.` : lang2 === "hi" ? `अभी ${p.month} ${p.year} चल रहा है।` : `Abhi ${p.month} ${p.year} chal raha hai.`;
  return lang2 === "en" ? `The current year is ${p.year}.` : lang2 === "hi" ? `अभी साल ${p.year} चल रहा है।` : `Abhi saal ${p.year} chal raha hai.`;
}

/** Calendar me na ho to Gemini ko aaj ka context do; account data kabhi nahi bhejte. */
export function festivalOnlinePrompt(question, now = new Date()) {
  const q = norm(question);
  if (!WHEN.test(q)) return null;
  if (answerDateTime(question, now, "hinglish")) return null;
  const festivalWord = findFestival(q) || /\b(festival|tyohar|tyauhar|parv|puja|pooja|jayanti|eid|utsav|navratri|purnima|ekadashi|teej|sankranti)\b|त्योहार|पर्व|पूजा|जयंती|ईद|नवरात्रि|पूर्णिमा|एकादशी|तीज/.test(q);
  if (!festivalWord) return null;
  return `${question}\n(Aaj Bharat mein ${fullDate(now, "en")} hai. Agar year na diya ho to aaj ya agla occurrence batao. Sahi Gregorian date aur weekday do. Islamic festival ho to moon sighting ka note do. Koi purani tarikh ko upcoming mat batao.)`;
}
