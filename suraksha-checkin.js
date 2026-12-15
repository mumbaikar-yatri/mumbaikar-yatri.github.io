// Yatri Suraksha - one-tap family check-in & safety module.
// Loaded lazily (dynamic import from app.js, only when the user opens
// "Family & Safety") so it costs nothing on first load for commuters who
// never use it. 100% client-side: contacts and presets live in
// localStorage only, messages go out via wa.me/navigator.share - there is
// no backend, no phone number ever leaves the device except inside a
// WhatsApp link the user explicitly taps send on.
import {
  render, track, escapeHtml, displayName, haversineMeters,
  findNearestStation, flattenStationCoords, loadStationCoords, renderLinePicker,
} from "./app.js";
import * as Native from "./native-bridge.js";

// ---------- i18n (separate from app.js's UI_STRINGS - this module owns
// its own small translation table, picked by the same mitra_lang the rest
// of the app already persists) ----------
function getLang() {
  try {
    const l = localStorage.getItem("mitra_lang");
    if (STR[l]) return l;
  } catch (e) { /* localStorage unavailable - default to English */ }
  return "en";
}
function s() { return STR[getLang()]; }

const STR = {
  en: {
    title: "🛡️ Family & Safety Check-In",
    contactsHeading: "Trusted Family Circle",
    noContacts: "Add up to 5 people you want to keep updated - saved only on this phone.",
    addContact: "+ Add Contact",
    contactLimitNote: "Up to 5 contacts - remove one to add another.",
    name: "Name", relation: "Relationship", phone: "WhatsApp number (with country code)",
    save: "Save", cancel: "Cancel", remove: "Remove",
    primaryHint: "Tap a contact to make them your primary (1-tap send goes to them).",
    primaryBadge: "Primary",
    relations: ["Mom", "Dad", "Husband", "Wife", "Sister", "Brother", "Friend", "Other"],
    tripHeading: "Active Trip",
    noTrip: "Start a trip so check-in messages can fill in the station, train and ETA for you.",
    startTrip: "🚆 Start a Trip",
    endTrip: "End Trip",
    tripFrom: "Boarding station", tripTo: "Destination station", tripMilestone: "Milestone station (optional, e.g. Kurla)",
    tripTime: "Departure time", tripLine: "Line (optional)", tripType: "Train type (optional)", tripCoach: "Coach (optional, for late-night stamp)",
    skip: "Not sure / skip",
    lineNames: { western: "Western", central: "Central", harbour: "Harbour", uran: "Uran" },
    typeNames: { fast: "Fast", slow: "Slow", ac: "AC Local", local: "Local" },
    coachNames: { general: "General", ladies: "Ladies Compartment", first: "First Class", ac: "AC Coach" },
    activeTripSummary: (from, to) => `${from} &rarr; ${to}`,
    checkinHeading: "Quick Check-In",
    pillBoarded: "🚆 Boarded the Train",
    pillMilestone: "📍 Crossing a Station",
    pillPickup: "🔔 Pickup Alert (almost there)",
    pillReached: "✅ Reached Safely",
    pillDelay: "⚠️ Running Late (all safe)",
    dailyHeading: "Daily Routine",
    presetOffice: "🏢 Reached Office Safely",
    presetLunch: "🍱 Done with Lunch",
    presetLeaving: "🎒 Leaving Office for Station",
    presetHome: "🏠 Reached Home Safely",
    addCustom: "+ Add Custom Quick Message",
    customPrompt: "Your custom message:",
    lateNightHeading: "🛡️ Late-Night Safe Boarding Stamp",
    lateNightBody: "After 8:30 PM, share one formatted safety card with your train, coach, live location pin and expected arrival.",
    lateNightBtn: "Share Safe Boarding Stamp",
    emergencyHeading: "🆘 Railway Emergency",
    emergencyRpf: "RPF / Railway Helpline", emergencyGrp: "GRP Mumbai", emergencyWomen: "Women's Helpline",
    panicHeading: "🆘 Panic Alert",
    panicBody: "Press and hold the button for 3 seconds to sound an alarm and send your location to your primary contact. Holding for the full 3 seconds is required so a brush or accidental tap can't trigger it.",
    panicBtnLabel: "Hold to Send Panic Alert",
    panicHoldingLabel: "Keep holding...",
    panicSendingLabel: "Sending...",
    panicSentLabel: "🔊 Alarm on - tap to stop",
    panicSentToast: (name) => `Panic alert sent to ${name} with your location.`,
    panicNoPrimary: "No primary contact saved - add one above. Meanwhile, use the emergency numbers below.",
    panicMessage: "\u{1F198} PANIC ALERT - I need help right now.",
    panicNoLocation: "Could not get an exact location - please call me.",
    panicLocationLine: (lat, lon) => `Last known location: https://maps.google.com/?q=${lat},${lon}`,
    footerToggle: "Include \"via Mumbaikar Yatri\" link in messages",
    sendSheetTitle: "Check-In Message",
    sendPrimary: (name) => `Send to ${name}`,
    share: "Share...", sendNoPrimary: "Add a primary contact first",
    locating: "Getting your location...",
    locationUnavailable: "Couldn't get your location - edit the message before sending.",
    geofenceBanner: (station) => `You've reached ${station}! Tap to notify.`,
    back: "Back",
    gettingReady: "Preparing...",
  },
  hi: {
    title: "🛡️ परिवार व सुरक्षा चेक-इन",
    contactsHeading: "विश्वसनीय परिवार सर्कल",
    noContacts: "5 तक लोग जोड़ें जिन्हें आप अपडेट रखना चाहते हैं - यह सिर्फ़ इस फ़ोन पर सेव होता है।",
    addContact: "+ संपर्क जोड़ें",
    contactLimitNote: "अधिकतम 5 संपर्क - नया जोड़ने के लिए एक हटाएं।",
    name: "नाम", relation: "रिश्ता", phone: "व्हाट्सऐप नंबर (country code सहित)",
    save: "सेव करें", cancel: "रद्द करें", remove: "हटाएं",
    primaryHint: "किसी संपर्क को प्राइमरी बनाने के लिए टैप करें (1-टैप भेजना उन्हें जाएगा)।",
    primaryBadge: "प्राइमरी",
    relations: ["माँ", "पापा", "पति", "पत्नी", "बहन", "भाई", "दोस्त", "अन्य"],
    tripHeading: "चालू यात्रा",
    noTrip: "यात्रा शुरू करें ताकि चेक-इन मैसेज में स्टेशन, ट्रेन और ETA अपने आप भर जाएं।",
    startTrip: "🚆 यात्रा शुरू करें",
    endTrip: "यात्रा समाप्त करें",
    tripFrom: "चढ़ने का स्टेशन", tripTo: "गंतव्य स्टेशन", tripMilestone: "मुख्य स्टेशन (वैकल्पिक, जैसे कुर्ला)",
    tripTime: "रवाना होने का समय", tripLine: "लाइन (वैकल्पिक)", tripType: "ट्रेन प्रकार (वैकल्पिक)", tripCoach: "डिब्बा (वैकल्पिक, लेट-नाइट स्टैंप के लिए)",
    skip: "पता नहीं / छोड़ें",
    lineNames: { western: "वेस्टर्न", central: "सेंट्रल", harbour: "हार्बर", uran: "उरण" },
    typeNames: { fast: "फास्ट", slow: "स्लो", ac: "AC लोकल", local: "लोकल" },
    coachNames: { general: "जनरल", ladies: "लेडीज़ डिब्बा", first: "फर्स्ट क्लास", ac: "AC डिब्बा" },
    activeTripSummary: (from, to) => `${from} &rarr; ${to}`,
    checkinHeading: "फटाफट चेक-इन",
    pillBoarded: "🚆 ट्रेन में चढ़ गया/गई",
    pillMilestone: "📍 स्टेशन पार कर रहे हैं",
    pillPickup: "🔔 लेने आने का अलर्ट (लगभग पहुंच गए)",
    pillReached: "✅ सुरक्षित पहुंच गए",
    pillDelay: "⚠️ देर हो रही है (सब सुरक्षित)",
    dailyHeading: "रोज़ की दिनचर्या",
    presetOffice: "🏢 ऑफिस सुरक्षित पहुंच गए",
    presetLunch: "🍱 लंच हो गया",
    presetLeaving: "🎒 ऑफिस से स्टेशन निकल रहे हैं",
    presetHome: "🏠 घर सुरक्षित पहुंच गए",
    addCustom: "+ अपना कस्टम मैसेज जोड़ें",
    customPrompt: "आपका कस्टम मैसेज:",
    lateNightHeading: "🛡️ लेट-नाइट सेफ बोर्डिंग स्टैंप",
    lateNightBody: "रात 8:30 बजे के बाद, अपनी ट्रेन, डिब्बा, लाइव लोकेशन पिन और अनुमानित पहुंचने का समय एक साथ भेजें।",
    lateNightBtn: "सेफ बोर्डिंग स्टैंप भेजें",
    emergencyHeading: "🆘 रेलवे आपातकालीन सेवाएं",
    emergencyRpf: "RPF / रेलवे हेल्पलाइन", emergencyGrp: "GRP मुंबई", emergencyWomen: "महिला हेल्पलाइन",
    panicHeading: "🆘 पैनिक अलर्ट",
    panicBody: "अलार्म बजाने और अपनी लोकेशन प्राइमरी संपर्क को भेजने के लिए बटन को 3 सेकंड दबाए रखें। पूरे 3 सेकंड दबाना ज़रूरी है ताकि गलती से छू जाने पर यह न चले।",
    panicBtnLabel: "पैनिक अलर्ट भेजने के लिए दबाए रखें",
    panicHoldingLabel: "दबाए रखें...",
    panicSendingLabel: "भेजा जा रहा है...",
    panicSentLabel: "🔊 अलार्म चालू - रोकने के लिए टैप करें",
    panicSentToast: (name) => `पैनिक अलर्ट ${name} को आपकी लोकेशन के साथ भेजा गया।`,
    panicNoPrimary: "कोई प्राइमरी संपर्क सेव नहीं है - ऊपर एक जोड़ें। तब तक, नीचे दिए आपातकालीन नंबर इस्तेमाल करें।",
    panicMessage: "\u{1F198} पैनिक अलर्ट - मुझे अभी मदद चाहिए।",
    panicNoLocation: "सटीक लोकेशन नहीं मिली - कृपया मुझे कॉल करें।",
    panicLocationLine: (lat, lon) => `आखिरी ज्ञात लोकेशन: https://maps.google.com/?q=${lat},${lon}`,
    footerToggle: "मैसेज में \"via Mumbaikar Yatri\" लिंक शामिल करें",
    sendSheetTitle: "चेक-इन मैसेज",
    sendPrimary: (name) => `${name} को भेजें`,
    share: "शेयर करें...", sendNoPrimary: "पहले एक प्राइमरी संपर्क जोड़ें",
    locating: "आपकी लोकेशन ली जा रही है...",
    locationUnavailable: "लोकेशन नहीं मिली - भेजने से पहले मैसेज बदल लें।",
    geofenceBanner: (station) => `आप ${station} पहुंच गए! सूचित करने के लिए टैप करें।`,
    back: "वापस",
    gettingReady: "तैयार हो रहा है...",
  },
  mr: {
    title: "🛡️ कुटुंब व सुरक्षा चेक-इन",
    contactsHeading: "विश्वासू कुटुंब वर्तुळ",
    noContacts: "5 पर्यंत लोक जोडा ज्यांना तुम्हाला अपडेट ठेवायचे आहे - हे फक्त या फोनवर सेव्ह होते.",
    addContact: "+ संपर्क जोडा",
    contactLimitNote: "जास्तीत जास्त 5 संपर्क - नवीन जोडण्यासाठी एक काढा.",
    name: "नाव", relation: "नाते", phone: "व्हॉट्सअ‍ॅप नंबर (country code सह)",
    save: "सेव्ह करा", cancel: "रद्द करा", remove: "काढा",
    primaryHint: "एखाद्या संपर्काला प्रायमरी बनवण्यासाठी टॅप करा (1-टॅप पाठवणे त्यांना जाईल).",
    primaryBadge: "प्रायमरी",
    relations: ["आई", "बाबा", "नवरा", "बायको", "बहीण", "भाऊ", "मित्र", "इतर"],
    tripHeading: "सुरू असलेला प्रवास",
    noTrip: "प्रवास सुरू करा म्हणजे चेक-इन मेसेजमध्ये स्टेशन, ट्रेन आणि ETA आपोआप भरेल.",
    startTrip: "🚆 प्रवास सुरू करा",
    endTrip: "प्रवास संपवा",
    tripFrom: "चढण्याचे स्टेशन", tripTo: "गंतव्य स्टेशन", tripMilestone: "मुख्य स्टेशन (ऐच्छिक, उदा. कुर्ला)",
    tripTime: "सुटण्याची वेळ", tripLine: "लाइन (ऐच्छिक)", tripType: "ट्रेन प्रकार (ऐच्छिक)", tripCoach: "डबा (ऐच्छिक, लेट-नाइट स्टॅम्पसाठी)",
    skip: "माहीत नाही / वगळा",
    lineNames: { western: "वेस्टर्न", central: "सेंट्रल", harbour: "हार्बर", uran: "उरण" },
    typeNames: { fast: "फास्ट", slow: "स्लो", ac: "AC लोकल", local: "लोकल" },
    coachNames: { general: "जनरल", ladies: "लेडीज डबा", first: "फर्स्ट क्लास", ac: "AC डबा" },
    activeTripSummary: (from, to) => `${from} &rarr; ${to}`,
    checkinHeading: "झटपट चेक-इन",
    pillBoarded: "🚆 ट्रेनमध्ये चढलो/चढले",
    pillMilestone: "📍 स्टेशन ओलांडत आहे",
    pillPickup: "🔔 न्यायला येण्याचा अलर्ट (जवळपास पोहोचलो)",
    pillReached: "✅ सुखरूप पोहोचलो",
    pillDelay: "⚠️ उशीर होतोय (सर्व सुरक्षित)",
    dailyHeading: "रोजची दिनचर्या",
    presetOffice: "🏢 ऑफिसला सुखरूप पोहोचलो",
    presetLunch: "🍱 जेवण झाले",
    presetLeaving: "🎒 ऑफिसमधून स्टेशनकडे निघालो",
    presetHome: "🏠 घरी सुखरूप पोहोचलो",
    addCustom: "+ स्वतःचा कस्टम मेसेज जोडा",
    customPrompt: "तुमचा कस्टम मेसेज:",
    lateNightHeading: "🛡️ लेट-नाइट सेफ बोर्डिंग स्टॅम्प",
    lateNightBody: "रात्री 8:30 नंतर, तुमची ट्रेन, डबा, लाइव्ह लोकेशन पिन आणि अंदाजे पोहोचण्याची वेळ एकत्र पाठवा.",
    lateNightBtn: "सेफ बोर्डिंग स्टॅम्प पाठवा",
    emergencyHeading: "🆘 रेल्वे आणीबाणी सेवा",
    emergencyRpf: "RPF / रेल्वे हेल्पलाइन", emergencyGrp: "GRP मुंबई", emergencyWomen: "महिला हेल्पलाइन",
    panicHeading: "🆘 पॅनिक अलर्ट",
    panicBody: "अलार्म वाजवण्यासाठी आणि तुमचे लोकेशन प्रायमरी संपर्काला पाठवण्यासाठी बटण 3 सेकंद दाबून ठेवा. पूर्ण 3 सेकंद दाबणे गरजेचे आहे जेणेकरून चुकून स्पर्श झाल्यास ते सुरू होणार नाही.",
    panicBtnLabel: "पॅनिक अलर्ट पाठवण्यासाठी दाबून ठेवा",
    panicHoldingLabel: "दाबून ठेवा...",
    panicSendingLabel: "पाठवत आहे...",
    panicSentLabel: "🔊 अलार्म सुरू - थांबवण्यासाठी टॅप करा",
    panicSentToast: (name) => `पॅनिक अलर्ट ${name} ला तुमच्या लोकेशनसह पाठवला.`,
    panicNoPrimary: "प्रायमरी संपर्क सेव्ह नाही - वर एक जोडा. तोपर्यंत, खालील आणीबाणी क्रमांक वापरा.",
    panicMessage: "\u{1F198} पॅनिक अलर्ट - मला आत्ता मदत हवी आहे.",
    panicNoLocation: "नेमके लोकेशन मिळाले नाही - कृपया मला कॉल करा.",
    panicLocationLine: (lat, lon) => `शेवटचे ज्ञात लोकेशन: https://maps.google.com/?q=${lat},${lon}`,
    footerToggle: "मेसेजमध्ये \"via Mumbaikar Yatri\" लिंक समाविष्ट करा",
    sendSheetTitle: "चेक-इन मेसेज",
    sendPrimary: (name) => `${name} ला पाठवा`,
    share: "शेअर करा...", sendNoPrimary: "आधी एक प्रायमरी संपर्क जोडा",
    locating: "तुमचे लोकेशन घेतले जात आहे...",
    locationUnavailable: "लोकेशन मिळाले नाही - पाठवण्याआधी मेसेज बदला.",
    geofenceBanner: (station) => `तुम्ही ${station} ला पोहोचलात! सूचित करण्यासाठी टॅप करा.`,
    back: "मागे",
    gettingReady: "तयार होत आहे...",
  },
};

