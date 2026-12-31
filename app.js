// Mumbai Local Mitra - client-side only for lookups (no backend, no server
// cost); Train Chat/Crowding/Door Position use Firebase Firestore, the one
// piece of this app that does have a backend (free tier, no server to run).
// Ports the same lookup logic validated in lookup.py (Phase 0/1) to JS.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, getDocs, doc, getDoc, setDoc, query, where,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";
import * as Native from "./native-bridge.js";

const firebaseConfig = {
  apiKey: "AIzaSyD_WZyQUfIXzebQqbQ13G4_ZiigSkYSEM8",
  authDomain: "mumbaikar-yatri.firebaseapp.com",
  projectId: "mumbaikar-yatri",
  storageBucket: "mumbaikar-yatri.firebasestorage.app",
  messagingSenderId: "667252448237",
  appId: "1:667252448237:web:814c53643c89cf9118a5e4",
  measurementId: "G-6J8NESMXXG",
};
const firebaseApp = initializeApp(firebaseConfig);
// Anti-abuse: proves requests come from this real site, not a script
// hitting Firestore directly - the open write access Train Chat/Crowding/
// Door Position need makes this worth having. Enforcement is turned on in
// the Firebase console only once traffic confirms tokens are flowing.
// Root cause of the earlier 403s: this app was never actually registered
// for App Check in the Firebase console itself (code alone isn't enough -
// the console needs a matching provider+key registration too). A classic
// reCAPTCHA v3 key works in the SDK but Firebase Console has disabled new
// registrations for that legacy provider, so this uses the Enterprise/
// Fraud Defense key instead, now registered in the console's App Check
// section (free tier: 10k assessments/month, no billing required).
initializeAppCheck(firebaseApp, {
  provider: new ReCaptchaEnterpriseProvider("6LdlmUEuAAAAAAc0c1jPn1ZsALEZFzvODpNBc8QF"),
  isTokenAutoRefreshEnabled: true,
});
const db = getFirestore(firebaseApp);

// ---------- Reading live reports without holding up train times ----------
// Firestore waits about 10 seconds per read when it can't connect, and one
// search makes several reads in a row, so an offline search used to take 30+
// seconds. Live reports are an extra on top of the offline timetable, so:
// offline -> skip them; no answer in 4 seconds (weak signal, tunnel) -> go on
// without them and skip further reads for 20 seconds. A late answer or the
// connection coming back lifts the pause at once. Callers already treat a
// failed read as "no reports".
const LIVE_READ_TIMEOUT_MS = 4000;
const LIVE_READ_PAUSE_MS = 20000;
let liveReadsPausedUntil = 0;
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { liveReadsPausedUntil = 0; });
}

