/**
 * SitesApi.gs — SABAN SITES PRO v2
 * getSites + getSiteDetails + enrichSitesDistanceAndGps
 * Spreadsheet: 1FsLseQrKbIj_AvlE6-dW4J12Gr88P3uaoFVBjEcUjsw
 *
 * טאבים נתמכים:
 * - אתרי_לקוחות (M=lat, N=lng, O=roadHarashKm/distHarashKm, P=driveHarashMin, Q=roadTalmidKm/distTalmidKm, R=driveTalmidMin)
 * - היסטוריית_ביקורים (ביקורים חוזרים באותו אתר)
 * - סשנים_PTO / איתוראן_PTO (פתיחות/סגירות מנוף)
 * - כתב יד (חלונות מנוף בכתב יד, החזרות, חותמות מחסן)
 * - ארכיון_תעודות_גליה (תעודות משלוח מאומתות, מק"טים, פקדונות 60002/60060, קישורי Drive PDF)
 * - מילון_לוגיסט (שמות מוצר רשמיים לפי מק"ט)
 *
 * מיפוי לפי כותרות (לא אינדקס קשיח). אין המצאת קואורדינטות, זמנים או רשומות חסרות.
 */
var SITES_TAB = "אתרי_לקוחות";
var VISITS_HISTORY_TAB = "היסטוריית_ביקורים";
var PTO_SESSIONS_TAB = "סשנים_PTO";
var PTO_EVENTS_TAB = "איתוראן_PTO";
var HANDWRITTEN_TAB = "כתב יד";
var GALYA_ARCHIVE_TAB = "ארכיון_תעודות_גליה";
var DICT_TAB = "מילון_לוגיסט";