// ---------- storage ----------
const CONTACTS_KEY = "mitra_suraksha_contacts";
const PRESETS_KEY = "mitra_suraksha_presets";
const FOOTER_KEY = "mitra_suraksha_footer_on";
const TRIP_KEY = "mitra_suraksha_trip";
const MAX_CONTACTS = 5;

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable - just won't persist */ }
}

function loadContacts() { return loadJSON(CONTACTS_KEY, []); }
function saveContacts(list) { saveJSON(CONTACTS_KEY, list); }
function loadPresets() { return loadJSON(PRESETS_KEY, []); }
function savePresets(list) { saveJSON(PRESETS_KEY, list); }
function loadTrip() { return loadJSON(TRIP_KEY, null); }
function saveTrip(trip) { saveJSON(TRIP_KEY, trip); }
function clearTrip() { try { localStorage.removeItem(TRIP_KEY); } catch (e) {} stopGeofenceWatch(); }

function footerOn() {
  try {
    const v = localStorage.getItem(FOOTER_KEY);
    return v === null ? true : v === "1";
  } catch (e) { return true; }
}
function setFooterOn(on) { try { localStorage.setItem(FOOTER_KEY, on ? "1" : "0"); } catch (e) {} }

const FOOTER_TEXT = "\n\n— Live ETA via Mumbaikar Yatri: https://mumbaikar-yatri.github.io";
function withFooter(msg) { return footerOn() ? msg + FOOTER_TEXT : msg; }

