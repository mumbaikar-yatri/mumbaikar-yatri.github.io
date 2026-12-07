// Mumbai Local Mitra - client-side only, no backend, no server cost.
// Ports the same lookup logic validated in lookup.py (Phase 0/1) to JS.

const PAGE_SIZE = 8;

function track(eventName, params) {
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
};

const UI_STRINGS = {
  en: {
    appTitle: "Mumbaikar Yatri", tagline: "Next train, no app, no ads. Tap your line.",
    whereNow: "Where are you now?", whereTo: "Where do you want to go?",
    searchPlaceholder: "Type to search, e.g. Dadar", noMatch: "No station matches - check the spelling.",
    prev: "« Prev", next: "Next »", nextTrain: "Next train", fullRoute: "full route",
    alsoComing: "Also coming up:", newSearch: "New search", searchAgain: "← Search again",
    sameStation: "That's the same station twice.",
    noMore: (a, b) => `No more trains today from ${a} to ${b}. Try again tomorrow morning.`,
    lineLabels: { western: "Western Line", central: "Central Line", harbour: "Harbour Line", uran: "Uran Line" },
    fare: "Fare", ticket: "Ticket", monthly: "Monthly", na: "n/a", arrives: "Arrives",
    stationMap: "Station Map", backWord: "Back",
    searchAnyStation: "Search any station (A to B)", orPickLine: "or pick your line:",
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
  },
  hi: {
    appTitle: "मुंबईकर यात्री", tagline: "अगली ट्रेन, बिना ऐप, बिना विज्ञापन। अपनी लाइन चुनें।",
    whereNow: "आप अभी कहाँ हैं?", whereTo: "आपको कहाँ जाना है?",
    searchPlaceholder: "खोजने के लिए टाइप करें, जैसे दादर", noMatch: "कोई स्टेशन नहीं मिला - स्पेलिंग जाँचें।",
    prev: "« पीछे", next: "आगे »", nextTrain: "अगली ट्रेन", fullRoute: "पूरा रूट",
    alsoComing: "यह भी आ रही हैं:", newSearch: "नई खोज", searchAgain: "← फिर से खोजें",
    sameStation: "यह एक ही स्टेशन दो बार है।",
    noMore: (a, b) => `${a} से ${b} के लिए आज और ट्रेन नहीं है। कल सुबह फिर कोशिश करें।`,
    lineLabels: { western: "वेस्टर्न लाइन", central: "सेंट्रल लाइन", harbour: "हार्बर लाइन", uran: "उरण लाइन" },
    fare: "किराया", ticket: "टिकट", monthly: "मासिक पास", na: "उपलब्ध नहीं", arrives: "पहुँचेगी",
    stationMap: "स्टेशन मैप", backWord: "पीछे",
    searchAnyStation: "कोई भी स्टेशन खोजें (A से B)", orPickLine: "या अपनी लाइन चुनें:",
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
  },
  mr: {
    appTitle: "मुंबईकर यात्री", tagline: "पुढची ट्रेन, अ‍ॅप नाही, जाहिरात नाही. तुमची लाईन निवडा.",
    whereNow: "तुम्ही आत्ता कुठे आहात?", whereTo: "तुम्हाला कुठे जायचं आहे?",
    searchPlaceholder: "शोधण्यासाठी टाइप करा, उदा. दादर", noMatch: "कोणतेही स्टेशन सापडले नाही - स्पेलिंग तपासा.",
    prev: "« मागे", next: "पुढे »", nextTrain: "पुढची ट्रेन", fullRoute: "संपूर्ण मार्ग",
    alsoComing: "या सुद्धा येत आहेत:", newSearch: "नवीन शोध", searchAgain: "← पुन्हा शोधा",
    sameStation: "हे एकच स्टेशन दोनदा आहे.",
    noMore: (a, b) => `${a} ते ${b} साठी आज आणखी ट्रेन नाही. उद्या सकाळी पुन्हा प्रयत्न करा.`,
    lineLabels: { western: "वेस्टर्न लाईन", central: "सेंट्रल लाईन", harbour: "हार्बर लाईन", uran: "उरण लाईन" },
    fare: "भाडे", ticket: "तिकीट", monthly: "मासिक पास", na: "उपलब्ध नाही", arrives: "पोहोचेल",
    stationMap: "स्टेशन मॅप", backWord: "मागे",
    searchAnyStation: "कोणतेही स्टेशन शोधा (A ते B)", orPickLine: "किंवा तुमची लाईन निवडा:",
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
  },
};