function _sitesNormHeader_(h) {
  return String(h || "")
    .replace(/[\u200f\u200e]/g, "")
    .toLowerCase()
    .replace(/["'״׳’`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function _sitesNormText_(s) {
  return String(s || "")
    .replace(/[\u200f\u200e]/g, "")
    .toLowerCase()
    .replace(/["'״׳’`.,_\-/\\():;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function _sitesDigits_(s) {
  return String(s || "")
    .replace(/\.0+$/, "")
    .replace(/[^0-9]/g, "");
}

function _sitesHeaderIndex_(headers, aliases) {
  var normed = headers.map(_sitesNormHeader_);
  for (var a = 0; a < aliases.length; a++) {
    var want = _sitesNormHeader_(aliases[a]);
    for (var i = 0; i < normed.length; i++) {
      if (normed[i] === want) return i;
    }
  }
  for (var b = 0; b < aliases.length; b++) {
    var w = _sitesNormHeader_(aliases[b]);
    if (!w) continue;
    for (var j = 0; j < normed.length; j++) {
      if (normed[j].indexOf(w) >= 0 || w.indexOf(normed[j]) >= 0) return j;
    }
  }
  return -1;
}

function _sitesNum_(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && isFinite(v)) return v;
  var s = String(v).replace(",", ".").replace(/[^\d.\-]/g, "");
  if (!s) return null;
  var n = Number(s);
  return isFinite(n) ? n : null;
}

function _sitesIsValidCoords_(lat, lng) {
  return (
    lat != null &&
    lng != null &&
    isFinite(lat) &&
    isFinite(lng) &&
    !(lat === 0 && lng === 0) &&
    lat >= 29 &&
    lat <= 34 &&
    lng >= 33 &&
    lng <= 37
  );
}

function _sitesDefaultWarehouses_() {
  return [
    {
      id: "harash_10",
      key: "harash_10",
      name: "מחסן החרש 10",
      short: "חרש 10",
      address: "החרש 10, הוד השרון",
      lat: 32.1508,
      lng: 34.8926,
    },
    {
      id: "hatalmid_6",
      key: "hatalmid_6",
      name: "מחסן התלמיד 6",
      short: "תלמיד 6",
      address: "התלמיד 6, הוד השרון",
      lat: 32.1544,
      lng: 34.8886,
    },
  ];
}

function _sitesReadSheetObjects_(ss, tabName) {
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) return [];
  var display = sheet.getDataRange().getDisplayValues();
  if (!display || display.length < 2) return [];
  var headers = display[0].map(function (h) {
    return String(h || "").replace(/[\u200f\u200e]/g, "").trim();
  });
  var out = [];
  for (var r = 1; r < display.length; r++) {
    var row = display[r];
    var hasAny = false;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var val = String(row[c] || "").trim();
      if (val) hasAny = true;
      if (headers[c] && !(headers[c] in obj)) obj[headers[c]] = val;
    }
    if (hasAny) out.push(obj);
  }
  return out;
}

function _sitesGetField_(obj, aliases) {
  var keys = Object.keys(obj || {});
  var normAliases = aliases.map(_sitesNormHeader_);
  for (var a = 0; a < normAliases.length; a++) {
    var want = normAliases[a];
    for (var k = 0; k < keys.length; k++) {
      if (_sitesNormHeader_(keys[k]) === want && obj[keys[k]]) {
        return String(obj[keys[k]]).trim();
      }
    }
  }
  for (var b = 0; b < normAliases.length; b++) {
    var w = normAliases[b];
    if (w.length < 3) continue;
    for (var j = 0; j < keys.length; j++) {
      var hk = _sitesNormHeader_(keys[j]);
      if ((hk.indexOf(w) >= 0 || w.indexOf(hk) >= 0) && obj[keys[j]]) {
        return String(obj[keys[j]]).trim();
      }
    }
  }
  return "";
}

function _sitesAddrMatches_(rowAddr, rowCity, targetAddr, targetCity) {
  var tAddr = _sitesNormText_(targetAddr);
  if (!tAddr || tAddr.length < 3) return false;
  var rAddr = _sitesNormText_(rowAddr);
  if (!rAddr) return false;
  if (rAddr === tAddr) return true;
  if (rAddr.indexOf(tAddr) >= 0 || tAddr.indexOf(rAddr) >= 0) return true;

  var rTokens = rAddr.split(" ").filter(function (t) { return t.length >= 2; });
  var tTokens = tAddr.split(" ").filter(function (t) { return t.length >= 2; });
  if (!rTokens.length || !tTokens.length) return false;

  var hits = 0;
  var numHit = false;
  var tNums = tTokens.filter(function (t) { return /^\d+$/.test(t); });
  for (var i = 0; i < tTokens.length; i++) {
    if (rTokens.indexOf(tTokens[i]) >= 0) {
      hits++;
      if (/^\d+$/.test(tTokens[i])) numHit = true;
    }
  }

  var cityOk = true;
  var tCity = _sitesNormText_(targetCity);
  var rCity = _sitesNormText_(rowCity);
  if (tCity && rCity) {
    cityOk = rCity.indexOf(tCity) >= 0 || tCity.indexOf(rCity) >= 0;
  }

  if (hits >= 2 && cityOk) return true;
  if (hits >= 1 && numHit && tNums.length > 0 && cityOk && tTokens.length <= 3) return true;
  return false;
}

function _sitesPercentile_(sortedArr, p) {
  if (!sortedArr.length) return null;
  var idx = Math.ceil((p / 100) * sortedArr.length) - 1;
  idx = Math.max(0, Math.min(sortedArr.length - 1, idx));
  return Math.round(sortedArr[idx] * 10) / 10;
}

function _sitesComputeAccuracy_(params) {
  var repeatCount = params.repeatVisitCount || 0;
  var p80 = params.p80StopMin;
  var avg = params.avgStopMin;
  var deltaMin = params.ptoVsHandwritingDeltaMin;
  var hasCoords = Boolean(params.hasCoords);

  var score = 0;
  var maxPossible = 0;

  // GPS confidence (25 נק')
  maxPossible += 25;
  var gpsConfidence = hasCoords ? "verified" : "missing";
  if (hasCoords) score += 25;

  // Repeat visits confidence (30 נק')
  maxPossible += 30;
  if (repeatCount >= 5) score += 30;
  else if (repeatCount >= 3) score += 22;
  else if (repeatCount >= 1) score += 12;

  // Duration data completeness (20 נק')
  maxPossible += 20;
  if (avg != null && p80 != null) score += 20;
  else if (avg != null || p80 != null) score += 10;

  // PTO vs handwriting cross-check (25 נק' — נמדד רק כשקיים גם PTO וגם כתב יד)
  if (deltaMin != null) {
    maxPossible += 25;
    if (deltaMin <= 5) score += 25;
    else if (deltaMin <= 15) score += 17;
    else if (deltaMin <= 30) score += 8;
  }

  var pct = maxPossible > 0 ? Math.round((score / maxPossible) * 100) : 0;
  return {
    repeatVisitCount: repeatCount,
    avgStopMin: avg,
    p80StopMin: p80,
    ptoVsHandwritingDeltaMin: deltaMin,
    gpsConfidence: gpsConfidence,
    accuracyScore: pct,
    scoredPoints: score,
    maxPoints: maxPossible,
  };
}

function handleGetSites(params) {
  params = params || {};
  var ss = SpreadsheetApp.openById(params.sheetId || MASTER_SHEET_ID);
  var sheet = ss.getSheetByName(SITES_TAB);
  if (!sheet) {
    return { success: false, error: "missing_tab", message: "לא נמצא טאב " + SITES_TAB };
  }

  var values = sheet.getDataRange().getValues();
  if (!values || values.length < 2) {
    return {
      success: true,
      sites: [],
      warehouses: _sitesDefaultWarehouses_(),
      fetchedAt: new Date().toISOString(),
      withGps: 0,
      total: 0,
    };
  }

  var headers = values[0].map(function (h) {
    return String(h || "").trim();
  });

  var needCustomer = _sitesHeaderIndex_(headers, ["שם לקוח", "לקוח", "customer", "customerName"]);
  var needAddr = _sitesHeaderIndex_(headers, ["כתובת", "address", "כתובת אספקה"]);
  if (needAddr < 0) {
    return {
      success: false,
      error: "missing_header",
      message: 'חסרה כותרת: כתובת (אפשרויות: כתובת / address)',
    };
  }

  var idx = {
    customerNo: _sitesHeaderIndex_(headers, ["מספר לקוח", "מס׳ לקוח", "מס' לקוח", "customerNo", "מס לקוח"]),
    customer: needCustomer,
    address: needAddr,
    city: _sitesHeaderIndex_(headers, ["עיר", "city"]),
    region: _sitesHeaderIndex_(headers, ["אזור", "region"]),
    visits: _sitesHeaderIndex_(headers, ["ביקורים", "מספר ביקורים", "visits"]),
    avgStop: _sitesHeaderIndex_(headers, ["ממוצע שהייה", "avgStopMin", "באתר ממוצע", "ממוצע דק", "חציון"]),
    maxStop: _sitesHeaderIndex_(headers, ["מקס שהייה", "maxStopMin", "באתר מקס", "מקס׳"]),
    p80: _sitesHeaderIndex_(headers, ["P80", "באתר P80", "p80", "P80 דק"]),
    over20: _sitesHeaderIndex_(headers, ["מעל 20", "over20"]),
    severity: _sitesHeaderIndex_(headers, ["severity", "חומרה"]),
    lat: _sitesHeaderIndex_(headers, ["lat", "Latitude", "קו רוחב", "קו_רוחב", "LAT"]),
    lng: _sitesHeaderIndex_(headers, ["lng", "lon", "longitude", "Longitude", "קו אורך", "קו_אורך", "LNG"]),
    roadHarash: _sitesHeaderIndex_(headers, ["roadHarashKm", "distHarashKm", "כביש חרש", "מרחק חרש"]),
    driveHarash: _sitesHeaderIndex_(headers, ["driveHarashMin", "דק חרש", "נסיעה חרש"]),
    roadTalmid: _sitesHeaderIndex_(headers, ["roadTalmidKm", "distTalmidKm", "כביש תלמיד", "מרחק תלמיד"]),
    driveTalmid: _sitesHeaderIndex_(headers, ["driveTalmidMin", "דק תלמיד", "נסיעה תלמיד"]),
    siteKey: _sitesHeaderIndex_(headers, ["siteKey", "מפתח אתר", "key"]),
  };

  function colFallback(row, headerIdx, col0) {
    if (headerIdx >= 0) return row[headerIdx];
    if (col0 >= 0 && col0 < row.length) return row[col0];
    return "";
  }

  // אגרגציה מהירה מהיסטוריית_ביקורים (רק שדות אמיתיים)
  var visitRows = _sitesReadSheetObjects_(ss, VISITS_HISTORY_TAB);
  var visitsBySiteKey = {};
  for (var vr = 0; vr < visitRows.length; vr++) {
    var vo = visitRows[vr];
    var vKey = _sitesGetField_(vo, ["מפתח אתר", "siteKey"]);
    var vAddr = _sitesGetField_(vo, ["כתובת", "address"]);
    var vNorm = _sitesNormText_(vKey || vAddr);
    if (!vNorm) continue;
    if (!visitsBySiteKey[vNorm]) visitsBySiteKey[vNorm] = { count: 0, durations: [] };
    visitsBySiteKey[vNorm].count++;
    var dur = _sitesNum_(
      _sitesGetField_(vo, ["משך באתר לסידור", "משך באתר", "איתוראן: משך עצירה", "באתר דק", "ituranDurationMin"]),
    );
    if (dur != null && dur > 0) visitsBySiteKey[vNorm].durations.push(dur);
  }

  var sites = [];
  var withGps = 0;

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!row || !row.some(function (c) { return String(c || "").trim(); })) continue;

    var address = String(idx.address >= 0 ? row[idx.address] : "").trim();
    if (!address) continue;

    var customer = String(idx.customer >= 0 ? row[idx.customer] : "").trim();
    var customerNo = String(idx.customerNo >= 0 ? row[idx.customerNo] : "").trim();
    var city = String(idx.city >= 0 ? row[idx.city] : "").trim();

    var lat = _sitesNum_(colFallback(row, idx.lat, 12));
    var lng = _sitesNum_(colFallback(row, idx.lng, 13));
    var hasCoords = _sitesIsValidCoords_(lat, lng);
    if (hasCoords) withGps++;

    var avgStop = _sitesNum_(idx.avgStop >= 0 ? row[idx.avgStop] : null);
    var p80 = _sitesNum_(idx.p80 >= 0 ? row[idx.p80] : null);
    var maxStop = _sitesNum_(idx.maxStop >= 0 ? row[idx.maxStop] : null);
    var visits = _sitesNum_(idx.visits >= 0 ? row[idx.visits] : null) || 0;
    var over20 = _sitesNum_(idx.over20 >= 0 ? row[idx.over20] : null) || 0;

    var siteKey =
      String(idx.siteKey >= 0 ? row[idx.siteKey] : "").trim() ||
      [customerNo, city, address].filter(Boolean).join("|");

    var vAgg = visitsBySiteKey[_sitesNormText_(siteKey)] || visitsBySiteKey[_sitesNormText_(address)];
    var repeatVisitCount = vAgg ? vAgg.count : visits;
    if (avgStop == null && vAgg && vAgg.durations.length) {
      var sum = 0;
      for (var d = 0; d < vAgg.durations.length; d++) sum += vAgg.durations[d];
      avgStop = Math.round((sum / vAgg.durations.length) * 10) / 10;
    }
    if (p80 == null && vAgg && vAgg.durations.length) {
      var sortedDur = vAgg.durations.slice().sort(function (a, b) { return a - b; });
      p80 = _sitesPercentile_(sortedDur, 80);
    }

    var severityRaw = String(idx.severity >= 0 ? row[idx.severity] : "").trim().toLowerCase();
    var severity = "normal";
    if (severityRaw.indexOf("crit") >= 0 || severityRaw.indexOf("קריט") >= 0) severity = "critical";
    else if (severityRaw.indexOf("delay") >= 0 || severityRaw.indexOf("מעכב") >= 0) severity = "delayed";
    else if ((p80 != null && p80 > 25) || (avgStop != null && avgStop > 25) || over20 >= 3) severity = "critical";
    else if ((p80 != null && p80 > 18) || (avgStop != null && avgStop > 18) || over20 >= 1) severity = "delayed";

    var accuracy = _sitesComputeAccuracy_({
      repeatVisitCount: repeatVisitCount,
      avgStopMin: avgStop,
      p80StopMin: p80,
      ptoVsHandwritingDeltaMin: null,
      hasCoords: hasCoords,
    });

    sites.push({
      rowNumber: r + 1,
      siteKey: siteKey,
      customerNo: customerNo,
      customer: customer,
      address: address,
      city: city,
      region: String(idx.region >= 0 ? row[idx.region] : "").trim(),
      visits: visits,
      repeatVisitCount: repeatVisitCount,
      avgStopMin: avgStop,
      maxStopMin: maxStop,
      p80Min: p80,
      over20: over20,
      severity: severity,
      lat: hasCoords ? lat : null,
      lng: hasCoords ? lng : null,
      hasCoords: hasCoords,
      distHarashKm: _sitesNum_(colFallback(row, idx.roadHarash, 14)),
      driveHarashMin: _sitesNum_(colFallback(row, idx.driveHarash, 15)),
      distTalmidKm: _sitesNum_(colFallback(row, idx.roadTalmid, 16)),
      driveTalmidMin: _sitesNum_(colFallback(row, idx.driveTalmid, 17)),
      accuracyScore: accuracy.accuracyScore,
    });
  }

  return {
    success: true,
    sites: sites,
    warehouses: _sitesDefaultWarehouses_(),
    fetchedAt: new Date().toISOString(),
    withGps: withGps,
    total: sites.length,
    headersMapped: { lat: idx.lat, lng: idx.lng, address: idx.address },
  };
}