// ---------- IST-anchored "is it late night" check (mirrors app.js's own
// istTodayParts() approach so this still works correctly regardless of
// the device's own timezone setting) ----------
function istHourMinute() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (type) => +parts.find((p) => p.type === type).value;
  return { hour: get("hour"), minute: get("minute") };
}
function isLateNight() {
  const { hour, minute } = istHourMinute();
  return hour > 20 || (hour === 20 && minute >= 30);
}
function nowHHMMLocal() {
  const { hour, minute } = istHourMinute();
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

// ---------- message templates ----------
function lineLabel(key) { return (key && s().lineNames[key]) || ""; }
function typeLabel(key) { return (key && s().typeNames[key]) || ""; }
function coachLabel(key) { return (key && s().coachNames[key]) || ""; }

function buildBoardedMessage(trip) {
  const corridor = [lineLabel(trip.line), typeLabel(trip.type)].filter(Boolean).join(" ");
  const corridorPart = corridor ? ` ${corridor}` : "";
  return `\u{1F686} Boarded the ${trip.time || nowHHMMLocal()}${corridorPart} train from ${trip.from}. Expected arrival at ${trip.to}: ${trip.arrival || "~" + trip.etaMins + " mins"}.`;
}
function buildMilestoneMessage(trip, currentStation, etaMins) {
  return `\u{1F4CD} Just crossed ${currentStation} - running on time! Will reach ${trip.to} in ~${etaMins} mins.`;
}
function buildPickupMessage(trip, prevStation) {
  return `\u{1F514} Crossing ${prevStation} now - reaching ${trip.to} in ~5 mins. Please come to the exit gate!`;
}
function buildReachedMessage(trip, lastMileMins) {
  const mins = lastMileMins != null ? ` (${lastMileMins} mins away)` : "";
  return `✅ Reached ${trip.to} safely! Taking an auto/walking home now${mins}.`;
}
function buildDelayMessage(trip, currentStation, newEta) {
  return `⚠️ Train is running slightly slow near ${currentStation}, everything is completely safe. Updated ETA: ${newEta}.`;
}
function buildLateNightStamp(trip, fix) {
  const corridor = [lineLabel(trip.line), typeLabel(trip.type)].filter(Boolean).join(" ");
  const corridorPart = corridor ? ` ${corridor}` : "";
  const coach = trip.coach ? coachLabel(trip.coach) : "";
  const mapsLine = fix ? `\nLive location: https://maps.google.com/?q=${fix.lat},${fix.lon}` : "";
  return `\u{1F6E1}️ Late-Night Safe Boarding\nTrain: ${trip.time || nowHHMMLocal()}${corridorPart}${coach ? "\nCoach: " + coach : ""}\nFrom ${trip.from} to ${trip.to}\nExpected arrival: ${trip.arrival || "~" + (trip.etaMins || "?") + " mins"}${mapsLine}`;
}

function buildPanicMessage(fix) {
  const loc = fix ? s().panicLocationLine(fix.lat, fix.lon) : s().panicNoLocation;
  return `${s().panicMessage}\n${loc}`;
}

// ---------- GPS helpers ----------
let stationIndexCache = null;
async function ensureStationIndex() {
  if (stationIndexCache) return stationIndexCache;
  stationIndexCache = flattenStationCoords(await loadStationCoords());
  return stationIndexCache;
}

function getCurrentFix() {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  });
}