function displayName(englishName, lang) {
  if (lang === "en") return englishName;
  return (STATION_NAMES[englishName] && STATION_NAMES[englishName][lang]) || englishName;
}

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

function nextTrains(source, destination, trains, after, limit = 4) {
  const results = [];
  for (const train of trains) {
    const stops = train.stops;
    if (!(source in stops) || !(destination in stops)) continue;
    const names = Object.keys(stops);
    const srcI = names.indexOf(source);
    const dstI = names.indexOf(destination);
    if (srcI >= dstI) continue;
    if (stops[source] < after) continue;
    const platforms = train.platforms || {};
    results.push({
      train_id: train.train_id,
      type: train.type || "",
      direction: train.direction || "",
      depart: stops[source],
      arrive: stops[destination],
      route: names.slice(srcI, dstI + 1).map((name) => [name, stops[name]]),
      board_platform: platforms[source] || null,
      alight_platform: platforms[destination] || null,
    });
  }
  results.sort((a, b) => (a.depart < b.depart ? -1 : 1));
  return results.slice(0, limit);
}

// ---------- A to B interchange planner ----------
// Mirrors lookup.py's plan_journey(): finds a direct (0-change) route if
// source and destination share a line, otherwise searches every
// (line_from, line_to, interchange) combination for a working 1-change
// route, same as m-indicator's own "A to B" planner (verified against its
// Andheri->Thane example: both found "via Dadar" among the results).
const CHANGE_BUFFER_MINUTES = 3;

function linesOfStation(name, allTrainsByLine) {
  const lines = [];
  for (const [line, trains] of Object.entries(allTrainsByLine)) {
    if (allStations(trains).includes(name)) lines.push(line);
  }
  return lines;
}

function interchangeStations(trainsA, trainsB) {
  const a = new Set(allStations(trainsA));
  return allStations(trainsB).filter((name) => a.has(name));
}