function liveRead(startRead) {
  if (navigator.onLine === false || Date.now() < liveReadsPausedUntil) {
    return Promise.reject(new Error("live reports unavailable"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      liveReadsPausedUntil = Date.now() + LIVE_READ_PAUSE_MS;
      reject(new Error("live reports timed out"));
    }, LIVE_READ_TIMEOUT_MS);
    startRead().then(
      (snap) => { clearTimeout(timer); liveReadsPausedUntil = 0; resolve(snap); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

const PAGE_SIZE = 8;

export function track(eventName, params) {
  if (typeof gtag === "function") gtag("event", eventName, params || {});
}

const WESTERN_ORDER = [
  "Churchgate", "Marine Lines", "Charni Road", "Grant Road", "Mumbai Central",
  "Mahalakshmi", "Lower Parel", "Prabhadevi", "Dadar", "Matunga Road",
  "Mahim Junction", "Bandra", "Khar Road", "Santacruz", "Vile Parle",
  "Andheri", "Jogeshwari", "Ram Mandir", "Goregaon", "Malad", "Kandivali",
  "Borivali", "Dahisar", "Mira Road", "Bhayandar", "Naigaon", "Vasai Road",
  "Nalasopara", "Virar", "Vaitarna", "Saphale", "Kelva Road", "Palghar",
  "Umroli", "Boisar", "Vangaon", "Dahanu Road",
];

const ALIASES = {
  "nalla sopara": "Nalasopara", "nallasopara": "Nalasopara",
  "santa cruz": "Santacruz", "mahim": "Mahim Junction",
  "bombay central": "Mumbai Central", "ccg": "Churchgate",
  "csmt": "Chhatrapati Shivaji Maharaj Terminus", "vt": "Chhatrapati Shivaji Maharaj Terminus",
  "victoria terminus": "Chhatrapati Shivaji Maharaj Terminus",
};

// Marathi names verified against mr.wikipedia.org's own Western line article
// (full station table, matched 1:1 against the English order). Hindi names
// are a careful best-effort transliteration, NOT verified against an
// equivalent per-station source the way Marathi was - flagging this
// difference in confidence rather than presenting both as equally certain.
// Western line only for now; Central/Harbour language support is a follow-up.
const STATION_NAMES = {
  Churchgate: { hi: "चर्चगेट", mr: "चर्चगेट" },
  "Marine Lines": { hi: "मरीन लाइन्स", mr: "मरीन लाइन्स" },
  "Charni Road": { hi: "चर्नी रोड", mr: "चर्नी रोड" },
  "Grant Road": { hi: "ग्रांट रोड", mr: "ग्रँट रोड" },
  "Mumbai Central": { hi: "मुंबई सेंट्रल", mr: "मुंबई सेंट्रल" },
  Mahalakshmi: { hi: "महालक्ष्मी", mr: "महालक्ष्मी" },
  "Lower Parel": { hi: "लोअर परेल", mr: "लोअर परळ" },
  Prabhadevi: { hi: "प्रभादेवी", mr: "प्रभादेवी" },
  Dadar: { hi: "दादर", mr: "दादर" },
  "Matunga Road": { hi: "माटुंगा रोड", mr: "माटुंगा रोड" },
  "Mahim Junction": { hi: "माहीम जंक्शन", mr: "माहिम जंक्शन" },
  Bandra: { hi: "बांद्रा", mr: "वांद्रे" },
  "Khar Road": { hi: "खार रोड", mr: "खार रोड" },
  Santacruz: { hi: "सांताक्रूज", mr: "सांताक्रुझ" },
  "Vile Parle": { hi: "विलेपार्ले", mr: "विलेपार्ले" },
  Andheri: { hi: "अंधेरी", mr: "अंधेरी" },
  Jogeshwari: { hi: "जोगेश्वरी", mr: "जोगेश्वरी" },
  "Ram Mandir": { hi: "राम मंदिर", mr: "राम मंदिर" },
  Goregaon: { hi: "गोरेगांव", mr: "गोरेगाव" },
  Malad: { hi: "मलाड", mr: "मालाड" },
  Kandivali: { hi: "कांदिवली", mr: "कांदिवली" },
  Borivali: { hi: "बोरीवली", mr: "बोरीवली" },
  Dahisar: { hi: "दहिसर", mr: "दहिसर" },
  "Mira Road": { hi: "मीरा रोड", mr: "मीरा रोड" },
  Bhayandar: { hi: "भायंदर", mr: "भाईंदर" },
  Naigaon: { hi: "नायगांव", mr: "नायगाव" },
  "Vasai Road": { hi: "वसई रोड", mr: "वसई रोड" },
  Nalasopara: { hi: "नालासोपारा", mr: "नालासोपारा" },
  Virar: { hi: "विरार", mr: "विरार" },
  Vaitarna: { hi: "वैतरणा", mr: "वैतरणा" },
  Saphale: { hi: "सफाले", mr: "सफाळे" },
  "Kelva Road": { hi: "केलवे रोड", mr: "केळवे रोड" },
  Palghar: { hi: "पालघर", mr: "पालघर" },
  Umroli: { hi: "उमरोली", mr: "उमरोळी" },
  Boisar: { hi: "बोईसर", mr: "बोईसर" },
  Vangaon: { hi: "वांगांव", mr: "वाणगाव" },
  "Dahanu Road": { hi: "डहाणू रोड", mr: "डहाणू रोड" },

  // Central, Harbour, Trans-Harbour & Uran (Port) line stations. Marathi
  // spellings verified against Wikipedia's "List of Mumbai Suburban Railway
  // stations" (the official station-name table); Hindi derived from the
  // same conventions already used above (e.g. Marathi ळ -> Hindi ल, as in
  // Lower Parel/Parel), since that page has no separate Hindi column.
  Airoli: { hi: "ऐरोली", mr: "ऐरोली" },
  Ambarnath: { hi: "अंबरनाथ", mr: "अंबरनाथ" },
  Ambivli: { hi: "आंबिवली", mr: "आंबिवली" },
  Asangaon: { hi: "आसनगांव", mr: "आसनगाव" },
  Atgaon: { hi: "आटगांव", mr: "आटगाव" },
  Badlapur: { hi: "बदलापुर", mr: "बदलापूर" },
  Bamandongri: { hi: "बामणडोंगरी", mr: "बामणडोंगरी" },
  Bhandup: { hi: "भांडुप", mr: "भांडुप" },
  "Bhivpuri Road": { hi: "भिवपुरी रोड", mr: "भिवपुरी रोड" },
  Byculla: { hi: "भायखला", mr: "भायखळा" },
  "CBD Belapur": { hi: "सीबीडी बेलापुर", mr: "सीबीडी बेलापूर" },
  Chembur: { hi: "चेंबूर", mr: "चेंबूर" },
  "Chhatrapati Shivaji Maharaj Terminus": { hi: "छत्रपति शिवाजी महाराज टर्मिनस", mr: "छत्रपती शिवाजी महाराज टर्मिनस" },
  Chinchpokli: { hi: "चिंचपोकली", mr: "चिंचपोकळी" },
  Chunabhatti: { hi: "चुनाभट्टी", mr: "चुनाभट्टी" },
  "Cotton Green": { hi: "कॉटन ग्रीन", mr: "कॉटन ग्रीन" },
  "Currey Road": { hi: "करी रोड", mr: "करी रोड" },
  "Digha Gaon": { hi: "दिघा गांव", mr: "दिघा गाव" },
  Diva: { hi: "दिवा", mr: "दिवा" },
  "Dockyard Road": { hi: "डॉकयार्ड रोड", mr: "डॉकयार्ड रोड" },
  Dolavali: { hi: "डोलवली", mr: "डोळवली" },
  Dombivli: { hi: "डोंबिवली", mr: "डोंबिवली" },
  Dronagiri: { hi: "द्रोणागिरी", mr: "द्रोणागिरी" },
  "GTB Nagar": { hi: "जीटीबी नगर", mr: "जीटीबी नगर" },
  Gavhan: { hi: "गव्हाण", mr: "गव्हाण" },
  Ghansoli: { hi: "घणसोली", mr: "घणसोली" },
  Ghatkopar: { hi: "घाटकोपर", mr: "घाटकोपर" },
  Govandi: { hi: "गोवंडी", mr: "गोवंडी" },
  Juinagar: { hi: "जुईनगर", mr: "जुईनगर" },
  Kalwa: { hi: "कलवा", mr: "कळवा" },
  Kalyan: { hi: "कल्याण", mr: "कल्याण" },
  Kanjurmarg: { hi: "कांजुरमार्ग", mr: "कांजुरमार्ग" },
  Karjat: { hi: "कर्जत", mr: "कर्जत" },
  Kasara: { hi: "कसारा", mr: "कसारा" },
  Kelavli: { hi: "केलवली", mr: "केळवली" },
  Khadavli: { hi: "खडावली", mr: "खडावली" },
  Khandeshwar: { hi: "खांदेश्वर", mr: "खांदेश्वर" },
  Khardi: { hi: "खर्डी", mr: "खर्डी" },
  Kharghar: { hi: "खारघर", mr: "खारघर" },
  Kharkopar: { hi: "खारकोपर", mr: "खारकोपर" },
  Khopoli: { hi: "खोपोली", mr: "खोपोली" },
  "King's Circle": { hi: "किंग्स सर्कल", mr: "किंग्ज सर्कल" },
  Kopar: { hi: "कोपर", mr: "कोपर" },
  Koparkhairane: { hi: "कोपरखैराणे", mr: "कोपरखैराणे" },
  Kurla: { hi: "कुर्ला", mr: "कुर्ला" },
  Lowjee: { hi: "लौजी", mr: "लौजी" },
  Mankhurd: { hi: "मानखुर्द", mr: "मानखुर्द" },
  Mansarovar: { hi: "मानसरोवर", mr: "मानसरोवर" },
  Masjid: { hi: "मस्जिद", mr: "मशीद" },
  Matunga: { hi: "माटुंगा", mr: "माटुंगा" },
  Mulund: { hi: "मुलुंड", mr: "मुलुंड" },
  Mumbra: { hi: "मुंब्रा", mr: "मुंब्रा" },
  Nahur: { hi: "नाहूर", mr: "नाहूर" },
  Neral: { hi: "नेरल", mr: "नेरळ" },
  Nerul: { hi: "नेरुल", mr: "नेरूळ" },
  "Nhava Sheva": { hi: "न्हावा शेवा", mr: "न्हावा शेवा" },
  Oombermali: { hi: "उंबरमाली", mr: "उंबरमाळी" },
  Palasdhari: { hi: "पलसधरी", mr: "पळसधरी" },
  Panvel: { hi: "पनवेल", mr: "पनवेल" },
  Parel: { hi: "परेल", mr: "परळ" },
  Rabale: { hi: "रबाले", mr: "रबाळे" },
  "Reay Road": { hi: "रे रोड", mr: "रे रोड" },
  "Sandhurst Road": { hi: "सँडहर्स्ट रोड", mr: "सँडहर्स्ट रोड" },
  Sanpada: { hi: "सानपाडा", mr: "सानपाडा" },
  "Seawoods Darave": { hi: "सीवूड्स दारावे", mr: "सीवूड्स दारावे" },
  Sewri: { hi: "शिवडी", mr: "शिवडी" },
  Shahad: { hi: "शहाड", mr: "शहाड" },
  Shelu: { hi: "शेलू", mr: "शेलू" },
  Shemtikhar: { hi: "शेमटीखार", mr: "शेमटीखार" },
  Sion: { hi: "शीव", mr: "शीव" },
  Targhar: { hi: "तरघर", mr: "तरघर" },
  Thakurli: { hi: "ठाकुर्ली", mr: "ठाकुर्ली" },
  Thane: { hi: "ठाणे", mr: "ठाणे" },
  Thansit: { hi: "तानशेत", mr: "तानशेत" },
  "Tilak Nagar": { hi: "तिलक नगर", mr: "टिळक नगर" },
  Titwala: { hi: "टिटवाला", mr: "टिटवाळा" },
  Turbhe: { hi: "तुर्भे", mr: "तुर्भे" },
  Ulhasnagar: { hi: "उल्हासनगर", mr: "उल्हासनगर" },
  Uran: { hi: "उरण", mr: "उरण" },
  Vangani: { hi: "वांगणी", mr: "वांगणी" },
  Vashi: { hi: "वाशी", mr: "वाशी" },
  Vasind: { hi: "वाशिंद", mr: "वाशिंद" },
  Vidyavihar: { hi: "विद्याविहार", mr: "विद्याविहार" },
  Vikhroli: { hi: "विक्रोली", mr: "विक्रोळी" },
  Vithalwadi: { hi: "विठ्ठलवाडी", mr: "विठ्ठलवाडी" },
  "Wadala Road": { hi: "वडाला रोड", mr: "वडाळा रोड" },
};

const UI_STRINGS = {
  en: {
    appTitle: "Mumbaikar Yatri", tagline: "Mumbai Suburban Local Train & Door-to-Door Guide",
    findTrainsCta: "Find Trains", searchTabLabel: "Search", savedTabLabel: "Saved",
    homeFromLabel: "From", homeToLabel: "To",
    homeFromValue: "Current Location", homeFromSub: "Tap to find your nearest station",
    gpsAutoDetectedSub: "📍 Detected via GPS - tap to change",
    fromContextLabel: (name) => `From: ${name}`, changeWord: "Change",
    alreadyAtStationNote: "✅ You're already at or very close to this station - no transport needed.",
    homeToValue: "Where are you going?", homeToSub: "Search any station or landmark",
    whereNow: "Where are you now?", whereTo: "Where do you want to go?",
    searchPlaceholder: "Type to search, e.g. Dadar", noMatch: "No station matches - check the spelling.",
    interpretedQueryNote: (q) => `Showing results for "${q}"`,
    prev: "« Prev", next: "Next »", nextTrain: "Next train", fullRoute: "full route",
    alsoComing: "Also coming up:", newSearch: "New search", searchAgain: "← Search again",
    sameStation: "That's the same station twice.",
    noMore: (a, b) => `No trains found from ${a} to ${b} around the selected date/time. Try a different date or time.`,
    noScheduleData: (s) => `${s} is recognized by GPS/location search, but this app doesn't have timetable data for its line yet - so journey planning isn't available to or from it.`,
    lineLabels: { western: "Western Line", central: "Central Line", harbour: "Harbour Line", uran: "Uran Line", transharbour: "Trans-Harbour Line" },
    branchPanvel: "Panvel Branch", branchGoregaon: "Goregaon / Western Branch", branchVashi: "Vashi Branch",
    branchTransHarbourTrunk: "Main Line (Thane ↔ Turbhe)",
    branchCentralTrunk: "Main Line (CSMT ↔ Kalyan)", branchKasara: "Kasara Branch", branchKhopoli: "Khopoli Branch",
    stationsCount: "Stations",
    fare: "Fare", ticket: "Ticket", monthly: "Monthly", na: "n/a", arrives: "Arrives",
    inMinutes: (mins) => (mins <= 0 ? "⏱ Departing now" : `⏱ in ${mins} min`),
    stationMap: "Station Map", backWord: "Back",
    homeButton: "🏠 Home", exitJourneyConfirm: "Exit active journey and return to Home? Live arrival alerts will stop.",
    searchAnyStation: "Search any station (A to B)", orPickLine: "🗺️ Lines & Route Maps",
    fareTicketInfo: "🎫 Fare & Ticket Info", networkMapLink: "🗺️ Full Network Map",
    reportCrowdDelay: "👥 Report Crowd / Delay", reportChooserTitle: "What would you like to report?",
    helplineQuickTile: "🆘 Railway Helpline 139",
    yourRoutes: "Your routes", recentSearches: "Recent searches",
    saveRoute: "Save this route", savedRoute: "Saved", removeFavorite: "Remove",
    savedHint: "★ Saved - find it on the home screen anytime.",
    noFavoritesYet: "Tap the star above a search result to save it here for one-tap access.",
    installApp: "Install this app - one tap from your home screen, no app store needed",
    iosInstallHint: "On iPhone: tap the Share button, then \"Add to Home Screen\" - one tap next time, no app store needed.",
    disclaimerTitle: "Before you start",
    disclaimerBody: "Mumbaikar Yatri shows Mumbai suburban train times compiled from publicly available sources. It is not official, not real-time, and not affiliated with Indian Railways, Western Railway, or Central Railway.\n\nTrain timings can change without notice - especially on Sundays and during maintenance mega-blocks. For live delays, cancellations, and mega-block updates, please check the official Western Railway / Central Railway Twitter (X) accounts or the NTES app.\n\nUse this app as a quick reference only. Verify important journeys with an official source. By continuing, you agree that Mumbaikar Yatri is provided \"as is\", with no guarantee of accuracy, and is not liable for any loss, delay, or inconvenience caused by relying on it.",
    disclaimerAgree: "I Understand & Agree",
    disclaimerLink: "Disclaimer",
    reportIssue: "Report an issue", reportWhat: "What's the issue?", reportWhere: "Station or train?",
    reportStation: "A station", reportTrain: "A specific train number", reportTrainPrompt: "Train number",
    reportTrainPlaceholder: "e.g. 93005", reportNote: "Add a short note", reportNotePlaceholder: "What's going on?",
    reportNext: "Next", reportConfirm: "Confirm report", reportSubmit: "Submit", reportCancel: "Cancel",
    reportThanks: "Thanks - reported. This helps other commuters.", reportFailed: "Couldn't submit the report right now - check your connection and try again.",
    reportBack: "Back", reportTypes: { delay: "Delay", cancelled: "Cancelled", platform_change: "Platform change", other: "Other" },
    reportCrowding: "Report crowding", crowdHow: "How crowded is it?",
    doorWhich: "Which side do the doors open on?", doorLeft: "Left", doorRight: "Right", doorBoth: "Both Sides", reportDoorsFor: "Report doors",
    onlineLabel: "Online", offlineActive: "Offline mode - showing saved data",
    nextDayNote: "No more trains at/after the selected time on this date - showing the next available day's first trains instead:",
    filterFallbackNote: (label) => `No ${label} trains found on this route right now - showing all trains instead.`,
    filterAllLocals: "All Locals", filterFastOnly: "Fast Only ⚡", filterAcLocal: "AC Local ❄️",
    liveAlerts: "Alerts & Block News", allNormal: "ℹ️ No alerts posted here. Check the station board for delays.",
    disruptionAlert: "⚠️ Train Disruptions - tap for details", lastUpdatedLabel: "Last updated",
    lastCheckedLabel: "Checked", alertsSourceNote: "This list is reviewed by hand, not auto-polled - it only changes when a disruption is confirmed. \"Checked\" shows the app just verified there's nothing new.",
    refreshAlerts: "Refresh", emergencyContacts: "Emergency Contacts",
    emergencyIntro: "Standard national helplines - not specific to any one station.",
    grpLabel: "Railway Police (GRP)", railwayHelpline: "Railway Helpline (enquiries, security)",
    rpfSecurity: "RPF Security", womenHelpline: "Women's Helpline", ambulanceLabel: "Ambulance",
    allEmergency: "All India Emergency",
    coachGuideTitle: "Coach Guide", car12: "12-Car", car15: "15-Car",
    coachCaption: "Reported by fellow commuters - not official. Please cross-verify with station indicators.",
    coachFromEnd: "counted from the", coachNoData: "Not reported yet for this line/car count - be the first!",
    coachReportLink: "Report this layout", coachReportTitle: "Report coach layout",
    gpsNearMe: "📍 Use my location", gpsLocating: "Finding your nearest station...",
    gpsDenied: "Location access denied. Turn it on in your browser/app settings, or pick a station manually.",
    gpsUnavailable: "Could not get your location. Please pick a station manually.",
    gpsTimeout: "Location is taking too long to respond. Please pick a station manually.",
    gpsInsecureOrigin: "Location only works on a secure (https) page. Please pick a station manually.",
    gpsExplain: "We'll ask for location access to find your nearest station.",
    gpsStepsDesktop: "On desktop: click the lock/site-info icon in your browser's address bar → Site settings → Location → Allow → then reload the page.",
    gpsStepsMobileBrowser: "On mobile: turn on Location in your phone's Quick Settings, then in the browser go to Site settings → Location → Allow, and refresh.",
    gpsStepsNativeApp: "In the app: open your phone's Settings → Apps → Mumbaikar Yatri → Permissions → Location → Allow, and make sure device GPS is switched on.",
    gpsTooFar: (km) => `You don't seem to be near a Mumbai Suburban station (nearest is ${km} km away).`,
    gpsFoundLabel: "📍 Your Location",
    gpsResultHeading: "📍 Nearest Station",
    gpsNearestNote: (station, km) => `${station} is your nearest station - ${km} km away`,
    gpsContinue: "Continue", gpsPickManually: "Pick manually instead",
    coachReportHint: "Pick each coach's type, front to back",
    alertOnArrival: "⏰ Alert Me on Arrival", alertStop: "⏰ Stop Alert",
    alertWatching: (station) => `Watching your location - we'll alert you near ${station}.`,
    alertArriving: (station) => `🚨 ${station} is Approaching! Prepare to deboard.`,
    dismissAlert: "Dismiss", alertLocationError: "Couldn't watch your location. Turned the alert off.",
    startJourney: "🚀 Start Journey Mode", stopJourney: "Stop Journey Mode", iAmHere: "I am here",
    journeyStartHint: "Tracks your train live on this route: speed-based ETA, crowd-level updates, and a quick 'I am here' to mark which station you've reached.",
    journeySpeed: (kmh) => `Speed: ${kmh} km/h`,
    journeyEtaLive: (time) => `ETA (live): ${time}`, journeyEtaScheduled: (time) => `ETA (schedule): ${time}`,
    railOneCta: "🎟️ Book Ticket via RailONE App (टिकट बुक करें)",
    railOneNote: "Book unreserved tickets, passes & platform tickets directly on RailONE - it has replaced the old UTS app.",
    railOneGuideLink: "ATVM QR & RailONE Guide",
    railOneGuideText: "Show the QR ticket from the RailONE app at the station's ATVM/gate scanner, or at an ATVM counter, to travel paperless - no need to queue at the ticket window.",
    stationInfoLink: "🚉 Station Info & Tickets",
    stationInfoHint: "Search or tap a station below to see its exit/bridge guide, platform tips, and ticket booking link.",
    needTicketHeading: "Need a ticket?",
    narrowPlatformWarning: "⚠️ Narrow platform - take extra care, especially during peak hours.",
    exitGuideTitle: "Exit & Bridge Guide", westExitLabel: "West Exit (पश्चिम)", eastExitLabel: "East Exit (पूर्व)", fobLabel: "FOB / Bridges",
    exitGuideEmpty: "Not reported yet for this station - be the first!",
    exitGuideReportLink: "Report exit/bridge info", exitGuideReportTitle: "Report exit & bridge info",
    exitGuideWestPlaceholder: "Roads, markets, auto/taxi stand near the West exit",
    exitGuideEastPlaceholder: "Roads, landmarks near the East exit",
    exitGuideFobPlaceholder: "Which FOB has a lift/escalator, which platforms it connects",
    swapStations: "🔄 Swap", interchangeSwitchTo: (line) => `Switch to ${line}`,
    crowdCheckinTitle: "How crowded is your train right now?",
    crowdSeated: "🟢 Seated / Easy", crowdStanding: "🟡 Standing / Moderate", crowdPacked: "🔴 Jam-Packed",
    crowdCheckinUpdated: (level, mins, count) => `🚆 Live Crowd: ${level} (updated ${mins} min ago by ${count} passenger${count === 1 ? "" : "s"})`,
    doorOrientationNote: "Platform side is given facing the direction the train is travelling (ट्रेन चलने की दिशा में मुंह होने पर) 🚆",
    hudEngine: "Engine / आगे ⬆️", hudBack: "Back / पीछे ⬇️",
    compassEnable: "📱 Use my compass", compassFacingForward: (side) => `You're facing the engine - platform is on your ${side}.`,
    compassFacingBack: (side) => `You're facing away from the engine - platform is on your ${side}.`,
    compassUnavailable: "Compass not available on this device/browser - showing the standard reference below instead.",
    left: "LEFT", right: "RIGHT",
    fastBadge: "⚡ Fast", slowBadge: "🐢 Slow", acBadge: "❄️ AC", localBadge: "Local",
    slowOnlyAlert: (station, stop) => `⚠️ SLOW TRAIN REQUIRED: ${station} is a slow-only station - fast trains skip it! Board a Slow local, or interchange at ${stop}.`,
    upDirection: "⬆️ UP (towards CSMT / Churchgate)", downDirection: "⬇️ DOWN (towards the suburbs)",
    allDirections: "All",
    railOneGuideRadius: "You can generally book an unreserved ticket on RailONE within about 5 km of a station and travel paperless using the in-app QR code at the ATVM/gate scanner.",
    interchangeGuideTitle: "🔀 Line Interchange Guide",
    interchangeCheckBoard: "Platform numbers can change with ongoing construction - always check the station's live display board.",
    interchangeDadarNote: "Western Railway platforms are numbered 1-7. Central Railway platforms were renumbered 8-14 in Dec 2023 (previously 1-6) - look for the new number on the board.",
    branchJunctionNote: "Trains split here for the Kasara/Karjat side vs the CSMT side - which platform depends on direction and service pattern, and sources disagree on exact numbers. Use the Up/Down filter on Station Map, or check the live board.",
    thaneFastSlowNote: "Based on this app's own timetable data: Fast trains usually use PF6 (towards CSMT) or PF5 (towards Kalyan). Slow trains usually use PF4 (towards CSMT) or PF2 (towards Kalyan), but vary more.",
    deboardBoardPf: (deboard, board) => `Deboard PF ${deboard} → board PF ${board}.`,
    deboardPfAt: (pf) => `Deboard PF ${pf}.`,
    boardPfAt: (pf) => `Board PF ${pf}.`,
    thaneTransHarbourPf: "Trans-Harbour trains usually use PF 9/10, at the far east end of the station.",
    notificationApproaching: (station) => `Approaching ${station}! Prepare to deboard.`,
    exitPressAgain: "Press back again to exit",
    qrScanButton: "📷 Scan ATVM QR code",
    qrScanPermissionDenied: "Camera permission denied - enable it in phone Settings to scan.",
    qrScanFailed: "Couldn't scan that - try again or book directly in the RailONE app.",
    qrScanResult: (value) => `Scanned: ${value}`,
    whenHeading: "When are you travelling?", whenToday: "Today", whenTomorrow: "Tomorrow", whenPickDate: "Pick date",
    timeNow: "Now", timeAllDay: "All Day", timeEarly: "Early (4-8 AM)", timeMorningPeak: "Morning Peak (8-11 AM)",
    timeAfternoon: "Afternoon (11 AM-5 PM)", timeEveningPeak: "Evening Peak (5-9 PM)", timeLateNight: "Late Night (9 PM-2 AM)",
    whenChange: "🕐 Change", whenCustomTime: "Custom time",
    firstMileHeading: (origin, station, km) => `🚶 First mile: ${origin} &rarr; ${station} (${km} km)`,
    lastMileHeading: (station, dest, km) => `🏁 Last mile: ${station} &rarr; ${dest} (${km} km)`,
    directRouteHeading: (from, to) => `📍 Direct Local Route: ${from} &rarr; ${to}`,
    directRouteNote: (station, km) => `No local train needed - both points are near ${station} Station (${km} km apart).`,
    modeWalk: "Walk", modeAuto: "Auto-rickshaw", modeTaxi: "Taxi (Kaali-Peeli)",
    modeBikeTaxi: "Bike taxi (Rapido)", modeAppCab: "App cab (Ola/Uber)", minutesShort: "min",
    estimatedFareNote: "Estimated fares based on distance, not a live quote - actual metered/surge fares may vary.",
    noAutoZoneNote: "Auto-rickshaws aren't allowed in this part of South Mumbai - showing other options instead.",
    noTaxiZoneNote: "Kaali-Peeli taxis don't operate this far outside Mumbai city - try an auto-rickshaw or app cab instead.",
    navigateGoogleMaps: "🗺️ Navigate in Google Maps",
    landmarkNear: (station, km) => `~${km} km from ${station}`,
    osmResultsNote: "🌍 Also found via OpenStreetMap:",
    osmSearching: "🌍 Searching OpenStreetMap for more results...",
    chooseStationHeading: (landmark) => `Which station is easier from ${landmark}?`,
    smartAskLabel: "✨ Or just ask",
    smartAskPlaceholder: "Type or say where you want to go...",
    smartAskChip1: "Dadar kaise jaye?",
    smartAskChip2: "Gateway of India → Dadar",
    smartAskChip3: "I am at Kurla",
    searchAnyPlaceholder: "Type a station or landmark, e.g. Dadar or Gateway of India",
    themeLabels: { light: "Theme: Vibrant Light", dark: "Theme: AMOLED Dark", sunlight: "Theme: Outdoor Sunlight" },
    dismiss: "Dismiss",
    voiceSearch: "Search by voice",
    voiceErrorDenied: "Mic permission denied - allow microphone access in your browser settings.",
    voiceErrorNoSpeech: "Didn't catch that - try again.",
    voiceErrorNoMic: "No microphone found on this device.",
    voiceErrorNetwork: "Voice search needs an internet connection.",
    voiceErrorGeneric: "Voice search didn't work - try typing instead.",
    surakshaLink: "🛡️ Family & Safety Check-In",
    didYouKnowTitle: "🚆 Mumbai Local Quiz",
    shareFactBtn: "Share",
    factCorrectLabel: "✅ Correct!",
    factWrongLabel: "❌ Not quite",
    lastTrainBanner: (time, mins) => `🚨 Last train tonight on this route: ${time} - departs in ~${mins} mins!`,
  },
  hi: {
    appTitle: "मुंबईकर यात्री", tagline: "मुंबई सबअर्बन लोकल ट्रेन और डोर-टू-डोर गाइड",
    findTrainsCta: "ट्रेनें खोजें", searchTabLabel: "खोजें", savedTabLabel: "सेव्ड",
    homeFromLabel: "कहाँ से", homeToLabel: "कहाँ तक",
    homeFromValue: "वर्तमान स्थान", homeFromSub: "अपना नज़दीकी स्टेशन खोजने के लिए टैप करें",
    gpsAutoDetectedSub: "📍 GPS से पता लगाया गया - बदलने के लिए टैप करें",
    fromContextLabel: (name) => `कहाँ से: ${name}`, changeWord: "बदलें",
    alreadyAtStationNote: "✅ आप पहले से ही इस स्टेशन पर या बहुत नज़दीक हैं - किसी वाहन की ज़रूरत नहीं।",
    homeToValue: "आप कहाँ जाना चाहते हैं?", homeToSub: "कोई भी स्टेशन या लैंडमार्क खोजें",
    whereNow: "आप अभी कहाँ हैं?", whereTo: "आपको कहाँ जाना है?",
    searchPlaceholder: "खोजने के लिए टाइप करें, जैसे दादर", noMatch: "कोई स्टेशन नहीं मिला - स्पेलिंग जाँचें।",
    interpretedQueryNote: (q) => `"${q}" के लिए परिणाम दिखा रहे हैं`,
    prev: "« पीछे", next: "आगे »", nextTrain: "अगली ट्रेन", fullRoute: "पूरा रूट",
    alsoComing: "यह भी आ रही हैं:", newSearch: "नई खोज", searchAgain: "← फिर से खोजें",
    sameStation: "यह एक ही स्टेशन दो बार है।",
    noMore: (a, b) => `${a} से ${b} के लिए चुनी गई तारीख/समय के आसपास कोई ट्रेन नहीं मिली। कोई और तारीख या समय आज़माएं।`,
    noScheduleData: (s) => `${s} GPS/लोकेशन सर्च से पहचाना जाता है, लेकिन इस ऐप में इसकी लाइन का टाइमटेबल डेटा अभी नहीं है - इसलिए यहां से या यहां तक यात्रा योजना उपलब्ध नहीं है।`,
    lineLabels: { western: "वेस्टर्न लाइन", central: "सेंट्रल लाइन", harbour: "हार्बर लाइन", uran: "उरण लाइन", transharbour: "ट्रांस-हार्बर लाइन" },
    branchPanvel: "पनवेल ब्रांच", branchGoregaon: "गोरेगांव / वेस्टर्न ब्रांच", branchVashi: "वाशी ब्रांच",
    branchTransHarbourTrunk: "मुख्य लाइन (ठाणे ↔ तुर्भे)",
    branchCentralTrunk: "मुख्य लाइन (CSMT ↔ कल्याण)", branchKasara: "कसारा ब्रांच", branchKhopoli: "खोपोली ब्रांच",
    stationsCount: "स्टेशन",
    fare: "किराया", ticket: "टिकट", monthly: "मासिक पास", na: "उपलब्ध नहीं", arrives: "पहुँचेगी",
    inMinutes: (mins) => (mins <= 0 ? "⏱ अभी छूट रही है" : `⏱ ${mins} मिनट में`),
    stationMap: "स्टेशन मैप", backWord: "पीछे",
    homeButton: "🏠 होम", exitJourneyConfirm: "सक्रिय जर्नी से बाहर निकलकर होम पर जाएं? लाइव अराइवल अलर्ट बंद हो जाएंगे।",
    searchAnyStation: "कोई भी स्टेशन खोजें (A से B)", orPickLine: "🗺️ लाइनें और रूट मैप",
    fareTicketInfo: "🎫 किराया और टिकट जानकारी", networkMapLink: "🗺️ पूरा नेटवर्क मैप",
    reportCrowdDelay: "👥 भीड़ / देरी की रिपोर्ट करें", reportChooserTitle: "आप क्या रिपोर्ट करना चाहेंगे?",
    helplineQuickTile: "🆘 रेलवे हेल्पलाइन 139",
    yourRoutes: "आपके रूट", recentSearches: "हाल की खोजें",
    saveRoute: "यह रूट सेव करें", savedRoute: "सेव हो गया", removeFavorite: "हटाएं",
    savedHint: "★ सेव हो गया - इसे कभी भी होम स्क्रीन पर देखें।",
    noFavoritesYet: "किसी भी सर्च रिज़ल्ट के ऊपर स्टार दबाकर उसे यहाँ सेव करें - एक टैप में एक्सेस।",
    installApp: "इस ऐप को इंस्टॉल करें - होम स्क्रीन से एक टैप में खुलेगा, कोई ऐप स्टोर नहीं चाहिए",
    iosInstallHint: "iPhone पर: Share बटन दबाएं, फिर \"Add to Home Screen\" चुनें - अगली बार एक टैप में खुलेगा, कोई ऐप स्टोर नहीं चाहिए।",
    disclaimerTitle: "शुरू करने से पहले",
    disclaimerBody: "मुंबईकर यात्री सार्वजनिक रूप से उपलब्ध स्रोतों से जुटाए गए मुंबई लोकल ट्रेन समय दिखाता है। यह आधिकारिक नहीं है, रियल-टाइम नहीं है, और भारतीय रेलवे, पश्चिम रेलवे या मध्य रेलवे से संबद्ध नहीं है।\n\nट्रेन का समय बिना सूचना के बदल सकता है - खासकर रविवार और मेगा ब्लॉक के दौरान। लाइव देरी, रद्दीकरण और मेगा ब्लॉक अपडेट के लिए कृपया पश्चिम रेलवे / मध्य रेलवे के आधिकारिक Twitter (X) अकाउंट या NTES ऐप देखें।\n\nइस ऐप को केवल एक त्वरित संदर्भ के रूप में उपयोग करें। महत्वपूर्ण यात्राओं के लिए किसी आधिकारिक स्रोत से पुष्टि करें। आगे बढ़ने पर, आप सहमत होते हैं कि मुंबईकर यात्री \"जैसा है\" के आधार पर प्रदान किया गया है, इसकी सटीकता की कोई गारंटी नहीं है, और इस पर भरोसा करने से होने वाले किसी भी नुकसान, देरी या असुविधा के लिए यह उत्तरदायी नहीं है।",
    disclaimerAgree: "मैं समझता/समझती हूँ और सहमत हूँ",
    disclaimerLink: "अस्वीकरण",
    reportIssue: "समस्या रिपोर्ट करें", reportWhat: "क्या समस्या है?", reportWhere: "स्टेशन या ट्रेन?",
    reportStation: "एक स्टेशन", reportTrain: "कोई खास ट्रेन नंबर", reportTrainPrompt: "ट्रेन नंबर",
    reportTrainPlaceholder: "जैसे 93005", reportNote: "छोटा नोट जोड़ें", reportNotePlaceholder: "क्या हो रहा है?",
    reportNext: "आगे", reportConfirm: "रिपोर्ट कन्फर्म करें", reportSubmit: "सबमिट करें", reportCancel: "रद्द करें",
    reportThanks: "शुक्रिया - रिपोर्ट हो गई। इससे दूसरे यात्रियों को मदद मिलेगी।", reportFailed: "अभी रिपोर्ट सबमिट नहीं हो सकी - अपना कनेक्शन जाँचें और फिर कोशिश करें।",
    reportBack: "पीछे", reportTypes: { delay: "देरी", cancelled: "रद्द", platform_change: "प्लेटफॉर्म बदला", other: "अन्य" },
    reportCrowding: "भीड़ की जानकारी दें", crowdHow: "कितनी भीड़ है?",
    doorWhich: "दरवाजे किस तरफ खुलते हैं?", doorLeft: "बाएँ", doorRight: "दाएँ", doorBoth: "दोनों तरफ", reportDoorsFor: "दरवाजे की जानकारी दें",
    onlineLabel: "ऑनलाइन", offlineActive: "ऑफ़लाइन मोड - सेव किया डेटा दिखा रहे हैं",
    nextDayNote: "इस तारीख पर चुने गए समय के बाद कोई ट्रेन नहीं है - इसके बजाय अगले उपलब्ध दिन की पहली ट्रेनें दिखा रहे हैं:",
    filterFallbackNote: (label) => `इस रूट पर अभी कोई ${label} ट्रेन नहीं मिली - इसके बजाय सभी ट्रेनें दिखा रहे हैं।`,
    filterAllLocals: "सभी लोकल", filterFastOnly: "फास्ट ओनली ⚡", filterAcLocal: "AC लोकल ❄️",
    liveAlerts: "अलर्ट और ब्लॉक समाचार", allNormal: "ℹ️ यहां कोई अलर्ट नहीं है। देरी के लिए स्टेशन का बोर्ड देखें।",
    disruptionAlert: "⚠️ ट्रेन में रुकावट - विवरण के लिए टैप करें", lastUpdatedLabel: "आखिरी बार अपडेट किया गया",
    lastCheckedLabel: "जांचा गया", alertsSourceNote: "यह सूची हाथ से जांची जाती है, अपने आप नहीं - यह तभी बदलती है जब किसी रुकावट की पुष्टि हो। \"जांचा गया\" दिखाता है कि ऐप ने अभी देखा कि कुछ नया नहीं है।",
    refreshAlerts: "रीफ्रेश करें", emergencyContacts: "आपातकालीन सेवाएँ",
    emergencyIntro: "मानक राष्ट्रीय हेल्पलाइन - किसी खास स्टेशन के लिए नहीं।",
    grpLabel: "रेलवे पुलिस (GRP)", railwayHelpline: "रेलवे हेल्पलाइन (पूछताछ, सुरक्षा)",
    rpfSecurity: "RPF सुरक्षा", womenHelpline: "महिला हेल्पलाइन", ambulanceLabel: "एम्बुलेंस",
    allEmergency: "अखिल भारतीय आपातकालीन नंबर",
    coachGuideTitle: "कोच गाइड", car12: "12-डिब्बा", car15: "15-डिब्बा",
    coachCaption: "साथी यात्रियों द्वारा रिपोर्ट किया गया - आधिकारिक नहीं। कृपया स्टेशन संकेतकों से पुष्टि करें।",
    coachFromEnd: "यहाँ से गिना गया:", coachNoData: "इस लाइन/डिब्बा संख्या के लिए अभी तक रिपोर्ट नहीं हुई - सबसे पहले आप करें!",
    coachReportLink: "यह लेआउट रिपोर्ट करें", coachReportTitle: "कोच लेआउट रिपोर्ट करें",
    coachReportHint: "हर डिब्बे का प्रकार चुनें, आगे से पीछे तक",
    gpsNearMe: "📍 मेरी लोकेशन का उपयोग करें", gpsLocating: "आपका नज़दीकी स्टेशन ढूंढ रहे हैं...",
    gpsDenied: "लोकेशन एक्सेस बंद है। ब्राउज़र/ऐप सेटिंग में चालू करें, या स्टेशन खुद चुनें।",
    gpsUnavailable: "आपकी लोकेशन नहीं मिल पाई। कृपया स्टेशन खुद चुनें।",
    gpsTimeout: "लोकेशन मिलने में बहुत समय लग रहा है। कृपया स्टेशन खुद चुनें।",
    gpsInsecureOrigin: "लोकेशन सिर्फ़ सुरक्षित (https) पेज पर काम करती है। कृपया स्टेशन खुद चुनें।",
    gpsExplain: "आपका नज़दीकी स्टेशन ढूंढने के लिए हम लोकेशन एक्सेस मांगेंगे।",
    gpsStepsDesktop: "डेस्कटॉप पर: ब्राउज़र के एड्रेस बार में लॉक/साइट-इन्फो आइकन पर क्लिक करें → साइट सेटिंग्स → लोकेशन → अनुमति दें → फिर पेज रीलोड करें।",
    gpsStepsMobileBrowser: "मोबाइल पर: फ़ोन की Quick Settings में लोकेशन चालू करें, फिर ब्राउज़र में साइट सेटिंग्स → लोकेशन → अनुमति दें, और रीफ़्रेश करें।",
    gpsStepsNativeApp: "ऐप में: फ़ोन की सेटिंग्स → ऐप्स → Mumbaikar Yatri → परमिशन्स → लोकेशन → अनुमति दें, और डिवाइस का GPS चालू है यह सुनिश्चित करें।",
    gpsTooFar: (km) => `आप किसी मुंबई लोकल स्टेशन के पास नहीं लग रहे (नज़दीकी स्टेशन ${km} किमी दूर है)।`,
    gpsFoundLabel: "📍 आपका स्थान",
    gpsResultHeading: "📍 नज़दीकी स्टेशन",
    gpsNearestNote: (station, km) => `${station} आपका नज़दीकी स्टेशन है - ${km} किमी दूर`,
    gpsContinue: "आगे बढ़ें", gpsPickManually: "खुद चुनें",
    alertOnArrival: "⏰ पहुंचने पर अलर्ट करें", alertStop: "⏰ अलर्ट बंद करें",
    alertWatching: (station) => `आपकी लोकेशन देख रहे हैं - ${station} के पास अलर्ट करेंगे।`,
    alertArriving: (station) => `🚨 ${station} आ रहा है! उतरने की तैयारी करें।`,
    dismissAlert: "ठीक है", alertLocationError: "आपकी लोकेशन नहीं देख पाए। अलर्ट बंद कर दिया।",
    startJourney: "🚀 यात्रा शुरू करें", stopJourney: "यात्रा मोड बंद करें", iAmHere: "मैं यहाँ हूँ",
    journeyStartHint: "इस रूट पर आपकी ट्रेन को लाइव ट्रैक करता है: स्पीड के आधार पर ईटीए, भीड़ के अपडेट, और आप किस स्टेशन पर पहुँचे हैं यह बताने के लिए 'मैं यहाँ हूँ'।",
    journeySpeed: (kmh) => `रफ़्तार: ${kmh} किमी/घं`,
    journeyEtaLive: (time) => `ETA (लाइव): ${time}`, journeyEtaScheduled: (time) => `ETA (शेड्यूल): ${time}`,
    railOneCta: "🎟️ RailONE ऐप से टिकट बुक करें (टिकट बुक करें)",
    railOneNote: "अनरिज़र्व्ड टिकट, पास और प्लेटफॉर्म टिकट सीधे RailONE पर बुक करें - इसने पुराने UTS ऐप की जगह ले ली है।",
    railOneGuideLink: "ATVM QR और RailONE गाइड",
    railOneGuideText: "स्टेशन के ATVM/गेट स्कैनर पर या ATVM काउंटर पर RailONE ऐप का QR टिकट दिखाएं और बिना कागज़ के सफर करें - टिकट खिड़की पर लाइन लगाने की ज़रूरत नहीं।",
    stationInfoLink: "🚉 स्टेशन जानकारी और टिकट",
    stationInfoHint: "नीचे किसी स्टेशन को खोजें या टैप करें - एग्ज़िट/ब्रिज गाइड, प्लेटफॉर्म टिप्स और टिकट बुकिंग लिंक यहीं मिलेगा।",
    needTicketHeading: "टिकट चाहिए?",
    narrowPlatformWarning: "⚠️ संकरा प्लेटफॉर्म - खासकर पीक आवर्स में सावधानी बरतें।",
    exitGuideTitle: "निकास और पुल गाइड", westExitLabel: "वेस्ट एग्जिट (पश्चिम)", eastExitLabel: "ईस्ट एग्जिट (पूर्व)", fobLabel: "FOB / पुल",
    exitGuideEmpty: "इस स्टेशन के लिए अभी जानकारी नहीं मिली - सबसे पहले आप बताएं!",
    exitGuideReportLink: "एग्जिट/पुल जानकारी भेजें", exitGuideReportTitle: "एग्जिट और पुल जानकारी भेजें",
    exitGuideWestPlaceholder: "वेस्ट एग्जिट के पास रोड, मार्केट, ऑटो/टैक्सी स्टैंड",
    exitGuideEastPlaceholder: "ईस्ट एग्जिट के पास रोड, लैंडमार्क",
    exitGuideFobPlaceholder: "किस FOB पर लिफ्ट/एस्केलेटर है, वह किन प्लेटफॉर्म को जोड़ता है",
    swapStations: "🔄 अदला-बदली", interchangeSwitchTo: (line) => `${line} पर बदलें`,
    crowdCheckinTitle: "अभी आपकी ट्रेन में कितनी भीड़ है?",
    crowdSeated: "🟢 बैठने की जगह / आराम से", crowdStanding: "🟡 खड़े होकर / मध्यम", crowdPacked: "🔴 पूरी तरह भरी हुई",
    crowdCheckinUpdated: (level, mins, count) => `🚆 लाइव भीड़: ${level} (${mins} मिनट पहले ${count} यात्रियों ने बताया)`,
    doorOrientationNote: "प्लेटफॉर्म की साइड ट्रेन चलने की दिशा में मुंह होने पर बताई गई है 🚆",
    hudEngine: "आगे ⬆️ (इंजन)", hudBack: "पीछे ⬇️",
    compassEnable: "📱 मेरा कम्पास इस्तेमाल करें", compassFacingForward: (side) => `आपका मुंह इंजन की तरफ है - प्लेटफॉर्म आपकी ${side} तरफ है।`,
    compassFacingBack: (side) => `आपका मुंह इंजन से उलटा है - प्लेटफॉर्म आपकी ${side} तरफ है।`,
    compassUnavailable: "इस डिवाइस/ब्राउज़र पर कम्पास उपलब्ध नहीं है - नीचे दिया सामान्य संदर्भ देखें।",
    left: "बायीं", right: "दायीं",
    fastBadge: "⚡ फास्ट", slowBadge: "🐢 स्लो", acBadge: "❄️ AC", localBadge: "लोकल",
    slowOnlyAlert: (station, stop) => `⚠️ स्लो ट्रेन ज़रूरी है: ${station} स्लो-ओनली स्टेशन है - फास्ट ट्रेनें यहां नहीं रुकतीं! स्लो लोकल पकड़ें, या ${stop} पर बदलें।`,
    upDirection: "⬆️ अप (CSMT / चर्चगेट की तरफ)", downDirection: "⬇️ डाउन (उपनगरों की तरफ)",
    allDirections: "सभी",
    railOneGuideRadius: "आमतौर पर आप RailONE पर स्टेशन से लगभग 5 किमी के दायरे में अनरिज़र्व्ड टिकट बुक कर सकते हैं और ATVM/गेट स्कैनर पर ऐप के QR कोड से बिना कागज़ के सफर कर सकते हैं।",
    interchangeGuideTitle: "🔀 लाइन इंटरचेंज गाइड",
    interchangeCheckBoard: "निर्माण कार्य के चलते प्लेटफॉर्म नंबर बदल सकते हैं - हमेशा स्टेशन के लाइव डिस्प्ले बोर्ड पर देखें।",
    interchangeDadarNote: "वेस्टर्न रेलवे के प्लेटफॉर्म 1-7 हैं। सेंट्रल रेलवे के प्लेटफॉर्म दिसंबर 2023 में बदलकर 8-14 हो गए हैं (पहले 1-6 थे) - बोर्ड पर नया नंबर देखें।",
    branchJunctionNote: "यहां ट्रेनें कसारा/कर्जत साइड और CSMT साइड के लिए अलग होती हैं - कौन सा प्लेटफॉर्म मिलेगा यह दिशा और ट्रेन पैटर्न पर निर्भर करता है, और सटीक नंबर पर जानकारी स्रोत आपस में सहमत नहीं हैं। Station Map पर अप/डाउन फ़िल्टर इस्तेमाल करें, या लाइव बोर्ड देखें।",
    thaneFastSlowNote: "इस ऐप के अपने टाइमटेबल डेटा के अनुसार: फास्ट ट्रेनें आमतौर पर PF6 (CSMT की ओर) या PF5 (कल्याण की ओर) इस्तेमाल करती हैं। स्लो ट्रेनें आमतौर पर PF4 (CSMT की ओर) या PF2 (कल्याण की ओर) इस्तेमाल करती हैं, पर इनमें बदलाव ज्यादा होता है।",
    deboardBoardPf: (deboard, board) => `PF ${deboard} पर उतरें → PF ${board} पर चढ़ें।`,
    deboardPfAt: (pf) => `PF ${pf} पर उतरें।`,
    boardPfAt: (pf) => `PF ${pf} पर चढ़ें।`,
    thaneTransHarbourPf: "ट्रांस-हार्बर ट्रेनें आमतौर पर PF 9/10 इस्तेमाल करती हैं, जो स्टेशन के पूर्वी छोर पर है।",
    notificationApproaching: (station) => `${station} आने वाला है! उतरने की तैयारी करें।`,
    exitPressAgain: "बाहर जाने के लिए फिर से बैक दबाएं",
    qrScanButton: "📷 ATVM QR कोड स्कैन करें",
    qrScanPermissionDenied: "कैमरा परमिशन नहीं है - स्कैन करने के लिए फोन की सेटिंग्स में इसे चालू करें।",
    qrScanFailed: "स्कैन नहीं हो पाया - फिर कोशिश करें या सीधे RailONE ऐप में बुक करें।",
    qrScanResult: (value) => `स्कैन हुआ: ${value}`,
    whenHeading: "आप कब यात्रा कर रहे हैं?", whenToday: "आज", whenTomorrow: "कल", whenPickDate: "तारीख चुनें",
    timeNow: "अभी", timeAllDay: "पूरा दिन", timeEarly: "सुबह जल्दी (4-8 AM)", timeMorningPeak: "सुबह की भीड़ (8-11 AM)",
    timeAfternoon: "दोपहर (11 AM-5 PM)", timeEveningPeak: "शाम की भीड़ (5-9 PM)", timeLateNight: "देर रात (9 PM-2 AM)",
    whenChange: "🕐 बदलें", whenCustomTime: "अपना समय चुनें",
    firstMileHeading: (origin, station, km) => `🚶 पहला चरण: ${origin} &rarr; ${station} (${km} किमी)`,
    lastMileHeading: (station, dest, km) => `🏁 आखिरी चरण: ${station} &rarr; ${dest} (${km} किमी)`,
    directRouteHeading: (from, to) => `📍 सीधा लोकल रूट: ${from} &rarr; ${to}`,
    directRouteNote: (station, km) => `लोकल ट्रेन की ज़रूरत नहीं - दोनों जगहें ${station} स्टेशन के पास हैं (${km} किमी अलग)।`,
    modeWalk: "पैदल", modeAuto: "ऑटो-रिक्शा", modeTaxi: "टैक्सी (काली-पीली)",
    modeBikeTaxi: "बाइक टैक्सी (Rapido)", modeAppCab: "ऐप कैब (Ola/Uber)", minutesShort: "मिनट",
    estimatedFareNote: "दूरी के आधार पर अनुमानित किराया है, लाइव कोट नहीं - असली मीटर/सर्ज किराया अलग हो सकता है।",
    noAutoZoneNote: "दक्षिण मुंबई के इस हिस्से में ऑटो-रिक्शा की अनुमति नहीं है - बाकी विकल्प दिखाए जा रहे हैं।",
    noTaxiZoneNote: "काली-पीली टैक्सी मुंबई शहर से इतनी दूर नहीं चलती - इसके बजाय ऑटो-रिक्शा या ऐप कैब आज़माएं।",
    navigateGoogleMaps: "🗺️ गूगल मैप्स में नेविगेट करें",
    landmarkNear: (station, km) => `${station} से ~${km} किमी`,
    osmResultsNote: "🌍 OpenStreetMap से भी मिला:",
    osmSearching: "🌍 OpenStreetMap पर और नतीजे खोज रहे हैं...",
    chooseStationHeading: (landmark) => `${landmark} से कौन सा स्टेशन आसान है?`,
    smartAskLabel: "✨ या बस पूछें",
    smartAskPlaceholder: "टाइप करें या बोलें कि आप कहाँ जाना चाहते हैं...",
    smartAskChip1: "दादर कैसे जाएं?",
    smartAskChip2: "गेटवे ऑफ इंडिया → दादर",
    smartAskChip3: "मैं कुर्ला में हूं",
    searchAnyPlaceholder: "स्टेशन या लैंडमार्क टाइप करें, जैसे दादर या Gateway of India",
    themeLabels: { light: "थीम: वाइब्रेंट लाइट", dark: "थीम: AMOLED डार्क", sunlight: "थीम: आउटडोर सनलाइट" },
    dismiss: "बंद करें",
    voiceSearch: "आवाज़ से खोजें",
    voiceErrorDenied: "माइक की अनुमति नहीं मिली - ब्राउज़र सेटिंग में माइक्रोफ़ोन एक्सेस चालू करें।",
    voiceErrorNoSpeech: "कुछ सुनाई नहीं दिया - फिर से कोशिश करें।",
    voiceErrorNoMic: "इस डिवाइस पर कोई माइक्रोफ़ोन नहीं मिला।",
    voiceErrorNetwork: "आवाज़ से खोजने के लिए इंटरनेट कनेक्शन चाहिए।",
    voiceErrorGeneric: "आवाज़ से खोज काम नहीं कर पाई - टाइप करके देखें।",
    surakshaLink: "🛡️ परिवार व सुरक्षा चेक-इन",
    didYouKnowTitle: "🚆 मुंबई लोकल क्विज़",
    shareFactBtn: "शेयर करें",
    factCorrectLabel: "✅ सही जवाब!",
    factWrongLabel: "❌ गलत जवाब",
    lastTrainBanner: (time, mins) => `🚨 इस रूट पर आज रात की आखिरी ट्रेन: ${time} - ${mins} मिनट में रवाना होगी!`,
  },
  mr: {
    appTitle: "मुंबईकर यात्री", tagline: "मुंबई सबअर्बन लोकल ट्रेन आणि डोअर-टू-डोअर मार्गदर्शक",
    findTrainsCta: "ट्रेन्स शोधा", searchTabLabel: "शोधा", savedTabLabel: "सेव्ह्ड",
    homeFromLabel: "कुठून", homeToLabel: "कुठे",
    homeFromValue: "सध्याचे ठिकाण", homeFromSub: "तुमचं जवळचं स्टेशन शोधण्यासाठी टॅप करा",
    gpsAutoDetectedSub: "📍 GPS वरून शोधलं - बदलण्यासाठी टॅप करा",
    fromContextLabel: (name) => `कुठून: ${name}`, changeWord: "बदला",
    alreadyAtStationNote: "✅ तुम्ही आधीच या स्टेशनवर किंवा अगदी जवळ आहात - वाहनाची गरज नाही.",
    homeToValue: "तुम्हाला कुठे जायचं आहे?", homeToSub: "कोणतेही स्टेशन किंवा लँडमार्क शोधा",
    whereNow: "तुम्ही आत्ता कुठे आहात?", whereTo: "तुम्हाला कुठे जायचं आहे?",
    searchPlaceholder: "शोधण्यासाठी टाइप करा, उदा. दादर", noMatch: "कोणतेही स्टेशन सापडले नाही - स्पेलिंग तपासा.",
    interpretedQueryNote: (q) => `"${q}" साठी निकाल दाखवत आहोत`,
    prev: "« मागे", next: "पुढे »", nextTrain: "पुढची ट्रेन", fullRoute: "संपूर्ण मार्ग",
    alsoComing: "या सुद्धा येत आहेत:", newSearch: "नवीन शोध", searchAgain: "← पुन्हा शोधा",
    sameStation: "हे एकच स्टेशन दोनदा आहे.",
    noMore: (a, b) => `${a} ते ${b} साठी निवडलेल्या तारीख/वेळेच्या आसपास कोणतीही ट्रेन सापडली नाही. वेगळी तारीख किंवा वेळ वापरून पहा.`,
    noScheduleData: (s) => `${s} GPS/लोकेशन सर्चने ओळखले जाते, पण या अ‍ॅपमध्ये त्याच्या लाईनचा वेळापत्रक डेटा अजून नाही - त्यामुळे तिथून किंवा तिथपर्यंत प्रवास नियोजन उपलब्ध नाही.`,
    lineLabels: { western: "वेस्टर्न लाईन", central: "सेंट्रल लाईन", harbour: "हार्बर लाईन", uran: "उरण लाईन", transharbour: "ट्रान्स-हार्बर लाईन" },
    branchPanvel: "पनवेल ब्रांच", branchGoregaon: "गोरेगाव / वेस्टर्न ब्रांच", branchVashi: "वाशी ब्रांच",
    branchTransHarbourTrunk: "मुख्य लाईन (ठाणे ↔ तुर्भे)",
    branchCentralTrunk: "मुख्य लाईन (CSMT ↔ कल्याण)", branchKasara: "कसारा ब्रांच", branchKhopoli: "खोपोली ब्रांच",
    stationsCount: "स्टेशन्स",
    fare: "भाडे", ticket: "तिकीट", monthly: "मासिक पास", na: "उपलब्ध नाही", arrives: "पोहोचेल",
    inMinutes: (mins) => (mins <= 0 ? "⏱ आत्ताच सुटतेय" : `⏱ ${mins} मिनिटांत`),
    stationMap: "स्टेशन मॅप", backWord: "मागे",
    homeButton: "🏠 होम", exitJourneyConfirm: "सक्रिय जर्नीमधून बाहेर पडून होमवर जायचं? लाइव्ह अरायव्हल अलर्ट बंद होतील.",
    searchAnyStation: "कोणतेही स्टेशन शोधा (A ते B)", orPickLine: "🗺️ लाईन आणि रूट नकाशे",
    fareTicketInfo: "🎫 भाडे आणि तिकीट माहिती", networkMapLink: "🗺️ संपूर्ण नेटवर्क नकाशा",
    reportCrowdDelay: "👥 गर्दी / उशीर कळवा", reportChooserTitle: "तुम्हाला काय कळवायचं आहे?",
    helplineQuickTile: "🆘 रेल्वे हेल्पलाईन 139",
    yourRoutes: "तुमचे मार्ग", recentSearches: "अलीकडील शोध",
    saveRoute: "हा मार्ग सेव्ह करा", savedRoute: "सेव्ह झाले", removeFavorite: "काढा",
    savedHint: "★ सेव्ह झाले - होम स्क्रीनवर कधीही पहा.",
    noFavoritesYet: "कोणत्याही निकालाच्या वरच्या स्टारवर टॅप करून तो इथे सेव्ह करा - एका टॅपमध्ये अ‍ॅक्सेस.",
    installApp: "हे अ‍ॅप इंस्टॉल करा - होम स्क्रीनवरून एका टॅपमध्ये उघडेल, अ‍ॅप स्टोअरची गरज नाही",
    iosInstallHint: "iPhone वर: Share बटण दाबा, मग \"Add to Home Screen\" निवडा - पुढच्या वेळी एका टॅपमध्ये उघडेल, अ‍ॅप स्टोअरची गरज नाही.",
    disclaimerTitle: "सुरू करण्यापूर्वी",
    disclaimerBody: "मुंबईकर यात्री सार्वजनिकरीत्या उपलब्ध स्रोतांमधून गोळा केलेल्या मुंबई लोकल ट्रेनच्या वेळा दाखवतो. हे अधिकृत नाही, रिअल-टाइम नाही, आणि भारतीय रेल्वे, पश्चिम रेल्वे किंवा मध्य रेल्वेशी संलग्न नाही.\n\nट्रेनच्या वेळा सूचनेशिवाय बदलू शकतात - विशेषतः रविवारी आणि मेगा ब्लॉक दरम्यान. थेट विलंब, रद्द होणे आणि मेगा ब्लॉक अपडेट्ससाठी कृपया पश्चिम रेल्वे / मध्य रेल्वेचे अधिकृत Twitter (X) खाते किंवा NTES अ‍ॅप पहा.\n\nहे अ‍ॅप फक्त जलद संदर्भासाठी वापरा. महत्त्वाच्या प्रवासासाठी अधिकृत स्रोताकडून खात्री करा. पुढे गेल्यास, तुम्ही मान्य करता की मुंबईकर यात्री \"जसे आहे तसे\" दिले आहे, त्याच्या अचूकतेची कोणतीही हमी नाही, आणि यावर विसंबून झालेल्या कोणत्याही नुकसान, विलंब किंवा गैरसोयीसाठी ते जबाबदार नाही.",
    disclaimerAgree: "मला समजले आणि मी सहमत आहे",
    disclaimerLink: "अस्वीकरण",
    reportIssue: "समस्या कळवा", reportWhat: "काय समस्या आहे?", reportWhere: "स्टेशन की ट्रेन?",
    reportStation: "एक स्टेशन", reportTrain: "विशिष्ट ट्रेन नंबर", reportTrainPrompt: "ट्रेन नंबर",
    reportTrainPlaceholder: "उदा. 93005", reportNote: "छोटी नोंद जोडा", reportNotePlaceholder: "काय घडत आहे?",
    reportNext: "पुढे", reportConfirm: "रिपोर्ट कन्फर्म करा", reportSubmit: "सबमिट करा", reportCancel: "रद्द करा",
    reportThanks: "धन्यवाद - कळवले. यामुळे इतर प्रवाश्यांना मदत होईल.", reportFailed: "आता रिपोर्ट सबमिट होऊ शकली नाही - तुमचे कनेक्शन तपासा आणि पुन्हा प्रयत्न करा.",
    reportBack: "मागे", reportTypes: { delay: "विलंब", cancelled: "रद्द", platform_change: "प्लॅटफॉर्म बदलले", other: "इतर" },
    reportCrowding: "गर्दीबद्दल कळवा", crowdHow: "किती गर्दी आहे?",
    doorWhich: "दरवाजे कोणत्या बाजूला उघडतात?", doorLeft: "डावीकडे", doorRight: "उजवीकडे", doorBoth: "दोन्ही बाजूंनी", reportDoorsFor: "दरवाजाची माहिती द्या",
    onlineLabel: "ऑनलाइन", offlineActive: "ऑफलाइन मोड - सेव्ह केलेला डेटा दाखवत आहे",
    nextDayNote: "या तारखेला निवडलेल्या वेळेनंतर कोणतीही ट्रेन नाही - त्याऐवजी पुढील उपलब्ध दिवसाच्या पहिल्या ट्रेन्स दाखवत आहोत:",
    filterFallbackNote: (label) => `या मार्गावर सध्या कोणतीही ${label} ट्रेन सापडली नाही - त्याऐवजी सर्व ट्रेन्स दाखवत आहोत.`,
    filterAllLocals: "सर्व लोकल", filterFastOnly: "फास्ट ओन्ली ⚡", filterAcLocal: "AC लोकल ❄️",
    liveAlerts: "अलर्ट आणि ब्लॉक बातम्या", allNormal: "ℹ️ इथे कोणताही अलर्ट नाही. उशिरासाठी स्टेशनवरील बोर्ड पहा.",
    disruptionAlert: "⚠️ ट्रेन अडथळा - तपशीलासाठी टॅप करा", lastUpdatedLabel: "शेवटचे अपडेट",
    lastCheckedLabel: "तपासले", alertsSourceNote: "ही यादी स्वतः तपासली जाते, आपोआप नाही - अडथळ्याची खात्री झाल्यावरच ती बदलते. \"तपासले\" दाखवते की अ‍ॅपने आत्ताच पाहिले की काही नवीन नाही.",
    refreshAlerts: "रिफ्रेश करा", emergencyContacts: "आपत्कालीन सेवा",
    emergencyIntro: "मानक राष्ट्रीय हेल्पलाईन - विशिष्ट स्टेशनसाठी नाहीत.",
    grpLabel: "रेल्वे पोलीस (GRP)", railwayHelpline: "रेल्वे हेल्पलाईन (चौकशी, सुरक्षा)",
    rpfSecurity: "RPF सुरक्षा", womenHelpline: "महिला हेल्पलाईन", ambulanceLabel: "रुग्णवाहिका",
    allEmergency: "अखिल भारतीय आपत्कालीन क्रमांक",
    coachGuideTitle: "कोच गाईड", car12: "12-डबे", car15: "15-डबे",
    coachCaption: "सहप्रवाशांनी नोंदवलेले - अधिकृत नाही. कृपया स्टेशन निर्देशकांशी पडताळणी करा.",
    coachFromEnd: "इथून मोजलेले:", coachNoData: "या लाईन/डबा संख्येसाठी अजून नोंद नाही - सर्वात आधी तुम्ही नोंदवा!",
    coachReportLink: "हा लेआउट नोंदवा", coachReportTitle: "कोच लेआउट नोंदवा",
    coachReportHint: "प्रत्येक डब्याचा प्रकार निवडा, पुढून मागे",
    gpsNearMe: "📍 माझं लोकेशन वापरा", gpsLocating: "तुमचं जवळचं स्टेशन शोधत आहोत...",
    gpsDenied: "लोकेशन अ‍ॅक्सेस बंद आहे. ब्राउझर/अ‍ॅप सेटिंग्जमध्ये चालू करा, किंवा स्टेशन स्वतः निवडा.",
    gpsUnavailable: "तुमचं लोकेशन मिळालं नाही. कृपया स्टेशन स्वतः निवडा.",
    gpsTimeout: "लोकेशन मिळायला खूप वेळ लागत आहे. कृपया स्टेशन स्वतः निवडा.",
    gpsInsecureOrigin: "लोकेशन फक्त सुरक्षित (https) पेजवर काम करते. कृपया स्टेशन स्वतः निवडा.",
    gpsExplain: "तुमचं जवळचं स्टेशन शोधण्यासाठी आम्ही लोकेशन अ‍ॅक्सेस मागू.",
    gpsStepsDesktop: "डेस्कटॉपवर: ब्राउझरच्या अ‍ॅड्रेस बारमधील लॉक/साइट-इन्फो आयकॉनवर क्लिक करा → साइट सेटिंग्ज → लोकेशन → अनुमती द्या → मग पेज रीलोड करा.",
    gpsStepsMobileBrowser: "मोबाइलवर: फोनच्या Quick Settings मध्ये लोकेशन चालू करा, मग ब्राउझरमध्ये साइट सेटिंग्ज → लोकेशन → अनुमती द्या, आणि रिफ्रेश करा.",
    gpsStepsNativeApp: "अ‍ॅपमध्ये: फोनची सेटिंग्ज → अ‍ॅप्स → Mumbaikar Yatri → परमिशन्स → लोकेशन → अनुमती द्या, आणि डिव्हाइसचं GPS चालू असल्याची खात्री करा.",
    gpsTooFar: (km) => `तुम्ही मुंबई लोकल स्टेशनजवळ दिसत नाही (जवळचं स्टेशन ${km} किमी दूर आहे).`,
    gpsFoundLabel: "📍 तुमचं ठिकाण",
    gpsResultHeading: "📍 जवळचं स्टेशन",
    gpsNearestNote: (station, km) => `${station} हे तुमचं सर्वात जवळचं स्टेशन आहे - ${km} किमी दूर`,
    gpsContinue: "पुढे जा", gpsPickManually: "स्वतः निवडा",
    alertOnArrival: "⏰ पोहोचल्यावर अलर्ट करा", alertStop: "⏰ अलर्ट बंद करा",
    alertWatching: (station) => `तुमचं लोकेशन बघत आहोत - ${station} जवळ आल्यावर अलर्ट करू.`,
    alertArriving: (station) => `🚨 ${station} जवळ येत आहे! उतरायची तयारी करा.`,
    dismissAlert: "ठीक आहे", alertLocationError: "तुमचं लोकेशन बघता आलं नाही. अलर्ट बंद केला.",
    startJourney: "🚀 प्रवास सुरू करा", stopJourney: "प्रवास मोड बंद करा", iAmHere: "मी इथे आहे",
    journeyStartHint: "या मार्गावर तुमची ट्रेन लाइव्ह ट्रॅक करते: वेगावर आधारित ईटीए, गर्दीचे अपडेट्स, आणि तुम्ही कोणत्या स्थानकावर पोहोचलात हे सांगण्यासाठी 'मी इथे आहे'.",
    journeySpeed: (kmh) => `वेग: ${kmh} किमी/ता`,
    journeyEtaLive: (time) => `ETA (लाइव्ह): ${time}`, journeyEtaScheduled: (time) => `ETA (वेळापत्रक): ${time}`,
    railOneCta: "🎟️ RailONE अ‍ॅपवरून तिकीट बुक करा (टिकट बुक करें)",
    railOneNote: "अनरिझर्व्ह्ड तिकीट, पास आणि प्लॅटफॉर्म तिकीट थेट RailONE वर बुक करा - याने जुन्या UTS अ‍ॅपची जागा घेतली आहे.",
    railOneGuideLink: "ATVM QR आणि RailONE गाइड",
    railOneGuideText: "स्टेशनच्या ATVM/गेट स्कॅनरवर किंवा ATVM काउंटरवर RailONE अ‍ॅपचा QR तिकीट दाखवा आणि विनाकागद प्रवास करा - तिकीट खिडकीवर रांगेची गरज नाही.",
    stationInfoLink: "🚉 स्टेशन माहिती आणि तिकीट",
    stationInfoHint: "खाली एखादे स्टेशन शोधा किंवा टॅप करा - एक्झिट/पूल गाइड, प्लॅटफॉर्म टिप्स आणि तिकीट बुकिंग लिंक इथे मिळेल.",
    needTicketHeading: "तिकीट हवंय?",
    narrowPlatformWarning: "⚠️ अरुंद प्लॅटफॉर्म - विशेषतः गर्दीच्या वेळी काळजी घ्या.",
    exitGuideTitle: "एक्झिट आणि पूल गाइड", westExitLabel: "वेस्ट एक्झिट (पश्चिम)", eastExitLabel: "ईस्ट एक्झिट (पूर्व)", fobLabel: "FOB / पूल",
    exitGuideEmpty: "या स्टेशनसाठी अजून माहिती नाही - सर्वप्रथम तुम्ही सांगा!",
    exitGuideReportLink: "एक्झिट/पूल माहिती पाठवा", exitGuideReportTitle: "एक्झिट आणि पूल माहिती पाठवा",
    exitGuideWestPlaceholder: "वेस्ट एक्झिटजवळ रस्ते, मार्केट, ऑटो/टॅक्सी स्टँड",
    exitGuideEastPlaceholder: "ईस्ट एक्झिटजवळ रस्ते, लँडमार्क",
    exitGuideFobPlaceholder: "कोणत्या FOB वर लिफ्ट/एस्केलेटर आहे, तो कोणते प्लॅटफॉर्म जोडतो",
    swapStations: "🔄 अदलाबदल", interchangeSwitchTo: (line) => `${line} वर बदला`,
    crowdCheckinTitle: "सध्या तुमच्या ट्रेनमध्ये किती गर्दी आहे?",
    crowdSeated: "🟢 बसायला जागा / सोपे", crowdStanding: "🟡 उभे राहून / मध्यम", crowdPacked: "🔴 पूर्ण भरलेली",
    crowdCheckinUpdated: (level, mins, count) => `🚆 लाइव्ह गर्दी: ${level} (${mins} मिनिटांपूर्वी ${count} प्रवाशांनी सांगितले)`,
    doorOrientationNote: "प्लॅटफॉर्मची बाजू ट्रेन चालण्याच्या दिशेने तोंड केल्यावर दिली आहे 🚆",
    hudEngine: "पुढे ⬆️ (इंजिन)", hudBack: "मागे ⬇️",
    compassEnable: "📱 माझा कंपास वापरा", compassFacingForward: (side) => `तुमचे तोंड इंजिनकडे आहे - प्लॅटफॉर्म तुमच्या ${side} बाजूला आहे.`,
    compassFacingBack: (side) => `तुमचे तोंड इंजिनच्या उलट आहे - प्लॅटफॉर्म तुमच्या ${side} बाजूला आहे.`,
    compassUnavailable: "या डिव्हाइस/ब्राउझरवर कंपास उपलब्ध नाही - खाली दिलेला नेहमीचा संदर्भ पाहा.",
    left: "डावी", right: "उजवी",
    fastBadge: "⚡ फास्ट", slowBadge: "🐢 स्लो", acBadge: "❄️ AC", localBadge: "लोकल",
    slowOnlyAlert: (station, stop) => `⚠️ स्लो ट्रेन आवश्यक: ${station} हे स्लो-ओन्ली स्टेशन आहे - फास्ट ट्रेन इथे थांबत नाहीत! स्लो लोकल पकडा, किंवा ${stop} येथे बदला.`,
    upDirection: "⬆️ अप (CSMT / चर्चगेटकडे)", downDirection: "⬇️ डाउन (उपनगराकडे)",
    allDirections: "सर्व",
    railOneGuideRadius: "साधारणपणे तुम्ही RailONE वर स्टेशनपासून सुमारे 5 किमीच्या परिसरात अनरिझर्व्ह्ड तिकीट बुक करू शकता आणि ATVM/गेट स्कॅनरवर अ‍ॅपच्या QR कोडने विनाकागद प्रवास करू शकता.",
    interchangeGuideTitle: "🔀 लाइन इंटरचेंज गाइड",
    interchangeCheckBoard: "बांधकामामुळे प्लॅटफॉर्म क्रमांक बदलू शकतात - नेहमी स्टेशनच्या लाइव्ह डिस्प्ले बोर्डवर पाहा.",
    interchangeDadarNote: "वेस्टर्न रेल्वेचे प्लॅटफॉर्म 1-7 आहेत. सेंट्रल रेल्वेचे प्लॅटफॉर्म डिसेंबर 2023 मध्ये बदलून 8-14 झाले (आधी 1-6 होते) - बोर्डवर नवा क्रमांक पाहा.",
    branchJunctionNote: "इथे गाड्या कसारा/कर्जत बाजूसाठी आणि CSMT बाजूसाठी वेगळ्या होतात - कोणता प्लॅटफॉर्म मिळेल हे दिशा आणि गाडीच्या प्रकारावर अवलंबून असते, आणि नेमक्या क्रमांकाबाबत स्रोत एकमत नाहीत. Station Map वरील अप/डाउन फिल्टर वापरा, किंवा लाइव्ह बोर्ड पाहा.",
    thaneFastSlowNote: "या अॅपच्या स्वतःच्या टाइमटेबल डेटावरून: फास्ट गाड्या सहसा PF6 (CSMT कडे) किंवा PF5 (कल्याणकडे) वापरतात. स्लो गाड्या सहसा PF4 (CSMT कडे) किंवा PF2 (कल्याणकडे) वापरतात, पण त्यात जास्त बदल होतो.",
    deboardBoardPf: (deboard, board) => `PF ${deboard} वर उतरा → PF ${board} वर चढा.`,
    deboardPfAt: (pf) => `PF ${pf} वर उतरा.`,
    boardPfAt: (pf) => `PF ${pf} वर चढा.`,
    thaneTransHarbourPf: "ट्रान्स-हार्बर गाड्या सहसा PF 9/10 वापरतात, जे स्टेशनच्या पूर्व टोकाला आहे.",
    notificationApproaching: (station) => `${station} जवळ येत आहे! उतरण्याची तयारी करा.`,
    exitPressAgain: "बाहेर पडण्यासाठी पुन्हा बॅक दाबा",
    qrScanButton: "📷 ATVM QR कोड स्कॅन करा",
    qrScanPermissionDenied: "कॅमेरा परवानगी नाही - स्कॅन करण्यासाठी फोनच्या सेटिंग्जमध्ये ती सुरू करा.",
    qrScanFailed: "स्कॅन होऊ शकले नाही - पुन्हा प्रयत्न करा किंवा थेट RailONE अॅपमध्ये बुक करा.",
    qrScanResult: (value) => `स्कॅन झाले: ${value}`,
    whenHeading: "तुम्ही कधी प्रवास करत आहात?", whenToday: "आज", whenTomorrow: "उद्या", whenPickDate: "तारीख निवडा",
    timeNow: "आत्ता", timeAllDay: "संपूर्ण दिवस", timeEarly: "पहाटे (4-8 AM)", timeMorningPeak: "सकाळची गर्दी (8-11 AM)",
    timeAfternoon: "दुपार (11 AM-5 PM)", timeEveningPeak: "संध्याकाळची गर्दी (5-9 PM)", timeLateNight: "उशिरा रात्री (9 PM-2 AM)",
    whenChange: "🕐 बदला", whenCustomTime: "स्वतःची वेळ निवडा",
    firstMileHeading: (origin, station, km) => `🚶 पहिला टप्पा: ${origin} &rarr; ${station} (${km} किमी)`,
    lastMileHeading: (station, dest, km) => `🏁 शेवटचा टप्पा: ${station} &rarr; ${dest} (${km} किमी)`,
    directRouteHeading: (from, to) => `📍 थेट लोकल मार्ग: ${from} &rarr; ${to}`,
    directRouteNote: (station, km) => `लोकल ट्रेनची गरज नाही - दोन्ही ठिकाणं ${station} स्टेशनजवळ आहेत (${km} किमी अंतर).`,
    modeWalk: "चालत", modeAuto: "ऑटो-रिक्षा", modeTaxi: "टॅक्सी (काळी-पिवळी)",
    modeBikeTaxi: "बाईक टॅक्सी (Rapido)", modeAppCab: "अ‍ॅप कॅब (Ola/Uber)", minutesShort: "मिनिटे",
    estimatedFareNote: "अंतरावर आधारित अंदाजित भाडे आहे, लाइव्ह कोट नाही - प्रत्यक्ष मीटर/सर्ज भाडे वेगळे असू शकते.",
    noAutoZoneNote: "दक्षिण मुंबईच्या या भागात ऑटो-रिक्षाला परवानगी नाही - इतर पर्याय दाखवत आहोत.",
    noTaxiZoneNote: "काळी-पिवळी टॅक्सी मुंबई शहराच्या इतक्या बाहेर चालत नाही - त्याऐवजी ऑटो-रिक्षा किंवा अ‍ॅप कॅब वापरा.",
    navigateGoogleMaps: "🗺️ गुगल मॅप्समध्ये नेव्हिगेट करा",
    landmarkNear: (station, km) => `${station} पासून ~${km} किमी`,
    osmResultsNote: "🌍 OpenStreetMap वरही सापडले:",
    osmSearching: "🌍 OpenStreetMap वर आणखी निकाल शोधत आहोत...",
    chooseStationHeading: (landmark) => `${landmark} पासून कोणते स्टेशन सोपे आहे?`,
    smartAskLabel: "✨ किंवा फक्त विचारा",
    smartAskPlaceholder: "तुम्हाला कुठे जायचे आहे ते टाइप करा किंवा बोला...",
    smartAskChip1: "दादरला कसे जायचे?",
    smartAskChip2: "गेटवे ऑफ इंडिया → दादर",
    smartAskChip3: "मी कुर्ला येथे आहे",
    searchAnyPlaceholder: "स्टेशन किंवा लँडमार्क टाइप करा, उदा. दादर किंवा Gateway of India",
    themeLabels: { light: "थीम: व्हायब्रंट लाइट", dark: "थीम: AMOLED डार्क", sunlight: "थीम: आउटडोअर सनलाइट" },
    dismiss: "बंद करा",
    voiceSearch: "आवाजाने शोधा",
    voiceErrorDenied: "माइकची परवानगी नाकारली - ब्राउझर सेटिंगमध्ये मायक्रोफोन अ‍ॅक्सेस सुरू करा.",
    voiceErrorNoSpeech: "काही ऐकू आलं नाही - पुन्हा प्रयत्न करा.",
    voiceErrorNoMic: "या डिव्हाइसवर मायक्रोफोन सापडला नाही.",
    voiceErrorNetwork: "आवाजाने शोधण्यासाठी इंटरनेट कनेक्शन आवश्यक आहे.",
    voiceErrorGeneric: "आवाजाने शोध काम करत नाही - टाइप करून पहा.",
    surakshaLink: "🛡️ कुटुंब व सुरक्षा चेक-इन",
    didYouKnowTitle: "🚆 मुंबई लोकल क्विझ",
    shareFactBtn: "शेअर करा",
    factCorrectLabel: "✅ बरोबर!",
    factWrongLabel: "❌ चुकीचे उत्तर",
    lastTrainBanner: (time, mins) => `🚨 या मार्गावर आजच्या रात्रीची शेवटची ट्रेन: ${time} - ${mins} मिनिटांत सुटेल!`,
  },
};

export function displayName(englishName, lang) {
  if (lang === "en") return englishName;
  return (STATION_NAMES[englishName] && STATION_NAMES[englishName][lang]) || englishName;
}

// Reverse of STATION_NAMES - lets a Hindi/Marathi query typed in Devanagari
// (e.g. "दादर") resolve back to the canonical English station name used
// everywhere else in the app's data, without a separate translation table
// to keep in sync: it's built from the same translations already shown on
// screen, so it can never drift from what the UI itself displays.
const STATION_NAME_REVERSE = (() => {
  const map = {};
  for (const [en, byLang] of Object.entries(STATION_NAMES)) {
    for (const translated of Object.values(byLang)) {
      map[translated.toLowerCase()] = en;
    }
  }
  return map;
})();

const trainsCache = {};
let faresCache = null;
const orderedStationsCache = {};

async function loadFares() {
  // One combined file, not split per line: a cross-line pair (e.g.
  // Andheri-Thane) isn't in any single line's station set, so a per-line
  // split would never find it - found while wiring up the interchange
  // planner, which needs exactly these cross-line fares.
  if (faresCache) return faresCache;
  try {
    const res = await fetch("data/fares.json");
    faresCache = await res.json();
  } catch (e) {
    faresCache = {};
  }
  return faresCache;
}

// ---------- Live Alerts & Block News ----------
// Hand-edited data, not scraped - there's no live mega-block/disruption
// feed to pull from (checked). data/alerts.json's shape, for whoever edits
// it: { "lastUpdated": "<ISO timestamp>", "alerts": [ { "line": "western"
// | "central" | "harbour" | "uran", "message": { "en": "...", "hi": "...",
// "mr": "..." }, "active": true|false } ] }. Only "active": true entries
// show; flip to false (or delete) once a block is over instead of leaving
// stale alerts live. "en" is required in each message; hi/mr fall back to
// it if missing.
let lastAlertsData = null;
// Separate from alerts.json's own "lastUpdated" (which is when the curated
// list content last changed, often days-old when there's simply nothing to
// report) - this is when THIS device last successfully re-fetched it, so
// tapping Refresh always shows visible proof it actually ran.
let lastCheckedAt = null;

async function fetchAlertsData() {
  try {
    const res = await fetch("data/alerts.json");
    lastAlertsData = await res.json();
    lastCheckedAt = new Date().toISOString();
  } catch (e) { /* keep whatever was last loaded (or null on a first-ever offline load) */ }
  return lastAlertsData;
}

function activeAlerts(data) {
  return ((data && data.alerts) || []).filter((a) => a.active);
}

async function paintAlertsSlot() {
  const slot = document.getElementById("alerts-slot");
  if (!slot) return;
  await fetchAlertsData();
  const slotNow = document.getElementById("alerts-slot");
  if (!slotNow) return; // user navigated away while this was in flight
  const active = activeAlerts(lastAlertsData);
  if (active.length === 0) {
    slotNow.innerHTML = `<p class="sub all-normal">${t().allNormal}</p>`;
    return;
  }
  // Dismissal is keyed to the data's own lastUpdated timestamp, not just a
  // flat flag - so a dismissed ticker reappears automatically the moment
  // alerts.json is next edited (a new block/disruption), instead of
  // staying hidden for the rest of the browser session regardless of
  // what's actually active.
  const dismissKey = "mitra_ticker_dismissed_" + (lastAlertsData.lastUpdated || "");
  let dismissed = false;
  try { dismissed = sessionStorage.getItem(dismissKey) === "1"; } catch (e) { /* storage unavailable - never dismissed */ }
  if (dismissed) {
    slotNow.innerHTML = `<button class="alert-banner" id="alert-banner-btn">${t().disruptionAlert}</button>`;
    const btn = document.getElementById("alert-banner-btn");
    if (btn) btn.onclick = renderAlertsDetail;
    return;
  }
  const chips = active
    .map((a) => {
      const msg = (a.message && (a.message[state.lang] || a.message.en)) || "";
      return `<span class="ticker-chip line-${a.line}">⚠️ ${escapeHtml(msg)}</span>`;
    })
    .join("");
  slotNow.innerHTML = `<div class="ticker-bar" id="ticker-bar">
    <div class="ticker-track">${chips}${chips}</div>
    <button class="ticker-dismiss" id="ticker-dismiss" aria-label="${t().dismiss}">✕</button>
  </div>`;
  const bar = document.getElementById("ticker-bar");
  bar.onclick = (e) => { if (e.target.id !== "ticker-dismiss") renderAlertsDetail(); };
  document.getElementById("ticker-dismiss").onclick = (e) => {
    e.stopPropagation();
    try { sessionStorage.setItem(dismissKey, "1"); } catch (err) { /* storage unavailable - dismiss won't persist */ }
    paintAlertsSlot();
  };
}

function formatLastUpdated() {
  if (!lastAlertsData || !lastAlertsData.lastUpdated) return t().na;
  try {
    return new Date(lastAlertsData.lastUpdated).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
    });
  } catch (e) {
    return lastAlertsData.lastUpdated;
  }
}

function formatLastChecked() {
  if (!lastCheckedAt) return t().na;
  try {
    return new Date(lastCheckedAt).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
    });
  } catch (e) {
    return lastCheckedAt;
  }
}