async function nearestStationToFix(fix) {
  if (!fix) return null;
  const idx = await ensureStationIndex();
  return findNearestStation(fix.lat, fix.lon, idx);
}

// Mumbai suburban locals average roughly 35 km/h including station halts -
// a rough, clearly-labeled estimate (the message always says "~"), not a
// real timetable lookup, since this module intentionally doesn't duplicate
// app.js's full Dijkstra planner just to estimate a remaining-time string.
const AVG_LOCAL_KMH = 35;
function roughEtaMins(fromLat, fromLon, toLat, toLon) {
  const km = haversineMeters(fromLat, fromLon, toLat, toLon) / 1000;
  return Math.max(1, Math.round((km / AVG_LOCAL_KMH) * 60 / 5) * 5);
}

// ---------- geofence watch (foreground only - a plain PWA/Capacitor app
// has no reliable way to geofence while fully killed in the background;
// BackgroundGeolocation keeps watching while backgrounded-but-running,
// which covers the realistic "app open, phone in pocket" case) ----------
let geofenceHandle = null;
let geofenceAlerted = {};
let geofenceBannerHost = null;

function stopGeofenceWatch() {
  if (geofenceHandle) Native.stopLocationWatch(geofenceHandle);
  geofenceHandle = null;
  geofenceAlerted = {};
}