/**
 * הצלבת רב-טאבים לאתר בודד: action=getSiteDetails
 * שולף מהיסטוריית_ביקורים, סשנים_PTO, כתב יד, ארכיון_תעודות_גליה ומילון_לוגיסט
 */
function handleGetSiteDetails(params) {
  params = params || {};
  var ss = SpreadsheetApp.openById(params.sheetId || MASTER_SHEET_ID);
  var targetSiteKey = String(params.siteKey || "").trim();
  var targetAddress = String(params.address || "").trim();
  var targetCity = String(params.city || "").trim();
  var targetCustomerNo = _sitesDigits_(params.customerNo || "");
  var targetHasCoords = String(params.hasCoords || "") === "true" || String(params.hasCoords || "") === "1";

  if (!targetSiteKey && !targetAddress && !targetCustomerNo) {
    return {
      success: false,
      error: "missing_params",
      message: "נדרש לפחות siteKey, address או customerNo",
    };
  }

  var tKeyNorm = _sitesNormText_(targetSiteKey);

  // 1) היסטוריית_ביקורים — כל הביקורים החוזרים באותו אתר
  var rawVisits = _sitesReadSheetObjects_(ss, VISITS_HISTORY_TAB);
  var visits = [];
  var linkedNoteIds = {};

  for (var i = 0; i < rawVisits.length; i++) {
    var v = rawVisits[i];
    var vSiteKey = _sitesGetField_(v, ["מפתח אתר", "siteKey"]);
    var vAddr = _sitesGetField_(v, ["כתובת", "address"]);
    var vCity = _sitesGetField_(v, ["עיר", "city"]);
    var vCust = _sitesGetField_(v, ["לקוחות", "מס לקוח", "מס' לקוח", "customerNo"]);
    var vCustDigits = _sitesDigits_(vCust);

    var keyMatch = tKeyNorm && vSiteKey && _sitesNormText_(vSiteKey) === tKeyNorm;
    var addrMatch = _sitesAddrMatches_(vAddr, vCity, targetAddress, targetCity);
    var custMatch = targetCustomerNo && vCustDigits.indexOf(targetCustomerNo) >= 0 && (!targetAddress || addrMatch);

    if (!keyMatch && !addrMatch && !custMatch) continue;

    var noteIdStr = _sitesGetField_(v, ["תעודות", "מס תעודה", "מס' תעודה", "noteIds"]);
    var noteList = noteIdStr.split(/[,;|]+/).map(function (x) { return _sitesDigits_(x); }).filter(Boolean);
    for (var nl = 0; nl < noteList.length; nl++) linkedNoteIds[noteList[nl]] = true;

    var stopDurationMin = _sitesNum_(
      _sitesGetField_(v, ["משך באתר לסידור", "משך באתר", "איתוראן: משך עצירה", "באתר דק", "ituranDurationMin"]),
    );
    var ptoMin = _sitesNum_(_sitesGetField_(v, ["PTO משך", "PTO דק", "ptoDurationMin"]));
    var hwUnloadMin = _sitesNum_(_sitesGetField_(v, ["פריקה בכתב יד", "פריקה דק"]));

    visits.push({
      visitKey: _sitesGetField_(v, ["מפתח ביקור", "visitKey"]),
      date: _sitesGetField_(v, ["תאריך", "date"]),
      driver: _sitesGetField_(v, ["נהג", "driver"]),
      truck: _sitesGetField_(v, ["משאית", "truck"]),
      address: vAddr || targetAddress,
      city: vCity || targetCity,
      arriveTime: _sitesGetField_(v, ["איתוראן: הגעה", "הגעה", "ituranArriveTime"]),
      departTime: _sitesGetField_(v, ["איתוראן: יציאה", "יציאה", "ituranDepartTime"]),
      stopDurationMin: stopDurationMin,
      ptoOpenTime: _sitesGetField_(v, ["PTO פתיחה", "ptoOpenTime"]),
      ptoCloseTime: _sitesGetField_(v, ["PTO סגירה", "ptoCloseTime"]),
      ptoDurationMin: ptoMin,
      handwrittenCraneRaw: _sitesGetField_(v, ["חלון מנוף בכתב יד", "מנוף", "handwrittenCraneRaw"]),
      handwrittenUnloadMin: hwUnloadMin,
      noteIds: noteList,
      measurementSource: _sitesGetField_(v, ["מקור המדידה", "מקור מדידה", "מקור"]),
      qualityFlags: _sitesGetField_(v, ["דגלי איכות", "דגלים"]),
    });
  }

  visits.sort(function (a, b) {
    return String(b.date || "").localeCompare(String(a.date || ""));
  });

  // 2) ארכיון_תעודות_גליה + מילון_לוגיסט
  var dictMap = {};
  var rawDict = _sitesReadSheetObjects_(ss, DICT_TAB);
  for (var di = 0; di < rawDict.length; di++) {
    var dRow = rawDict[di];
    var dSku = _sitesGetField_(dRow, ["מק\"ט ראשי (SKU)", "מק\"ט", "מקט", "sku"]);
    if (dSku) {
      dictMap[dSku] = {
        name: _sitesGetField_(dRow, ["שם מוצר רשמי (קומקס)", "שם מוצר", "שם רשמי", "שם"]) || dSku,
        unit: _sitesGetField_(dRow, ["יחידת מידה", "יחידה"]),
      };
    }
  }

  var rawArchive = _sitesReadSheetObjects_(ss, GALYA_ARCHIVE_TAB);
  var archiveNotes = [];
  var skuAgg = {};

  for (var ai = 0; ai < rawArchive.length; ai++) {
    var a = rawArchive[ai];
    var aNoteId = _sitesDigits_(_sitesGetField_(a, ["מס' תעודת משלוח", "מספר תעודה", "מס' תעודה", "noteId"]));
    var aCustNo = _sitesDigits_(_sitesGetField_(a, ["מס' לקוח", "מספר לקוח", "customerNo"]));
    var aAddr = _sitesGetField_(a, ["כתובת אספקה", "כתובת", "address"]);

    var aMatched =
      (aNoteId && linkedNoteIds[aNoteId]) ||
      _sitesAddrMatches_(aAddr, "", targetAddress, targetCity) ||
      (targetCustomerNo && aCustNo === targetCustomerNo && !targetAddress);

    if (!aMatched) continue;
    if (aNoteId) linkedNoteIds[aNoteId] = true;

    var depositsText = _sitesGetField_(a, ["פקדונות", "פיקדונות", "depositsText"]);
    var itemsText = _sitesGetField_(a, ["פריטים", "פירוט מוצרים ומק\"טים", "פירוט מוצרים", "סחורה מפורטת"]);
    var driveUrl = _sitesGetField_(a, ["קישור לתעודה", "קישור חתום", "כתובת הקובץ (URL)", "driveUrl"]);
    var craneRaw = _sitesGetField_(a, ["זמני מנוף / המתנה", "זמן פריקה/מנוף", "מנוף"]);

    // פירוק פריטים לפורמט מק"ט/כמות
    var lines = String(itemsText || "").replace(/\r/g, "").split(/\n|;/);
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim();
      if (!line) continue;
      var sku = "", name = "", qty = 0, unit = "";
      if (line.indexOf("|") >= 0) {
        var parts = line.split("|");
        if (parts.length >= 3) {
          sku = String(parts[0] || "").trim();
          name = String(parts[1] || "").trim();
          qty = _sitesNum_(parts[2]) || 0;
          unit = String(parts[3] || "").trim();
        }
      } else {
        var m = line.match(/^(\d{4,})\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s*(\S+)?$/);
        if (m) {
          sku = m[1];
          name = m[2].trim();
          qty = _sitesNum_(m[3]) || 0;
          unit = m[4] || "";
        }
      }
      if (!sku || sku.indexOf("60") === 0) continue;
      if (!skuAgg[sku]) {
        var dictHit = dictMap[sku];
        skuAgg[sku] = {
          sku: sku,
          name: (dictHit && dictHit.name) || name || sku,
          unit: unit || (dictHit && dictHit.unit) || "",
          qty: 0,
          notesCount: 0,
          seenNotes: {},
        };
      }
      skuAgg[sku].qty += qty;
      if (aNoteId && !skuAgg[sku].seenNotes[aNoteId]) {
        skuAgg[sku].seenNotes[aNoteId] = true;
        skuAgg[sku].notesCount++;
      }
    }

    archiveNotes.push({
      noteId: aNoteId,
      date: _sitesGetField_(a, ["תאריך תעודה", "תאריך אספקה", "תאריך"]),
      customerNo: aCustNo,
      customerName: _sitesGetField_(a, ["שם לקוח", "לקוח"]),
      address: aAddr,
      driver: _sitesGetField_(a, ["נהג"]),
      depositsText: depositsText,
      craneTimeRaw: craneRaw,
      approvalStatus: _sitesGetField_(a, ["סטטוס אישור", "סטטוס"]),
      driveUrl: driveUrl,
      itemsSummary: itemsText.slice(0, 220),
    });
  }

  // 3) סשנים_PTO (ונפילה ל-איתוראן_PTO אם סשנים_PTO ריק)
  var rawPto = _sitesReadSheetObjects_(ss, PTO_SESSIONS_TAB);
  if (!rawPto.length) rawPto = _sitesReadSheetObjects_(ss, PTO_EVENTS_TAB);
  var ptoSessions = [];

  for (var pi = 0; pi < rawPto.length; pi++) {
    var p = rawPto[pi];
    var pDocId = _sitesDigits_(_sitesGetField_(p, ["מס' תעודה", "תעודה", "docId", "noteId"]));
    var pAddr = _sitesGetField_(p, ["כתובת", "address", "location", "אתר"]);
    var pCust = _sitesDigits_(_sitesGetField_(p, ["מס' לקוח", "customerNo"]));

    var pMatch =
      (pDocId && linkedNoteIds[pDocId]) ||
      _sitesAddrMatches_(pAddr, "", targetAddress, targetCity) ||
      (targetCustomerNo && pCust === targetCustomerNo && !targetAddress);

    if (!pMatch) continue;

    var openTs = _sitesGetField_(p, ["PTO פתיחה", "openTime", "openedAt", "שעת פתיחה", "eventTimeIso"]);
    var closeTs = _sitesGetField_(p, ["PTO סגירה", "closeTime", "closedAt", "שעת סגירה"]);
    var netMin = _sitesNum_(_sitesGetField_(p, ["PTO דק", "משך PTO", "durationMin", "minutes"]));
    var whMatch = _sitesGetField_(p, ["סטטוס התאמה", "התאמת כתובת", "matchStatus", "מחסן"]) || (pDocId && linkedNoteIds[pDocId] ? "מאומת לפי תעודה" : "התאמת כתובת");

    ptoSessions.push({
      date: _sitesGetField_(p, ["תאריך", "date"]) || openTs.slice(0, 10),
      driver: _sitesGetField_(p, ["נהג", "driver"]),
      truck: _sitesGetField_(p, ["משאית", "truck"]),
      address: pAddr,
      openTime: openTs,
      closeTime: closeTs,
      durationMin: netMin,
      noteId: pDocId,
      matchStatus: whMatch,
    });
  }

  // 4) כתב יד
  var rawHw = _sitesReadSheetObjects_(ss, HANDWRITTEN_TAB);
  var handwritten = [];

  for (var hi = 0; hi < rawHw.length; hi++) {
    var hw = rawHw[hi];
    var hDocId = _sitesDigits_(_sitesGetField_(hw, ["מס' תעודה", "מספר תעודה", "docId", "noteId"]));
    var hCust = _sitesDigits_(_sitesGetField_(hw, ["מס' לקוח", "customerNo"]));
    var hAddr = _sitesGetField_(hw, ["כתובת", "address"]);
    var hCity = _sitesGetField_(hw, ["עיר", "city"]);

    var hMatch =
      (hDocId && linkedNoteIds[hDocId]) ||
      _sitesAddrMatches_(hAddr, hCity, targetAddress, targetCity) ||
      (targetCustomerNo && hCust === targetCustomerNo && !targetAddress);

    if (!hMatch) continue;

    handwritten.push({
      date: _sitesGetField_(hw, ["תאריך תעודה", "תאריך", "docDate", "noteDate"]),
      noteId: hDocId,
      driver: _sitesGetField_(hw, ["נהג", "driver"]),
      craneOpenHe: _sitesGetField_(hw, ["שעת פתיחה", "פתיחת מנוף", "craneOpenHe"]),
      craneCloseHe: _sitesGetField_(hw, ["שעת סגירה", "סגירת מנוף", "craneCloseHe"]),
      durationMin: _sitesNum_(_sitesGetField_(hw, ["משך מנוף", "משך דק", "durationMin", "craneDurationMin"])),
      returnsText: _sitesGetField_(hw, ["החזרות", "זיכויים", "returnsText"]),
      fieldNotes: _sitesGetField_(hw, ["הערות שטח", "הערות", "fieldNotes"]),
      warehouseStamp: _sitesGetField_(hw, ["חותמת מחסן", "אישור מחסן", "warehouseStamp"]),
      returnStatus: _sitesGetField_(hw, ["סטטוס החזרה", "returnStatus"]),
      driveUrl: _sitesGetField_(hw, ["קישור", "driveUrl"]),
    });
  }

  // חישוב מדדי דיוק אמיתיים
  var durations = [];
  for (var di2 = 0; di2 < visits.length; di2++) {
    if (visits[di2].stopDurationMin != null && visits[di2].stopDurationMin > 0) {
      durations.push(visits[di2].stopDurationMin);
    }
  }
  durations.sort(function (a, b) { return a - b; });
  var avgStop = null;
  if (durations.length) {
    var dSum = 0;
    for (var ds = 0; ds < durations.length; ds++) dSum += durations[ds];
    avgStop = Math.round((dSum / durations.length) * 10) / 10;
  }
  var p80Stop = _sitesPercentile_(durations, 80);

  // חישוב פער PTO מול כתב יד (Δ min) לפי מס' תעודה משותף או ממוצע
  var deltas = [];
  var ptoByNote = {};
  for (var pn = 0; pn < ptoSessions.length; pn++) {
    if (ptoSessions[pn].noteId && ptoSessions[pn].durationMin != null) {
      ptoByNote[ptoSessions[pn].noteId] = ptoSessions[pn].durationMin;
    }
  }
  for (var hn = 0; hn < handwritten.length; hn++) {
    var hwItem = handwritten[hn];
    if (hwItem.noteId && hwItem.durationMin != null && ptoByNote[hwItem.noteId] != null) {
      deltas.push(Math.abs(ptoByNote[hwItem.noteId] - hwItem.durationMin));
    }
  }
  var avgDelta = null;
  if (deltas.length) {
    var dlSum = 0;
    for (var dli = 0; dli < deltas.length; dli++) dlSum += deltas[dli];
    avgDelta = Math.round((dlSum / deltas.length) * 10) / 10;
  }

  var topSkus = Object.keys(skuAgg)
    .map(function (sku) {
      var x = skuAgg[sku];
      return {
        sku: x.sku,
        name: x.name,
        unit: x.unit,
        qty: Math.round(x.qty * 10) / 10,
        notesCount: x.notesCount,
      };
    })
    .sort(function (a, b) { return b.qty - a.qty; });

  var accuracy = _sitesComputeAccuracy_({
    repeatVisitCount: visits.length,
    avgStopMin: avgStop,
    p80StopMin: p80Stop,
    ptoVsHandwritingDeltaMin: avgDelta,
    hasCoords: targetHasCoords,
  });

  return {
    success: true,
    siteKey: targetSiteKey,
    address: targetAddress,
    city: targetCity,
    customerNo: targetCustomerNo,
    fetchedAt: new Date().toISOString(),
    visits: visits,
    ptoSessions: ptoSessions,
    handwritten: handwritten,
    archiveNotes: archiveNotes,
    topSkus: topSkus,
    accuracy: accuracy,
  };
}