function renderAlertsDetail() {
  const active = activeAlerts(lastAlertsData);
  const rows = active.length
    ? active.map((a) => `<div class="route-box"><strong>${(t().lineLabels && t().lineLabels[a.line]) || a.line}</strong><p class="sub" style="margin:4px 0 0">${escapeHtml((a.message && (a.message[state.lang] || a.message.en)) || "")}</p></div>`).join("")
    : `<p class="sub all-normal">${t().allNormal}</p>`;
  render(
    `<button class="back" id="back">${t().backWord}</button>
     <h2>${t().liveAlerts}</h2>
     ${rows}
     <p class="sub" style="margin-top:10px">${t().lastUpdatedLabel}: ${formatLastUpdated()}</p>
     <p class="sub">${t().lastCheckedLabel}: ${formatLastChecked()}</p>
     <p class="sub hint">${t().alertsSourceNote}</p>
     <button class="back" id="refresh-alerts">${t().refreshAlerts}</button>`,
    () => {
      document.getElementById("back").onclick = renderLinePicker;
      document.getElementById("refresh-alerts").onclick = async () => {
        await fetchAlertsData();
        renderAlertsDetail();
      };
    }
  );
}

// ---------- Emergency Contacts ----------
// Numbers are standard India-wide helplines, not station-specific (no
// source has genuine per-station emergency contacts) - verified against
// current government/official sources rather than used as first supplied,
// since a wrong number here is worse than a wrong train time:
// - GRP Mumbai Railway Police 1512 (Central/Western Railway's own
//   published telephone directories list this).
// - Rail Madad 139 (the integrated all-India railway helpline - enquiries,
//   security, medical - replaces the older separate numbers).
// - RPF security 182 (still active per government sources, kept as a
//   direct security-only alternate to 139).
// - Women's Helpline 181 (National Commission for Women's own official
//   number) - NOT the 1090 the feature request named, which multiple
//   sources show is Uttar Pradesh-specific, not Maharashtra/national.
// - Ambulance 108 (national ambulance service, used in Maharashtra).
// - 112 as the single all-India emergency fallback if unsure which to call.
function renderEmergencyContacts() {
  const calls = [
    { label: t().grpLabel, number: "1512" },
    { label: t().railwayHelpline, number: "139" },
    { label: t().rpfSecurity, number: "182" },
    { label: t().womenHelpline, number: "181" },
    { label: t().ambulanceLabel, number: "108" },
    { label: t().allEmergency, number: "112" },
  ];
  render(
    `<button class="back" id="back">${t().backWord}</button>
     <h2>${t().emergencyContacts}</h2>
     <p class="sub">${t().emergencyIntro}</p>
     <div class="btn-list">
       ${calls.map((c, i) => `<a class="btn emergency-btn" href="tel:${c.number}" id="call-${i}">\u{1F4DE} ${c.label}: ${c.number}</a>`).join("")}
     </div>`,
    () => { document.getElementById("back").onclick = renderLinePicker; }
  );
}

function getFare(fares, source, destination) {
  return fares[`${source}|${destination}`] || fares[`${destination}|${source}`] || null;
}

function matchesQuery(stationName, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (stationName.toLowerCase().includes(q)) return true;
  // also match through the same spelling aliases used for free-text search,
  // e.g. typing "nalla sopara" should find "Nalasopara"
  for (const [alias, real] of Object.entries(ALIASES)) {
    if (real === stationName && alias.includes(q)) return true;
  }
  // also match the Hindi/Marathi name directly, so typing in Devanagari works
  const names = STATION_NAMES[stationName];
  if (names && ((names.hi && names.hi.includes(query.trim())) || (names.mr && names.mr.includes(query.trim())))) {
    return true;
  }
  return false;
}

async function loadLine(line) {
  if (trainsCache[line]) return trainsCache[line];
  const res = await fetch(`data/${line}.json`);
  const trains = await res.json();
  trainsCache[line] = trains;
  return trains;
}

// Sourced from OpenStreetMap (ODbL) - a handful of small halts (e.g. two on
// the Uran line) aren't mapped there and are simply absent here rather than
// guessed, so "nearest station" just won't ever suggest them.
//
// A line can still have coordinates here without being in ALL_LINE_KEYS, for
// a station this app has no real timetable data for - GPS "nearest station"
// and the multimodal landmark search are the only features that can resolve
// such a station, since they only need coordinates (sourced from Wikipedia/
// Wikidata, cross-checked against a second source per station), not a
// fabricated schedule. It then won't appear in search, Station Info, or the
// journey planner until real timetable data backs it, the way Trans-Harbour
// did before its GTFS-sourced schedule (data/transharbour.json) was added.
let stationCoordsCache = null;
export async function loadStationCoords() {
  if (stationCoordsCache) return stationCoordsCache;
  const res = await fetch("data/station_coords.json");
  stationCoordsCache = await res.json();
  return stationCoordsCache;
}

export function flattenStationCoords(coordsByLine) {
  const map = {};
  for (const line of Object.keys(coordsByLine)) {
    for (const [name, c] of Object.entries(coordsByLine[line])) {
      if (!map[name]) map[name] = c;
    }
  }
  return map;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestStation(lat, lon, coordsMap) {
  let best = null, bestDist = Infinity;
  for (const [name, c] of Object.entries(coordsMap)) {
    const d = haversineMeters(lat, lon, c.lat, c.lon);
    if (d < bestDist) { bestDist = d; best = name; }
  }
  return best ? { name: best, meters: bestDist } : null;
}

// Several Mumbai landmarks genuinely sit between two lines (BKC between
// Bandra and Kurla, Gateway of India between CSMT and Churchgate) - the
// straight-line-nearest station isn't always the one with the shortest
// real door-to-door time. Returning the top few lets the caller offer a
// real comparison instead of silently committing to whichever is a few
// hundred metres closer as the crow flies.
export function findNearestStations(lat, lon, coordsMap, n = 2) {
  return Object.entries(coordsMap)
    .map(([name, c]) => ({ name, meters: haversineMeters(lat, lon, c.lat, c.lon) }))
    .sort((a, b) => a.meters - b.meters)
    .slice(0, n);
}

// ---------- Door-to-door landmarks (multimodal Pillar 2) ----------
// A deliberately small, hand-picked seed list of well-known real Mumbai/Navi
// Mumbai landmarks with best-effort coordinates (not the 150-entry
// OSM-backed gazetteer a full address autocomplete would need) - good
// enough to resolve "home station -> nearest-station-to-landmark" without
// claiming precision this app can't verify. Extend data/landmarks.json with
// the same {name, aliases, area, lat, lon} shape to add more.
let landmarksCache = null;
async function loadLandmarks() {
  if (landmarksCache) return landmarksCache;
  const res = await fetch("data/landmarks.json");
  landmarksCache = await res.json();
  return landmarksCache;
}

function matchesLandmarkQuery(landmark, query) {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (landmark.name.toLowerCase().includes(q)) return true;
  return (landmark.aliases || []).some((a) => a.toLowerCase().includes(q));
}

// ---------- Home-screen "Did you know?" fact of the day ----------
// A small, hand-verified set of real Mumbai suburban-railway facts only
// (nothing about Indian Railways in general) - rotates by day-of-year so
// every visitor on a given day sees the same fact, and it repeats once the
// list is exhausted. Extend data/facts.json ({en, hi, mr} per entry) to add
// more without touching this code.
let factsCache = null;
async function loadFacts() {
  if (factsCache) return factsCache;
  const res = await fetch("data/facts.json");
  factsCache = await res.json();
  return factsCache;
}

function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date - start;
  return Math.floor(diff / 86400000);
}

async function factOfDay() {
  const facts = await loadFacts();
  if (!facts.length) return null;
  const idx = dayOfYear(new Date()) % facts.length;
  return facts[idx];
}

// Remembers today's answer (by calendar date, device-local) so reopening the
// app later the same day shows the already-revealed result instead of asking
// the same question again - resets naturally the next day since the stored
// date stops matching.
const QUIZ_ANSWER_KEY = "mitra_quiz_answer";

function todayDateString() {
  return new Date().toDateString();
}

function loadTodaysQuizAnswer() {
  try {
    const raw = localStorage.getItem(QUIZ_ANSWER_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved.date !== todayDateString()) return null;
    return saved.chosenIndex;
  } catch (e) { return null; }
}

function saveTodaysQuizAnswer(chosenIndex) {
  try {
    localStorage.setItem(QUIZ_ANSWER_KEY, JSON.stringify({ date: todayDateString(), chosenIndex }));
  } catch (e) { /* storage unavailable - the answer just won't persist */ }
}

async function paintFactSlot() {
  const slot = document.getElementById("fact-slot");
  if (!slot) return;
  const fact = await factOfDay();
  const slotNow = document.getElementById("fact-slot");
  if (!slotNow || !fact) return; // user navigated away while this was in flight, or facts failed to load
  const savedAnswer = loadTodaysQuizAnswer();
  if (savedAnswer !== null) {
    renderFactCard(fact, savedAnswer);
    return;
  }
  const question = fact.q[state.lang] || fact.q.en;
  const options = fact.options[state.lang] || fact.options.en;
  slotNow.innerHTML = `<div class="fact-card">
    <p class="fact-card-title">${t().didYouKnowTitle}</p>
    <p class="fact-card-question">${escapeHtml(question)}</p>
    <div class="fact-card-options" id="fact-options">
      ${options.map((opt, i) => `<button class="fact-option" data-index="${i}">${escapeHtml(opt)}</button>`).join("")}
    </div>
  </div>`;
  document.querySelectorAll("#fact-options .fact-option").forEach((btn) => {
    btn.onclick = () => {
      const chosenIndex = Number(btn.getAttribute("data-index"));
      track("fact_quiz_answered", { correct: chosenIndex === fact.correct });
      saveTodaysQuizAnswer(chosenIndex);
      renderFactCard(fact, chosenIndex);
    };
  });
}

// Renders the revealed state (options locked in, correct/wrong highlighted,
// explanation shown) - used both right after answering and when reopening
// the app later the same day to a quiz already answered.
function renderFactCard(fact, chosenIndex) {
  const slotNow = document.getElementById("fact-slot");
  if (!slotNow) return;
  const question = fact.q[state.lang] || fact.q.en;
  const options = fact.options[state.lang] || fact.options.en;
  const isCorrect = chosenIndex === fact.correct;
  const text = fact[state.lang] || fact.en;
  slotNow.innerHTML = `<div class="fact-card">
    <p class="fact-card-title">${t().didYouKnowTitle}</p>
    <p class="fact-card-question">${escapeHtml(question)}</p>
    <div class="fact-card-options">
      ${options.map((opt, i) => {
        const cls = i === fact.correct ? "fact-option-correct" : i === chosenIndex ? "fact-option-wrong" : "";
        return `<button class="fact-option ${cls}" disabled>${escapeHtml(opt)}</button>`;
      }).join("")}
    </div>
    <p class="fact-card-result">${isCorrect ? t().factCorrectLabel : t().factWrongLabel}</p>
    <p class="fact-card-text">${escapeHtml(text)}</p>
    <button class="fact-card-share" id="fact-share-btn">📤 ${t().shareFactBtn}</button>
  </div>`;
  document.getElementById("fact-share-btn").onclick = async () => {
    track("fact_shared", {});
    const shareText = `${text}\n\n${t().appTitle} - https://mumbaikaryatri.com/`;
    if (navigator.share) {
      try { await navigator.share({ text: shareText }); } catch (e) { /* user cancelled the share sheet */ }
    } else if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareText);
        const btn = document.getElementById("fact-share-btn");
        if (btn) btn.textContent = "✅ " + t().shareFactBtn;
      } catch (e) { /* clipboard unavailable - nothing more we can do */ }
    }
  };
}

// ---------- Free keyless geocoding fallback (OpenStreetMap via Photon) ----------
// Anything not in data/landmarks.json falls through to this: a free, keyless
// lookup against Photon's public instance, bounded to the Mumbai Metropolitan
// Region so a same-named place elsewhere in India doesn't win. This is the
// one geocoding path this app has - there's no Google Places/Routes key to
// fall back to instead (see the "Intentionally not done" note on Google Maps
// integration), so a miss here just means no match, the same as any other
// unrecognised search today.
const GEOCODE_DEBOUNCE_MS = 400;
const MMR_BBOX = "72.75,18.85,73.25,19.45";
let geocodeDebounceTimer = null;
let geocodeState = { query: null, loading: false, matches: [] };