async function startGeofenceWatch(targets, onEnter) {
  stopGeofenceWatch();
  geofenceHandle = await Native.startLocationWatch(
    (pos) => {
      targets.forEach((tgt) => {
        if (!tgt || geofenceAlerted[tgt.name]) return;
        const d = haversineMeters(pos.coords.latitude, pos.coords.longitude, tgt.lat, tgt.lon);
        if (d <= 350) {
          geofenceAlerted[tgt.name] = true;
          Native.vibratePattern([400, 150, 400]);
          onEnter(tgt);
        }
      });
    },
    () => {},
    { backgroundTitle: "Mumbaikar Yatri - Safety Check-In", backgroundMessage: "Watching your trip for arrival" }
  );
}

function showGeofenceBanner(station, onTap) {
  if (geofenceBannerHost) geofenceBannerHost.remove();
  const el = document.createElement("div");
  el.className = "geofence-banner";
  el.innerHTML = `<span>${escapeHtml(s().geofenceBanner(station))}</span>`;
  el.onclick = () => { el.remove(); geofenceBannerHost = null; onTap(); };
  document.body.appendChild(el);
  geofenceBannerHost = el;
  setTimeout(() => { if (geofenceBannerHost === el) { el.remove(); geofenceBannerHost = null; } }, 15000);
}