/**
 * העשרת GPS + מרחקי נסיעה בכביש לטאב אתרי_לקוחות.
 * משתמש ב-Maps.newGeocoder().setRegion('il') וב-Maps.newDirectionFinder() לחישוב אמיתי מול החרש 10 והתלמיד 6.
 */
function enrichSitesDistanceAndGps() {
  var ss = SpreadsheetApp.openById(MASTER_SHEET_ID);
  var sheet = ss.getSheetByName(SITES_TAB);
  if (!sheet) throw new Error("לא נמצא טאב " + SITES_TAB);

  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return { success: true, updated: 0, geocoded: 0 };

  var headers = values[0].map(function (h) { return String(h || "").trim(); });
  var idxAddr = _sitesHeaderIndex_(headers, ["כתובת", "address", "כתובת אספקה"]);
  var idxCity = _sitesHeaderIndex_(headers, ["עיר", "city"]);
  var idxLat = _sitesHeaderIndex_(headers, ["lat", "Latitude", "קו רוחב", "LAT"]);
  var idxLng = _sitesHeaderIndex_(headers, ["lng", "lon", "longitude", "קו אורך", "LNG"]);
  var idxRH = _sitesHeaderIndex_(headers, ["distHarashKm", "roadHarashKm", "כביש חרש", "מרחק חרש"]);
  var idxDH = _sitesHeaderIndex_(headers, ["driveHarashMin", "דק חרש", "נסיעה חרש"]);
  var idxRT = _sitesHeaderIndex_(headers, ["distTalmidKm", "roadTalmidKm", "כביש תלמיד", "מרחק תלמיד"]);
  var idxDT = _sitesHeaderIndex_(headers, ["driveTalmidMin", "דק תלמיד", "נסיעה תלמיד"]);

  function ensureCol1(headerIdx, fallback0, label) {
    if (headerIdx >= 0) return headerIdx + 1;
    var col = fallback0 + 1;
    var existing = String(sheet.getRange(1, col).getValue() || "").trim();
    if (!existing) sheet.getRange(1, col).setValue(label);
    return col;
  }

  var cLat = ensureCol1(idxLat, 12, "lat");
  var cLng = ensureCol1(idxLng, 13, "lng");
  var cRH = ensureCol1(idxRH, 14, "distHarashKm");
  var cDH = ensureCol1(idxDH, 15, "driveHarashMin");
  var cRT = ensureCol1(idxRT, 16, "distTalmidKm");
  var cDT = ensureCol1(idxDT, 17, "driveTalmidMin");

  var WH_H = { lat: 32.1508, lng: 34.8926, addr: "החרש 10, הוד השרון, ישראל" };
  var WH_T = { lat: 32.1544, lng: 34.8886, addr: "התלמיד 6, הוד השרון, ישראל" };

  function geocodeAddress(address, city) {
    var q = [address, city, "ישראל"].filter(Boolean).join(", ");
    try {
      if (typeof Maps !== "undefined" && Maps.newGeocoder) {
        var res = Maps.newGeocoder().setRegion("il").setLanguage("he").geocode(q);
        if (res && res.status === "OK" && res.results && res.results[0]) {
          var loc = res.results[0].geometry.location;
          var gLat = Number(loc.lat);
          var gLng = Number(loc.lng);
          if (_sitesIsValidCoords_(gLat, gLng)) {
            return { lat: gLat, lng: gLng, source: "maps_geocoder" };
          }
        }
      }
    } catch (e1) {}
    return null;
  }

  function findDrivingMetrics(originCoords, destLat, destLng) {
    try {
      if (typeof Maps !== "undefined" && Maps.newDirectionFinder) {
        var dir = Maps.newDirectionFinder()
          .setOrigin(originCoords.lat, originCoords.lng)
          .setDestination(destLat, destLng)
          .setMode(Maps.DirectionFinder.Mode.DRIVING)
          .setRegion("il")
          .setLanguage("he")
          .getDirections();
        if (dir && dir.routes && dir.routes[0] && dir.routes[0].legs && dir.routes[0].legs[0]) {
          var leg = dir.routes[0].legs[0];
          var km = leg.distance && leg.distance.value != null ? Math.round((leg.distance.value / 1000) * 10) / 10 : null;
          var min = leg.duration && leg.duration.value != null ? Math.round(leg.duration.value / 60) : null;
          if (km != null && min != null) return { km: km, min: min };
        }
      }
    } catch (e2) {}
    return null;
  }

  var updated = 0;
  var geocoded = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      if (!row || !row.some(function (c) { return String(c || "").trim(); })) continue;

      var address = idxAddr >= 0 ? String(row[idxAddr] || "").trim() : "";
      if (!address) continue;
      var city = idxCity >= 0 ? String(row[idxCity] || "").trim() : "";

      var lat = _sitesNum_(idxLat >= 0 ? row[idxLat] : row[12]);
      var lng = _sitesNum_(idxLng >= 0 ? row[idxLng] : row[13]);
      if (!_sitesIsValidCoords_(lat, lng)) {
        Utilities.sleep(250);
        var g = geocodeAddress(address, city);
        if (!g) continue;
        lat = g.lat;
        lng = g.lng;
        sheet.getRange(r + 1, cLat).setValue(lat);
        sheet.getRange(r + 1, cLng).setValue(lng);
        geocoded++;
      }

      var harash = findDrivingMetrics(WH_H, lat, lng);
      var talmid = findDrivingMetrics(WH_T, lat, lng);

      if (harash) {
        sheet.getRange(r + 1, cRH).setValue(harash.km);
        sheet.getRange(r + 1, cDH).setValue(harash.min);
      }
      if (talmid) {
        sheet.getRange(r + 1, cRT).setValue(talmid.km);
        sheet.getRange(r + 1, cDT).setValue(talmid.min);
      }
      if (harash || talmid) updated++;
    }
  } finally {
    lock.releaseLock();
  }

  Logger.log(JSON.stringify({ updated: updated, geocoded: geocoded }));
  return { success: true, updated: updated, geocoded: geocoded };
}