async function geocodeViaPhoton(query) {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&bbox=${MMR_BBOX}&limit=5`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data = await res.json();
  return (data.features || [])
    .filter((f) => f.geometry && Array.isArray(f.geometry.coordinates))
    .map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const props = f.properties || {};
      const area = props.district || props.suburb || props.city || props.state || "";
      return { name: props.name || query, area, lat, lon, aliases: [] };
    });
}

// First/last-mile mode estimates for the distance between a landmark/GPS
// point and the station actually used for the rail leg. These are all
// FORMULA-BASED ESTIMATES, not live quotes - never render one without the
// "estimated" framing. Auto/taxi constants are the MMR tariff revision
// effective 1 Sep 2026 (₹27/₹33 for the first 1.5 km, ₹18.22/₹21.90 per km
// after - via news coverage, since there's no free official tariff API);
// app-cab/bike-taxi have no published tariff at all (demand-based surge
// pricing), so those are wide ballpark ranges only.
const WALK_SPEED_KMH = 4.5;
const WALK_PATH_FACTOR = 1.2; // footpaths/shortcuts vs straight-line distance
const ROAD_DISTANCE_FACTOR = 1.35; // vehicle road distance vs straight-line distance
const AUTO_BASE_FARE = 27, AUTO_BASE_KM = 1.5, AUTO_PER_KM = 18.22;
const TAXI_BASE_FARE = 33, TAXI_BASE_KM = 1.5, TAXI_PER_KM = 21.90;

function roadKm(meters) { return (meters * ROAD_DISTANCE_FACTOR) / 1000; }

function meteredFare(km, baseFare, baseKm, perKm) {
  return km <= baseKm ? baseFare : Math.round(baseFare + (km - baseKm) * perKm);
}

function walkEstimate(meters) {
  const pathMeters = meters * WALK_PATH_FACTOR;
  const minutes = Math.round((pathMeters / 1000 / WALK_SPEED_KMH) * 60);
  return { minutes: Math.max(1, minutes), meters: Math.round(pathMeters) };
}

function autoFareEstimate(meters) {
  const km = roadKm(meters);
  return { fare: meteredFare(km, AUTO_BASE_FARE, AUTO_BASE_KM, AUTO_PER_KM), minutes: Math.max(2, Math.round((km / 18) * 60)) };
}

function taxiFareEstimate(meters) {
  const km = roadKm(meters);
  return { fare: meteredFare(km, TAXI_BASE_FARE, TAXI_BASE_KM, TAXI_PER_KM), minutes: Math.max(2, Math.round((km / 20) * 60)) };
}

function bikeTaxiFareEstimate(meters) {
  const km = roadKm(meters);
  return { low: Math.round(15 + km * 6), high: Math.round(25 + km * 9), minutes: Math.max(1, Math.round((km / 22) * 60)) };
}

function appCabFareEstimate(meters) {
  const km = roadKm(meters);
  return { low: Math.round(40 + km * 12), high: Math.round(60 + km * 18), minutes: Math.max(2, Math.round((km / 20) * 60)) };
}

// Auto-rickshaws are banned in Mumbai's southern "island city" (south of
// Bandra on the Western Line, south of Sion on Central/Harbour) - a real,
// long-standing MMR traffic rule, not a judgment call this app is making.
// Keyed by exact station name (the station actually used for the rail leg),
// not by raw GPS coordinates, since that's what multimodalLegHtml already
// has on hand and it's unambiguous either way.
const ISLAND_CITY_NO_AUTO_STATIONS = new Set([
  "Churchgate", "Marine Lines", "Charni Road", "Grant Road", "Mumbai Central",
  "Mahalakshmi", "Lower Parel", "Prabhadevi", "Dadar", "Matunga Road", "Matunga",
  "Mahim Junction", "Chhatrapati Shivaji Maharaj Terminus", "Masjid", "Sandhurst Road",
  "Byculla", "Chinchpokli", "Currey Road", "Parel", "Dockyard Road", "Reay Road",
  "Cotton Green", "Sewri", "Wadala Road", "GTB Nagar",
]);

// Kaali-Peeli (black-and-yellow meter) taxis are licensed within Brihanmumbai
// Municipal Corporation (BMC) limits - both the island city and the western/
// central suburbs - but not beyond them. BMC's own documented boundary
// stations are Dahisar (Western), Mulund (Central) and Mankhurd (Harbour);
// everything past those, plus all of Uran and Trans-Harbour (entirely in
// Navi Mumbai/Thane district), is outside it. Auto-rickshaws are NOT
// restricted here (the opposite of ISLAND_CITY_NO_AUTO_STATIONS above) -
// they're the normal mode in these areas.
const OUTSIDE_BMC_NO_TAXI_STATIONS = new Set([
  // Western line, past Dahisar (Vasai-Virar belt and beyond)
  "Mira Road", "Bhayandar", "Naigaon", "Vasai Road", "Nalasopara", "Virar",
  "Vaitarna", "Saphale", "Kelva Road", "Palghar", "Umroli", "Boisar",
  "Vangaon", "Dahanu Road",
  // Central line, past Mulund (Thane onwards, plus both branches)
  "Thane", "Kalwa", "Mumbra", "Diva", "Dombivli", "Kopar", "Thakurli", "Kalyan",
  "Shahad", "Ambivli", "Titwala", "Khadavli", "Vasind", "Asangaon", "Atgaon",
  "Thansit", "Khardi", "Oombermali", "Kasara",
  "Ulhasnagar", "Vithalwadi", "Ambarnath", "Badlapur", "Vangani", "Shelu",
  "Neral", "Bhivpuri Road", "Karjat", "Palasdhari", "Kelavli", "Dolavali",
  "Lowjee", "Khopoli",
  // Harbour line, past Mankhurd (Navi Mumbai)
  "Vashi", "Sanpada", "Juinagar", "Nerul", "Seawoods Darave", "CBD Belapur",
  "Kharghar", "Mansarovar", "Khandeshwar", "Panvel",
  // Uran line - entirely Navi Mumbai/Raigad
  "Bamandongri", "Dronagiri", "Gavhan", "Kharkopar", "Nhava Sheva",
  "Shemtikhar", "Targhar", "Uran",
  // Trans-Harbour line - entirely Navi Mumbai/Thane side
  "Digha Gaon", "Airoli", "Rabale", "Ghansoli", "Koparkhairane", "Turbhe",
]);

// Below this distance a commuter is effectively standing at the station
// already - showing a full Walk/Auto/Taxi/Bike/Cab options box for a ~5-min
// walk reads as noise, not help.
const NEAR_STATION_METERS = 400;

// A free, keyless deep link into Google Maps turn-by-turn navigation (just
// the public "dir" URL scheme - no Places/Routes API key or billing
// involved). The station end is passed as a text query rather than
// coordinates, since multimodalLegHtml only ever has the station's name
// on hand here, not its lat/lon - Google's own geocoding resolves
// "<Station> railway station, Mumbai" reliably enough for this to be a
// real navigation aid, not an exact-path guarantee.
function googleMapsDirUrl(point, stationName, kind) {
  const stationQuery = `${stationName} railway station, Mumbai`;
  const origin = kind === "first" ? `${point.lat},${point.lon}` : stationQuery;
  const destination = kind === "first" ? stationQuery : `${point.lat},${point.lon}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

function multimodalLegHtml(point, stationName, kind) {
  if (!point) return "";
  if (point.meters <= NEAR_STATION_METERS) {
    return `<p class="sub multimodal-note">${t().alreadyAtStationNote}</p>`;
  }
  const walk = walkEstimate(point.meters);
  const taxi = taxiFareEstimate(point.meters);
  const bike = bikeTaxiFareEstimate(point.meters);
  const appcab = appCabFareEstimate(point.meters);
  const noAuto = ISLAND_CITY_NO_AUTO_STATIONS.has(stationName);
  const auto = noAuto ? null : autoFareEstimate(point.meters);
  const noTaxi = OUTSIDE_BMC_NO_TAXI_STATIONS.has(stationName);
  const stationLabel = displayName(stationName, state.lang);
  const km = (point.meters / 1000).toFixed(2);
  const heading = kind === "first" ? t().firstMileHeading(point.name, stationLabel, km) : t().lastMileHeading(stationLabel, point.name, km);
  const row = (icon, label, minutes, costText) =>
    `<div class="route-row"><span>${icon} ${label}</span><span>${minutes} ${t().minutesShort} &middot; ${costText}</span></div>`;
  return `<p class="sub">${heading}</p>
     <div class="route-box">
       ${row("🚶", t().modeWalk, walk.minutes, `${walk.meters} m`)}
       ${auto ? row("🛺", t().modeAuto, auto.minutes, `~₹${auto.fare}`) : ""}
       ${noTaxi ? "" : row("🚕", t().modeTaxi, taxi.minutes, `~₹${taxi.fare}`)}
       ${row("🏍️", t().modeBikeTaxi, bike.minutes, `~₹${bike.low}-${bike.high}`)}
       ${row("🚗", t().modeAppCab, appcab.minutes, `~₹${appcab.low}-${appcab.high}`)}
     </div>
     ${noAuto ? `<p class="sub multimodal-note">${t().noAutoZoneNote}</p>` : ""}
     ${noTaxi ? `<p class="sub multimodal-note">${t().noTaxiZoneNote}</p>` : ""}
     <p class="sub multimodal-note">${t().estimatedFareNote}</p>
     <a class="btn navigate-maps-btn" href="${googleMapsDirUrl(point, stationName, kind)}" target="_blank" rel="noopener">${t().navigateGoogleMaps}</a>`;
}

// When origin and destination both resolve to the same nearest station but
// are genuinely far apart on the ground (e.g. a GPS fix near Targhar and a
// landmark search for "Navi Mumbai Airport" that also lands on Targhar) - a
// rail leg would be pointless, since both ends require their own walk/ride
// to or from that one station anyway. Skips straight to a point-to-point
// road estimate instead of running the usual first-mile/train/last-mile
// flow through a station neither point is actually close to the other via.
const DIRECT_ROUTE_MIN_METERS = 250;

function directRouteHtml(fromPoint, toPoint, stationName, meters) {
  const fromLabel = fromPoint ? fromPoint.name : displayName(stationName, state.lang);
  const toLabel = toPoint ? toPoint.name : displayName(stationName, state.lang);
  const walk = walkEstimate(meters);
  const taxi = taxiFareEstimate(meters);
  const bike = bikeTaxiFareEstimate(meters);
  const appcab = appCabFareEstimate(meters);
  const noAuto = ISLAND_CITY_NO_AUTO_STATIONS.has(stationName);
  const auto = noAuto ? null : autoFareEstimate(meters);
  const noTaxi = OUTSIDE_BMC_NO_TAXI_STATIONS.has(stationName);
  const km = (meters / 1000).toFixed(2);
  const row = (icon, label, minutes, costText) =>
    `<div class="route-row"><span>${icon} ${label}</span><span>${minutes} ${t().minutesShort} &middot; ${costText}</span></div>`;
  const originTxt = fromPoint ? `${fromPoint.lat},${fromPoint.lon}` : `${stationName} railway station, Mumbai`;
  const destTxt = toPoint ? `${toPoint.lat},${toPoint.lon}` : `${stationName} railway station, Mumbai`;
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originTxt)}&destination=${encodeURIComponent(destTxt)}&travelmode=driving`;
  return `<h2>${t().directRouteHeading(fromLabel, toLabel)}</h2>
     <p class="sub">${t().directRouteNote(displayName(stationName, state.lang), km)}</p>
     <div class="route-box">
       ${row("🚶", t().modeWalk, walk.minutes, `${walk.meters} m`)}
       ${auto ? row("🛺", t().modeAuto, auto.minutes, `~₹${auto.fare}`) : ""}
       ${noTaxi ? "" : row("🚕", t().modeTaxi, taxi.minutes, `~₹${taxi.fare}`)}
       ${row("🏍️", t().modeBikeTaxi, bike.minutes, `~₹${bike.low}-${bike.high}`)}
       ${row("🚗", t().modeAppCab, appcab.minutes, `~₹${appcab.low}-${appcab.high}`)}
     </div>
     ${noAuto ? `<p class="sub multimodal-note">${t().noAutoZoneNote}</p>` : ""}
     ${noTaxi ? `<p class="sub multimodal-note">${t().noTaxiZoneNote}</p>` : ""}
     <p class="sub multimodal-note">${t().estimatedFareNote}</p>
     <a class="btn navigate-maps-btn" href="${mapsUrl}" target="_blank" rel="noopener">${t().navigateGoogleMaps}</a>
     <button class="btn" id="restart">${t().newSearch}</button>`;
}

// Harbour and Central each fork into two branches that share one trunk, so
// a single flat station list (see orderedStations below) mixes stations
// from both branches with nothing to tell them apart - e.g. Harbour's
// Goregaon branch runs through Bandra/Khar Road/Santacruz/Vile Parle/
// Andheri/Jogeshwari, which reads as "wrong line" to anyone who doesn't
// already know Harbour has a second branch out there. These sets let the
// station picker insert a section label wherever the branch changes.
const HARBOUR_GOREGAON_BRANCH = new Set([
  "King's Circle", "Mahim Junction", "Bandra", "Khar Road", "Santacruz",
  "Vile Parle", "Andheri", "Jogeshwari", "Ram Mandir", "Goregaon",
]);

const CENTRAL_KASARA_BRANCH = new Set([
  "Shahad", "Ambivli", "Titwala", "Khadavli", "Vasind", "Asangaon",
  "Atgaon", "Thansit", "Khardi", "Oombermali", "Kasara",
]);

const CENTRAL_KHOPOLI_BRANCH = new Set([
  "Ulhasnagar", "Vithalwadi", "Ambarnath", "Badlapur", "Vangani", "Shelu",
  "Neral", "Bhivpuri Road", "Karjat", "Palasdhari", "Kelavli", "Dolavali",
  "Lowjee", "Khopoli",
]);

// Trans-Harbour forks the same way past Turbhe: a shared Thane-Turbhe trunk,
// a short Vashi branch, and a longer Panvel-bound branch (which also covers
// the Nerul-terminating pattern - Nerul is just an intermediate stop on the
// Panvel branch, not a third physical branch).
const TRANSHARBOUR_TRUNK = new Set([
  "Thane", "Digha Gaon", "Airoli", "Rabale", "Ghansoli", "Koparkhairane", "Turbhe",
]);
const TRANSHARBOUR_VASHI_BRANCH = new Set(["Sanpada", "Vashi"]);

function stationBranchKey(line, name) {
  if (line === "harbour") return HARBOUR_GOREGAON_BRANCH.has(name) ? "goregaon" : "panvel";
  if (line === "central") {
    if (CENTRAL_KASARA_BRANCH.has(name)) return "kasara";
    if (CENTRAL_KHOPOLI_BRANCH.has(name)) return "khopoli";
    return "trunk";
  }
  if (line === "transharbour") {
    if (TRANSHARBOUR_TRUNK.has(name)) return "trunk";
    return TRANSHARBOUR_VASHI_BRANCH.has(name) ? "vashi" : "panvel";
  }
  return null;
}

function branchLabelFor(line, key) {
  if (line === "harbour") return key === "goregaon" ? t().branchGoregaon : t().branchPanvel;
  if (line === "central") {
    if (key === "kasara") return t().branchKasara;
    if (key === "khopoli") return t().branchKhopoli;
    return t().branchCentralTrunk;
  }
  if (line === "transharbour") {
    if (key === "trunk") return t().branchTransHarbourTrunk;
    return key === "vashi" ? t().branchVashi : t().branchPanvel;
  }
  return null;
}

function allStations(trains) {
  const set = new Set();
  trains.forEach((t) => Object.keys(t.stops).forEach((s) => set.add(s)));
  return [...set].sort();
}

function orderedStations(line, trains) {
  if (line === "western") return WESTERN_ORDER;
  if (orderedStationsCache[line]) return orderedStationsCache[line];

  // Central/Harbour branch (e.g. Central splits at Kalyan into Khopoli and
  // Kasara directions) - a single train's stop list only covers one branch.
  // Greedily merge in other trains' unique stations, splicing each branch in
  // right after the last station it shares with what we've already built.
  const longest = trains.reduce((a, b) => (Object.keys(b.stops).length > Object.keys(a.stops).length ? b : a));
  let base = Object.keys(longest.stops);
  let covered = new Set(base);
  const all = allStations(trains);
  let remaining = all.filter((n) => !covered.has(n));

  while (remaining.length) {
    let bestNames = null;
    let bestNew = [];
    for (const t of trains) {
      const names = Object.keys(t.stops);
      const newOnes = names.filter((n) => remaining.includes(n));
      if (newOnes.length > bestNew.length) { bestNames = names; bestNew = newOnes; }
    }
    if (!bestNames) break; // safety valve - shouldn't happen

    let insertAfter = -1;
    for (let i = 0; i < bestNames.length; i++) {
      const idx = base.indexOf(bestNames[i]);
      if (idx !== -1) insertAfter = idx;
    }
    const insertPos = insertAfter === -1 ? base.length : insertAfter + 1;
    base = [...base.slice(0, insertPos), ...bestNew, ...base.slice(insertPos)];
    bestNew.forEach((n) => covered.add(n));
    remaining = remaining.filter((n) => !covered.has(n));
  }

  orderedStationsCache[line] = base;
  return base;
}

function stationCandidates(query, trains) {
  const q = query.trim().toLowerCase();
  if (!q) return { match: null, options: [] };
  if (ALIASES[q]) return { match: ALIASES[q], options: [] };
  const stations = allStations(trains);
  for (const name of stations) {
    if (name.toLowerCase() === q) return { match: name, options: [] };
  }
  const candidates = stations.filter((name) => name.toLowerCase().includes(q));
  if (candidates.length === 1) return { match: candidates[0], options: [] };
  if (candidates.length > 1) return { match: null, options: candidates };
  return { match: null, options: [] };
}

function nowHHMM() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const h = parts.find((p) => p.type === "hour").value;
  const m = parts.find((p) => p.type === "minute").value;
  return `${h}:${m}`;
}

// Minutes between "now" (IST) and a scheduled "HH:MM" - plain arithmetic on
// the published timetable, not a live GPS/position feed, so this can drift
// from reality exactly as much as the schedule itself can (a running-late
// train isn't reflected) - same honesty boundary as the rest of this app's
// schedule data. Only meaningful for a same-day "search for now" result,
// never shown for a custom date/time or a next-day fallback (see callers).
function minutesUntilDeparture(hhmm) {
  const toMins = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
  const diff = toMins(hhmm) - toMins(nowHHMM());
  return diff >= 0 ? diff : diff + 24 * 60;
}

// ---------- "When are you travelling" date/time selector ----------
// Mumbai's real timetable data already carries a per-train `days` array
// (0=Sun..6=Sat, see schedules.json), but until now the planner never read
// it - every train was treated as running every day of the week, so a
// commuter could be routed onto a Mon-Sat-only train on a Sunday. Fixing
// that requires knowing which real calendar weekday the search is for,
// which this block computes explicitly in IST rather than trusting the
// browser's own local time zone (a traveller checking this from outside
// India would otherwise get the wrong day).
function istTodayParts() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => +parts.find((p) => p.type === type).value;
  return { year: get("year"), month: get("month"), day: get("day") };
}

// Calendar-date-only arithmetic (no time-of-day), done in UTC purely as a
// neutral epoch for adding/subtracting whole days - this never represents
// an actual UTC moment, so it can't drift against IST.
function dowFromYMD(y, m, d) {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
function addDaysYMD(y, m, d, delta) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}
function ymdToDateInputValue(y, m, d) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const TIME_WINDOW_PRESETS = {
  allday: "00:00", early: "04:00", morningpeak: "08:00",
  afternoon: "11:00", eveningpeak: "17:00", latenight: "21:00",
};

// Translates the user's Today/Tomorrow/custom-date + Now/time-window/
// custom-time picks into what planJourney() actually needs: an absolute
// "HH:MM" search anchor plus the anchor date's day-of-week (0=Sun..6=Sat).
// Picking "Tomorrow" or a custom date with time mode still "now" falls
// back to "00:00" rather than today's clock time, since "now" has no
// meaning on a day that isn't today.
function searchAnchor() {
  const today = istTodayParts();
  let { year: y, month: m, day: d } = today;
  const dateMode = state.journeyDateMode || "today";
  if (dateMode === "tomorrow") {
    ({ year: y, month: m, day: d } = addDaysYMD(y, m, d, 1));
  } else if (dateMode === "custom" && state.journeyCustomDate) {
    const parts = state.journeyCustomDate.split("-").map(Number);
    [y, m, d] = parts;
  }
  const isToday = dateMode === "today";
  const baseDow = dowFromYMD(y, m, d);

  const timeMode = state.journeyTimeMode || "now";
  let after;
  if (timeMode === "custom" && state.journeyCustomTime) {
    after = state.journeyCustomTime;
  } else if (timeMode === "now" && isToday) {
    after = nowHHMM();
  } else if (TIME_WINDOW_PRESETS[timeMode]) {
    after = TIME_WINDOW_PRESETS[timeMode];
  } else {
    after = isToday ? nowHHMM() : "00:00";
  }

  // "Now" has no meaning once the date isn't today - for display purposes
  // (chip highlighting, summary label) treat that combination as "All Day"
  // instead, matching the "00:00" anchor it actually falls back to above.
  const effectiveTimeMode = timeMode === "now" && !isToday ? "allday" : timeMode;

  const dateObj = new Date(Date.UTC(y, m - 1, d));
  const dateLabel = isToday
    ? t().whenToday
    : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short" }).format(dateObj);
  const timeLabel = effectiveTimeMode === "custom" && state.journeyCustomTime
    ? state.journeyCustomTime
    : t()[TIME_WINDOW_LABEL_KEYS[effectiveTimeMode]] || t().timeNow;

  return { after, baseDow, dateLabel, timeLabel, isToday, dateMode, effectiveTimeMode, y, m, d };
}

const TIME_WINDOW_LABEL_KEYS = {
  now: "timeNow", allday: "timeAllDay", early: "timeEarly", morningpeak: "timeMorningPeak",
  afternoon: "timeAfternoon", eveningpeak: "timeEveningPeak", latenight: "timeLateNight",
};

function whenBarHtml(anchor) {
  const dateMode = anchor.dateMode;
  const dateInputVal = (() => {
    if (dateMode === "custom" && state.journeyCustomDate) return state.journeyCustomDate;
    return ymdToDateInputValue(anchor.y, anchor.m, anchor.d);
  })();
  const timeInputVal = state.journeyTimeMode === "custom" && state.journeyCustomTime ? state.journeyCustomTime : anchor.after;
  const chip = (active, id, label) => `<button type="button" class="chip${active ? " active" : ""}" id="${id}">${label}</button>`;
  return `<div class="when-bar">
    <button type="button" class="when-summary" id="when-toggle">🕐 ${anchor.dateLabel} &middot; ${anchor.timeLabel} <span class="when-caret">${whenPanelOpen ? "&#9652;" : "&#9662;"}</span></button>
    <div class="when-panel" id="when-panel"${whenPanelOpen ? "" : " hidden"}>
      <p class="sub when-label">${t().whenHeading}</p>
      <div class="when-row">
        ${chip(dateMode === "today", "when-date-today", t().whenToday)}
        ${chip(dateMode === "tomorrow", "when-date-tomorrow", t().whenTomorrow)}
        <input type="date" id="when-date-custom" class="when-date-input" value="${dateInputVal}" title="${t().whenPickDate}" />
      </div>
      <div class="when-row">
        ${dateMode === "today" ? chip(anchor.effectiveTimeMode === "now", "when-time-now", t().timeNow) : ""}
        ${chip(anchor.effectiveTimeMode === "allday", "when-time-allday", t().timeAllDay)}
        ${chip(anchor.effectiveTimeMode === "early", "when-time-early", t().timeEarly)}
        ${chip(anchor.effectiveTimeMode === "morningpeak", "when-time-morningpeak", t().timeMorningPeak)}
        ${chip(anchor.effectiveTimeMode === "afternoon", "when-time-afternoon", t().timeAfternoon)}
        ${chip(anchor.effectiveTimeMode === "eveningpeak", "when-time-eveningpeak", t().timeEveningPeak)}
        ${chip(anchor.effectiveTimeMode === "latenight", "when-time-latenight", t().timeLateNight)}
      </div>
      <div class="when-row">
        <label class="when-custom-time-label">${t().whenCustomTime}
          <input type="time" id="when-time-custom" class="when-time-input" value="${timeInputVal}" />
        </label>
      </div>
    </div>
  </div>`;
}

function wireWhenBar(onChange) {
  const byId = (id) => document.getElementById(id);
  const toggle = byId("when-toggle");
  if (toggle) toggle.onclick = () => { whenPanelOpen = !whenPanelOpen; onChange(); };

  const setDate = (mode) => { state.journeyDateMode = mode; state.journeyCustomDate = null; whenPanelOpen = true; onChange(); };
  if (byId("when-date-today")) byId("when-date-today").onclick = () => setDate("today");
  if (byId("when-date-tomorrow")) byId("when-date-tomorrow").onclick = () => setDate("tomorrow");
  if (byId("when-date-custom")) byId("when-date-custom").onchange = (e) => {
    if (!e.target.value) return;
    state.journeyDateMode = "custom";
    state.journeyCustomDate = e.target.value;
    whenPanelOpen = true;
    onChange();
  };

  const setTime = (mode) => { state.journeyTimeMode = mode; state.journeyCustomTime = null; whenPanelOpen = true; onChange(); };
  const timeChipIds = {
    "when-time-now": "now", "when-time-allday": "allday", "when-time-early": "early",
    "when-time-morningpeak": "morningpeak", "when-time-afternoon": "afternoon",
    "when-time-eveningpeak": "eveningpeak", "when-time-latenight": "latenight",
  };
  for (const [id, mode] of Object.entries(timeChipIds)) {
    if (byId(id)) byId(id).onclick = () => setTime(mode);
  }
  if (byId("when-time-custom")) byId("when-time-custom").onchange = (e) => {
    if (!e.target.value) return;
    state.journeyTimeMode = "custom";
    state.journeyCustomTime = e.target.value;
    whenPanelOpen = true;
    onChange();
  };
}

// ---------- A to B journey planner ----------
// Earliest-arrival search (time-expanded Dijkstra) over every train on
// every line at once, instead of the old approach of trying only the
// single next train on each leg and capping at 2 changes. That approach
// could strand a commuter on a real route: e.g. Churchgate -> Andheri
// (Western) -> Nerul (Harbour) -> Bamandongri (Uran) is a correct 2-change
// route, but the Harbour line's Andheri branch only has a handful of
// trains a day in this dataset with a multi-hour afternoon gap, so the old
// code would greedily lock in that gap instead of checking whether
// Churchgate -> Dadar (Western) -> Kurla (Central) -> Nerul (Harbour) ->
// Bamandongri (Uran) - a 3-change route the old code never even looked
// for - gets there sooner because Kurla's Harbour trains run every few
// minutes all day. Dijkstra naturally finds whichever actually arrives
// first, with however many changes that takes, on any line combination.
const CHANGE_BUFFER_MINUTES = 3;

function addMinutes(hhmm, minutes) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const hh = Math.floor((total % 1440) / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function hhmmToMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// A train's own stop times are plain clock-of-day strings with no date, so
// a late-night train that crosses midnight has later stops whose "HH:MM"
// is numerically SMALLER than earlier ones (e.g. boards at 23:55, next
// stop reads 00:02) - comparing those as strings or as plain
// minutes-since-midnight would make that next stop look earlier than the
// boarding time. Unwrapping each train's own stops once into a
// monotonically increasing minute count (adding 1440 every time the clock
// goes backwards) removes that ambiguity for every Dijkstra comparison
// below.
function unwrappedMinutes(train, names) {
  let acc = 0;
  let prevRaw = null;
  return names.map((name) => {
    const raw = hhmmToMinutes(train.stops[name]);
    if (prevRaw !== null && raw < prevRaw) acc += 1440;
    prevRaw = raw;
    return acc + raw;
  });
}

// station name -> every {line, train} that stops there, so a settled
// station's reachable trains are a single lookup instead of a scan of
// every train on every line.
function buildStationIndex(allTrainsByLine) {
  const index = new Map();
  for (const [line, trains] of Object.entries(allTrainsByLine)) {
    for (const train of trains) {
      for (const name of Object.keys(train.stops)) {
        if (!index.has(name)) index.set(name, []);
        index.get(name).push({ line, train });
      }
    }
  }
  return index;
}

function makeLeg(train, line, names, boardIdx, alightIdx) {
  const stops = train.stops;
  const platforms = train.platforms || {};
  return {
    line,
    train_id: train.train_id,
    type: train.type || "",
    direction: train.direction || "",
    depart: stops[names[boardIdx]],
    arrive: stops[names[alightIdx]],
    route: names.slice(boardIdx, alightIdx + 1).map((name) => [name, stops[name]]),
    board_platform: platforms[names[boardIdx]] || null,
    alight_platform: platforms[names[alightIdx]] || null,
  };
}

// One run finds the single itinerary that reaches `destination` soonest
// after `afterAbs`. Settling a station once (Dijkstra's usual "pop the
// smallest tentative time") is safe here because a train's arrival time at
// any later stop on its own route never depends on which earlier stop you
// boarded at - so once a station is settled, nothing still unsettled can
// ever beat it back to an improvement.
//
// `afterAbs` is already an absolute minute count, not a clock string -
// planJourney() owns converting to/from clock strings so that advancing
// past midnight across repeated calls (for the "also coming up"
// alternates) never loses track of which calendar day it's on, the same
// problem unwrappedMinutes() solves within a single train's own stops.
function earliestArrival(source, destination, stationIndex, afterAbs, baseDow) {
  if (!stationIndex.has(source) || !stationIndex.has(destination)) return null;

  const best = new Map();
  best.set(source, { time: afterAbs, legs: [], firstDepartAbs: null });
  const visited = new Set();

  for (;;) {
    let curStation = null;
    let curInfo = null;
    for (const [station, info] of best) {
      if (visited.has(station)) continue;
      if (!curInfo || info.time < curInfo.time) { curInfo = info; curStation = station; }
    }
    if (curStation === null) return null;
    visited.add(curStation);
    if (curStation === destination) return curInfo;

    const minBoard = curStation === source ? curInfo.time : curInfo.time + CHANGE_BUFFER_MINUTES;
    for (const { line, train } of stationIndex.get(curStation) || []) {
      const names = train._stopNames || (train._stopNames = Object.keys(train.stops));
      const unwrapped = train._unwrapped || (train._unwrapped = unwrappedMinutes(train, names));
      const boardIdx = names.indexOf(curStation);
      // Smallest board time, on whichever future day this train's stop at
      // curStation is reached, that still clears minBoard - 0 extra days
      // if today's run hasn't departed yet, +1 day if it already has, etc.
      // Just after midnight this can be -1: a train that set off before
      // midnight (say 23:50) and reaches curStation at 00:20 is still to come.
      const boardBase = unwrapped[boardIdx];
      let daysAhead = Math.ceil((minBoard - boardBase) / 1440);
      let boardAbs = boardBase + daysAhead * 1440;
      // Every train carries a real `days` array (0=Sun..6=Sat) saying which
      // calendar weekdays it actually runs - e.g. plenty of trains are
      // Mon-Sat only. If the day this board time falls on isn't one of
      // them, keep rolling forward a day at a time (capped at a week) until
      // landing on a day it does run, instead of silently routing the
      // commuter onto a train that won't be there.
      if (Array.isArray(train.days) && train.days.length < 7 && typeof baseDow === "number") {
        let guard = 0;
        while (guard < 8 && !train.days.includes((baseDow + Math.floor(boardAbs / 1440)) % 7)) {
          daysAhead++;
          boardAbs = boardBase + daysAhead * 1440;
          guard++;
        }
        if (guard >= 8) continue; // doesn't run on any day within the lookahead window
      }
      const firstDepartAbs = curInfo.legs.length === 0 ? boardAbs : curInfo.firstDepartAbs;
      for (let j = boardIdx + 1; j < names.length; j++) {
        const arriveAbs = boardAbs + (unwrapped[j] - boardBase);
        const stopName = names[j];
        const existing = best.get(stopName);
        if (existing && existing.time <= arriveAbs) continue;
        const leg = makeLeg(train, line, names, boardIdx, j);
        leg.runStartAbs = boardAbs - (boardBase - unwrapped[0]); // when this run left its first station
        best.set(stopName, { time: arriveAbs, legs: curInfo.legs.concat([leg]), firstDepartAbs });
      }
    }
  }
}

function toPlan(result) {
  const legs = result.legs;
  if (legs.length === 1) return { changes: 0, legs, line: legs[0].line };
  return {
    changes: legs.length - 1,
    legs,
    lines: legs.map((l) => l.line),
    interchanges: legs.slice(1).map((l) => l.route[0][0]),
  };
}

// Home-screen train-type preference ("fast"/"ac"/null for all). Implemented
// as a thin pre-filter on which trains planJourney() can even see, rather
// than a change to the planner itself - the tested pathfinding logic in
// earliestArrival() is completely untouched, it just runs over a smaller
// set of trains per line.
function trainsFilteredByType(allTrainsByLine, typeFilter) {
  if (!typeFilter) return allTrainsByLine;
  const wanted = typeFilter === "fast" ? "Fast" : "AC";
  const out = {};
  for (const [line, trains] of Object.entries(allTrainsByLine)) {
    out[line] = trains.filter((tr) => tr.type === wanted);
  }
  return out;
}

function planJourney(source, destination, allTrainsByLine, after, limit = 3, baseDow) {
  if (source === destination) return [];
  const stationIndex = buildStationIndex(allTrainsByLine);

  // Keyed by arrival time: several different departing trains often funnel
  // into the same downstream connection and land at the identical time, and
  // showing every one of those as a separate "alternate" just reads as
  // near-duplicate noise to a commuter - keep only the one that lets them
  // leave latest (least waiting) for each distinct arrival time.
  const byArrival = new Map();
  const seenRoute = new Set();
  let searchAbs = hhmmToMinutes(after);
  // Each run gives the best itinerary departing no earlier than
  // searchAbs; advancing past the one just found (rather than simply
  // asking for more results from the same run) is what surfaces genuinely
  // different later alternatives for the "also coming up" list. Staying
  // in absolute minutes for searchAbs itself (instead of round-tripping
  // through a clock string every iteration) is what lets this keep
  // advancing correctly past midnight instead of wrapping back to "early
  // this same day" on the next iteration.
  for (let i = 0; i < limit * 8 && byArrival.size < limit; i++) {
    const result = earliestArrival(source, destination, stationIndex, searchAbs, baseDow);
    if (!result || !result.legs.length) break;
    const plan = toPlan(result);
    const routeKey = plan.legs.map((l) => l.train_id).join(">");
    if (!seenRoute.has(routeKey)) {
      seenRoute.add(routeKey);
      const candidate = { plan, departAbs: result.firstDepartAbs, arriveAbs: result.time };
      const existing = byArrival.get(result.time);
      if (!existing || candidate.departAbs > existing.departAbs) {
        byArrival.set(result.time, candidate);
      }
    }
    const nextAbs = result.firstDepartAbs + 1;
    if (nextAbs <= searchAbs) break;
    searchAbs = nextAbs;
  }

  const found = [...byArrival.values()];
  found.sort((a, b) => {
    if (a.arriveAbs !== b.arriveAbs) return a.arriveAbs - b.arriveAbs;
    if (a.plan.changes !== b.plan.changes) return a.plan.changes - b.plan.changes;
    return a.departAbs - b.departAbs;
  });
  return found.slice(0, limit).map((f) => f.plan);
}

// The timetable's own quiet gap: the last trains of a night set off by 01:00
// and the first of the next morning at 02:30. A train belongs to "tonight" if
// it left its first station before this, even if it reaches you much later.
const NIGHT_ENDS_MINUTES = 120;

// Scans forward from now, one departure at a time (same advance-past-what-
// we-just-found technique planJourney uses), until the soonest way to get
// there needs a train that only starts the next morning. The last one found
// is the last departure that still gets you there tonight, including the
// connections and the trains that leave after midnight. Capped at 400
// iterations (comfortably above any real frequency).
function lastTrainTonight(source, destination, allTrainsByLine, baseDow, nowAbs) {
  if (source === destination) return null;
  const nightEnds = NIGHT_ENDS_MINUTES + (nowAbs < 180 ? 0 : 1440);
  const stationIndex = buildStationIndex(allTrainsByLine);
  let searchAbs = nowAbs;
  let last = null;
  for (let i = 0; i < 400; i++) {
    const result = earliestArrival(source, destination, stationIndex, searchAbs, baseDow);
    if (!result || !result.legs.length) break;
    if (result.legs.some((leg) => leg.runStartAbs >= nightEnds)) break;
    last = result;
    searchAbs = result.firstDepartAbs + 1;
  }
  return last;
}

// ---------- UI ----------

const ALL_LINE_KEYS = ["western", "central", "harbour", "uran", "transharbour"];
let allLinesLoaded = false;

// Station counts shown on the home-screen line capsules - counted from the
// unique stops across every train in each line's own data file, not guessed.
// Update these if a line's station data ever changes.
const LINE_STATION_COUNTS = { western: 37, central: 51, harbour: 35, uran: 11, transharbour: 17 };

const app = document.getElementById("app");
const state = {
  line: null, from: null, to: null, page: 0, trains: null, query: "", lang: "en", allTrainsByLine: {},
  map: null, report: null, crowd: null, door: null, coachReport: null,
  // "When are you travelling" - defaults reproduce the old always-use-"now" behavior exactly.
  journeyDateMode: "today", journeyCustomDate: null, journeyTimeMode: "now", journeyCustomTime: null,
  // Set only when state.from/to was resolved from a landmark or a raw GPS
  // fix rather than picked as a station directly - drives the first/last
  // mile cards in showResults(). { name, lat, lon, meters } - meters is the
  // straight-line distance to the station actually used for the rail leg.
  fromLandmark: null, toLandmark: null,
  // Home-screen quick filter: null (All Locals), "fast", or "ac". Applied in
  // showResults() as a pre-filter on candidate trains, with an automatic,
  // honest fallback to every train if the filtered network can't reach the
  // destination at all.
  homeTypeFilter: null,
  // Transient - reset on every reload, so a dismissed install bar can still
  // come back after a fresh app-open rather than being hidden forever.
  installBannerDismissed: false,
  // Set by runSmartQuery() when a free-text "Smart Ask" query resolved a
  // destination but not an origin - picked up by the GPS confirm screen so
  // it can jump straight to results instead of the manual "To" picker.
  smartAskPendingDest: null,
};
let whenPanelOpen = false;

let hasSavedLang = false;
try {
  const saved = localStorage.getItem("mitra_lang");
  if (saved && UI_STRINGS[saved]) { state.lang = saved; hasSavedLang = true; }
} catch (e) { /* localStorage unavailable - default to English */ }

function t() { return UI_STRINGS[state.lang]; }

// 3-mode manual theme switcher (Vibrant Light / AMOLED Dark / Outdoor
// Sunlight). Applied as a data-theme attribute on <html> so style.css's
// higher-specificity [data-theme] rules always win over the plain
// prefers-color-scheme fallback. No saved choice -> no attribute at all,
// so a first-time visitor keeps following their OS's light/dark setting
// exactly as before this feature existed.
const THEME_CYCLE = ["light", "dark", "sunlight"];
const THEME_ICONS = { light: "☀️", dark: "🌙", sunlight: "🔆" };
let currentTheme = null;
try {
  const savedTheme = localStorage.getItem("mitra_theme");
  if (THEME_CYCLE.includes(savedTheme)) currentTheme = savedTheme;
} catch (e) { /* localStorage unavailable - follow system preference */ }
if (currentTheme && typeof document !== "undefined") {
  document.documentElement.setAttribute("data-theme", currentTheme);
}

// Reflects real connectivity, not just "the shell loaded" - a service
// worker can serve app.js from cache even with zero signal, so this has to
// come from navigator.onLine/the online/offline events, not from whether
// render() ran at all.
let isOnline = typeof navigator === "undefined" || navigator.onLine;
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { isOnline = true; refreshTopBar(); });
  window.addEventListener("offline", () => { isOnline = false; refreshTopBar(); });
}

function topBarHtml() {
  const status = isOnline ? `🌐 ${t().onlineLabel}` : `🟢 ${t().offlineActive}`;
  const langs = [["en", "ENG"], ["mr", "मराठी"], ["hi", "हिंदी"]];
  const themeKey = currentTheme || "light";
  return `<div class="top-bar">
    <span class="status-pill">${status}</span>
    <button class="theme-toggle" id="theme-toggle" aria-label="${t().themeLabels[themeKey]}" title="${t().themeLabels[themeKey]}">${THEME_ICONS[themeKey]}</button>
    <span class="lang-switch">
      ${langs.map(([code, label]) => `<button data-lang="${code}" class="${state.lang === code ? "active" : ""}">${label}</button>`).join("")}
    </span>
    <button class="safety-pill" id="top-bar-safety" aria-label="${t().surakshaLink}" title="${t().surakshaLink}">🛡️</button>
    <button class="home-pill" id="top-bar-home" aria-label="${t().homeButton}">${t().homeButton}</button>
  </div>`;
}

function openSuraksha() {
  track("safety_checkin_opened", {});
  import("./suraksha-checkin.js").then((mod) => mod.openSurakshaHome());
}

// A single shared exit point for "take me back to the Home screen from
// wherever I am" - every inner screen still keeps its own contextual
// back button (going back exactly one step makes sense per-screen in a
// way a generic bar never could), but this is the one control guaranteed
// to exist everywhere, since topBarHtml() renders on every screen that
// doesn't opt out via {bar:false}. renderLinePicker() itself already
// stops any live journey/arrival alert and resets the in-progress
// search, so this only needs to gate that call behind a confirmation
// when a journey is actively running.
function goHome() {
  if (liveJourney.watchId != null && !confirm(t().exitJourneyConfirm)) return;
  renderLinePicker();
}

function wireTopBar() {
  document.querySelectorAll("#app .lang-switch button").forEach((b) => {
    b.onclick = () => {
      const code = b.getAttribute("data-lang");
      if (code === state.lang) return;
      state.lang = code;
      try { localStorage.setItem("mitra_lang", code); } catch (e) {}
      track("language_changed", { lang: code });
      renderLinePicker();
    };
  });
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) {
    themeBtn.onclick = () => {
      const curIdx = THEME_CYCLE.indexOf(currentTheme || "light");
      currentTheme = THEME_CYCLE[(curIdx + 1) % THEME_CYCLE.length];
      document.documentElement.setAttribute("data-theme", currentTheme);
      try { localStorage.setItem("mitra_theme", currentTheme); } catch (e) {}
      track("theme_changed", { theme: currentTheme });
      refreshTopBar();
    };
  }
  const homeBtn = document.getElementById("top-bar-home");
  if (homeBtn) homeBtn.onclick = () => { track("home_button_tapped"); goHome(); };
  const safetyBtn = document.getElementById("top-bar-safety");
  if (safetyBtn) safetyBtn.onclick = openSuraksha;
}

// Set by render() so a bare connectivity flip can redraw just the top bar
// without losing whatever screen/step the user is currently on.
let refreshTopBar = () => {};

export function render(html, onReady, opts) {
  const showBar = !opts || opts.bar !== false;
  app.innerHTML = (showBar ? topBarHtml() : "") + html;
  if (showBar) {
    wireTopBar();
    refreshTopBar = () => render(html, onReady, opts);
  }
  if (onReady) onReady();
}

const DISCLAIMER_KEY = "mitra_disclaimer_accepted";

function disclaimerParagraphs() {
  return t().disclaimerBody.split("\n\n").map((p) => `<p class="sub">${p}</p>`).join("");
}

function renderDisclaimerGate() {
  render(
    `<img class="hero-banner" src="icons/banner.jpg" alt="Mumbai local train" />
     <h1>${t().disclaimerTitle}</h1>
     ${disclaimerParagraphs()}
     <button class="btn btn-primary" id="agree">${t().disclaimerAgree}</button>`,
    () => {
      document.getElementById("agree").onclick = () => {
        try { localStorage.setItem(DISCLAIMER_KEY, new Date().toISOString()); } catch (e) {}
        track("disclaimer_accepted");
        // A language picked just now (see the boot-time branch below) won't
        // yet be reflected in the stale hasSavedLang snapshot, so check
        // localStorage directly rather than asking a second time.
        let langKnown = false;
        try { langKnown = !!localStorage.getItem("mitra_lang"); } catch (e) {}
        if (langKnown) renderLinePicker(); else renderLanguagePicker();
      };
    },
    { bar: false }
  );
}

function renderDisclaimerView(onBack) {
  render(
    `<h1>${t().disclaimerTitle}</h1>
     ${disclaimerParagraphs()}
     <button class="back" id="back">${t().backWord}</button>`,
    () => { document.getElementById("back").onclick = onBack; }
  );
}

function renderLanguagePicker(onChosen) {
  const proceed = onChosen || renderLinePicker;
  render(
    `<img class="hero-banner" src="icons/banner.jpg" alt="Mumbai local train" />
     <h1>Mumbaikar Yatri</h1>
     <p class="sub">Choose your language / अपनी भाषा चुनें / तुमची भाषा निवडा</p>
     <div class="btn-list" id="langs"></div>`,
    () => {
      const box = document.getElementById("langs");
      [["en", "English"], ["hi", "हिंदी"], ["mr", "मराठी"]].forEach(([code, label]) => {
        const b = document.createElement("button");
        b.className = "btn";
        b.textContent = label;
        b.onclick = () => {
          state.lang = code;
          try { localStorage.setItem("mitra_lang", code); } catch (e) {}
          proceed();
        };
        box.appendChild(b);
      });
    }
  );
}

// ---------- Saved routes (favorites + recent) ----------
// Per-device only, via localStorage - no backend, no sign-in, matches how
// the language preference is already remembered. Favorites are explicit
// (starred from a results screen); recent is automatic, capped at 5.
const FAVORITES_KEY = "mitra_favorites";
const RECENT_KEY = "mitra_recent";
const MAX_RECENT = 3;
const MAX_FAVORITES = 10;

function loadRouteList(key) {
  try {
    const raw = localStorage.getItem(key);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveRouteList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* storage unavailable - favorites just won't persist */ }
}

function isFavorite(from, to) {
  return loadRouteList(FAVORITES_KEY).some((r) => r.from === from && r.to === to);
}

function toggleFavorite(from, to) {
  const list = loadRouteList(FAVORITES_KEY);
  const idx = list.findIndex((r) => r.from === from && r.to === to);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.unshift({ from, to });
    track("route_saved", { from, to });
  }
  saveRouteList(FAVORITES_KEY, list.slice(0, MAX_FAVORITES));
}

function addRecent(from, to) {
  let list = loadRouteList(RECENT_KEY).filter((r) => !(r.from === from && r.to === to));
  list.unshift({ from, to });
  saveRouteList(RECENT_KEY, list.slice(0, MAX_RECENT));
}

async function goToSavedRoute(from, to) {
  // A saved/recent route can be on any line, and we don't know which until
  // we look - so make sure every line's data is loaded first, same as the
  // "search any station" flow does, or planJourney() finds nothing at all.
  if (!allLinesLoaded) {
    render(`<p class="sub">${t().nextTrain}...</p>`);
    await Promise.all(
      ALL_LINE_KEYS.filter((l) => !state.allTrainsByLine[l]).map(async (l) => {
        state.allTrainsByLine[l] = await loadLine(l);
      })
    );
    allLinesLoaded = true;
  }
  state.from = from;
  state.to = to;
  // Recent/favorite routes only ever remember plain station names, never a
  // landmark/GPS origin - clear any stale flag left over from an earlier,
  // unrelated multimodal search, or its first/last-mile card would wrongly
  // reappear here.
  state.fromLandmark = null;
  state.toLandmark = null;
  showResults();
}

function renderRouteRows(container, list, removable) {
  list.forEach((r) => {
    const row = document.createElement("div");
    row.className = "route-pair";
    const go = document.createElement("button");
    go.className = "btn";
    go.textContent = `${displayName(r.from, state.lang)} → ${displayName(r.to, state.lang)}`;
    go.onclick = () => goToSavedRoute(r.from, r.to);
    row.appendChild(go);
    if (removable) {
      const remove = document.createElement("button");
      remove.className = "remove-btn";
      remove.textContent = "✕";
      remove.setAttribute("aria-label", t().removeFavorite);
      remove.onclick = () => {
        toggleFavorite(r.from, r.to);
        renderLinePicker();
      };
      row.appendChild(remove);
    }
    container.appendChild(row);
  });
}

// Set once startGpsNearMe() (explicit tap) or tryAutoGps() (silent, only
// when permission was already granted in an earlier visit - see below) has
// actually resolved a real GPS fix to a real nearest station this session,
// so the home header's location pill stays a plain, honest "service area"
// label until then.
let lastKnownNearbyStation = null;

// Caches the one auto-GPS resolution for this app load, so returning to the
// home screen later in the same session (which always resets state.from to
// null - see renderLinePicker) can re-apply it without firing a fresh
// geolocation request every time.
let cachedAutoGpsOrigin = null;
let autoGpsAttempted = false;

// Silently pre-fills "From" with the nearest station on load, but only when
// the browser reports geolocation permission as already "granted" - i.e.
// the commuter said yes to location at some earlier point (in this app or
// generally for this site). It deliberately never calls getCurrentPosition()
// when permission is merely "prompt"/unknown, since that would silently ask
// for a permission grant the commuter never requested right now - manually
// tapping "From" (startGpsNearMe) remains the only way to trigger that.
async function tryAutoGps() {
  autoGpsAttempted = true;
  if (!("geolocation" in navigator) || !("permissions" in navigator)) return;
  let status;
  try {
    status = await navigator.permissions.query({ name: "geolocation" });
  } catch (e) {
    return; // Geolocation isn't a queryable permission name on this browser.
  }
  if (status.state !== "granted") return;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const coordsByLine = await loadStationCoords();
      const nearest = findNearestStation(pos.coords.latitude, pos.coords.longitude, flattenStationCoords(coordsByLine));
      if (!nearest || nearest.meters / 1000 > GPS_SANITY_KM) return;
      cachedAutoGpsOrigin = { name: nearest.name, meters: nearest.meters, lat: pos.coords.latitude, lon: pos.coords.longitude };
      lastKnownNearbyStation = nearest.name;
      // Only re-render if the commuter is still looking at the home screen -
      // this resolves in the background and may well land after they've
      // already moved on to picking a destination manually.
      if (document.getElementById("od-from")) renderLinePicker();
    },
    () => { /* Silent background attempt - a denial/timeout here shouldn't surface anything; manual "From" tap still works exactly as before. */ },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

function homeHeaderHtml() {
  const activeCount = activeAlerts(lastAlertsData).length;
  return `<div class="home-hero">
    <div class="app-header">
      <div class="app-header-left">
        <div class="app-icon-badge" aria-hidden="true">
          <svg viewBox="0 0 36 36" width="36" height="36">
            <rect width="36" height="18" fill="#f5c518"/>
            <rect y="18" width="36" height="18" fill="#9c1850"/>
            <rect x="6" y="9" width="24" height="12" rx="2" fill="#fff"/>
            <rect x="9" y="12" width="6" height="6" rx="1" fill="#1a5fb4"/>
            <rect x="21" y="12" width="6" height="6" rx="1" fill="#1a5fb4"/>
            <circle cx="12" cy="27" r="2.4" fill="#1a1a1a"/>
            <circle cx="24" cy="27" r="2.4" fill="#1a1a1a"/>
          </svg>
        </div>
        <div>
          <div class="app-header-title">${t().appTitle}</div>
          <div class="app-header-subtitle">${t().tagline}</div>
        </div>
      </div>
      <div class="app-header-right">
        <span class="app-location-pill">📍 ${lastKnownNearbyStation ? displayName(lastKnownNearbyStation, state.lang) : "Mumbai"}</span>
        <button class="app-bell-btn" id="home-bell" aria-label="${t().liveAlerts}">🔔${activeCount ? `<span class="app-bell-dot"></span>` : ""}</button>
      </div>
    </div>
    <div id="alerts-slot" class="sub"></div>
  </div>`;
}

function renderReportChooser() {
  render(
    `<h2>${t().reportChooserTitle}</h2>
     <div class="btn-list">
       <button class="btn" id="chooser-issue">${t().reportIssue}</button>
       <button class="btn" id="chooser-crowd">${t().reportCrowding}</button>
     </div>
     <button class="back" id="chooser-back" style="margin-top:12px">${t().backWord}</button>`,
    () => {
      document.getElementById("chooser-issue").onclick = startReportFlow;
      document.getElementById("chooser-crowd").onclick = startCrowdFlow;
      document.getElementById("chooser-back").onclick = renderLinePicker;
    }
  );
}

export function renderLinePicker() {
  stopArrivalAlert();
  stopLiveJourney();
  state.line = state.from = state.to = null;
  state.fromLandmark = null;
  if (cachedAutoGpsOrigin) {
    state.from = cachedAutoGpsOrigin.name;
    state.fromLandmark = { name: t().gpsFoundLabel, lat: cachedAutoGpsOrigin.lat, lon: cachedAutoGpsOrigin.lon, meters: cachedAutoGpsOrigin.meters };
  }
  const favorites = loadRouteList(FAVORITES_KEY);
  const recent = loadRouteList(RECENT_KEY).filter(
    (r) => !favorites.some((f) => f.from === r.from && f.to === r.to)
  );
  render(
    `${homeHeaderHtml()}
     ${!isStandaloneApp && deferredInstallPrompt && !state.installBannerDismissed ? `
     <div class="install-bar" id="install-bar">
       <button class="install-bar-cta" id="install-btn">📲 ${t().installApp}</button>
       <button class="install-bar-dismiss" id="install-dismiss" aria-label="${t().dismiss}">✕</button>
     </div>` : ""}
     ${!isStandaloneApp && !deferredInstallPrompt && isIOSDevice() ? `<p class="sub install-hint">📲 ${t().iosInstallHint}</p>` : ""}
     <div class="search-card">
       <div class="search-tabs">
         <button class="search-tab active" id="tab-search" data-tab="search">${t().searchTabLabel}</button>
         <button class="search-tab" id="tab-saved" data-tab="saved">${t().savedTabLabel}</button>
       </div>
       <div id="search-panel">
         <div class="od-rows">
           <button class="od-row" id="od-from">
             <span class="od-dot od-dot-from"></span>
             <span class="od-text">
               <span class="od-label">${t().homeFromLabel}</span>
               <span class="od-value">${state.from ? displayName(state.from, state.lang) : t().homeFromValue}</span>
               <span class="od-sub">${state.from ? t().gpsAutoDetectedSub : t().homeFromSub}</span>
             </span>
           </button>
           <button class="od-row" id="od-to">
             <span class="od-dot od-dot-to"></span>
             <span class="od-text">
               <span class="od-label">${t().homeToLabel}</span>
               <span class="od-value">${t().homeToValue}</span>
               <span class="od-sub">${t().homeToSub}</span>
             </span>
           </button>
         </div>
         <div class="filter-pills" id="filter-pills">
           <button class="filter-pill ${!state.homeTypeFilter ? "active" : ""}" data-filter="">${t().filterAllLocals}</button>
           <button class="filter-pill ${state.homeTypeFilter === "fast" ? "active" : ""}" data-filter="fast">${t().filterFastOnly}</button>
           <button class="filter-pill ${state.homeTypeFilter === "ac" ? "active" : ""}" data-filter="ac">${t().filterAcLocal}</button>
         </div>
         <button class="home-cta" id="any-search">${t().findTrainsCta} →</button>
         <div class="smart-ask">
           <p class="smart-ask-label">${t().smartAskLabel}</p>
           <div class="smart-ask-row">
             <input type="text" id="smart-ask-input" class="smart-ask-input" placeholder="${t().smartAskPlaceholder}" autocomplete="off" />
             ${SpeechRecognitionAPI ? `<button class="mic-btn" id="smart-ask-mic" type="button" aria-label="${t().voiceSearch}">🎙️</button>` : ""}
           </div>
           <div class="smart-ask-chips">
             <button class="smart-ask-chip" type="button">${t().smartAskChip1}</button>
             <button class="smart-ask-chip" type="button">${t().smartAskChip2}</button>
             <button class="smart-ask-chip" type="button">${t().smartAskChip3}</button>
           </div>
         </div>
       </div>
       <div id="saved-panel" hidden>
         ${favorites.length ? `<div class="route-scroll" id="favorites"></div>` : `<p class="sub hint">${t().noFavoritesYet}</p>`}
         ${recent.length ? `<p class="sub" style="margin-top:14px">${t().recentSearches}</p><div class="route-scroll" id="recent"></div>` : ""}
       </div>
     </div>
     <button class="btn suraksha-btn" id="suraksha-link">${t().surakshaLink}</button>
     <p class="section-title" style="margin-top:16px">${t().orPickLine}</p>
     <div class="line-grid" id="lines"></div>
     <div class="quick-tools-grid" style="margin-top:16px">
       <button class="quick-tool" id="station-info-link">${t().fareTicketInfo}</button>
       <button class="quick-tool" id="map-link">${t().networkMapLink}</button>
       <button class="quick-tool" id="crowd-report-link">${t().reportCrowdDelay}</button>
       <button class="quick-tool" id="emergency-link">${t().helplineQuickTile}</button>
     </div>
     <div id="fact-slot" style="margin-top:16px"></div>
     <button class="footer-link" id="disclaimer-link">${t().disclaimerLink}</button>`,
    () => {
      if (favorites.length) renderRouteRows(document.getElementById("favorites"), favorites, true);
      if (recent.length) renderRouteRows(document.getElementById("recent"), recent, false);
      const box = document.getElementById("lines");
      Object.entries(t().lineLabels).forEach(([key, label]) => {
        const b = document.createElement("button");
        b.className = `line-card line-${key}`;
        b.innerHTML = `<span class="line-card-name">${escapeHtml(label)}</span><span class="line-card-count">${LINE_STATION_COUNTS[key]} ${t().stationsCount}</span>`;
        b.onclick = () => selectLine(key);
        box.appendChild(b);
      });
      document.querySelectorAll("#filter-pills .filter-pill").forEach((p) => {
        p.onclick = () => {
          state.homeTypeFilter = p.getAttribute("data-filter") || null;
          document.querySelectorAll("#filter-pills .filter-pill").forEach((q) => q.classList.remove("active"));
          p.classList.add("active");
          track("home_type_filter_changed", { filter: state.homeTypeFilter });
        };
      });
      document.getElementById("any-search").onclick = () => startAnyStationSearch("from");
      document.getElementById("od-from").onclick = state.from ? () => startAnyStationSearch("from") : startGpsNearMe;
      document.getElementById("od-to").onclick = () => startAnyStationSearch("to");
      document.getElementById("home-bell").onclick = renderAlertsDetail;
      if (!autoGpsAttempted) tryAutoGps();
      const smartInput = document.getElementById("smart-ask-input");
      smartInput.onkeydown = (e) => {
        if (e.key === "Enter" && smartInput.value.trim()) {
          track("smart_ask_submitted", {});
          runSmartQuery(smartInput.value);
        }
      };
      document.querySelectorAll(".smart-ask-chip").forEach((chip) => {
        chip.onclick = () => {
          smartInput.value = chip.textContent;
          track("smart_ask_chip_used", { chip: chip.textContent });
          runSmartQuery(chip.textContent);
        };
      });
      const smartMic = document.getElementById("smart-ask-mic");
      if (smartMic) {
        smartMic.onclick = () => startVoiceSearch(smartMic, (transcript) => {
          smartInput.value = transcript;
          track("smart_ask_submitted", { via: "voice" });
          runSmartQuery(transcript);
        });
      }
      const tabSearch = document.getElementById("tab-search");
      const tabSaved = document.getElementById("tab-saved");
      const searchPanel = document.getElementById("search-panel");
      const savedPanel = document.getElementById("saved-panel");
      tabSearch.onclick = () => {
        tabSearch.classList.add("active");
        tabSaved.classList.remove("active");
        searchPanel.hidden = false;
        savedPanel.hidden = true;
      };
      tabSaved.onclick = () => {
        tabSaved.classList.add("active");
        tabSearch.classList.remove("active");
        savedPanel.hidden = false;
        searchPanel.hidden = true;
      };
      document.getElementById("suraksha-link").onclick = openSuraksha;
      document.getElementById("station-info-link").onclick = startStationInfoFlow;
      document.getElementById("crowd-report-link").onclick = renderReportChooser;
      document.getElementById("map-link").onclick = startMapFlow;
      document.getElementById("emergency-link").onclick = renderEmergencyContacts;
      document.getElementById("disclaimer-link").onclick = () => renderDisclaimerView(renderLinePicker);
      const installBar = document.getElementById("install-bar");
      if (installBar) {
        document.body.classList.add("has-install-bar");
        document.getElementById("install-btn").onclick = handleInstallClick;
        document.getElementById("install-dismiss").onclick = () => {
          state.installBannerDismissed = true;
          document.body.classList.remove("has-install-bar");
          installBar.remove();
        };
      }
      paintAlertsSlot();
      paintFactSlot();
    }
  );
}

function startAnyStationSearch(step = "from") {
  state.line = null;
  state.page = 0;
  state.query = "";
  renderStationPicker(step, false, true);
}

// Environment-aware guidance: the right fix for "location isn't working" is
// different on a desktop browser, a mobile browser, and inside the Android/
// iOS app shell, so show the one that actually matches where the commuter is.
function isMobileUA() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

function gpsStepsForEnvironment() {
  if (Native.isNative()) return t().gpsStepsNativeApp;
  if (isMobileUA()) return t().gpsStepsMobileBrowser;
  return t().gpsStepsDesktop;
}

// GitHub Pages is always https, so this mainly guards local/dev testing over
// plain http - but it's a distinct, clearly-explainable failure mode, not a
// generic "unavailable", so it gets its own message instead of being lumped
// in with POSITION_UNAVAILABLE.
function isInsecureOrigin() {
  if (Native.isNative()) return false; // the app shell always serves over a secure scheme
  return location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1";
}

function gpsErrorSummary(err) {
  if (isInsecureOrigin()) return t().gpsInsecureOrigin;
  if (!err) return t().gpsUnavailable;
  if (err.code === err.PERMISSION_DENIED) return t().gpsDenied;
  if (err.code === err.TIMEOUT) return t().gpsTimeout;
  return t().gpsUnavailable;
}

// Never a dead end: whatever went wrong, a one-tap manual station picker is
// always shown right alongside the explanation - "Back" alone used to be the
// only option here, which just sends the commuter in a circle.
function renderGpsError(err) {
  const summary = gpsErrorSummary(err);
  const steps = isInsecureOrigin() ? null : gpsStepsForEnvironment();
  render(
    `<p class="sub">${summary}</p>
     ${steps ? `<p class="sub gps-steps">${steps}</p>` : ""}
     <div class="btn-list">
       <button class="btn btn-primary" id="gps-pick-manual">${t().gpsPickManually}</button>
       <button class="back" id="gps-back">${t().backWord}</button>
     </div>`,
    () => {
      document.getElementById("gps-pick-manual").onclick = () => {
        state.smartAskPendingDest = null;
        startAnyStationSearch();
      };
      document.getElementById("gps-back").onclick = renderLinePicker;
    },
    { bar: false }
  );
}

const GPS_EXPLAINED_KEY = "mitra_gps_explained_v1";

function startGpsNearMe() {
  const btn = document.getElementById("od-from");
  if (!btn) return;
  const sub = btn.querySelector(".od-sub");
  if (isInsecureOrigin()) { renderGpsError(null); return; }
  if (!Native.isNative() && !("geolocation" in navigator)) { renderGpsError({ code: 2 }); return; }
  btn.disabled = true;
  // Friendly, non-intrusive heads-up the first time only - after that, the
  // permission decision is already made, so just show progress as before.
  let explained = false;
  try { explained = localStorage.getItem(GPS_EXPLAINED_KEY) === "1"; } catch (e) {}
  if (sub) sub.textContent = explained ? t().gpsLocating : t().gpsExplain;
  try { localStorage.setItem(GPS_EXPLAINED_KEY, "1"); } catch (e) {}
  track("gps_near_me_clicked", {});
  Native.getCurrentPosition(
    async (pos) => {
      const coordsByLine = await loadStationCoords();
      const nearest = findNearestStation(pos.coords.latitude, pos.coords.longitude, flattenStationCoords(coordsByLine));
      if (!nearest) { btn.disabled = false; if (sub) sub.textContent = t().homeFromSub; return; }
      track("gps_near_me_found", { station: nearest.name, meters: Math.round(nearest.meters) });
      lastKnownNearbyStation = nearest.name;
      renderGpsResult(nearest, { lat: pos.coords.latitude, lon: pos.coords.longitude });
    },
    (err) => {
      btn.disabled = false;
      if (sub) sub.textContent = t().homeFromSub;
      state.smartAskPendingDest = null;
      renderGpsError(err);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

// A nearest match more than this away almost certainly means a bad GPS fix
// (or the commuter isn't near Mumbai Suburban Railway at all) - better to say
// so plainly than to quietly hand back a station that's actually useless.
const GPS_SANITY_KM = 15;

function renderGpsResult(nearest, gpsPoint) {
  const km = (nearest.meters / 1000).toFixed(nearest.meters >= 10000 ? 0 : 1);
  const tooFar = nearest.meters / 1000 > GPS_SANITY_KM;
  render(
    `<h2>${t().gpsResultHeading}</h2>
     <p class="sub">${tooFar ? t().gpsTooFar(km) : t().gpsNearestNote(displayName(nearest.name, state.lang), km)}</p>
     <div class="btn-list">
       ${tooFar ? "" : `<button class="btn btn-primary" id="gps-continue">${t().gpsContinue}</button>`}
       <button class="btn ${tooFar ? "btn-primary" : "btn-secondary"}" id="gps-manual">${t().gpsPickManually}</button>
     </div>`,
    () => {
      if (!tooFar) {
        document.getElementById("gps-continue").onclick = () => {
          state.line = null;
          state.from = nearest.name;
          // Carries the commuter's exact GPS fix through as the first-mile
          // origin (walk/auto distance to the boarding station), not just
          // the station name - more useful than silently discarding it.
          state.fromLandmark = gpsPoint ? { name: t().gpsFoundLabel, lat: gpsPoint.lat, lon: gpsPoint.lon, meters: nearest.meters } : null;
          if (state.smartAskPendingDest) {
            const destRes = state.smartAskPendingDest;
            state.smartAskPendingDest = null;
            if (destRes.type === "landmark" && isAmbiguousLandmark(destRes.landmark.nearestOptions)) {
              renderLandmarkStationChoice("to", destRes.landmark, true, (opt) => {
                applySmartResult("to", { type: "landmark", landmark: { ...destRes.landmark, nearest: opt } });
                showResults();
              });
              return;
            }
            if (applySmartResult("to", destRes)) {
              showResults();
              return;
            }
          }
          renderStationPicker("to", false, true);
        };
      }
      document.getElementById("gps-manual").onclick = () => {
        state.smartAskPendingDest = null;
        startAnyStationSearch();
      };
    }
  );
}

// ---------- Arrival proximity alert ----------
// Deliberately no audio file asset - a short Web Audio beep needs nothing to
// source/license and works the same offline as online.
const ARRIVAL_ALERT_METERS = 600;
const arrivalAlert = { watchId: null, intervalId: null, station: null, alerted: false, resumeIndex: 0 };

function playAlarmBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.25;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
    osc.onended = () => ctx.close();
  } catch (e) { /* Web Audio unavailable - vibration still fires */ }
}

function stopArrivalAlert() {
  if (arrivalAlert.watchId != null) Native.stopLocationWatch(arrivalAlert.watchId);
  if (arrivalAlert.intervalId != null) clearInterval(arrivalAlert.intervalId);
  arrivalAlert.watchId = null;
  arrivalAlert.intervalId = null;
  arrivalAlert.station = null;
  arrivalAlert.alerted = false;
}

function notifyApproaching(stationLabel) {
  Native.notifyNative(t().notificationApproaching(stationLabel));
}

function triggerArrivalAlert() {
  if (arrivalAlert.alerted) return;
  arrivalAlert.alerted = true;
  track("arrival_alert_triggered", { station: arrivalAlert.station });
  const stationLabel = displayName(arrivalAlert.station, state.lang);
  Native.vibratePattern([1000, 500, 1000]);
  playAlarmBeep();
  notifyApproaching(stationLabel);
  arrivalAlert.intervalId = setInterval(() => {
    Native.vibratePattern([1000, 500, 1000]);
    playAlarmBeep();
  }, 4000);
  const resumeIndex = arrivalAlert.resumeIndex;
  render(
    `<div class="alert-overlay">
       <p class="alert-overlay-text">${t().alertArriving(displayName(arrivalAlert.station, state.lang))}</p>
       <button class="btn btn-primary" id="alert-dismiss">${t().dismissAlert}</button>
     </div>`,
    () => {
      document.getElementById("alert-dismiss").onclick = () => {
        stopArrivalAlert();
        showResults(resumeIndex);
      };
    },
    { bar: false }
  );
}

async function startArrivalAlert(station, resumeIndex) {
  const coordsByLine = await loadStationCoords();
  const coords = flattenStationCoords(coordsByLine)[station];
  if (!coords || !(Native.isNative() || "geolocation" in navigator)) return false;
  stopArrivalAlert();
  arrivalAlert.station = station;
  arrivalAlert.resumeIndex = resumeIndex;
  arrivalAlert.watchId = await Native.startLocationWatch(
    (pos) => {
      const d = haversineMeters(pos.coords.latitude, pos.coords.longitude, coords.lat, coords.lon);
      if (d <= ARRIVAL_ALERT_METERS) triggerArrivalAlert();
    },
    () => {
      stopArrivalAlert();
      render(`<p class="sub">${t().alertLocationError}</p>`, () => {}, { bar: false });
      setTimeout(() => showResults(resumeIndex), 1500);
    },
    { backgroundTitle: "Mumbaikar Yatri - Arrival alert running", backgroundMessage: `Watching for ${station}` }
  );
  track("arrival_alert_started", { station });
  return true;
}

// ---------- Live Journey mode ----------
// Marks stations "passed" by nearest-GPS-fix among just this route's own stops
// (never the full ~130-station list) so a fix taken near a parallel line's
// station can't jump the marker onto the wrong route. The index only ever
// moves forward on its own; "I am here" is the deliberate exception, for a
// tunnel/signal gap where GPS hasn't caught up with where the commuter knows
// they actually are.
const liveJourney = { watchId: null, stations: [], currentIndex: -1, lastFix: null, speedKmh: null, resumeIndex: 0, trainId: null, crowdCache: null, crowdCacheAt: 0, wakeLock: null, compassText: null };

// Keeps the screen on while Journey Mode runs, so GPS tracking doesn't pause
// when the phone auto-locks - browsers release the lock whenever the tab
// goes hidden regardless, so this re-acquires it on visibilitychange too.
async function requestJourneyWakeLock() {
  if (!("wakeLock" in navigator)) return;
  try {
    liveJourney.wakeLock = await navigator.wakeLock.request("screen");
  } catch (e) { /* not available right now (e.g. low battery mode) - journey still works, screen just may sleep */ }
}

async function releaseJourneyWakeLock() {
  if (liveJourney.wakeLock) {
    try { await liveJourney.wakeLock.release(); } catch (e) { /* ignore */ }
    liveJourney.wakeLock = null;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && liveJourney.watchId != null && !liveJourney.wakeLock) {
    requestJourneyWakeLock();
  }
});

function buildJourneyStations(best, coordsMap, lineNames) {
  const seen = new Set();
  const stations = [];
  best.legs.forEach((leg, i) => {
    leg.route.forEach(([name, time]) => {
      if (seen.has(name)) return;
      seen.add(name);
      const c = coordsMap[name];
      stations.push({ name, time, lat: c ? c.lat : null, lon: c ? c.lon : null, line: lineNames[i], direction: leg.direction });
    });
  });
  return stations;
}

function journeyRemainingKm(fromIndex) {
  let km = 0;
  for (let i = fromIndex; i < liveJourney.stations.length - 1; i++) {
    const a = liveJourney.stations[i], b = liveJourney.stations[i + 1];
    if (a.lat == null || b.lat == null) continue;
    km += haversineMeters(a.lat, a.lon, b.lat, b.lon) / 1000;
  }
  return km;
}

function stopLiveJourney() {
  if (liveJourney.watchId != null) Native.stopLocationWatch(liveJourney.watchId);
  liveJourney.watchId = null;
  liveJourney.stations = [];
  liveJourney.currentIndex = -1;
  liveJourney.lastFix = null;
  liveJourney.speedKmh = null;
  liveJourney.trainId = null;
  liveJourney.crowdCache = null;
  liveJourney.crowdCacheAt = 0;
  liveJourney.compassText = null;
  stopCompassWatch();
  releaseJourneyWakeLock();
}

const CROWD_CHECKIN_WINDOW_MS = 20 * 60 * 1000;
const CROWD_CHECKIN_REFETCH_MS = 30 * 1000;

// GPS fixes can arrive every few seconds while Journey Mode is running -
// without this cache every single fix would re-query Firestore just to
// repaint a number that only changes when someone actually checks in.
async function fetchCrowdCheckinsCached(trainId) {
  const now = Date.now();
  if (liveJourney.crowdCache && now - liveJourney.crowdCacheAt < CROWD_CHECKIN_REFETCH_MS) {
    return liveJourney.crowdCache;
  }
  const docs = await fetchCrowdCheckins(trainId);
  liveJourney.crowdCache = docs;
  liveJourney.crowdCacheAt = now;
  return docs;
}

async function fetchCrowdCheckins(trainId) {
  try {
    const snap = await liveRead(() => getDocs(query(collection(db, "crowd_checkins"), where("train_id", "==", trainId))));
    const now = Date.now();
    const docs = [];
    snap.forEach((d) => {
      const data = d.data();
      if (now - data.created_at <= CROWD_CHECKIN_WINDOW_MS) docs.push(data);
    });
    docs.sort((a, b) => b.created_at - a.created_at);
    return docs;
  } catch (e) {
    return [];
  }
}

async function submitCrowdCheckin(trainId, level) {
  const payload = { train_id: trainId, level, created_at: Date.now() };
  try {
    await addDoc(collection(db, "crowd_checkins"), payload);
    return true;
  } catch (e) {
    await Native.queueWrite("crowd_checkin", payload);
    return true;
  }
}

function crowdCheckinLevelLabel(level) {
  if (level === "seated") return t().crowdSeated;
  if (level === "standing") return t().crowdStanding;
  if (level === "packed") return t().crowdPacked;
  return level;
}

async function renderLiveJourney() {
  const rows = liveJourney.stations.map((s, i) => {
    const status = i < liveJourney.currentIndex ? "passed" : i === liveJourney.currentIndex ? "current" : "upcoming";
    return `<div class="journey-row journey-${status}">
      <span class="journey-time">${s.time}</span>
      <span class="journey-name">${displayName(s.name, state.lang)}</span>
      <button class="journey-here" id="journey-here-${i}">${t().iAmHere}</button>
    </div>`;
  }).join("");

  const remainingKm = journeyRemainingKm(Math.max(liveJourney.currentIndex, 0));
  let etaLine = "";
  if (liveJourney.speedKmh && liveJourney.speedKmh > 3) {
    const minutes = Math.round((remainingKm / liveJourney.speedKmh) * 60);
    etaLine = t().journeyEtaLive(addMinutes(nowHHMM(), minutes));
  } else {
    const lastStation = liveJourney.stations[liveJourney.stations.length - 1];
    etaLine = t().journeyEtaScheduled(lastStation.time);
  }

  const checkins = liveJourney.trainId ? await fetchCrowdCheckinsCached(liveJourney.trainId) : [];
  const latest = checkins[0];
  const crowdSummary = latest
    ? t().crowdCheckinUpdated(crowdCheckinLevelLabel(latest.level), Math.max(0, Math.round((Date.now() - latest.created_at) / 60000)), checkins.length)
    : "";

  const upcoming = liveJourney.stations[Math.max(liveJourney.currentIndex, 0) + 1] || liveJourney.stations[liveJourney.currentIndex];
  const upcomingSide = upcoming && upcoming.line ? await fetchDoorSide(upcoming.line, upcoming.direction, upcoming.name) : null;
  const hudBlock = upcomingSide
    ? `${trainDirectionHudHtml(upcomingSide)}<p class="sub">${t().doorOrientationNote}</p>
       <button class="back" id="compass-enable" style="margin-top:-6px">${t().compassEnable}</button>
       ${liveJourney.compassText ? `<p class="compass-note">${liveJourney.compassText}</p>` : ""}`
    : "";

  render(
    `<div style="display:flex;gap:8px;margin-bottom:8px">
       <button class="home-pill" id="journey-home" aria-label="${t().homeButton}">${t().homeButton}</button>
       <button class="safety-pill" id="journey-safety" aria-label="${t().surakshaLink}" title="${t().surakshaLink}">🛡️</button>
     </div>
     <h2><span class="pulse-dot pulse-dot-green"></span>🚀 ${displayName(state.from, state.lang)} &rarr; ${displayName(state.to, state.lang)}</h2>
     <p class="sub">${liveJourney.speedKmh != null ? t().journeySpeed(liveJourney.speedKmh.toFixed(0)) : ""} &middot; ${etaLine}</p>
     ${hudBlock}
     ${crowdSummary ? `<p class="sub">${crowdSummary}</p>` : ""}
     ${liveJourney.trainId ? `<p class="sub" style="margin-bottom:6px">${t().crowdCheckinTitle}</p>
     <div class="route-pair">
       <button class="btn" id="checkin-seated">${t().crowdSeated}</button>
       <button class="btn" id="checkin-standing">${t().crowdStanding}</button>
       <button class="btn" id="checkin-packed">${t().crowdPacked}</button>
     </div>` : ""}
     <div class="journey-track">${rows}</div>
     <button class="btn" id="journey-stop">${t().stopJourney}</button>`,
    () => {
      document.getElementById("journey-home").onclick = () => { track("home_button_tapped"); goHome(); };
      document.getElementById("journey-safety").onclick = openSuraksha;
      liveJourney.stations.forEach((s, i) => {
        document.getElementById(`journey-here-${i}`).onclick = () => {
          liveJourney.currentIndex = i;
          renderLiveJourney();
        };
      });
      document.getElementById("journey-stop").onclick = () => {
        const resumeIndex = liveJourney.resumeIndex;
        stopLiveJourney();
        showResults(resumeIndex);
      };
      if (liveJourney.trainId) {
        ["seated", "standing", "packed"].forEach((level) => {
          document.getElementById(`checkin-${level}`).onclick = async () => {
            const trainId = liveJourney.trainId;
            if (!trainId) return;
            await submitCrowdCheckin(trainId, level);
            track("crowd_checkin_submitted", { level });
            liveJourney.crowdCacheAt = 0;
            renderLiveJourney();
          };
        });
      }
      const compassBtn = document.getElementById("compass-enable");
      if (compassBtn && upcoming && upcomingSide) {
        compassBtn.onclick = () => {
          const next = liveJourney.stations[(liveJourney.currentIndex < 0 ? 0 : liveJourney.currentIndex) + 1];
          if (!next || next.lat == null || !liveJourney.lastFix) { liveJourney.compassText = t().compassUnavailable; renderLiveJourney(); return; }
          const bearing = bearingDeg(liveJourney.lastFix.lat, liveJourney.lastFix.lon, next.lat, next.lon);
          startCompassWatch(bearing, upcomingSide, (text) => {
            liveJourney.compassText = text || t().compassUnavailable;
            renderLiveJourney();
          });
        };
      }
    },
    { bar: false }
  );
}

function handleJourneyFix(pos) {
  const { latitude, longitude } = pos.coords;
  const now = Date.now();
  if (liveJourney.lastFix) {
    const dtSec = (now - liveJourney.lastFix.t) / 1000;
    if (dtSec >= 3) {
      const dM = haversineMeters(liveJourney.lastFix.lat, liveJourney.lastFix.lon, latitude, longitude);
      const kmh = (dM / dtSec) * 3.6;
      // A Mumbai local never does 150+ km/h - a reading that high is a GPS
      // jump/glitch, not real speed, so drop it instead of showing it.
      if (kmh <= 150) liveJourney.speedKmh = kmh;
      liveJourney.lastFix = { lat: latitude, lon: longitude, t: now };
    }
  } else {
    liveJourney.lastFix = { lat: latitude, lon: longitude, t: now };
  }

  let nearestIndex = -1, nearestDist = Infinity;
  liveJourney.stations.forEach((s, i) => {
    if (s.lat == null) return;
    const d = haversineMeters(latitude, longitude, s.lat, s.lon);
    if (d < nearestDist) { nearestDist = d; nearestIndex = i; }
  });
  if (nearestIndex > liveJourney.currentIndex) liveJourney.currentIndex = nearestIndex;
  renderLiveJourney();
}

async function startLiveJourney(best, bestIndex, coordsMap, lineNames) {
  stopArrivalAlert();
  stopLiveJourney();
  liveJourney.stations = buildJourneyStations(best, coordsMap, lineNames || (best.changes ? best.lines : [best.line]));
  liveJourney.currentIndex = 0;
  liveJourney.resumeIndex = bestIndex;
  liveJourney.trainId = best.legs[0].train_id;
  track("journey_mode_started", { from: state.from, to: state.to });
  renderLiveJourney();
  requestJourneyWakeLock();
  if (Native.isNative() || "geolocation" in navigator) {
    liveJourney.watchId = await Native.startLocationWatch(handleJourneyFix, () => {}, {
      backgroundTitle: "Mumbaikar Yatri - Journey Mode running",
      backgroundMessage: "Tracking your journey",
    });
  }
}

async function selectLine(line) {
  state.line = line;
  state.page = 0;
  state.query = "";
  track("line_selected", { line });
  render(`<p class="sub">Loading ${t().lineLabels[line]}...</p>`);
  state.trains = await loadLine(line);
  state.allTrainsByLine[line] = state.trains;
  renderStationPicker("from");
}

function allStationsAnyLine() {
  const names = new Set();
  for (const trains of Object.values(state.allTrainsByLine || {})) {
    allStations(trains).forEach((n) => names.add(n));
  }
  return [...names].sort();
}

async function ensureAllLinesLoaded() {
  if (allLinesLoaded) return;
  await Promise.all(
    ALL_LINE_KEYS.filter((l) => !state.allTrainsByLine[l]).map(async (l) => {
      state.allTrainsByLine[l] = await loadLine(l);
    })
  );
  allLinesLoaded = true;
}

// ---------- Smart Ask: multilingual free-text journey search ----------
// A regex/keyword parser, NOT an LLM call: this is a static site with no
// backend to hide an API key behind (see the file header), and a per-query
// LLM call would add real latency and cost for phrasing a couple dozen
// patterns across en/hi/mr already cover - including every example in this
// feature's own spec. Unrecognised phrasing falls back to the existing
// free-text station/landmark search instead of guessing at intent.
const SMART_QUERY_PATTERNS = [
  // "Dadar kaise jaye/jayen/jaaye?", "Dadar kaise jana/jaana hai"
  { re: /^\s*(.+?)\s+kaise\s+(?:jaye|jayen|jaaye|jaana\s*hai|jana\s*hai|jaana|jana|pahunchu)\s*$/i, dest: 1 },
  { re: /^\s*(.+?)(?:ला|ल्या)?\s+कसे\s+जायचे\s*$/, dest: 1 },
  { re: /^\s*(.+?)\s+कैसे\s+(?:जाएं|जाये|जाऊं|पहुंचे)\s*$/, dest: 1 },
  // "mujhe Dadar jana hai" / "mujhe Dadar jaana hai"
  { re: /^\s*mujhe\s+(.+?)\s+(?:jana\s*hai|jaana\s*hai)\s*$/i, dest: 1 },
  { re: /^\s*how\s+(?:to\s+(?:go\s+to|reach)|do\s+i\s+(?:get|reach)\s+to|do\s+i\s+reach)\s+(.+?)\s*$/i, dest: 1 },
  { re: /^\s*(?:directions\s+to|route\s+to|nearest\s+station\s+to|i\s+want\s+to\s+go\s+to)\s+(.+?)\s*$/i, dest: 1 },
  { re: /^\s*i\s*(?:am|'m)\s+at\s+(.+?)(?:\s+and\s+(?:i\s+)?want\s+to\s+go\s+to\s+(.+?))?\s*$/i, origin: 1, dest: 2 },
  { re: /^\s*मी\s+(.+?)\s+(?:येथे|मध्ये)\s+आहे\s*$/, origin: 1 },
  { re: /^\s*मैं\s+(.+?)\s+में\s+हूं\s*$/, origin: 1 },
  // "Dadar kidhar hai?" / "Dadar kahan hai?" (Hinglish "where is X")
  { re: /^\s*(.+?)\s+(?:kidhar\s+hai|kahan\s+hai)\s*$/i, dest: 1 },
  // "Dadar kuthe aahe?" (Marathi "where is X", romanized and Devanagari)
  { re: /^\s*(.+?)\s+kuthe\s+aahe\s*$/i, dest: 1 },
  { re: /^\s*(.+?)\s+कुठे\s+आहे\s*$/, dest: 1 },
  { re: /^\s*(.+?)\s+se\s+(.+?)\s*$/i, origin: 1, dest: 2 },
  { re: /^\s*(.+?)\s+pasun\s+(.+?)\s*$/i, origin: 1, dest: 2 },
  { re: /^\s*(.+?)\s+ते\s+(.+?)\s*$/, origin: 1, dest: 2 },
  { re: /^\s*(.+?)\s+से\s+(.+?)\s*$/, origin: 1, dest: 2 },
  { re: /^\s*(.+?)\s*(?:→|-+>|\bto\b)\s*(.+?)\s*$/i, origin: 1, dest: 2 },
  // Trailing-postposition fillers ("Dadar station", "Dadar tak", "Dadar ko")
  // - kept last since these are short, common syllables most likely to
  // false-positive against a station/landmark name that genuinely ends
  // that way, so every more specific pattern gets first refusal.
  { re: /^\s*(.+?)\s+station\s*$/i, dest: 1 },
  { re: /^\s*(.+?)\s+(?:tak|ko)\s*$/i, dest: 1 },
];

function parseSmartQuery(text) {
  // Speech-to-text (and plenty of typed input) tacks on trailing
  // punctuation - "Dadar kaise jaye?", "Dadar kaise Jayen." - strip it once
  // up front rather than in every single pattern's end anchor.
  const trimmed = (text || "").trim().replace(/[.?!,।]+$/, "").trim();
  if (!trimmed) return null;
  for (const pat of SMART_QUERY_PATTERNS) {
    const m = trimmed.match(pat.re);
    if (!m) continue;
    const originText = pat.origin ? (m[pat.origin] || "").trim() : "";
    const destText = pat.dest ? (m[pat.dest] || "").trim() : "";
    if (!originText && !destText) continue;
    return { originText: originText || null, destText: destText || null };
  }
  // No pattern matched - treat the whole phrase as a destination, same as
  // typing straight into the "To" box (covers a bare station/landmark name
  // with no connecting phrase at all).
  return { originText: null, destText: trimmed };
}

// Cleans up a single free-text query (typed or voice-transcribed) for the
// plain station/landmark search screen - "Dadar kaise Jayen." -> "Dadar" -
// by reusing the same parser Smart Ask uses, without splitting into origin/
// destination: this screen only ever fills one slot ("From" or "To") at a
// time, so whichever side the parser extracted is the one that matters.
function cleanQueryText(raw) {
  const parsed = parseSmartQuery(raw);
  if (parsed && (parsed.destText || parsed.originText)) {
    return parsed.destText || parsed.originText;
  }
  return (raw || "").trim();
}

// Resolves free text (romanized or Devanagari, a station name or a known
// landmark) to something showResults() can use directly. Returns null when
// nothing matches confidently, so the caller falls back to manual search
// instead of guessing.
async function resolveSmartLocation(text) {
  if (!text) return null;
  const q = text.trim();
  if (!q) return null;
  const lower = q.toLowerCase();

  if (ALIASES[lower]) return { type: "station", name: ALIASES[lower] };
  if (STATION_NAME_REVERSE[lower]) return { type: "station", name: STATION_NAME_REVERSE[lower] };

  await ensureAllLinesLoaded();
  const stations = allStationsAnyLine();
  const exact = stations.find((n) => n.toLowerCase() === lower);
  if (exact) return { type: "station", name: exact };

  const [landmarks, coordsByLine] = await Promise.all([loadLandmarks(), loadStationCoords()]);
  const landmarkHit = landmarks.find((lm) => matchesLandmarkQuery(lm, q));
  if (landmarkHit) {
    const coordsMap = flattenStationCoords(coordsByLine);
    const nearestOptions = findNearestStations(landmarkHit.lat, landmarkHit.lon, coordsMap, 2);
    if (!nearestOptions.length) return null;
    return { type: "landmark", landmark: { ...landmarkHit, nearest: nearestOptions[0], nearestOptions } };
  }

  const partial = stations.filter((n) => matchesQuery(n, q));
  if (partial.length === 1) return { type: "station", name: partial[0] };

  return null;
}

function applySmartResult(step, res) {
  if (res.type === "station") {
    state[step] = res.name;
    state[`${step}Landmark`] = null;
    return true;
  }
  if (res.type === "landmark") {
    const point = { name: res.landmark.name, lat: res.landmark.lat, lon: res.landmark.lon, meters: res.landmark.nearest.meters };
    state[step] = res.landmark.nearest.name;
    state[`${step}Landmark`] = point;
    return true;
  }
  return false;
}

async function runSmartQuery(rawText) {
  const parsed = parseSmartQuery(rawText);
  if (!parsed) {
    state.query = rawText;
    renderStationPicker("to", true, true);
    return;
  }

  if (!parsed.destText) {
    if (!parsed.originText) {
      state.query = rawText;
      renderStationPicker("to", true, true);
      return;
    }
    // Origin-only ("I am at Kurla" / "मी ... येथे आहे") - resolve it as the
    // starting point, same as picking it directly in the "From" search,
    // then let the commuter choose where they're going next.
    const originOnlyRes = await resolveSmartLocation(parsed.originText);
    if (!originOnlyRes) {
      state.query = parsed.originText;
      renderStationPicker("from", true, true);
      return;
    }
    state.to = null;
    state.toLandmark = null;
    state.line = null;
    if (originOnlyRes.type === "landmark" && isAmbiguousLandmark(originOnlyRes.landmark.nearestOptions)) {
      renderLandmarkStationChoice("from", originOnlyRes.landmark, true, (opt) => {
        applySmartResult("from", { type: "landmark", landmark: { ...originOnlyRes.landmark, nearest: opt, nearestOptions: [opt] } });
        renderStationPicker("to", false, true);
      });
      return;
    }
    applySmartResult("from", originOnlyRes);
    renderStationPicker("to", false, true);
    return;
  }

  const destRes = await resolveSmartLocation(parsed.destText);
  if (!destRes) {
    state.query = parsed.destText;
    renderStationPicker("to", true, true);
    return;
  }

  if (!parsed.originText) {
    // No origin stated - same as tapping "Current Location": resolve via
    // live GPS, then land straight on this destination instead of making
    // the commuter pick the "To" station manually afterward.
    state.smartAskPendingDest = destRes;
    state.line = null;
    startGpsNearMe();
    return;
  }

  const originRes = await resolveSmartLocation(parsed.originText);
  if (!originRes) {
    state.to = null;
    state.toLandmark = null;
    state.query = parsed.originText;
    renderStationPicker("from", true, true);
    return;
  }

  finishSmartJourney(originRes, destRes);
}

// Applies a resolved origin + destination, prompting for a station choice
// first if either end is a landmark that genuinely sits between two lines
// (e.g. "Gateway of India to Dadar" comparing CSMT vs Churchgate) - instead
// of silently committing to whichever station happens to come out first.
function finishSmartJourney(originRes, destRes) {
  if (originRes.type === "landmark" && isAmbiguousLandmark(originRes.landmark.nearestOptions)) {
    renderLandmarkStationChoice("from", originRes.landmark, true, (opt) => {
      // nearestOptions collapsed to the chosen option alone, so the
      // recursive call below treats this landmark as settled rather than
      // asking the same question again.
      finishSmartJourney({ type: "landmark", landmark: { ...originRes.landmark, nearest: opt, nearestOptions: [opt] } }, destRes);
    });
    return;
  }
  if (destRes.type === "landmark" && isAmbiguousLandmark(destRes.landmark.nearestOptions)) {
    renderLandmarkStationChoice("to", destRes.landmark, true, (opt) => {
      finishSmartJourney(originRes, { type: "landmark", landmark: { ...destRes.landmark, nearest: opt, nearestOptions: [opt] } });
    });
    return;
  }
  applySmartResult("from", originRes);
  applySmartResult("to", destRes);
  state.line = null;
  track("smart_ask_query", { hadOrigin: true });
  showResults();
}

async function renderStationPicker(step, focusSearch, anyLine) {
  if ((step === "to" || anyLine) && !allLinesLoaded) {
    render(`<p class="sub">Loading all lines (for cross-line routes)...</p>`);
    await ensureAllLinesLoaded();
  }

  const stations = (step === "to" || anyLine) ? allStationsAnyLine() : orderedStations(state.line, state.trains);
  const query = state.query || "";
  // Matching runs against a cleaned version of the query (strips trailing
  // punctuation and conversational filler like "kaise jaye"/"kahan hai") so
  // voice/typed input such as "Dadar kaise Jayen." still resolves to Dadar
  // instead of hitting "No station matches" - the box itself keeps showing
  // exactly what the commuter typed or said.
  const cleanedQuery = cleanQueryText(query);
  const label = step === "from" ? t().whereNow : t().whereTo;
  const backLabel = anyLine ? t().appTitle : t().lineLabels[state.line];
  const placeholder = anyLine ? t().searchAnyPlaceholder : t().searchPlaceholder;

  let visible, showNav = false, start = 0, totalPages = 1;
  if (query) {
    visible = stations.filter((name) => matchesQuery(name, cleanedQuery));
  } else {
    start = state.page * PAGE_SIZE;
    visible = stations.slice(start, start + PAGE_SIZE);
    totalPages = Math.ceil(stations.length / PAGE_SIZE);
    showNav = true;
  }

  // Landmarks are only offered from the cross-line "any station" search
  // (a single-line picker is only ever used for a plain station schedule,
  // where a non-rail destination makes no sense), and only once something
  // has actually been typed - an unfiltered 23-entry landmark list would
  // otherwise crowd out the station list on first open.
  let landmarkMatches = [];
  // A GPS/landmark-only station (coordinates but no timetable yet - see
  // loadStationCoords) will never show up in this text search, since it's
  // not in allStationsAnyLine(). Typing its name anyway (because it's a
  // real, correctly-spelled station) would otherwise land on the generic
  // "check the spelling" message, which reads as a bug rather than the
  // real, by-design GPS-only limitation - so check for that specific case
  // and explain it instead.
  let gpsOnlyMatch = null;
  if (anyLine && query) {
    const [landmarks, coordsByLine] = await Promise.all([loadLandmarks(), loadStationCoords()]);
    const coordsMap = flattenStationCoords(coordsByLine);
    landmarkMatches = landmarks
      .filter((lm) => matchesLandmarkQuery(lm, cleanedQuery))
      .map((lm) => {
        const nearestOptions = findNearestStations(lm.lat, lm.lon, coordsMap, 2);
        return { ...lm, nearest: nearestOptions[0], nearestOptions };
      })
      .filter((lm) => lm.nearest)
      .slice(0, 8);

    if (visible.length === 0 && landmarkMatches.length === 0) {
      const known = new Set(stations);
      gpsOnlyMatch = Object.keys(coordsMap).find((name) => !known.has(name) && matchesQuery(name, cleanedQuery)) || null;
    }
  }

  // Free keyless geocoding fallback (OpenStreetMap via Photon) for a query
  // that matched neither a known station nor the hand-picked landmarks.json
  // cache - e.g. a specific address or a smaller place this app has never
  // heard of. Only tried as a last resort (nothing local matched already),
  // and debounced, since this hits a shared public API, not something this
  // app controls or can guarantee uptime/rate-limits for.
  let osmMatches = [];
  let osmLoading = false;
  if (anyLine && query && visible.length === 0 && landmarkMatches.length === 0 && !gpsOnlyMatch && cleanedQuery.trim().length >= 3) {
    if (geocodeState.query === cleanedQuery) {
      osmMatches = geocodeState.matches;
      osmLoading = geocodeState.loading;
    } else {
      osmLoading = true;
      geocodeState = { query: cleanedQuery, loading: true, matches: [] };
      clearTimeout(geocodeDebounceTimer);
      geocodeDebounceTimer = setTimeout(async () => {
        const coordsByLine = await loadStationCoords();
        const coordsMap = flattenStationCoords(coordsByLine);
        let matches = [];
        try {
          matches = (await geocodeViaPhoton(cleanedQuery))
            .map((lm) => {
              const nearestOptions = findNearestStations(lm.lat, lm.lon, coordsMap, 2);
              return { ...lm, nearest: nearestOptions[0], nearestOptions };
            })
            .filter((lm) => lm.nearest)
            .slice(0, 5);
        } catch (e) {
          matches = [];
        }
        geocodeState = { query: cleanedQuery, loading: false, matches };
        // Only re-render if the commuter hasn't since changed or left the
        // search box - this fetch can easily outlive a few more keystrokes.
        if (cleanQueryText(state.query || "") === cleanedQuery) {
          renderStationPicker(step, false, anyLine);
        }
      }, GEOCODE_DEBOUNCE_MS);
    }
  }

  const voiceAvailable = anyLine && !!SpeechRecognitionAPI;
  render(
    `<button class="back" id="back">&larr; ${backLabel}</button>
     <h2>${label}</h2>
     ${step === "to" && state.from ? `<div class="picker-context-bar">
       <span>${t().fromContextLabel(displayName(state.from, state.lang))}</span>
       <button class="context-change-btn" id="context-change-from">${t().changeWord}</button>
     </div>` : ""}
     <div class="search-wrap">
       <input type="text" id="station-search" class="search-box" placeholder="${placeholder}"
              autocomplete="off" value="${query.replace(/"/g, "&quot;")}" />
       ${voiceAvailable ? `<button class="mic-btn" id="voice-search-btn" type="button" aria-label="${t().voiceSearch}">🎙️</button>` : ""}
     </div>
     ${(visible.length || landmarkMatches.length) && cleanedQuery && cleanedQuery.toLowerCase() !== query.trim().toLowerCase() ? `<p class="sub">${t().interpretedQueryNote(cleanedQuery)}</p>` : ""}
     ${landmarkMatches.length ? `<div class="btn-list" id="landmarks"></div>` : ""}
     <div class="btn-list" id="stations"></div>
     ${osmMatches.length ? `<p class="sub">${t().osmResultsNote}</p><div class="btn-list" id="osm-landmarks"></div>` : ""}
     ${osmLoading ? `<p class="sub">${t().osmSearching}</p>` : ""}
     ${visible.length === 0 && landmarkMatches.length === 0 && osmMatches.length === 0 && !osmLoading ? `<p class="sub">${gpsOnlyMatch ? t().noScheduleData(displayName(gpsOnlyMatch, state.lang)) : t().noMatch}</p>` : ""}
     ${showNav ? `<div class="nav">
       <button id="prev" ${state.page === 0 ? "disabled" : ""}>${t().prev}</button>
       <span class="nav-page-pill">${state.page + 1} / ${totalPages}</span>
       <button id="next" ${start + PAGE_SIZE >= stations.length ? "disabled" : ""}>${t().next}</button>
     </div>` : ""}`,
    () => {
      document.getElementById("back").onclick = renderLinePicker;
      const changeFromBtn = document.getElementById("context-change-from");
      if (changeFromBtn) changeFromBtn.onclick = () => startAnyStationSearch("from");
      if (landmarkMatches.length) {
        document.getElementById("landmarks").append(
          ...landmarkMatches.map((lm) => {
            const b = document.createElement("button");
            b.className = "btn landmark-btn";
            const km = (lm.nearest.meters / 1000).toFixed(1);
            b.innerHTML = `📍 ${escapeHtml(lm.name)}<br><span class="landmark-sub">${t().landmarkNear(displayName(lm.nearest.name, state.lang), km)}</span>`;
            b.onclick = () => selectLandmark(step, lm, anyLine);
            return b;
          })
        );
      }
      if (osmMatches.length) {
        document.getElementById("osm-landmarks").append(
          ...osmMatches.map((lm) => {
            const b = document.createElement("button");
            b.className = "btn landmark-btn";
            const km = (lm.nearest.meters / 1000).toFixed(1);
            const sub = [lm.area, t().landmarkNear(displayName(lm.nearest.name, state.lang), km)].filter(Boolean).join(" · ");
            b.innerHTML = `🌍 ${escapeHtml(lm.name)}<br><span class="landmark-sub">${sub}</span>`;
            b.onclick = () => selectLandmark(step, lm, anyLine);
            return b;
          })
        );
      }
      // Harbour and Central fork into two branches off one shared trunk, so
      // the merged station order (see orderedStations) silently crosses
      // from one branch to the other - without a label, a station from the
      // "other" branch (e.g. Bandra under Harbour Line) reads as a data bug
      // rather than the real, correctly-ordered network it is. Only shown
      // on the unfiltered paginated browse view: a search-query result list
      // mixes branches by match relevance, where a branch label wouldn't
      // mean anything.
      const showBranches = !query && (state.line === "harbour" || state.line === "central" || state.line === "transharbour");
      document.getElementById("stations").append(
        ...visible.flatMap((name, i) => {
          const nodes = [];
          if (showBranches) {
            const globalIdx = start + i;
            const key = stationBranchKey(state.line, name);
            const prevKey = globalIdx > 0 ? stationBranchKey(state.line, stations[globalIdx - 1]) : null;
            if (key !== prevKey) {
              const divider = document.createElement("div");
              divider.className = "station-branch-label";
              divider.textContent = branchLabelFor(state.line, key);
              nodes.push(divider);
            }
          }
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = displayName(name, state.lang);
          b.onclick = () => selectStation(step, name, anyLine);
          nodes.push(b);
          return nodes;
        })
      );
      const searchBox = document.getElementById("station-search");
      searchBox.oninput = (e) => {
        state.query = e.target.value;
        state.page = 0;
        renderStationPicker(step, true, anyLine);
      };
      if (voiceAvailable) {
        const micBtn = document.getElementById("voice-search-btn");
        micBtn.onclick = () => startVoiceSearch(micBtn, (transcript) => {
          state.query = transcript;
          state.page = 0;
          renderStationPicker(step, true, anyLine);
        });
      }
      if (focusSearch) {
        searchBox.focus();
        searchBox.setSelectionRange(searchBox.value.length, searchBox.value.length);
      }
      if (showNav) {
        document.getElementById("prev").onclick = () => { state.page--; renderStationPicker(step, false, anyLine); };
        document.getElementById("next").onclick = () => { state.page++; renderStationPicker(step, false, anyLine); };
      }
    }
  );
}

function selectStation(step, name, anyLine) {
  state.page = 0;
  state.query = "";
  if (step === "from") {
    state.from = name;
    state.fromLandmark = null;
    // Normally the "from" step comes first and "to" is still unset, so
    // advance there next - but when the commuter tapped "Where are you
    // going?" first (destination-first order), "to" is already picked
    // and this is the last step, so go straight to results instead of
    // looping back to ask for the destination again.
    if (state.to) showResults();
    else renderStationPicker("to", false, anyLine);
  } else {
    state.to = name;
    state.toLandmark = null;
    if (state.from) showResults();
    else renderStationPicker("from", false, anyLine);
  }
}

// A second-nearest station is only a real choice worth interrupting the
// flow for when it's not obviously the wrong one: close enough in absolute
// terms, and not some tiny fraction of the best option's distance.
function isAmbiguousLandmark(options) {
  if (!options || options.length < 2) return false;
  const [a, b] = options;
  return a.meters > 300 && b.meters < a.meters * 1.8;
}

function commitLandmark(step, landmark, stationChoice, anyLine) {
  state.page = 0;
  state.query = "";
  const point = { name: landmark.name, lat: landmark.lat, lon: landmark.lon, meters: stationChoice.meters };
  track("multimodal_search", { landmark: landmark.name, station: stationChoice.name });
  if (step === "from") {
    state.from = stationChoice.name;
    state.fromLandmark = point;
    if (state.to) showResults();
    else renderStationPicker("to", false, anyLine);
  } else {
    state.to = stationChoice.name;
    state.toLandmark = point;
    if (state.from) showResults();
    else renderStationPicker("from", false, anyLine);
  }
}

// Shown only when a landmark genuinely sits between two lines (BKC between
// Bandra and Kurla, Gateway of India between CSMT and Churchgate) - lets the
// commuter pick by real first-mile time/cost instead of silently defaulting
// to whichever station is a few hundred metres closer as the crow flies.
// onPick(stationChoice) is called instead of a default commit so this same
// screen can be reused from the Smart Ask flow, where the other end of the
// journey is often already resolved and shouldn't be thrown away.
function renderLandmarkStationChoice(step, landmark, anyLine, onPick) {
  const options = landmark.nearestOptions;
  render(
    `<button class="back" id="back">&larr; ${t().appTitle}</button>
     <h2>${t().chooseStationHeading(landmark.name)}</h2>
     <div class="btn-list" id="station-choices"></div>`,
    () => {
      document.getElementById("back").onclick = () => renderStationPicker(step, true, anyLine);
      document.getElementById("station-choices").append(
        ...options.map((opt) => {
          const walk = walkEstimate(opt.meters);
          const km = (opt.meters / 1000).toFixed(1);
          const b = document.createElement("button");
          b.className = "btn landmark-btn";
          b.innerHTML = `${displayName(opt.name, state.lang)}<br><span class="landmark-sub">${km} km &middot; ~${walk.minutes} ${t().minutesShort} ${t().modeWalk}</span>`;
          b.onclick = () => onPick(opt);
          return b;
        })
      );
    }
  );
}

function selectLandmark(step, landmark, anyLine) {
  if (isAmbiguousLandmark(landmark.nearestOptions)) {
    renderLandmarkStationChoice(step, landmark, anyLine, (opt) => commitLandmark(step, landmark, opt, anyLine));
  } else {
    commitLandmark(step, landmark, landmark.nearest, anyLine);
  }
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- Train Chat ----------
// Crowd-sourced delay/cancellation/platform-change reports, shared across
// everyone who opens the live site, via Firebase Firestore (the one real
// backend this app has - see the comment at the top of the file). Moving
// this from the Artifact (where only invited Contributors could write) to
// the open site removes that gatekeeper, so the Firestore security rules
// do the validation instead; they can't stop a determined troll from
// submitting a fake-but-well-formed report, only garbage data.
const REPORT_WINDOW_MS = 90 * 60 * 1000; // a report is only useful for ~one commute

async function fetchReports() {
  try {
    const snap = await liveRead(() => getDocs(collection(db, "reports")));
    return snap.docs.map((d) => d.data());
  } catch (e) {
    return [];
  }
}

function matchingReports(reports, trainIds, stationNames) {
  const cutoff = Date.now() - REPORT_WINDOW_MS;
  return reports
    .filter((r) => typeof r.created_at === "number" && r.created_at >= cutoff)
    .filter((r) => (r.scope === "train" && trainIds.has(r.value)) || (r.scope === "station" && stationNames.has(r.value)))
    .sort((a, b) => b.created_at - a.created_at);
}

function reportAlertsHtml(reports, lang) {
  if (!reports.length) return "";
  const rows = reports
    .map((r) => {
      const ago = Math.max(0, Math.floor((Date.now() - r.created_at) / 60000));
      const when = ago === 0 ? "just now" : `${ago} min ago`;
      const where = r.scope === "train" ? `train ${escapeHtml(r.value)}` : escapeHtml(displayName(r.value, lang));
      const label = escapeHtml((UI_STRINGS.en.reportTypes[r.type]) || r.type);
      const note = r.note ? ` - ${escapeHtml(r.note)}` : "";
      return `<div class="route-row alt">&#9888; ${label}: ${where} (${when})${note}</div>`;
    })
    .join("");
  return `<div class="route-box">${rows}</div>`;
}