function addMinutes(hhmm, minutes) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const hh = Math.floor((total % 1440) / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function planJourney(source, destination, allTrainsByLine, after, limit = 3) {
  const sourceLines = linesOfStation(source, allTrainsByLine);
  const destLines = linesOfStation(destination, allTrainsByLine);
  if (!sourceLines.length || !destLines.length) return [];

  const common = sourceLines.filter((l) => destLines.includes(l));
  if (common.length) {
    const plans = [];
    for (const line of common) {
      for (const leg of nextTrains(source, destination, allTrainsByLine[line], after, limit)) {
        plans.push({ changes: 0, legs: [leg], line });
      }
    }
    plans.sort((a, b) => (a.legs[0].depart < b.legs[0].depart ? -1 : 1));
    return plans.slice(0, limit);
  }

  const candidates = [];
  for (const lineFrom of sourceLines) {
    for (const lineTo of destLines) {
      if (lineFrom === lineTo) continue;
      for (const interchange of interchangeStations(allTrainsByLine[lineFrom], allTrainsByLine[lineTo])) {
        if (interchange === source || interchange === destination) continue;
        const leg1List = nextTrains(source, interchange, allTrainsByLine[lineFrom], after, 1);
        if (!leg1List.length) continue;
        const leg1 = leg1List[0];
        const connectAfter = addMinutes(leg1.arrive, CHANGE_BUFFER_MINUTES);
        const leg2List = nextTrains(interchange, destination, allTrainsByLine[lineTo], connectAfter, 1);
        if (!leg2List.length) continue;
        const leg2 = leg2List[0];
        candidates.push({ changes: 1, legs: [leg1, leg2], interchange, lines: [lineFrom, lineTo] });
      }
    }
  }
  candidates.sort((a, b) => (a.legs[1].arrive < b.legs[1].arrive ? -1 : 1));

  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    const key = `${c.legs[0].depart}|${c.legs[1].arrive}|${c.lines.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
  }
  if (unique.length) return unique.slice(0, limit);

  // Two changes: only reached when no single interchange works - e.g.
  // Uran only shares stations with Harbour, so reaching Western or
  // Central from Uran always lands here (Uran -> Harbour -> the rest).
  const twoCandidates = [];
  for (const lineFrom of sourceLines) {
    for (const lineMid of ALL_LINE_KEYS) {
      if (lineMid === lineFrom) continue;
      for (const lineTo of destLines) {
        if (lineTo === lineFrom || lineTo === lineMid) continue;
        for (const ic1 of interchangeStations(allTrainsByLine[lineFrom], allTrainsByLine[lineMid])) {
          if (ic1 === source || ic1 === destination) continue;
          const leg1List = nextTrains(source, ic1, allTrainsByLine[lineFrom], after, 1);
          if (!leg1List.length) continue;
          const leg1 = leg1List[0];
          const after2 = addMinutes(leg1.arrive, CHANGE_BUFFER_MINUTES);
          for (const ic2 of interchangeStations(allTrainsByLine[lineMid], allTrainsByLine[lineTo])) {
            if (ic2 === source || ic2 === destination || ic2 === ic1) continue;
            const leg2List = nextTrains(ic1, ic2, allTrainsByLine[lineMid], after2, 1);
            if (!leg2List.length) continue;
            const leg2 = leg2List[0];
            const after3 = addMinutes(leg2.arrive, CHANGE_BUFFER_MINUTES);
            const leg3List = nextTrains(ic2, destination, allTrainsByLine[lineTo], after3, 1);
            if (!leg3List.length) continue;
            const leg3 = leg3List[0];
            twoCandidates.push({
              changes: 2, legs: [leg1, leg2, leg3],
              interchanges: [ic1, ic2], lines: [lineFrom, lineMid, lineTo],
            });
          }
        }
      }
    }
  }
  twoCandidates.sort((a, b) => (a.legs[2].arrive < b.legs[2].arrive ? -1 : 1));

  const seen2 = new Set();
  const unique2 = [];
  for (const c of twoCandidates) {
    const key = `${c.legs[0].depart}|${c.legs[2].arrive}|${c.lines.join(",")}`;
    if (seen2.has(key)) continue;
    seen2.add(key);
    unique2.push(c);
  }
  return unique2.slice(0, limit);
}

// ---------- UI ----------

const ALL_LINE_KEYS = ["western", "central", "harbour", "uran"];
let allLinesLoaded = false;

const app = document.getElementById("app");
const state = { line: null, from: null, to: null, page: 0, trains: null, query: "", lang: "en", allTrainsByLine: {}, map: null };

try {
  const saved = localStorage.getItem("mitra_lang");
  if (saved && UI_STRINGS[saved]) state.lang = saved;
} catch (e) { /* localStorage unavailable - default to English */ }

function t() { return UI_STRINGS[state.lang]; }

function render(html, onReady) {
  app.innerHTML = html;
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
        renderLanguagePicker();
      };
    }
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

function renderLanguagePicker() {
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
          renderLinePicker();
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
const MAX_RECENT = 5;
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

function renderLinePicker() {
  state.line = state.from = state.to = null;
  const favorites = loadRouteList(FAVORITES_KEY);
  const recent = loadRouteList(RECENT_KEY).filter(
    (r) => !favorites.some((f) => f.from === r.from && f.to === r.to)
  );
  render(
    `<img class="hero-banner" src="icons/banner.jpg" alt="Mumbai local train" />
     <h1>${t().appTitle}</h1>
     <p class="sub">${t().tagline}</p>
     ${!isStandaloneApp && deferredInstallPrompt ? `<button class="install-banner" id="install-btn">📲 ${t().installApp}</button>` : ""}
     ${!isStandaloneApp && !deferredInstallPrompt && isIOSDevice() ? `<p class="sub install-hint">📲 ${t().iosInstallHint}</p>` : ""}
     <button class="btn btn-primary" id="any-search" style="margin-bottom:8px">${t().searchAnyStation}</button>
     <p class="sub" style="margin-top:14px">${t().yourRoutes}</p>
     ${favorites.length ? `<div class="btn-list" id="favorites"></div>` : `<p class="sub hint">${t().noFavoritesYet}</p>`}
     ${recent.length ? `<p class="sub" style="margin-top:14px">${t().recentSearches}</p><div class="btn-list" id="recent"></div>` : ""}
     <p class="sub" style="margin-top:14px">${t().orPickLine}</p>
     <div class="btn-list" id="lines"></div>
     <button class="back" id="map-link" style="margin-top:4px">${t().stationMap}</button>
     <button class="back" id="change-lang" style="margin-top:4px">English / हिंदी / मराठी</button>
     <button class="back" id="disclaimer-link" style="margin-top:4px">${t().disclaimerLink}</button>`,
    () => {
      if (favorites.length) renderRouteRows(document.getElementById("favorites"), favorites, true);
      if (recent.length) renderRouteRows(document.getElementById("recent"), recent, false);
      const box = document.getElementById("lines");
      Object.entries(t().lineLabels).forEach(([key, label]) => {
        const b = document.createElement("button");
        b.className = "btn";
        b.textContent = label;
        b.onclick = () => selectLine(key);
        box.appendChild(b);
      });
      document.getElementById("any-search").onclick = startAnyStationSearch;
      document.getElementById("map-link").onclick = startMapFlow;
      document.getElementById("change-lang").onclick = renderLanguagePicker;
      document.getElementById("disclaimer-link").onclick = () => renderDisclaimerView(renderLinePicker);
      const installBtn = document.getElementById("install-btn");
      if (installBtn) installBtn.onclick = handleInstallClick;
    }
  );
}

function startAnyStationSearch() {
  state.line = null;
  state.page = 0;
  state.query = "";
  renderStationPicker("from", false, true);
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

async function renderStationPicker(step, focusSearch, anyLine) {
  if ((step === "to" || anyLine) && !allLinesLoaded) {
    render(`<p class="sub">Loading all lines (for cross-line routes)...</p>`);
    await Promise.all(
      ALL_LINE_KEYS.filter((l) => !state.allTrainsByLine[l]).map(async (l) => {
        state.allTrainsByLine[l] = await loadLine(l);
      })
    );
    allLinesLoaded = true;
  }

  const stations = (step === "to" || anyLine) ? allStationsAnyLine() : orderedStations(state.line, state.trains);
  const query = state.query || "";
  const label = step === "from" ? t().whereNow : t().whereTo;
  const backLabel = anyLine ? t().appTitle : t().lineLabels[state.line];

  let visible, showNav = false, start = 0, totalPages = 1;
  if (query) {
    visible = stations.filter((name) => matchesQuery(name, query));
  } else {
    start = state.page * PAGE_SIZE;
    visible = stations.slice(start, start + PAGE_SIZE);
    totalPages = Math.ceil(stations.length / PAGE_SIZE);
    showNav = true;
  }

  render(
    `<button class="back" id="back">&larr; ${backLabel}</button>
     <h2>${label}</h2>
     <input type="text" id="station-search" class="search-box" placeholder="${t().searchPlaceholder}"
            autocomplete="off" value="${query.replace(/"/g, "&quot;")}" />
     <div class="btn-list" id="stations"></div>
     ${visible.length === 0 ? `<p class="sub">${t().noMatch}</p>` : ""}
     ${showNav ? `<div class="nav">
       <button id="prev" ${state.page === 0 ? "disabled" : ""}>${t().prev}</button>
       <span>${state.page + 1} / ${totalPages}</span>
       <button id="next" ${start + PAGE_SIZE >= stations.length ? "disabled" : ""}>${t().next}</button>
     </div>` : ""}`,
    () => {
      document.getElementById("back").onclick = renderLinePicker;
      document.getElementById("stations").append(
        ...visible.map((name) => {
          const b = document.createElement("button");
          b.className = "btn";
          b.textContent = displayName(name, state.lang);
          b.onclick = () => selectStation(step, name, anyLine);
          return b;
        })
      );
      const searchBox = document.getElementById("station-search");
      searchBox.oninput = (e) => {
        state.query = e.target.value;
        state.page = 0;
        renderStationPicker(step, true, anyLine);
      };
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
    renderStationPicker("to", false, anyLine);
  } else {
    state.to = name;
    showResults();
  }
}

// ---------- Live Crowding Indication ----------
// No source (ours or m-indicator's own) has real ridership/sensor data for
// Mumbai locals - there is none publicly available. This is a heuristic
// "typical crowding" estimate from the well-known commute pattern: "up"
// always leads toward Churchgate/CSMT, "down" always away from it, across
// all 3 lines (confirmed from our own data), so inbound trains are packed
// in the morning and outbound ones in the evening. A live crowd-sourced
// report (see the Artifact's "Report crowding") overrides this when one
// is available - that part needs a shared backend the plain PWA doesn't
// have, so this file only ever shows the typical-conditions estimate.
const AM_PEAK = [7 * 60 + 30, 11 * 60];
const PM_PEAK = [17 * 60 + 30, 21 * 60];
const DAY_SHOULDER = [11 * 60, 17 * 60 + 30];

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

// ---------- Station Map ----------
// M-Indicator has no public platform-layout-diagram data (checked - none
// exists). This derives the practically useful part from data we already
// have: for each (line, direction) serving a station, which platform its
// trains actually use most often, graded by confidence rather than always
// asserting the top one (busy stations like Borivali spread trains across
// several platforms with no clear majority).
const MIN_PLATFORM_SAMPLE = 5;
const TERMINUS_TOWARDS_CITY = { western: "Churchgate", central: "CSMT", harbour: "CSMT", uran: "CBD Belapur" };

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
  state.map = { query: "", page: 0 };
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
    const guide = stationPlatformGuide(mp.station);
    const rows = guide.length
      ? guide.map((r) => `<div class="route-row"><span>${changeLabel(r.line)} ${directionLabel(r.line, r.direction)}</span><span>${platformGuidePhrase(r)}</span></div>`).join("")
      : `<div class="route-row">No platform data available for ${displayName(mp.station, state.lang)} yet.</div>`;
    render(
      `<button class="back" id="back">&larr; ${t().backWord}</button>
       <h2>${displayName(mp.station, state.lang)}</h2>
       <div class="route-box">${rows}</div>
       <p class="sub">Based on how often each platform shows up in the timetable data - not an official diagram, and can change day to day.</p>
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => {
        document.getElementById("back").onclick = () => { mp.station = null; renderMapFlow(); };
        document.getElementById("restart").onclick = exitToLines;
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

async function showResults() {
  const fromName = displayName(state.from, state.lang);
  const toName = displayName(state.to, state.lang);

  if (state.from === state.to) {
    render(
      `<p>${t().sameStation}</p>
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => { document.getElementById("restart").onclick = renderLinePicker; }
    );
    return;
  }

  render(`<p class="sub">${t().nextTrain}...</p>`);
  const plans = planJourney(state.from, state.to, state.allTrainsByLine, nowHHMM());
  const fares = await loadFares();

  if (plans.length === 0) {
    track("search_no_result", { from: state.from, to: state.to });
    render(
      `<p>${t().noMore(fromName, toName)}</p>
       <button class="btn" id="restart">${t().newSearch}</button>`,
      () => { document.getElementById("restart").onclick = renderLinePicker; }
    );
    return;
  }

  track("search_done", { from: state.from, to: state.to, changes: plans[0].changes });

  const pfBadge = (pf) => (pf ? ` &middot; PF ${pf}` : "");
  const crowdBadge = (leg) => ` &middot; Crowding: ${crowdLevel(leg.direction, leg.depart)} (typical)`;
  const arriveLine = (name, pf) => pf
    ? `<p class="sub">${t().arrives} ${displayName(name, state.lang)}: PF ${pf}</p>` : "";

  const legRows = (leg) => leg.route
    .map(([name, time]) => `<div class="route-row"><span class="time">${time}</span><span>${displayName(name, state.lang)}</span></div>`)
    .join("");

  const best = plans[0];
  let mainBlock;
  if (best.changes === 0) {
    const leg = best.legs[0];
    mainBlock = `<p class="sub">${t().nextTrain} (${leg.type}, ${leg.train_id}${pfBadge(leg.board_platform)}${crowdBadge(leg)}) - ${t().fullRoute}:</p><div class="route-box">${legRows(leg)}</div>${arriveLine(state.to, leg.alight_platform)}`;
  } else {
    const interchanges = best.interchanges || [best.interchange];
    const waypoints = [state.from, ...interchanges, state.to];
    const viaText = interchanges.map((s) => displayName(s, state.lang)).join(" then ");
    const plural = best.changes > 1 ? "s" : "";
    const sections = best.legs
      .map((leg, i) => {
        const legFrom = displayName(waypoints[i], state.lang);
        const legTo = displayName(waypoints[i + 1], state.lang);
        return `<p class="sub">${changeLabel(best.lines[i])}: ${legFrom} &rarr; ${legTo}${pfBadge(leg.board_platform)}${crowdBadge(leg)}</p>
      <div class="route-box">${legRows(leg)}</div>
      ${arriveLine(waypoints[i + 1], leg.alight_platform)}`;
      })
      .join("");
    mainBlock = `<p class="sub">${best.changes} change${plural}, via ${viaText}:</p>${sections}`;
  }

  const others = plans
    .slice(1)
    .map((p) => {
      const last = p.legs[p.legs.length - 1];
      const dep = p.legs[0].depart;
      const via = p.changes
        ? ` [via ${(p.interchanges || [p.interchange]).map((s) => displayName(s, state.lang)).join(" & ")}]`
        : "";
      return `<div class="route-row alt"><span class="time">${dep} &rarr; ${last.arrive}</span><span>${via || `[${p.legs[0].type}]`}</span></div>`;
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

  addRecent(state.from, state.to);
  const saved = isFavorite(state.from, state.to);

  render(
    `<button class="back" id="back">${t().searchAgain}</button>
     <div class="route-heading">
       <h2>${fromName} &rarr; ${toName}</h2>
       <button class="star-btn ${saved ? "starred" : ""}" id="fav-toggle" aria-label="${saved ? t().savedRoute : t().saveRoute}">${saved ? "★" : "☆"}</button>
     </div>
     ${saved ? `<p class="sub saved-hint">${t().savedHint}</p>` : ""}
     ${mainBlock}
     ${others ? `<p class="sub">${t().alsoComing}</p><div class="route-box">${others}</div>` : ""}
     ${fareBlock}
     <button class="btn" id="restart">${t().newSearch}</button>`,
    () => {
      document.getElementById("back").onclick = renderLinePicker;
      document.getElementById("restart").onclick = renderLinePicker;
      document.getElementById("fav-toggle").onclick = () => {
        toggleFavorite(state.from, state.to);
        showResults();
      };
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

function hasAcceptedDisclaimer() {
  try { return !!localStorage.getItem(DISCLAIMER_KEY); } catch (e) { return false; }
}

function onHomeScreen() {
  return !state.line && !state.from && hasAcceptedDisclaimer();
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
  renderLanguagePicker();
} else {
  renderDisclaimerGate();
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  });
}