// ---------- sending ----------
function waLink(phone, text) {
  const digits = (phone || "").replace(/[^\d+]/g, "").replace(/^\+/, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function primaryContact() {
  const contacts = loadContacts();
  return contacts.find((c) => c.primary) || contacts[0] || null;
}

function showSendSheet(initialText, eventKind) {
  const primary = primaryContact();
  const overlay = document.createElement("div");
  overlay.className = "suraksha-sheet-overlay";
  overlay.innerHTML = `
    <div class="suraksha-sheet">
      <h3>${escapeHtml(s().sendSheetTitle)}</h3>
      <textarea id="suraksha-sheet-text" class="suraksha-sheet-text" rows="6"></textarea>
      <div class="suraksha-sheet-actions">
        ${primary ? `<button class="btn btn-primary" id="suraksha-send-primary">${escapeHtml(s().sendPrimary(primary.name))}</button>` : `<p class="sub">${escapeHtml(s().sendNoPrimary)}</p>`}
        ${navigator.share ? `<button class="btn" id="suraksha-share">${escapeHtml(s().share)}</button>` : ""}
        <button class="back" id="suraksha-sheet-cancel">${escapeHtml(s().cancel)}</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const textarea = overlay.querySelector("#suraksha-sheet-text");
  textarea.value = initialText;
  const close = () => overlay.remove();
  overlay.querySelector("#suraksha-sheet-cancel").onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  const primaryBtn = overlay.querySelector("#suraksha-send-primary");
  if (primaryBtn) {
    primaryBtn.onclick = () => {
      track("family_checkin_sent", { kind: eventKind || "custom" });
      window.open(waLink(primary.phone, withFooter(textarea.value)), "_blank", "noopener");
      close();
    };
  }
  const shareBtn = overlay.querySelector("#suraksha-share");
  if (shareBtn) {
    shareBtn.onclick = async () => {
      try {
        await navigator.share({ text: withFooter(textarea.value) });
        track("family_checkin_sent", { kind: eventKind || "custom" });
      } catch (e) { /* user cancelled the share sheet - nothing to do */ }
      close();
    };
  }
}

// ---------- Panic Alert ----------
// Hold-to-confirm, not a plain tap - a 3-second sustained press is hard to
// trigger by brushing a pocket or bag, but still fast in a real emergency.
const PANIC_HOLD_MS = 3000;
const PANIC_SIREN_MAX_MS = 30000; // safety net so it can't blare forever if left unattended
let panicFiring = false;
let panicSirenCtx = null;
let panicSirenOsc = null;
let panicSirenTickHandle = null;
let panicSirenStopTimer = null;

function startPanicSiren() {
  stopPanicSiren();
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    panicSirenCtx = new Ctx();
    const osc = panicSirenCtx.createOscillator();
    const gain = panicSirenCtx.createGain();
    osc.type = "sawtooth";
    gain.gain.value = 0.3;
    osc.connect(gain).connect(panicSirenCtx.destination);
    osc.start();
    panicSirenOsc = osc;
    let up = true;
    panicSirenTickHandle = setInterval(() => {
      if (!panicSirenOsc) return;
      panicSirenOsc.frequency.setValueAtTime(up ? 1400 : 900, panicSirenCtx.currentTime);
      up = !up;
    }, 350);
    panicSirenStopTimer = setTimeout(stopPanicSiren, PANIC_SIREN_MAX_MS);
  } catch (e) { /* Web Audio unavailable - vibration + message still fire */ }
}

function stopPanicSiren() {
  if (panicSirenTickHandle) { clearInterval(panicSirenTickHandle); panicSirenTickHandle = null; }
  if (panicSirenStopTimer) { clearTimeout(panicSirenStopTimer); panicSirenStopTimer = null; }
  if (panicSirenOsc) { try { panicSirenOsc.stop(); } catch (e) {} panicSirenOsc = null; }
  if (panicSirenCtx) { try { panicSirenCtx.close(); } catch (e) {} panicSirenCtx = null; }
}

function panicIsPlaying() { return !!panicSirenOsc; }

function panicCardHtml() {
  return `<div class="panic-card">
     <h3 class="panic-heading">${escapeHtml(s().panicHeading)}</h3>
     <p class="panic-body">${escapeHtml(s().panicBody)}</p>
     <button class="panic-btn ${panicIsPlaying() ? "panic-btn-active" : ""}" id="panic-btn" type="button">
       <span class="panic-btn-fill" id="panic-btn-fill"></span>
       <span class="panic-btn-label" id="panic-btn-label">${escapeHtml(panicIsPlaying() ? s().panicSentLabel : s().panicBtnLabel)}</span>
     </button>
     <p class="sub panic-status" id="panic-status"></p>
   </div>`;
}

function wirePanicButton() {
  const btn = document.getElementById("panic-btn");
  const fill = document.getElementById("panic-btn-fill");
  const label = document.getElementById("panic-btn-label");
  const status = document.getElementById("panic-status");
  if (!btn) return;
  let holdTimer = null;

  const resetFill = () => {
    fill.style.transition = "none";
    fill.style.width = "0%";
  };

  // Stopping re-arms the hold gesture (armHold) rather than leaving a
  // one-shot handler behind, so the button works again for a future alert.
  const armHold = () => {
    btn.onpointerdown = startHold;
    btn.onpointerup = cancelHold;
    btn.onpointerleave = cancelHold;
    btn.onpointercancel = cancelHold;
  };

  const armStop = () => {
    // The pointerup that ends THIS SAME hold gesture is still in flight and
    // will synthesize a native click on this element the instant the finger
    // lifts - binding the stop action to onclick/onpointerup here would let
    // that trailing release immediately silence the alarm it just triggered.
    // Binding only to a fresh onpointerdown (only a genuine new press can
    // fire one) sidesteps that, and the short delay below swallows the tail
    // end of the triggering gesture even if release is slow.
    btn.onpointerdown = null;
    btn.onpointerup = null;
    btn.onpointerleave = null;
    btn.onpointercancel = null;
    btn.onclick = null;
    setTimeout(() => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        stopPanicSiren();
        panicFiring = false;
        btn.classList.remove("panic-btn-active");
        resetFill();
        label.textContent = s().panicBtnLabel;
        status.textContent = "";
        armHold();
      };
    }, 400);
  };

  if (panicIsPlaying()) {
    armStop();
    return;
  }

  const cancelHold = () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (!panicFiring) { resetFill(); label.textContent = s().panicBtnLabel; }
  };

  const fire = async () => {
    panicFiring = true;
    label.textContent = s().panicSendingLabel;
    track("panic_alert_triggered", {});
    startPanicSiren();
    Native.vibratePattern([300, 150, 300, 150, 300, 150, 300]);
    const fix = await getCurrentFix();
    const msg = buildPanicMessage(fix);
    const primary = primaryContact();
    if (primary) {
      window.open(waLink(primary.phone, withFooter(msg)), "_blank", "noopener");
      status.textContent = s().panicSentToast(primary.name);
    } else {
      status.textContent = s().panicNoPrimary;
    }
    btn.classList.add("panic-btn-active");
    label.textContent = s().panicSentLabel;
    armStop();
  };

  const startHold = (e) => {
    e.preventDefault();
    if (panicFiring) return;
    fill.style.transition = "none";
    fill.style.width = "0%";
    void fill.offsetWidth; // force reflow so the next transition actually animates from 0
    fill.style.transition = `width ${PANIC_HOLD_MS}ms linear`;
    fill.style.width = "100%";
    label.textContent = s().panicHoldingLabel;
    Native.vibratePattern([40]);
    holdTimer = setTimeout(fire, PANIC_HOLD_MS);
  };

  armHold();
}

// ---------- UI: home screen ----------
export function openSurakshaHome() {
  renderHome();
}

function fieldRow(label, inputHtml) {
  return `<label class="suraksha-field"><span class="suraksha-field-label">${escapeHtml(label)}</span>${inputHtml}</label>`;
}

function contactCardHtml(c) {
  return `<div class="suraksha-contact-card ${c.primary ? "primary" : ""}" data-id="${c.id}">
    <button class="suraksha-contact-main" data-action="primary">
      <strong>${escapeHtml(c.name)}</strong> <span class="suraksha-contact-relation">${escapeHtml(c.relation)}</span>
      ${c.primary ? `<span class="suraksha-primary-badge">${escapeHtml(s().primaryBadge)}</span>` : ""}
      <div class="suraksha-contact-phone">${escapeHtml(c.phone)}</div>
    </button>
    <button class="remove-btn" data-action="remove" aria-label="${escapeHtml(s().remove)}">✕</button>
  </div>`;
}

function renderHome() {
  const contacts = loadContacts();
  const trip = loadTrip();
  const presets = loadPresets();
  const lateNight = isLateNight();

  render(
    `<button class="back" id="suraksha-back">&larr; ${escapeHtml(s().back)}</button>
     <h2>${escapeHtml(s().title)}</h2>

     ${panicCardHtml()}

     <h3 class="suraksha-section-heading">${escapeHtml(s().contactsHeading)}</h3>
     ${contacts.length ? `<p class="sub">${escapeHtml(s().primaryHint)}</p>` : `<p class="sub">${escapeHtml(s().noContacts)}</p>`}
     <div id="suraksha-contacts"></div>
     ${contacts.length < MAX_CONTACTS
       ? `<button class="btn" id="suraksha-add-contact">${escapeHtml(s().addContact)}</button>`
       : `<p class="sub hint">${escapeHtml(s().contactLimitNote)}</p>`}

     <h3 class="suraksha-section-heading">${escapeHtml(s().tripHeading)}</h3>
     <div id="suraksha-trip"></div>

     ${trip ? `<h3 class="suraksha-section-heading">${escapeHtml(s().checkinHeading)}</h3>
     <div class="btn-list" id="suraksha-checkin-pills"></div>` : ""}

     <h3 class="suraksha-section-heading">${escapeHtml(s().dailyHeading)}</h3>
     <div class="btn-list" id="suraksha-daily-pills"></div>
     <button class="back" id="suraksha-add-preset">${escapeHtml(s().addCustom)}</button>

     ${lateNight ? `<div class="suraksha-latenight-card">
       <h3 class="suraksha-section-heading">${escapeHtml(s().lateNightHeading)}</h3>
       <p class="sub">${escapeHtml(s().lateNightBody)}</p>
       <button class="btn btn-primary" id="suraksha-latenight-btn">${escapeHtml(s().lateNightBtn)}</button>
     </div>` : ""}

     <h3 class="suraksha-section-heading">${escapeHtml(s().emergencyHeading)}</h3>
     <div class="suraksha-emergency-bar">
       <a class="emergency-btn suraksha-emergency-link" href="tel:139">\u{1F6A8} ${escapeHtml(s().emergencyRpf)} (139)</a>
       <a class="emergency-btn suraksha-emergency-link" href="tel:1512">\u{1F6A8} ${escapeHtml(s().emergencyGrp)} (1512)</a>
       <a class="emergency-btn suraksha-emergency-link" href="tel:181">\u{1F6A8} ${escapeHtml(s().emergencyWomen)} (181)</a>
     </div>

     <label class="suraksha-footer-toggle">
       <input type="checkbox" id="suraksha-footer-toggle" ${footerOn() ? "checked" : ""} />
       <span>${escapeHtml(s().footerToggle)}</span>
     </label>`,
    () => {
      document.getElementById("suraksha-back").onclick = () => { stopPanicSiren(); renderLinePicker(); };
      wirePanicButton();
      renderContactsList(contacts);
      renderTripSection(trip);
      renderDailyPills(presets);
      if (trip) renderCheckinPills(trip);
      const addContactBtn = document.getElementById("suraksha-add-contact");
      if (addContactBtn) addContactBtn.onclick = () => renderContactForm();
      document.getElementById("suraksha-add-preset").onclick = () => {
        const msg = window.prompt(s().customPrompt, "");
        if (msg && msg.trim()) {
          savePresets([...presets, msg.trim()]);
          renderHome();
        }
      };
      const lateNightBtn = document.getElementById("suraksha-latenight-btn");
      if (lateNightBtn) {
        lateNightBtn.onclick = async () => {
          lateNightBtn.disabled = true;
          lateNightBtn.textContent = s().gettingReady;
          const fix = await getCurrentFix();
          const activeTrip = loadTrip() || {};
          showSendSheet(buildLateNightStamp(activeTrip, fix), "late_night_stamp");
          track("late_night_stamp_shared", {});
          lateNightBtn.disabled = false;
          lateNightBtn.textContent = s().lateNightBtn;
        };
      }
      document.getElementById("suraksha-footer-toggle").onchange = (e) => setFooterOn(e.target.checked);
    }
  );

  if (trip) {
    ensureStationIndex().then((idx) => {
      const targets = [trip.milestone, trip.to]
        .filter(Boolean)
        .map((name) => (idx[name] ? { name, lat: idx[name].lat, lon: idx[name].lon } : null))
        .filter(Boolean);
      if (targets.length) {
        startGeofenceWatch(targets, (tgt) => {
          showGeofenceBanner(tgt.name, () => {
            track("geofence_nudge_clicked", { station: tgt.name });
            const msg = tgt.name === trip.to ? buildReachedMessage(trip, null) : buildPickupMessage(trip, tgt.name);
            showSendSheet(msg, "geofence");
          });
        });
      }
    });
  } else {
    stopGeofenceWatch();
  }
}

function renderContactsList(contacts) {
  const host = document.getElementById("suraksha-contacts");
  if (!host) return;
  host.innerHTML = contacts.map(contactCardHtml).join("");
  host.querySelectorAll(".suraksha-contact-card").forEach((card) => {
    const id = card.getAttribute("data-id");
    card.querySelector('[data-action="primary"]').onclick = () => {
      const list = loadContacts().map((c) => ({ ...c, primary: c.id === id }));
      saveContacts(list);
      renderHome();
    };
    card.querySelector('[data-action="remove"]').onclick = () => {
      saveContacts(loadContacts().filter((c) => c.id !== id));
      renderHome();
    };
  });
}

function renderContactForm() {
  const contacts = loadContacts();
  render(
    `<button class="back" id="suraksha-back">&larr; ${escapeHtml(s().back)}</button>
     <h2>${escapeHtml(s().addContact)}</h2>
     ${fieldRow(s().name, `<input type="text" id="cf-name" class="search-box" />`)}
     ${fieldRow(s().relation, `<select id="cf-relation" class="search-box">${s().relations.map((r) => `<option>${escapeHtml(r)}</option>`).join("")}</select>`)}
     ${fieldRow(s().phone, `<input type="tel" id="cf-phone" class="search-box" placeholder="+91 9xxxxxxxxx" />`)}
     <button class="btn btn-primary" id="cf-save">${escapeHtml(s().save)}</button>
     <button class="back" id="cf-cancel">${escapeHtml(s().cancel)}</button>`,
    () => {
      document.getElementById("suraksha-back").onclick = renderHome;
      document.getElementById("cf-cancel").onclick = renderHome;
      document.getElementById("cf-save").onclick = () => {
        const name = document.getElementById("cf-name").value.trim();
        const relation = document.getElementById("cf-relation").value;
        const phone = document.getElementById("cf-phone").value.trim();
        if (!name || !phone) return;
        const id = "c" + Date.now();
        const list = loadContacts();
        saveContacts([...list, { id, name, relation, phone, primary: list.length === 0 }]);
        renderHome();
      };
    }
  );
}

function renderTripSection(trip) {
  const host = document.getElementById("suraksha-trip");
  if (!host) return;
  if (!trip) {
    host.innerHTML = `<p class="sub">${escapeHtml(s().noTrip)}</p><button class="btn" id="suraksha-start-trip">${escapeHtml(s().startTrip)}</button>`;
    document.getElementById("suraksha-start-trip").onclick = () => renderTripForm();
    return;
  }
  host.innerHTML = `<div class="route-box"><strong>${s().activeTripSummary(escapeHtml(trip.from), escapeHtml(trip.to))}</strong>
    ${trip.time ? `<p class="sub" style="margin:4px 0 0">${escapeHtml(trip.time)} ${escapeHtml([lineLabel(trip.line), typeLabel(trip.type)].filter(Boolean).join(" "))}</p>` : ""}
  </div><button class="back" id="suraksha-end-trip">${escapeHtml(s().endTrip)}</button>`;
  document.getElementById("suraksha-end-trip").onclick = () => { clearTrip(); renderHome(); };
}

async function renderTripForm() {
  const idx = await ensureStationIndex();
  const stationNames = Object.keys(idx).sort();
  const skipOpt = `<option value="">${escapeHtml(s().skip)}</option>`;
  render(
    `<button class="back" id="suraksha-back">&larr; ${escapeHtml(s().back)}</button>
     <h2>${escapeHtml(s().startTrip)}</h2>
     <datalist id="suraksha-station-list">${stationNames.map((n) => `<option value="${escapeHtml(n)}"></option>`).join("")}</datalist>
     ${fieldRow(s().tripFrom, `<input type="text" id="tf-from" class="search-box" list="suraksha-station-list" />`)}
     ${fieldRow(s().tripTo, `<input type="text" id="tf-to" class="search-box" list="suraksha-station-list" />`)}
     ${fieldRow(s().tripMilestone, `<input type="text" id="tf-milestone" class="search-box" list="suraksha-station-list" />`)}
     ${fieldRow(s().tripTime, `<input type="time" id="tf-time" class="search-box" />`)}
     ${fieldRow(s().tripLine, `<select id="tf-line" class="search-box">${skipOpt}${Object.entries(s().lineNames).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join("")}</select>`)}
     ${fieldRow(s().tripType, `<select id="tf-type" class="search-box">${skipOpt}${Object.entries(s().typeNames).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join("")}</select>`)}
     ${fieldRow(s().tripCoach, `<select id="tf-coach" class="search-box">${skipOpt}${Object.entries(s().coachNames).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join("")}</select>`)}
     <button class="btn btn-primary" id="tf-save">${escapeHtml(s().save)}</button>
     <button class="back" id="tf-cancel">${escapeHtml(s().cancel)}</button>`,
    () => {
      document.getElementById("suraksha-back").onclick = renderHome;
      document.getElementById("tf-cancel").onclick = renderHome;
      const nowParts = istHourMinute();
      document.getElementById("tf-time").value = `${String(nowParts.hour).padStart(2, "0")}:${String(nowParts.minute).padStart(2, "0")}`;
      document.getElementById("tf-save").onclick = () => {
        const from = document.getElementById("tf-from").value.trim();
        const to = document.getElementById("tf-to").value.trim();
        if (!from || !to) return;
        const milestone = document.getElementById("tf-milestone").value.trim();
        const time = document.getElementById("tf-time").value;
        const line = document.getElementById("tf-line").value;
        const type = document.getElementById("tf-type").value;
        const coach = document.getElementById("tf-coach").value;
        let etaMins = null, arrival = null;
        if (idx[from] && idx[to]) {
          etaMins = roughEtaMins(idx[from].lat, idx[from].lon, idx[to].lat, idx[to].lon);
        }
        saveTrip({ from, to, milestone: milestone || null, time, line, type, coach, etaMins, arrival });
        renderHome();
      };
    }
  );
}

function renderCheckinPills(trip) {
  const host = document.getElementById("suraksha-checkin-pills");
  if (!host) return;
  const pills = [
    { label: s().pillBoarded, kind: "boarded", action: () => showSendSheet(buildBoardedMessage(trip), "boarded") },
    {
      label: s().pillMilestone, kind: "milestone", action: async (btn) => {
        btn.disabled = true; btn.textContent = s().locating;
        const fix = await getCurrentFix();
        const nearest = await nearestStationToFix(fix);
        btn.disabled = false; btn.textContent = s().pillMilestone;
        if (!nearest || !fix) { showSendSheet(buildMilestoneMessage(trip, "[station]", trip.etaMins || "?"), "milestone"); return; }
        const dest = (await ensureStationIndex())[trip.to];
        const etaMins = dest ? roughEtaMins(fix.lat, fix.lon, dest.lat, dest.lon) : (trip.etaMins || "?");
        showSendSheet(buildMilestoneMessage(trip, nearest.name, etaMins), "milestone");
      },
    },
    {
      label: s().pillPickup, kind: "pickup", action: async (btn) => {
        btn.disabled = true; btn.textContent = s().locating;
        const fix = await getCurrentFix();
        const nearest = await nearestStationToFix(fix);
        btn.disabled = false; btn.textContent = s().pillPickup;
        showSendSheet(buildPickupMessage(trip, nearest ? nearest.name : "[station]"), "pickup");
      },
    },
    { label: s().pillReached, kind: "reached", action: () => showSendSheet(buildReachedMessage(trip, null), "reached") },
    {
      label: s().pillDelay, kind: "delay", action: async (btn) => {
        btn.disabled = true; btn.textContent = s().locating;
        const fix = await getCurrentFix();
        const nearest = await nearestStationToFix(fix);
        btn.disabled = false; btn.textContent = s().pillDelay;
        showSendSheet(buildDelayMessage(trip, nearest ? nearest.name : "[station]", "~" + (trip.etaMins || "?") + " mins"), "delay");
      },
    },
  ];
  host.innerHTML = "";
  pills.forEach((p) => {
    const b = document.createElement("button");
    b.className = "btn";
    b.textContent = p.label;
    b.onclick = () => p.action(b);
    host.appendChild(b);
  });
}

function renderDailyPills(customPresets) {
  const host = document.getElementById("suraksha-daily-pills");
  if (!host) return;
  const builtins = [s().presetOffice, s().presetLunch, s().presetLeaving, s().presetHome];
  host.innerHTML = "";
  [...builtins, ...customPresets].forEach((text) => {
    const b = document.createElement("button");
    b.className = "btn";
    b.textContent = text;
    b.onclick = () => showSendSheet(text, "daily");
    host.appendChild(b);
  });
}