async function submitReport(scope, value, type, note) {
  try {
    await addDoc(collection(db, "reports"), { scope, value, type, note: note || "", created_at: Date.now() });
    return true;
  } catch (e) {
    return false;
  }
}

function startReportFlow() {
  state.report = { step: "type" };
  renderReportFlow();
}

function renderReportFlow() {
  const r = state.report;
  const exitToLines = () => { state.report = null; renderLinePicker(); };

  if (r.step === "type") {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().reportWhat}</h2>
       <div class="btn-list" id="types"></div>`,
      () => {
        document.getElementById("back").onclick = exitToLines;
        const box = document.getElementById("types");
        Object.entries(t().reportTypes).forEach(([key, label]) => {
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = label;
          b.onclick = () => { r.type = key; r.step = "scope"; renderReportFlow(); };
          box.appendChild(b);
        });
      }
    );
  } else if (r.step === "scope") {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().reportWhere}</h2>
       <div class="btn-list" id="scopes"></div>`,
      () => {
        document.getElementById("back").onclick = () => { r.step = "type"; renderReportFlow(); };
        const box = document.getElementById("scopes");
        [["station", t().reportStation], ["train", t().reportTrain]].forEach(([key, label]) => {
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = label;
          b.onclick = async () => {
            r.scope = key;
            if (key === "station") {
              r.step = "station";
              r.query = "";
              r.page = 0;
              if (!allLinesLoaded) {
                render(`<p class="sub">${t().nextTrain}...</p>`);
                await Promise.all(
                  ALL_LINE_KEYS.filter((l) => !state.allTrainsByLine[l]).map(async (l) => {
                    state.allTrainsByLine[l] = await loadLine(l);
                  })
                );
                allLinesLoaded = true;
              }
            } else {
              r.step = "train";
            }
            renderReportFlow();
          };
          box.appendChild(b);
        });
      }
    );
  } else if (r.step === "station") {
    const stations = allStationsAnyLine();
    const query = r.query || "";
    const visible = query
      ? stations.filter((n) => matchesQuery(n, query))
      : stations.slice(r.page * PAGE_SIZE, r.page * PAGE_SIZE + PAGE_SIZE);
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().reportStation}</h2>
       <input type="text" id="report-search" class="search-box" placeholder="${t().searchPlaceholder}"
              autocomplete="off" value="${query.replace(/"/g, "&quot;")}" />
       <div class="btn-list" id="stations"></div>`,
      () => {
        document.getElementById("back").onclick = () => { r.step = "scope"; renderReportFlow(); };
        document.getElementById("stations").append(
          ...visible.map((name) => {
            const b = document.createElement("button");
            b.className = "btn";
            b.textContent = displayName(name, state.lang);
            b.onclick = () => {
              r.value = name;
              r.step = r.type === "other" ? "note" : "confirm";
              r.note = "";
              renderReportFlow();
            };
            return b;
          })
        );
        const searchBox = document.getElementById("report-search");
        searchBox.oninput = (e) => { r.query = e.target.value; renderReportFlow(); };
      }
    );
  } else if (r.step === "train") {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().reportTrainPrompt}</h2>
       <input type="text" id="train-input" class="search-box" placeholder="${t().reportTrainPlaceholder}" autocomplete="off" />
       <button class="btn" id="next">${t().reportNext}</button>`,
      () => {
        document.getElementById("back").onclick = () => { r.step = "scope"; renderReportFlow(); };
        document.getElementById("next").onclick = () => {
          const v = document.getElementById("train-input").value.trim();
          if (!v) return;
          r.value = v;
          r.step = r.type === "other" ? "note" : "confirm";
          r.note = "";
          renderReportFlow();
        };
      }
    );
  } else if (r.step === "note") {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().reportNote}</h2>
       <input type="text" id="note-input" class="search-box" placeholder="${t().reportNotePlaceholder}" autocomplete="off" />
       <button class="btn" id="next">${t().reportNext}</button>`,
      () => {
        document.getElementById("back").onclick = () => { r.step = r.scope === "station" ? "station" : "train"; renderReportFlow(); };
        document.getElementById("next").onclick = () => {
          r.note = document.getElementById("note-input").value.trim();
          r.step = "confirm";
          renderReportFlow();
        };
      }
    );
  } else if (r.step === "confirm") {
    const where = r.scope === "train" ? `train ${escapeHtml(r.value)}` : displayName(r.value, state.lang);
    render(
      `<h2>${t().reportConfirm}</h2>
       <p class="sub">${t().reportTypes[r.type]}: ${where}${r.note ? ` - ${escapeHtml(r.note)}` : ""}</p>
       <button class="btn" id="submit">${t().reportSubmit}</button>
       <button class="back" id="cancel">${t().reportCancel}</button>`,
      () => {
        document.getElementById("submit").onclick = async () => {
          render(`<p class="sub">...</p>`);
          const ok = await submitReport(r.scope, r.value, r.type, r.note);
          track("report_submitted", { type: r.type, ok });
          render(
            `<p>${ok ? t().reportThanks : t().reportFailed}</p>
             <button class="btn" id="done">${t().reportBack}</button>`,
            () => { document.getElementById("done").onclick = exitToLines; }
          );
        };
        document.getElementById("cancel").onclick = exitToLines;
      }
    );
  }
}

// ---------- Live Crowding Indication ----------
// No source (ours or m-indicator's own) has real ridership/sensor data for
// Mumbai locals - there is none publicly available. This is a heuristic
// "typical crowding" estimate from the well-known commute pattern: "up"
// always leads toward Churchgate/CSMT, "down" always away from it, across
// all 3 lines (confirmed from our own data), so inbound trains are packed
// in the morning and outbound ones in the evening. A live crowd-sourced
// report (one per train, 20-minute expiry - crowding changes fast) overrides
// this when one exists, via the same Firestore backend Train Chat uses.
const AM_PEAK = [7 * 60 + 30, 11 * 60];
const PM_PEAK = [17 * 60 + 30, 21 * 60];
const DAY_SHOULDER = [11 * 60, 17 * 60 + 30];
const CROWD_REPORT_WINDOW_MS = 20 * 60 * 1000;
const CROWD_LEVELS = { empty: "Empty", normal: "Normal", crowded: "Crowded", packed: "Packed" };

function crowdLevel(direction, hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const minutes = h * 60 + m;
  const inAmPeak = minutes >= AM_PEAK[0] && minutes < AM_PEAK[1];
  const inPmPeak = minutes >= PM_PEAK[0] && minutes < PM_PEAK[1];
  if (inAmPeak && direction === "up") return "High";
  if (inPmPeak && direction === "down") return "High";
  if (inAmPeak || inPmPeak) return "Low";
  if (minutes >= DAY_SHOULDER[0] && minutes < DAY_SHOULDER[1]) return "Medium";
  return "Low";
}

async function fetchCrowdReport(trainId) {
  try {
    const snap = await liveRead(() => getDoc(doc(db, "crowd_reports", trainId)));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (Date.now() - data.created_at > CROWD_REPORT_WINDOW_MS) return null;
    return data;
  } catch (e) {
    return null;
  }
}

async function submitCrowdReport(trainId, level) {
  try {
    await setDoc(doc(db, "crowd_reports", trainId), { level, created_at: Date.now() });
    return true;
  } catch (e) {
    return false;
  }
}

async function crowdBadge(leg) {
  const live = await fetchCrowdReport(leg.train_id);
  if (live) {
    const ago = Math.max(0, Math.floor((Date.now() - live.created_at) / 60000));
    const when = ago === 0 ? "just now" : `${ago} min ago`;
    return ` &middot; Crowding: ${CROWD_LEVELS[live.level] || live.level} (reported ${when})`;
  }
  return ` &middot; Crowding: ${crowdLevel(leg.direction, leg.depart)} (typical)`;
}

function startCrowdFlow() {
  state.crowd = { step: "train" };
  renderCrowdFlow();
}

function renderCrowdFlow() {
  const c = state.crowd;
  const exitToLines = () => { state.crowd = null; renderLinePicker(); };

  if (c.step === "train") {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().reportTrainPrompt}</h2>
       <input type="text" id="crowd-train-input" class="search-box" placeholder="${t().reportTrainPlaceholder}" autocomplete="off" />
       <button class="btn" id="next">${t().reportNext}</button>`,
      () => {
        document.getElementById("back").onclick = exitToLines;
        document.getElementById("next").onclick = () => {
          const v = document.getElementById("crowd-train-input").value.trim();
          if (!v) return;
          c.trainId = v;
          c.step = "level";
          renderCrowdFlow();
        };
      }
    );
  } else if (c.step === "level") {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().crowdHow}</h2>
       <div class="btn-list" id="levels"></div>`,
      () => {
        document.getElementById("back").onclick = () => { c.step = "train"; renderCrowdFlow(); };
        const box = document.getElementById("levels");
        Object.entries(CROWD_LEVELS).forEach(([key, label]) => {
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = label;
          b.onclick = async () => {
            render(`<p class="sub">...</p>`);
            const ok = await submitCrowdReport(c.trainId, key);
            track("crowd_report_submitted", { level: key, ok });
            render(
              `<p>${ok ? t().reportThanks : t().reportFailed}</p>
               <button class="btn" id="done">${t().reportBack}</button>`,
              () => { document.getElementById("done").onclick = exitToLines; }
            );
          };
          box.appendChild(b);
        });
      }
    );
  }
}

// ---------- Station Map ----------
// M-Indicator has no public platform-layout-diagram data (checked - none
// exists). This derives the practically useful part from data we already
// have: for each (line, direction) serving a station, which platform its
// trains actually use most often, graded by confidence rather than always
// asserting the top one (busy stations like Borivali spread trains across
// several platforms with no clear majority).
const MIN_PLATFORM_SAMPLE = 5;
const TERMINUS_TOWARDS_CITY = { western: "Churchgate", central: "CSMT", harbour: "CSMT", uran: "CBD Belapur", transharbour: "Thane" };

function directionLabel(line, direction) {
  return direction === "up" ? `towards ${TERMINUS_TOWARDS_CITY[line]}` : "away from the city";
}

function stationPlatformGuide(station) {
  const counters = {}; // "line|direction" -> Map(platform -> count)
  for (const [line, trains] of Object.entries(state.allTrainsByLine)) {
    for (const train of trains) {
      if (!(station in train.stops)) continue;
      const pf = (train.platforms || {})[station];
      if (!pf) continue;
      const key = `${line}|${train.direction || ""}`;
      if (!counters[key]) counters[key] = new Map();
      counters[key].set(pf, (counters[key].get(pf) || 0) + 1);
    }
  }

  const results = [];
  for (const [key, counts] of Object.entries(counters)) {
    const [line, direction] = key.split("|");
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    if (total < MIN_PLATFORM_SAMPLE) continue;
    let bestPf, bestCount = -1;
    for (const [pf, count] of counts) {
      if (count > bestCount) { bestPf = pf; bestCount = count; }
    }
    results.push({ line, direction, platform: bestPf, confidence: Math.round((100 * bestCount) / total), sampleSize: total });
  }
  results.sort((a, b) => (a.line + a.direction).localeCompare(b.line + b.direction));
  return results;
}

function platformGuidePhrase(r) {
  if (r.confidence >= 60) return `usually PF ${r.platform}`;
  if (r.confidence >= 40) return `often PF ${r.platform}, but varies`;
  return "varies a lot - no single platform is typical, check the board";
}

function startMapFlow() {
  state.map = { query: "", page: 0, dirFilter: null };
  renderMapFlow();
}

async function renderMapFlow() {
  const mp = state.map;
  const exitToLines = () => { state.map = null; renderLinePicker(); };

  if (!allLinesLoaded) {
    render(`<p class="sub">${t().nextTrain}...</p>`);
    await Promise.all(
      ALL_LINE_KEYS.filter((l) => !state.allTrainsByLine[l]).map(async (l) => {
        state.allTrainsByLine[l] = await loadLine(l);
      })
    );
    allLinesLoaded = true;
  }

  if (mp.station) {
    const fullGuide = stationPlatformGuide(mp.station);
    const guide = mp.dirFilter ? fullGuide.filter((r) => r.direction === mp.dirFilter) : fullGuide;
    const rows = guide.length
      ? guide.map((r) => `<div class="route-row"><span>${changeLabel(r.line)} ${directionLabel(r.line, r.direction)}</span><span>${platformGuidePhrase(r)}</span></div>`).join("")
      : `<div class="route-row">No platform data available for ${displayName(mp.station, state.lang)} yet.</div>`;
    const dirBtn = (dir, label) => `<button class="coach-toggle-btn ${mp.dirFilter === dir ? "active" : ""}" id="dir-${dir || "all"}">${label}</button>`;
    render(
      `<button class="back" id="back">&larr; ${t().backWord}</button>
       <h2>${displayName(mp.station, state.lang)}</h2>
       ${interchangeGuideHtml(mp.station)}
       <div class="coach-toggle">
         ${dirBtn(null, t().allDirections)}
         ${dirBtn("up", t().upDirection)}
         ${dirBtn("down", t().downDirection)}
       </div>
       <div class="route-box">${rows}</div>
       <p class="sub">Based on how often each platform shows up in the timetable data - not an official diagram, and can change day to day.</p>
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => {
        document.getElementById("back").onclick = () => { mp.station = null; renderMapFlow(); };
        document.getElementById("restart").onclick = exitToLines;
        [null, "up", "down"].forEach((dir) => {
          document.getElementById(`dir-${dir || "all"}`).onclick = () => { mp.dirFilter = dir; renderMapFlow(); };
        });
      }
    );
    return;
  }

  const stations = allStationsAnyLine();
  const query = mp.query || "";
  const visible = query
    ? stations.filter((n) => matchesQuery(n, query))
    : stations.slice(mp.page * PAGE_SIZE, mp.page * PAGE_SIZE + PAGE_SIZE);
  render(
    `<button class="back" id="back">&larr; ${t().backWord}</button>
     <h2>${t().stationMap}</h2>
     <input type="text" id="map-search" class="search-box" placeholder="${t().searchPlaceholder}"
            autocomplete="off" value="${query.replace(/"/g, "&quot;")}" />
     <div class="btn-list" id="stations"></div>`,
    () => {
      document.getElementById("back").onclick = exitToLines;
      document.getElementById("stations").append(
        ...visible.map((name) => {
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = displayName(name, state.lang);
          b.onclick = () => { mp.station = name; renderMapFlow(); };
          return b;
        })
      );
      document.getElementById("map-search").oninput = (e) => { mp.query = e.target.value; renderMapFlow(); };
    }
  );
}

function changeLabel(line) {
  return (t().lineLabels[line] || line).replace(/\s*(Line|लाइन|लाईन)\s*$/i, "");
}

// ---------- Fast/Slow station classification ----------
// Derived straight from each line's own timetable data (which stations a
// "Fast"-type train's stops actually include) rather than a hand-typed
// list - Harbour/Uran run no Fast service at all, and a few Central Fast
// trains go all-stops past Thane, so a manual station list would have
// drifted from what the schedule data actually says on day one.
let lineStationTypeCache = {};

function lineStationTypeSets(line) {
  if (lineStationTypeCache[line]) return lineStationTypeCache[line];
  const trains = (state.allTrainsByLine || {})[line];
  if (!trains) return { fastStations: new Set(), slowOnly: new Set() };
  const fastStations = new Set();
  const allStations = new Set();
  trains.forEach((tr) => {
    Object.keys(tr.stops).forEach((name) => {
      allStations.add(name);
      if (tr.type === "Fast") fastStations.add(name);
    });
  });
  const slowOnly = new Set([...allStations].filter((n) => !fastStations.has(n)));
  const result = { fastStations, slowOnly };
  lineStationTypeCache[line] = result;
  return result;
}

function nearestFastStopBefore(routeNames, fastStations) {
  for (let i = routeNames.length - 1; i >= 0; i--) {
    if (fastStations.has(routeNames[i])) return routeNames[i];
  }
  return null;
}

function slowOnlyAlertHtml(lastLine, lastLegRoute, destination) {
  const { fastStations, slowOnly } = lineStationTypeSets(lastLine);
  if (fastStations.size === 0 || !slowOnly.has(destination)) return "";
  const routeNames = lastLegRoute.map(([name]) => name);
  const nearestFast = nearestFastStopBefore(routeNames, fastStations);
  if (!nearestFast) return "";
  return `<div class="alert-banner" style="cursor:default">${t().slowOnlyAlert(displayName(destination, state.lang), displayName(nearestFast, state.lang))}</div>`;
}

function trainTypeBadgeHtml(type) {
  if (type === "Fast") return ` <span class="type-badge type-fast">${t().fastBadge}</span>`;
  if (type === "Slow") return ` <span class="type-badge type-slow">${t().slowBadge}</span>`;
  if (type === "AC") return ` <span class="type-badge type-ac">${t().acBadge}</span>`;
  if (type === "Local") return ` <span class="type-badge type-local">${t().localBadge}</span>`;
  return "";
}

function lineBadgeHtml(line) {
  return `<span class="line-badge line-${line}">${changeLabel(line)}</span>`;
}

// ---------- Interchange line/platform guide ----------
// Grouped from the app's own line data (two stations share a group only if
// both line files actually list that station), not a hand-picked list -
// WebSearch while building this turned up that Dadar's Central platforms
// were renumbered 8-14 in Dec 2023 (the obvious "1-6" guess would already
// have been wrong), and Kurla's platforms 7/8 are literally being
// demolished for new line construction right now, so no other station gets
// a specific platform number here - only the stable, documented facts.
const INTERCHANGE_GROUPS = [
  { key: "western_harbour", lines: ["western", "harbour"], stations: ["Andheri", "Bandra", "Goregaon", "Jogeshwari", "Khar Road", "Mahim Junction", "Ram Mandir", "Santacruz", "Vile Parle"] },
  { key: "central_harbour", lines: ["central", "harbour"], stations: ["Chhatrapati Shivaji Maharaj Terminus", "Kurla", "Masjid", "Sandhurst Road"] },
  { key: "central_western", lines: ["central", "western"], stations: ["Dadar"] },
  { key: "harbour_uran", lines: ["harbour", "uran"], stations: ["CBD Belapur", "Nerul", "Seawoods Darave"] },
];

function interchangeGroupsForStation(station) {
  return INTERCHANGE_GROUPS.filter((g) => g.stations.includes(station));
}

// Kalyan isn't a cross-line interchange in this app's data model - Kasara,
// Karjat and Khopoli are all part of the single "central" line dataset, so
// no line-switch ever happens there. It's a branch junction instead: which
// platform you need depends on direction, not line. WebSearch turned up
// rail-info sites and live departure boards actively contradicting each
// other on which platform serves which branch, so no number is stated here
// either - just a pointer to this app's own Up/Down filter, which reads the
// real timetable data instead of a guess.
const BRANCH_JUNCTIONS = new Set(["Kalyan"]);

// Thane is a branch junction too, but unlike Kalyan its platform split is
// genuinely stable and computable: Fast trains use PF6 (up/CSMT-bound)
// and PF5 (down/Kalyan-bound) over 90% of the time in this app's own
// timetable data (892 Central-line trains), and even Slow trains clear
// this app's own "usually" confidence bar (>=60%) at PF2 down / PF4 up -
// see stationPlatformGuide()'s threshold. That's real data, not a guess,
// so it's stated as fact here unlike Kalyan. The Trans-Harbour line's GTFS
// source (data/transharbour.json) doesn't carry platform numbers at all,
// so no platform number is given for it.

// No blanket "same platform" claim here even for the Western/Harbour group,
// which shares a corridor - this app's own crowdsourced platform guide
// (stationPlatformGuide) shows different typical platforms for Harbour vs
// Western at a station like Andheri, so stating "no walk needed" as fact
// would contradict the app's own data. Only Dadar's documented Dec 2023
// renumbering is stated as fact; everything else points at the live board.
function interchangeGuideHtml(station) {
  const groups = interchangeGroupsForStation(station);
  const rows = groups.map((g) => {
    const lineText = g.lines.map((l) => t().lineLabels[l] || l).join(" ⇄ ");
    const extra = station === "Dadar" ? t().interchangeDadarNote : t().interchangeCheckBoard;
    return `<div class="route-row"><span>${lineText}</span></div><p class="sub" style="margin-top:-6px">${extra}</p>`;
  });
  if (BRANCH_JUNCTIONS.has(station)) {
    rows.push(`<div class="route-row"><span>${t().lineLabels.central} - Kasara/Karjat ⇄ CSMT</span></div><p class="sub" style="margin-top:-6px">${t().branchJunctionNote}</p>`);
  }
  if (station === "Thane") {
    rows.push(`<div class="route-row"><span>${t().lineLabels.central} - Fast ⚡ ⇄ Slow 🐢</span></div><p class="sub" style="margin-top:-6px">${t().thaneFastSlowNote}</p>`);
    rows.push(`<div class="route-row"><span>${t().lineLabels.central} ⇄ ${t().lineLabels.transharbour}</span></div><p class="sub" style="margin-top:-6px">${t().thaneTransHarbourPf}</p>`);
  }
  if (!rows.length) return "";
  return `<h2>${t().interchangeGuideTitle}</h2><div class="route-box">${rows.join("")}</div>`;
}

// ---------- RailONE ticket booking ----------
// RailONE (org.cris.aikyam / App Store id6473384334, both verified live on
// Google Play / the App Store) replaced UTS on Mobile - these are the real
// store links, not guessed ones. No "3% R-Wallet bonus" claim is shown: that
// promo's own terms ran only Jan-Jul 2026 and have since expired, so stating
// it now would just be a false claim to a real commuter.
const RAILONE_ANDROID_URL = "https://play.google.com/store/apps/details?id=org.cris.aikyam";
const RAILONE_IOS_URL = "https://apps.apple.com/in/app/railone/id6473384334";

// market:// opens the Play Store app directly on a real Android device, but
// has no web fallback if it fails to resolve (unlike an intent:// URI) - so
// the plain https Play Store link is always shown too, not just on desktop,
// as a link that's guaranteed to work everywhere.
function railOneLinkUrl() {
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "market://details?id=org.cris.aikyam";
  if (/iphone|ipad|ipod/i.test(ua) && !window.MSStream) return RAILONE_IOS_URL;
  return RAILONE_ANDROID_URL;
}

// Splits the leading emoji off the translated CTA label so the icon and
// text can sit in their own flex-laid-out spans (railone-cta CSS) - without
// this, the emoji and a wrapped two-line label render mashed together with
// no gap, and the underline sits under the icon as if it were part of the
// link text.
function railOneCtaLabelHtml() {
  const label = t().railOneCta;
  const spaceIdx = label.indexOf(" ");
  if (spaceIdx === -1) return `<span class="railone-cta-label">${label}</span>`;
  return `<span class="railone-cta-icon">${label.slice(0, spaceIdx)}</span><span class="railone-cta-label">${label.slice(spaceIdx + 1)}</span>`;
}

function railOneCtaHtml() {
  return `<a class="btn btn-primary railone-cta" id="railone-cta" href="${railOneLinkUrl()}" target="_blank" rel="noopener">${railOneCtaLabelHtml()}</a>
  <div class="railone-store-links">
     <a class="railone-store-btn" href="${RAILONE_ANDROID_URL}" target="_blank" rel="noopener">🤖 Android</a>
     <a class="railone-store-btn" href="${RAILONE_IOS_URL}" target="_blank" rel="noopener">🍎 iOS</a>
   </div>
  <p class="sub">${t().railOneNote}</p>
  <button class="back" id="railone-guide-link" style="margin-top:-6px">${t().railOneGuideLink}</button>`;
}

function wireRailOneCta(onBack) {
  const link = document.getElementById("railone-cta");
  if (link) {
    link.onclick = (e) => {
      track("railone_cta_click", {});
      // Android only: try launching the real installed RailONE app first
      // (see mobile/android's RailOneLauncherPlugin.java). If it's not
      // installed, fall through to the same market:// / Play Store link
      // the <a href> already points at on every other platform.
      if (Native.isNative() && Native.nativePlatform() === "android") {
        e.preventDefault();
        Native.tryLaunchRailOneNative().then((launched) => {
          if (!launched) window.open(railOneLinkUrl(), "_blank");
        });
      }
    };
  }
  const guideBtn = document.getElementById("railone-guide-link");
  if (guideBtn) guideBtn.onclick = () => renderRailOneGuide(onBack);
}

function renderRailOneGuide(onBack) {
  const showScan = Native.isNative();
  render(
    `<button class="back" id="back">&larr; ${t().backWord}</button>
     <h2>${t().railOneGuideLink}</h2>
     <p class="sub">${t().railOneGuideText}</p>
     <p class="sub">${t().railOneGuideRadius}</p>
     <a class="btn btn-primary railone-cta" id="railone-guide-cta" href="${railOneLinkUrl()}" target="_blank" rel="noopener">${railOneCtaLabelHtml()}</a>
     ${showScan ? `<button class="btn" id="qr-scan-btn" style="margin-top:10px">${t().qrScanButton}</button><p class="sub" id="qr-scan-result"></p>` : ""}`,
    () => {
      document.getElementById("back").onclick = onBack;
      const ctaLink = document.getElementById("railone-guide-cta");
      if (ctaLink) {
        ctaLink.onclick = (e) => {
          if (Native.isNative() && Native.nativePlatform() === "android") {
            e.preventDefault();
            Native.tryLaunchRailOneNative().then((launched) => {
              if (!launched) window.open(railOneLinkUrl(), "_blank");
            });
          }
        };
      }
      const scanBtn = document.getElementById("qr-scan-btn");
      if (scanBtn) {
        scanBtn.onclick = async () => {
          const resultEl = document.getElementById("qr-scan-result");
          const res = await Native.scanBarcode();
          if (!res) return;
          if (res.error === "permission_denied") resultEl.textContent = t().qrScanPermissionDenied;
          else if (res.error || !res.value) resultEl.textContent = t().qrScanFailed;
          else resultEl.textContent = t().qrScanResult(res.value);
        };
      }
    }
  );
}

// ---------- Station Info: Exit & Bridge Guide ----------
// Same reasoning as Door Position/Coach Guide: no public, verified per-
// station exit/landmark/FOB dataset exists, so this starts empty and only
// grows from commuter reports (single fact per station, create-only - same
// policy as door_positions/coach_layouts). Narrow-platform warnings are the
// one exception that ships as fact from day one, limited to exactly the 3
// stations with documented narrow-platform safety coverage (Currey Road,
// Chinchpokli, Sandhurst Road) - not a guessed/blanket list.
const NARROW_PLATFORM_STATIONS = new Set(["Currey Road", "Chinchpokli", "Sandhurst Road"]);

function stationInfoDocId(station) {
  return station.replace(/[^A-Za-z0-9_\-.~:@+]/g, "_");
}

async function fetchStationInfo(station) {
  try {
    const snap = await liveRead(() => getDoc(doc(db, "station_exits", stationInfoDocId(station))));
    if (!snap.exists()) return null;
    return snap.data();
  } catch (e) {
    return null;
  }
}

async function submitStationInfo(station, fields) {
  const docId = stationInfoDocId(station);
  const data = { station, ...fields, updated_at: Date.now() };
  try {
    await setDoc(doc(db, "station_exits", docId), data);
    return true;
  } catch (e) {
    await Native.queueWrite("station_exit", { docId, data });
    return true;
  }
}

function startStationInfoFlow() {
  state.stationInfo = { query: "", page: 0, station: null, reporting: false };
  renderStationInfoFlow();
}

async function renderStationInfoFlow() {
  const si = state.stationInfo;
  const exitToLines = () => { state.stationInfo = null; renderLinePicker(); };

  if (!allLinesLoaded) {
    render(`<p class="sub">${t().nextTrain}...</p>`);
    await Promise.all(
      ALL_LINE_KEYS.filter((l) => !state.allTrainsByLine[l]).map(async (l) => {
        state.allTrainsByLine[l] = await loadLine(l);
      })
    );
    allLinesLoaded = true;
  }

  if (si.station && si.reporting) {
    render(
      `<button class="back" id="back">&larr; ${t().reportBack}</button>
       <h2>${t().exitGuideReportTitle}</h2>
       <p class="sub">${displayName(si.station, state.lang)}</p>
       <input type="text" id="west-input" class="search-box" placeholder="${t().exitGuideWestPlaceholder}" autocomplete="off" />
       <input type="text" id="east-input" class="search-box" placeholder="${t().exitGuideEastPlaceholder}" autocomplete="off" />
       <input type="text" id="fob-input" class="search-box" placeholder="${t().exitGuideFobPlaceholder}" autocomplete="off" />
       <button class="btn" id="submit">${t().reportNext}</button>`,
      () => {
        document.getElementById("back").onclick = () => { si.reporting = false; renderStationInfoFlow(); };
        document.getElementById("submit").onclick = async () => {
          const west = document.getElementById("west-input").value.trim();
          const east = document.getElementById("east-input").value.trim();
          const fob = document.getElementById("fob-input").value.trim();
          if (!west && !east && !fob) return;
          render(`<p class="sub">...</p>`);
          const fields = {};
          if (west) fields.west_exit = west;
          if (east) fields.east_exit = east;
          if (fob) fields.fob_notes = fob;
          const ok = await submitStationInfo(si.station, fields);
          track("station_info_submitted", { station: si.station, ok });
          render(
            `<p>${ok ? t().reportThanks : t().reportFailed}</p>
             <button class="btn" id="done">${t().reportBack}</button>`,
            () => { document.getElementById("done").onclick = () => { si.reporting = false; renderStationInfoFlow(); }; }
          );
        };
      }
    );
    return;
  }

  if (si.station) {
    render(`<p class="sub">${t().nextTrain}...</p>`);
    const info = await fetchStationInfo(si.station);
    const narrow = NARROW_PLATFORM_STATIONS.has(si.station);
    render(
      `<button class="back" id="back">&larr; ${t().backWord}</button>
       <h2>${displayName(si.station, state.lang)}</h2>
       ${narrow ? `<p class="alert-banner" style="animation:none;cursor:default">${t().narrowPlatformWarning}</p>` : ""}
       ${railOneCtaHtml()}
       ${interchangeGuideHtml(si.station)}
       <h2>${t().exitGuideTitle}</h2>
       ${info ? `<div class="route-box">
           ${info.west_exit ? `<div class="route-row"><span>${t().westExitLabel}</span><span>${escapeHtml(info.west_exit)}</span></div>` : ""}
           ${info.east_exit ? `<div class="route-row"><span>${t().eastExitLabel}</span><span>${escapeHtml(info.east_exit)}</span></div>` : ""}
           ${info.fob_notes ? `<div class="route-row"><span>${t().fobLabel}</span><span>${escapeHtml(info.fob_notes)}</span></div>` : ""}
         </div>` : `<p class="sub hint">${t().exitGuideEmpty}</p>`}
       ${!info ? `<button class="back" id="report-exit-link" style="margin-top:4px">${t().exitGuideReportLink}</button>` : ""}
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => {
        document.getElementById("back").onclick = () => { si.station = null; renderStationInfoFlow(); };
        document.getElementById("restart").onclick = exitToLines;
        const reportBtn = document.getElementById("report-exit-link");
        if (reportBtn) reportBtn.onclick = () => { si.reporting = true; renderStationInfoFlow(); };
        wireRailOneCta(() => renderStationInfoFlow());
      }
    );
    return;
  }

  const stations = allStationsAnyLine();
  const query = si.query || "";
  const visible = query
    ? stations.filter((n) => matchesQuery(n, query))
    : stations.slice(si.page * PAGE_SIZE, si.page * PAGE_SIZE + PAGE_SIZE);
  render(
    `<button class="back" id="back">&larr; ${t().backWord}</button>
     <h2>${t().stationInfoLink}</h2>
     <p class="sub hint">${t().stationInfoHint}</p>
     <input type="text" id="si-search" class="search-box" placeholder="${t().searchPlaceholder}"
            autocomplete="off" value="${query.replace(/"/g, "&quot;")}" />
     <div class="btn-list" id="stations"></div>
     <h2>${t().needTicketHeading}</h2>
     ${railOneCtaHtml()}`,
    () => {
      document.getElementById("back").onclick = exitToLines;
      document.getElementById("stations").append(
        ...visible.map((name) => {
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = displayName(name, state.lang);
          b.onclick = () => { si.station = name; renderStationInfoFlow(); };
          return b;
        })
      );
      document.getElementById("si-search").oninput = (e) => { si.query = e.target.value; renderStationInfoFlow(); };
      wireRailOneCta(() => renderStationInfoFlow());
    }
  );
}

// ---------- Door Position ----------
// Unlike every other feature here, there is truly no data to start from -
// not official, not derivable. A train's door side is a fixed physical fact
// for a given (line, direction, station) - it never changes - so a report
// has no expiry and stays authoritative until corrected. Starts completely
// empty and only grows as commuters report it.
function doorDocId(line, direction, station) {
  return `${line}_${direction}_${station.replace(/[^A-Za-z0-9_\-.~:@+]/g, "_")}`;
}

async function fetchDoorSide(line, direction, station) {
  try {
    const snap = await liveRead(() => getDoc(doc(db, "door_positions", doorDocId(line, direction, station))));
    if (!snap.exists()) return null;
    return snap.data().side || null;
  } catch (e) {
    return null;
  }
}

// One query for every station on a leg instead of one getDoc per station -
// Firestore only counts a read for a doc that exists, so this costs exactly
// as many reads as stations that have actually been reported, not the
// length of the route (which matters once routes start running 30+ stops).
async function fetchDoorSidesForLeg(line, direction) {
  const map = {};
  try {
    const snap = await liveRead(() => getDocs(query(
      collection(db, "door_positions"),
      where("line", "==", line),
      where("direction", "==", direction)
    )));
    snap.forEach((d) => { map[d.data().station] = d.data().side; });
  } catch (e) { /* leave map empty - rows just show no tag */ }
  return map;
}

async function submitDoorSide(line, direction, station, side) {
  try {
    await setDoc(doc(db, "door_positions", doorDocId(line, direction, station)), { line, direction, station, side, updated_at: Date.now() });
    return true;
  } catch (e) {
    return false;
  }
}

function doorSideLabel(side) {
  if (side === "left") return t().doorLeft;
  if (side === "right") return t().doorRight;
  if (side === "both") return t().doorBoth;
  return "";
}

function doorTagHtml(side) {
  if (!side) return "";
  const arrow = side === "left" ? "⬅️" : side === "right" ? "➡️" : "🔄";
  return `<span class="door-tag door-${side}">${doorSideLabel(side)} ${arrow}</span>`;
}

async function doorBadge(line, leg) {
  const source = leg.route[0][0];
  const side = await fetchDoorSide(line, leg.direction, source);
  if (!side) return "";
  return ` &middot; Doors: ${doorSideLabel(side)}`;
}

// ---------- Train-direction HUD ----------
// A reported door side only means something once you know which way is
// "forward" - this schematic plus doorOrientationNote spell that out instead
// of leaving "Left/Right" to be read against wherever the passenger happens
// to be sitting.
function trainDirectionHudHtml(side) {
  const leftActive = side === "left" || side === "both";
  const rightActive = side === "right" || side === "both";
  return `<div class="train-hud">
    <div class="train-hud-top">${t().hudEngine}</div>
    <div class="train-hud-row">
      <span class="train-hud-side ${leftActive ? "active" : ""}">⬅️</span>
      <span class="train-hud-car">🚃🚃🚃</span>
      <span class="train-hud-side ${rightActive ? "active" : ""}">➡️</span>
    </div>
    <div class="train-hud-bottom">${t().hudBack}</div>
  </div>`;
}

// ---------- Device compass vs. train heading ----------
// Best-effort only: deviceorientation heading is frequently unavailable or
// unreliable (needs a user-gesture permission prompt on iOS, needs HTTPS,
// and gives no usable reading at all indoors on many Android phones), so
// this always keeps the static doorOrientationNote/HUD visible and only
// adds the dynamic line on top of it when a real reading comes through -
// it never replaces the fallback.
function bearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function flipSide(side) {
  if (side === "left") return "right";
  if (side === "right") return "left";
  return side;
}

const compassWatch = { handler: null, lastResult: null };

function stopCompassWatch() {
  if (compassWatch.handler) window.removeEventListener("deviceorientation", compassWatch.handler);
  compassWatch.handler = null;
  compassWatch.lastResult = null;
}

// trainBearing: degrees, the train's current direction of travel.
// knownSide: the door side as reported facing the engine (the documented reference).
// onUpdate(text|null): called whenever the live reading changes.
function startCompassWatch(trainBearing, knownSide, onUpdate) {
  stopCompassWatch();
  if (trainBearing == null || !knownSide || typeof DeviceOrientationEvent === "undefined") {
    onUpdate(null);
    return;
  }
  const requestPerm = typeof DeviceOrientationEvent.requestPermission === "function"
    ? DeviceOrientationEvent.requestPermission()
    : Promise.resolve("granted");
  requestPerm.then((perm) => {
    if (perm !== "granted") { onUpdate(null); return; }
    compassWatch.handler = (e) => {
      const heading = e.webkitCompassHeading != null ? e.webkitCompassHeading
        : e.absolute && e.alpha != null ? (360 - e.alpha) % 360
        : null;
      if (heading == null) { onUpdate(null); return; }
      // Angular distance between where the phone faces and the train's own
      // bearing: near 0 = facing the same way the train is moving (facing
      // the engine), near 180 = facing the back.
      const rawDiff = ((heading - trainBearing) % 360 + 360) % 360;
      const diff = rawDiff > 180 ? 360 - rawDiff : rawDiff;
      const facingForward = diff < 90;
      const side = facingForward ? knownSide : flipSide(knownSide);
      const sideLabel = side === "left" ? t().left : side === "right" ? t().right : "";
      if (!sideLabel) { onUpdate(null); return; }
      const text = facingForward ? t().compassFacingForward(sideLabel) : t().compassFacingBack(sideLabel);
      compassWatch.lastResult = text;
      onUpdate(text);
    };
    window.addEventListener("deviceorientation", compassWatch.handler);
  }).catch(() => onUpdate(null));
}

function startDoorFlow(line, direction, station) {
  state.door = { line, direction, station };
  renderDoorFlow();
}

function renderDoorFlow() {
  const d = state.door;
  const exitToLines = () => { state.door = null; renderLinePicker(); };
  const finish = async (side) => {
    render(`<p class="sub">...</p>`);
    const ok = await submitDoorSide(d.line, d.direction, d.station, side);
    track("door_report_submitted", { side, ok });
    render(
      `<p>${ok ? t().reportThanks : t().reportFailed}</p>
       <button class="btn" id="done">${t().reportBack}</button>`,
      () => { document.getElementById("done").onclick = exitToLines; }
    );
  };
  render(
    `<h2>${t().doorWhich}</h2>
     <p class="sub">${displayName(d.station, state.lang)} - ${changeLabel(d.line)} ${directionLabel(d.line, d.direction)}</p>
     <button class="btn" id="left">${t().doorLeft}</button>
     <button class="btn" id="right">${t().doorRight}</button>
     <button class="btn" id="both">${t().doorBoth}</button>
     <button class="back" id="cancel">${t().reportCancel}</button>`,
    () => {
      document.getElementById("left").onclick = () => finish("left");
      document.getElementById("right").onclick = () => finish("right");
      document.getElementById("both").onclick = () => finish("both");
      document.getElementById("cancel").onclick = exitToLines;
    }
  );
}

// ---------- Coach Position Guide ----------
// Same reasoning as Door Position: there is no public, verified front-to-
// back coach order for Mumbai suburban rakes (checked - only aggregate
// seat-count breakdowns exist, which is a different thing), so this never
// ships a guessed "standard" layout. It starts empty per (line, car count)
// and only shows what commuters have actually reported. Also deliberately
// has no "Engine" coach - these are EMU rakes (no separate locomotive), so
// every car is one of the real coach types below. A report always counts
// cars from the city-end terminus (TERMINUS_TOWARDS_CITY) so "front" means
// the same physical end regardless of which direction a train is running.
const COACH_TYPES = {
  G: { en: "General", hi: "जनरल", mr: "जनरल" },
  L: { en: "Ladies", hi: "महिला", mr: "महिला" },
  FC: { en: "First Class", hi: "फर्स्ट क्लास", mr: "फर्स्ट क्लास" },
  H: { en: "Handicapped", hi: "दिव्यांग", mr: "दिव्यांग" },
  LFC: { en: "Ladies First Class", hi: "महिला फर्स्ट क्लास", mr: "महिला फर्स्ट क्लास" },
};
const coachLayoutCache = {};

function coachLayoutDocId(line, carCount) {
  return `${line}_${carCount}`;
}

async function fetchCoachLayout(line, carCount) {
  const key = coachLayoutDocId(line, carCount);
  if (coachLayoutCache[key] !== undefined) return coachLayoutCache[key];
  try {
    const snap = await liveRead(() => getDoc(doc(db, "coach_layouts", key)));
    coachLayoutCache[key] = snap.exists() ? snap.data() : null;
  } catch (e) {
    return null; // not remembered, so it is asked for again once back online
  }
  return coachLayoutCache[key];
}

async function submitCoachLayout(line, carCount, coaches) {
  const key = coachLayoutDocId(line, carCount);
  try {
    await setDoc(doc(db, "coach_layouts", key), { line, car_count: carCount, coaches, updated_at: Date.now() });
    coachLayoutCache[key] = { line, car_count: carCount, coaches };
    return true;
  } catch (e) {
    return false;
  }
}

function coachGuideHtml(line) {
  return `<details class="coach-guide" id="coach-guide-${line}">
    <summary>${t().coachGuideTitle}: ${changeLabel(line)}</summary>
    <div class="coach-toggle" id="coach-toggle-${line}">
      <button class="coach-toggle-btn active" data-cars="12">${t().car12}</button>
      <button class="coach-toggle-btn" data-cars="15">${t().car15}</button>
    </div>
    <div id="coach-track-${line}" class="coach-track-wrap"></div>
    <p class="sub coach-caption">${t().coachCaption} (${t().coachFromEnd} ${TERMINUS_TOWARDS_CITY[line]})</p>
    <button class="back" id="coach-report-${line}">${t().coachReportLink}</button>
  </details>`;
}

async function paintCoachTrack(line, carCount) {
  const slot = document.getElementById(`coach-track-${line}`);
  if (!slot) return;
  slot.innerHTML = `<p class="sub">${t().nextTrain}...</p>`;
  const data = await fetchCoachLayout(line, carCount);
  const slotNow = document.getElementById(`coach-track-${line}`);
  if (!slotNow) return;
  if (!data || !Array.isArray(data.coaches) || data.coaches.length === 0) {
    slotNow.innerHTML = `<p class="sub">${t().coachNoData}</p>`;
    return;
  }
  slotNow.innerHTML = `<div class="coach-track">${data.coaches
    .map((c) => `<span class="coach-chip coach-${c}">${c}</span>`)
    .join("")}</div>`;
}

function wireCoachGuide(line) {
  const details = document.getElementById(`coach-guide-${line}`);
  if (!details) return;
  let opened = false;
  details.addEventListener("toggle", () => {
    if (details.open && !opened) {
      opened = true;
      paintCoachTrack(line, "12");
    }
  });
  const toggleBox = document.getElementById(`coach-toggle-${line}`);
  toggleBox.querySelectorAll(".coach-toggle-btn").forEach((b) => {
    b.onclick = () => {
      toggleBox.querySelectorAll(".coach-toggle-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      paintCoachTrack(line, b.getAttribute("data-cars"));
    };
  });
  document.getElementById(`coach-report-${line}`).onclick = () => {
    const activeBtn = toggleBox.querySelector(".coach-toggle-btn.active");
    startCoachReportFlow(line, activeBtn ? activeBtn.getAttribute("data-cars") : "12");
  };
}

function startCoachReportFlow(line, carCount) {
  state.coachReport = { line, carCount };
  renderCoachReportFlow();
}

function renderCoachReportFlow() {
  const { line, carCount } = state.coachReport;
  const n = Number(carCount);
  const existing = coachLayoutCache[coachLayoutDocId(line, carCount)];
  const defaults = (existing && existing.coaches) || Array(n).fill("G");
  const options = Object.keys(COACH_TYPES);
  const exitToLines = () => { state.coachReport = null; renderLinePicker(); };
  const rows = Array.from({ length: n }, (_, i) => `
    <div class="coach-report-row">
      <span class="coach-report-pos">${i + 1}</span>
      <select class="coach-report-select" id="coach-pos-${i}">
        ${options.map((o) => `<option value="${o}" ${defaults[i] === o ? "selected" : ""}>${(COACH_TYPES[o][state.lang]) || COACH_TYPES[o].en}</option>`).join("")}
      </select>
    </div>`).join("");
  render(
    `<h2>${t().coachReportTitle}</h2>
     <p class="sub">${changeLabel(line)} - ${carCount}-Car - ${t().coachReportHint} (${t().coachFromEnd} ${TERMINUS_TOWARDS_CITY[line]})</p>
     <div class="coach-report-list">${rows}</div>
     <button class="btn btn-primary" id="coach-submit">${t().reportSubmit}</button>
     <button class="back" id="coach-cancel">${t().reportCancel}</button>`,
    () => {
      document.getElementById("coach-submit").onclick = async () => {
        const coaches = Array.from({ length: n }, (_, i) => document.getElementById(`coach-pos-${i}`).value);
        render(`<p class="sub">...</p>`);
        const ok = await submitCoachLayout(line, carCount, coaches);
        track("coach_layout_submitted", { line, carCount, ok });
        render(
          `<p>${ok ? t().reportThanks : t().reportFailed}</p>
           <button class="btn" id="done">${t().reportBack}</button>`,
          () => { document.getElementById("done").onclick = exitToLines; }
        );
      };
      document.getElementById("coach-cancel").onclick = exitToLines;
    }
  );
}

async function showResults(selectedIndex = 0) {
  const fromName = displayName(state.from, state.lang);
  const toName = displayName(state.to, state.lang);

  if (state.from === state.to) {
    const a = state.fromLandmark, b = state.toLandmark;
    const meters = a && b ? haversineMeters(a.lat, a.lon, b.lat, b.lon) : (a ? a.meters : (b ? b.meters : 0));
    if ((a || b) && meters > DIRECT_ROUTE_MIN_METERS) {
      render(directRouteHtml(a, b, state.from, meters), () => {
        document.getElementById("restart").onclick = renderLinePicker;
      });
      return;
    }
    render(
      `<p>${t().sameStation}</p>
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => { document.getElementById("restart").onclick = renderLinePicker; }
    );
    return;
  }

  render(`<p class="sub">${t().nextTrain}...</p>`);
  const anchor = searchAnchor();
  // "Can I catch it?" - only meaningful for a live, real-time-of-day search
  // (not a future date/time the user picked), and only once it's actually
  // late enough that getting stranded is a real risk.
  let lastTrainBanner = null;
  if (anchor.dateMode === "today") {
    const nowAbs = hhmmToMinutes(nowHHMM());
    if (nowAbs >= 1320 || nowAbs < 180) {
      const lastResult = lastTrainTonight(state.from, state.to, state.allTrainsByLine, anchor.baseDow, nowAbs);
      if (lastResult && lastResult.firstDepartAbs > nowAbs) {
        const remaining = lastResult.firstDepartAbs - nowAbs;
        const depAbsClock = lastResult.firstDepartAbs % 1440;
        const depClock = `${String(Math.floor(depAbsClock / 60)).padStart(2, "0")}:${String(depAbsClock % 60).padStart(2, "0")}`;
        lastTrainBanner = t().lastTrainBanner(depClock, remaining);
      }
    }
  }
  const filteredTrains = trainsFilteredByType(state.allTrainsByLine, state.homeTypeFilter);
  let plans = planJourney(state.from, state.to, filteredTrains, anchor.after, 3, anchor.baseDow);
  // planJourney() itself now rolls a leg over to its next-day recurrence
  // whenever every remaining run of that train on the selected date has
  // already passed (or doesn't operate that day of the week at all), so it
  // very rarely returns empty. What it can't tell the UI on its own is THAT
  // it rolled over: a first-leg departure whose clock time reads earlier
  // than the search anchor can only mean "a later day's recurrence of this
  // train" (searches only ever move forward from the anchor), which is
  // exactly the signal the next-day banner needs.
  let isNextDay = plans.length > 0 && hhmmToMinutes(plans[0].legs[0].depart) < hhmmToMinutes(anchor.after);
  if (plans.length === 0) {
    plans = planJourney(state.from, state.to, filteredTrains, "00:00", 3, anchor.baseDow);
    isNextDay = plans.length > 0;
  }
  // The type filter (e.g. "Fast Only") can genuinely have nothing to offer
  // on a route that's Slow-only end to end (most of Harbour/Uran/Trans-
  // Harbour) - rather than showing a dead end, fall back to every train and
  // say so plainly, instead of silently ignoring the commuter's choice.
  let typeFilterFellBack = false;
  if (plans.length === 0 && state.homeTypeFilter) {
    typeFilterFellBack = true;
    plans = planJourney(state.from, state.to, state.allTrainsByLine, anchor.after, 3, anchor.baseDow);
    isNextDay = plans.length > 0 && hhmmToMinutes(plans[0].legs[0].depart) < hhmmToMinutes(anchor.after);
    if (plans.length === 0) {
      plans = planJourney(state.from, state.to, state.allTrainsByLine, "00:00", 3, anchor.baseDow);
      isNextDay = plans.length > 0;
    }
  }
  const fares = await loadFares();

  if (plans.length === 0) {
    track("search_no_result", { from: state.from, to: state.to });
    // A GPS/landmark-only station (coordinates but no timetable - see
    // loadStationCoords) will never have a route: say so plainly instead of
    // suggesting the user just try a different date/time, which would
    // never help here.
    const noDataStation = !allStationsAnyLine().includes(state.from) ? fromName : !allStationsAnyLine().includes(state.to) ? toName : null;
    render(
      `<p>${noDataStation ? t().noScheduleData(noDataStation) : t().noMore(fromName, toName)}</p>
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => { document.getElementById("restart").onclick = renderLinePicker; }
    );
    return;
  }

  track(isNextDay ? "search_done_next_day" : "search_done", { from: state.from, to: state.to, changes: plans[0].changes });

  const pfBadge = (pf) => (pf ? ` &middot; PF ${pf}` : "");
  const arriveLine = (name, pf) => pf
    ? `<p class="sub">${t().arrives} ${displayName(name, state.lang)}: <span class="platform-badge">PF ${pf}</span></p>` : "";
  // Deboard/board platform numbers only ever come from this specific train's
  // own schedule data (never guessed) - except the one documented exception
  // below for Thane, since the Trans-Harbour line's source data carries no
  // platform numbers at all (see thaneFastSlowNote's comment history).
  const interchangePlatformHint = (station, deboardPf, boardPf, deboardLine, boardLine) => {
    const thaneApprox = station === "Thane" ? "~9/10" : null;
    const deboardDisplay = deboardPf || (deboardLine === "transharbour" ? thaneApprox : null);
    const boardDisplay = boardPf || (boardLine === "transharbour" ? thaneApprox : null);
    if (deboardDisplay && boardDisplay) return " " + t().deboardBoardPf(deboardDisplay, boardDisplay);
    if (deboardDisplay) return " " + t().deboardPfAt(deboardDisplay);
    if (boardDisplay) return " " + t().boardPfAt(boardDisplay);
    return "";
  };
  // Only honest for "right now, today": a custom future date/time or a
  // next-day fallback result isn't counting down from the actual present.
  const showCountdown = !isNextDay && state.journeyDateMode !== "custom" && state.journeyTimeMode !== "custom";
  const departureCountdownBadge = (boardTime) => {
    if (!showCountdown || !boardTime) return "";
    const mins = minutesUntilDeparture(boardTime);
    if (mins > 180) return ""; // Too far out to read as an urgent "board now" cue.
    return ` <span class="countdown-badge">${t().inMinutes(mins)}</span>`;
  };

  const legRows = async (leg, line) => {
    const doorMap = await fetchDoorSidesForLeg(line, leg.direction);
    return leg.route
      .map(([name, time]) => `<div class="route-row"><span class="time">${time}</span><span>${displayName(name, state.lang)} ${doorTagHtml(doorMap[name])}</span></div>`)
      .join("");
  };

  const bestIndex = selectedIndex >= 0 && selectedIndex < plans.length ? selectedIndex : 0;
  const best = plans[bestIndex];
  const lineNames = best.changes ? best.lines : [best.line];
  let anyDoorKnown = false;
  const legHud = async (line, leg) => {
    const side = await fetchDoorSide(line, leg.direction, leg.route[0][0]);
    if (!side) return "";
    anyDoorKnown = true;
    return trainDirectionHudHtml(side);
  };
  let mainBlock;
  if (best.changes === 0) {
    const leg = best.legs[0];
    mainBlock = `<p class="sub">${lineBadgeHtml(lineNames[0])} ${t().nextTrain} (${trainTypeBadgeHtml(leg.type).trim()}, ${leg.train_id}${pfBadge(leg.board_platform)}${await crowdBadge(leg)}${await doorBadge(lineNames[0], leg)}) - ${t().fullRoute}:${departureCountdownBadge(leg.route[0] && leg.route[0][1])}</p>${await legHud(lineNames[0], leg)}<div class="route-box line-${lineNames[0]}">${await legRows(leg, lineNames[0])}</div>${arriveLine(state.to, leg.alight_platform)}`;
  } else {
    const interchanges = best.interchanges || [best.interchange];
    const waypoints = [state.from, ...interchanges, state.to];
    const viaText = interchanges.map((s) => displayName(s, state.lang)).join(" then ");
    const plural = best.changes > 1 ? "s" : "";
    const sections = [];
    for (let i = 0; i < best.legs.length; i++) {
      const leg = best.legs[i];
      const legFrom = displayName(waypoints[i], state.lang);
      const legTo = displayName(waypoints[i + 1], state.lang);
      const interchangeBanner = i > 0
        ? `<p class="interchange-banner">🚂 ${legFrom} - ${t().interchangeSwitchTo(t().lineLabels[lineNames[i]] || changeLabel(lineNames[i]))}${interchangePlatformHint(waypoints[i], best.legs[i - 1].alight_platform, leg.board_platform, lineNames[i - 1], lineNames[i])}</p>`
        : "";
      const countdown = i === 0 ? departureCountdownBadge(leg.route[0] && leg.route[0][1]) : "";
      sections.push(`${interchangeBanner}<p class="sub">${lineBadgeHtml(lineNames[i])} ${legFrom} &rarr; ${legTo}${trainTypeBadgeHtml(leg.type)}${pfBadge(leg.board_platform)}${await crowdBadge(leg)}${await doorBadge(lineNames[i], leg)}${countdown}</p>
      ${await legHud(lineNames[i], leg)}<div class="route-box line-${lineNames[i]}">${await legRows(leg, lineNames[i])}</div>
      ${arriveLine(waypoints[i + 1], leg.alight_platform)}`);
    }
    mainBlock = `<p class="sub">${best.changes} change${plural}, via ${viaText}:</p>${sections.join("")}`;
  }
  const doorOrientationBlock = anyDoorKnown ? `<p class="sub">${t().doorOrientationNote}</p>` : "";
  const lastLeg = best.legs[best.legs.length - 1];
  const slowOnlyBanner = slowOnlyAlertHtml(lineNames[lineNames.length - 1], lastLeg.route, state.to);

  // Clickable, not just informational: tapping an alternate re-runs this
  // same screen with that plan promoted to "best" instead, so "via Dadar"
  // vs "via Kurla" actually shows that route's own stop-by-stop detail
  // rather than just naming it.
  const others = plans
    .map((p, i) => [p, i])
    .filter(([, i]) => i !== bestIndex)
    .map(([p, i]) => {
      const last = p.legs[p.legs.length - 1];
      const dep = p.legs[0].depart;
      const via = p.changes
        ? ` [via ${(p.interchanges || [p.interchange]).map((s) => displayName(s, state.lang)).join(" & ")}]`
        : "";
      return `<button class="route-row alt alt-btn" id="alt-${i}"><span class="time">${dep} &rarr; ${last.arrive}</span><span>${via || `[${p.legs[0].type}]`}</span></button>`;
    })
    .join("");

  const fare = getFare(fares, state.from, state.to);
  const amt = (v) => (v ? `Rs ${v}` : t().na);
  const fareBlock = fare
    ? `<p class="sub">${t().fare}:</p><div class="route-box">
         <div class="route-row"><span>${t().ticket}</span><span>2nd ${amt(fare["Second class"]["Regular Ticket"])} &middot; 1st ${amt(fare["First class"]["Regular Ticket"])} &middot; AC ${amt(fare["AC"]["Regular Ticket"])}</span></div>
         <div class="route-row"><span>${t().monthly}</span><span>2nd ${amt(fare["Second class"]["1 Month Pass"])} &middot; 1st ${amt(fare["First class"]["1 Month Pass"])} &middot; AC ${amt(fare["AC"]["1 Month Pass"])}</span></div>
       </div>`
    : "";

  const trainIds = new Set(best.legs.map((leg) => leg.train_id));
  const stationNames = new Set();
  best.legs.forEach((leg) => leg.route.forEach(([name]) => stationNames.add(name)));
  const allReports = await fetchReports();
  const alerts = matchingReports(allReports, trainIds, stationNames);
  const alertsBlock = reportAlertsHtml(alerts, state.lang);

  const doorButtonsHtml = best.legs
    .map((leg, i) => `<button class="quick-tool" id="door-link-${i + 1}">${t().reportDoorsFor}: ${displayName(leg.route[0][0], state.lang)}</button>`)
    .join("\n     ");

  const coachLines = [...new Set(lineNames)];
  const coachGuideBlock = coachLines.map((line) => coachGuideHtml(line)).join("");

  addRecent(state.from, state.to);
  const saved = isFavorite(state.from, state.to);
  const stationCoordsMap = flattenStationCoords(await loadStationCoords());
  const destCoords = stationCoordsMap[state.to];
  const hasDestCoords = !!destCoords && "geolocation" in navigator;
  const alertActive = arrivalAlert.station === state.to;

  render(
    `<button class="back" id="back">${t().searchAgain}</button>
     ${lastTrainBanner ? `<div class="last-train-banner">${lastTrainBanner}</div>` : ""}
     <div class="route-heading">
       <h2>${fromName} &rarr; ${toName}</h2>
       <button class="star-btn swap-btn" id="swap-btn" aria-label="${t().swapStations}" style="font-size:20px">🔄</button>
       <button class="star-btn ${saved ? "starred" : ""}" id="fav-toggle" aria-label="${saved ? t().savedRoute : t().saveRoute}">${saved ? "★" : "☆"}</button>
     </div>
     ${whenBarHtml(anchor)}
     ${saved ? `<p class="sub saved-hint">${t().savedHint}</p>` : ""}
     ${isNextDay ? `<p class="sub next-day-note">${t().nextDayNote}</p>` : ""}
     ${typeFilterFellBack ? `<p class="sub next-day-note">${t().filterFallbackNote(state.homeTypeFilter === "fast" ? t().filterFastOnly : t().filterAcLocal)}</p>` : ""}
     ${hasDestCoords ? `<button class="btn btn-primary journey-start-btn" id="journey-start">${t().startJourney}</button>
     <p class="sub journey-start-hint">${t().journeyStartHint}</p>
     <button class="btn ${alertActive ? "btn-primary" : ""}" id="arrival-alert-toggle">${alertActive ? t().alertStop : t().alertOnArrival}</button>
     ${alertActive ? `<p class="sub">${t().alertWatching(toName)}</p>` : ""}` : ""}
     ${alertsBlock}
     ${multimodalLegHtml(state.fromLandmark, state.from, "first")}
     ${slowOnlyBanner}
     ${mainBlock}
     ${doorOrientationBlock}
     ${multimodalLegHtml(state.toLandmark, state.to, "last")}
     ${others ? `<p class="sub">${t().alsoComing}</p><div class="route-box">${others}</div>` : ""}
     ${fareBlock}
     ${coachGuideBlock}
     ${railOneCtaHtml()}
     <button class="btn" id="restart">${t().newSearch}</button>
     <div class="quick-tools-grid" style="margin-top:10px">
       <button class="quick-tool" id="report-link">${t().reportIssue}</button>
       <button class="quick-tool" id="crowd-link">${t().reportCrowding}</button>
       ${doorButtonsHtml}
       <button class="quick-tool" id="emergency-link">\u{1F198} ${t().emergencyContacts}</button>
     </div>`,
    () => {
      document.getElementById("back").onclick = renderLinePicker;
      wireWhenBar(() => showResults(0));
      best.legs.forEach((leg, i) => {
        document.getElementById(`door-link-${i + 1}`).onclick = () => startDoorFlow(lineNames[i], leg.direction, leg.route[0][0]);
      });
      document.getElementById("restart").onclick = renderLinePicker;
      document.getElementById("swap-btn").onclick = (e) => {
        const tmp = state.from;
        state.from = state.to;
        state.to = tmp;
        // Swap the first/last-mile landmark flags along with the stations
        // themselves, or a landmark origin would wrongly reappear as the
        // destination's landmark after swapping.
        const tmpLandmark = state.fromLandmark;
        state.fromLandmark = state.toLandmark;
        state.toLandmark = tmpLandmark;
        track("swap_stations", {});
        // A brief rotation before the whole screen re-renders - render()
        // replaces #app's innerHTML outright, which would otherwise cut
        // the animation off at frame zero.
        e.currentTarget.classList.add("swap-spin");
        setTimeout(() => showResults(), 220);
      };
      document.getElementById("fav-toggle").onclick = () => {
        toggleFavorite(state.from, state.to);
        showResults();
      };
      document.getElementById("report-link").onclick = startReportFlow;
      document.getElementById("crowd-link").onclick = startCrowdFlow;
      document.getElementById("emergency-link").onclick = renderEmergencyContacts;
      wireRailOneCta(() => showResults(bestIndex));
      plans.forEach((p, i) => {
        if (i === bestIndex) return;
        const altBtn = document.getElementById(`alt-${i}`);
        if (altBtn) altBtn.onclick = () => { track("alt_route_selected", { index: i }); showResults(i); };
      });
      coachLines.forEach((line) => wireCoachGuide(line));
      if (hasDestCoords) {
        document.getElementById("arrival-alert-toggle").onclick = async () => {
          if (arrivalAlert.station === state.to) {
            stopArrivalAlert();
          } else {
            // Request Notification permission here, inside a real click -
            // asking for it later from a geolocation callback (no user
            // gesture) gets silently ignored by some browsers.
            if ("Notification" in window && Notification.permission === "default") {
              try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
            }
            if (Native.isNative()) { try { await Native.requestNotificationPermission(); } catch (e) {} }
            track("arrival_alarm_set", { station: state.to });
            await startArrivalAlert(state.to, bestIndex);
          }
          showResults(bestIndex);
        };
        document.getElementById("journey-start").onclick = () => {
          startLiveJourney(best, bestIndex, stationCoordsMap, lineNames);
        };
      }
    }
  );
}

// ---------- Install to home screen ----------
// This is a real PWA (manifest + service worker), so it can be installed
// like an app instead of re-typed/re-bookmarked every time - most people
// just don't know a website can do that, so make it an explicit offer
// instead of relying on the browser's own easy-to-miss menu item.
let deferredInstallPrompt = null;
let isStandaloneApp = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

function isIOSDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
}

// Voice search via the Web Speech API - real and free, but unevenly
// supported (notably absent on iOS Safari and some Firefox builds), so
// the mic button only ever renders when this feature-detect succeeds
// rather than showing a control that would silently do nothing.
const SpeechRecognitionAPI = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const VOICE_LANG_CODES = { en: "en-IN", hi: "hi-IN", mr: "mr-IN" };

function startVoiceSearch(micBtn, onTranscript) {
  if (!SpeechRecognitionAPI) return;
  const recognition = new SpeechRecognitionAPI();
  recognition.lang = VOICE_LANG_CODES[state.lang] || "en-IN";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  micBtn.classList.add("mic-listening");
  track("voice_search_started", { lang: recognition.lang });
  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    track("voice_search_result", { chars: transcript.length });
    onTranscript(transcript);
  };
  recognition.onerror = (event) => {
    micBtn.classList.remove("mic-listening");
    track("voice_search_error", { error: event.error });
    const messages = {
      "not-allowed": t().voiceErrorDenied,
      "permission-denied": t().voiceErrorDenied,
      "no-speech": t().voiceErrorNoSpeech,
      "audio-capture": t().voiceErrorNoMic,
      network: t().voiceErrorNetwork,
    };
    showToast(messages[event.error] || t().voiceErrorGeneric);
  };
  recognition.onend = () => { micBtn.classList.remove("mic-listening"); };
  try { recognition.start(); } catch (e) { micBtn.classList.remove("mic-listening"); showToast(t().voiceErrorGeneric); }
}

function hasAcceptedDisclaimer() {
  try { return !!localStorage.getItem(DISCLAIMER_KEY); } catch (e) { return false; }
}

function onHomeScreen() {
  return !state.line && !state.from && !state.report && !state.crowd && !state.door && !state.coachReport && hasAcceptedDisclaimer();
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (onHomeScreen()) renderLinePicker();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  isStandaloneApp = true;
  if (onHomeScreen()) renderLinePicker();
});

async function handleInstallClick() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  track("install_prompt_outcome", { outcome: choice.outcome });
  deferredInstallPrompt = null;
  if (onHomeScreen()) renderLinePicker();
}

if (hasAcceptedDisclaimer()) {
  // Only ask for a language on the very first launch (or if it was never
  // saved) - a returning visitor already has mitra_lang and the top-right
  // switch if they ever want to change it, so re-asking every open would
  // just be an extra tap between them and the app they already chose.
  if (hasSavedLang) renderLinePicker();
  else renderLanguagePicker();
} else if (hasSavedLang) {
  renderDisclaimerGate();
} else {
  // Brand-new visitor, nothing saved yet: ask the language first so the
  // disclaimer itself - the very first text a Hindi/Marathi reader would
  // see - isn't forced into English before they ever get a choice.
  renderLanguagePicker(renderDisclaimerGate);
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  });
}

// ---------- Native app shell (no-op on the plain web build) ----------
// Every screen here renders its own "back" control as a button with
// id="back" (checked across the whole file), and the one full-screen
// overlay that isn't a normal screen - the arrival alert - uses
// id="alert-dismiss" instead. So the Android hardware back button can
// reuse whatever control is already on screen rather than needing every
// render* function to register a handler individually.
let lastBackPressAt = 0;

function showToast(message, durationMs = 2500) {
  const el = document.createElement("div");
  el.className = "exit-toast";
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), durationMs);
}

function showExitToast() {
  showToast(t().exitPressAgain, 2000);
}

function handleHardwareBackButton() {
  const backBtn = document.getElementById("back");
  if (backBtn) { backBtn.click(); return; }
  const dismissBtn = document.getElementById("alert-dismiss");
  if (dismissBtn) { dismissBtn.click(); return; }
  if (onHomeScreen()) {
    const now = Date.now();
    if (now - lastBackPressAt < 2000) {
      Native.exitApp();
    } else {
      lastBackPressAt = now;
      showExitToast();
    }
  }
  // Else: a screen with no back control and not the home screen (disclaimer
  // gate / language picker) - nothing sensible to do, so do nothing rather
  // than exit the app unexpectedly from a first-launch screen.
}

Native.nativeBootstrap(handleHardwareBackButton).then(() => {
  if (Native.nativeBootstrap.hideSplash) Native.nativeBootstrap.hideSplash();
});

// Retries any crowd check-in / exit-report write that failed earlier
// (offline, or Firestore/App Check rejecting the request) - see
// queueWrite() calls in submitCrowdCheckin()/submitStationInfo().
async function drainNativeWriteQueue() {
  await Native.drainQueue(async (kind, payload) => {
    if (kind === "crowd_checkin") {
      return addDoc(collection(db, "crowd_checkins"), payload).then(() => true).catch(() => false);
    }
    if (kind === "station_exit") {
      return setDoc(doc(db, "station_exits", payload.docId), payload.data).then(() => true).catch(() => false);
    }
    return true;
  });
}
drainNativeWriteQueue();
window.addEventListener("online", drainNativeWriteQueue);
