const $ = (id) => document.getElementById(id);
const frame = $("portalFrame");

const STATES = {
  idle: ["idle.jpg", "तैयार हूँ / Ready"],
  listening: ["listening.jpg", "सुन रहा हूँ / Listening"],
  thinking: ["thinking.jpg", "सोच रहा हूँ / Thinking"],
  processing: ["processing.jpg", "समझ रहा हूँ / Processing"],
  talking: ["talking.jpg", "बोल रहा हूँ / Speaking"],
  explaining: ["explaining.jpg", "समझा रहा हूँ / Explaining"],
  confused: ["confused.jpg", "दोबारा बताइए / Repeat"],
  confirm: ["confirm.jpg", "पुष्टि चाहिए / Confirm"],
  success: ["success.jpg", "सफलता / Success"],
  thanks: ["thanks.jpg", "धन्यवाद / Thanks"]
};

const PAN_LABELS = {
  application_type: "PAN Application Type",
  category: "Applicant Category",
  first_name: "First Name",
  middle_name: "Middle Name",
  last_name: "Last Name / Surname",
  dob: "Date of Birth",
  email: "Email ID",
  mobile: "Mobile Number",
  consent: "Privacy Consent"
};

const RATION_LABELS = {
  card_type: "Ration Card Category",
  first_name: "Head First Name",
  last_name: "Last Name / Surname",
  father_name: "Father / Husband Name",
  dob: "Date of Birth",
  family_members: "Total Family Members",
  income: "Annual Family Income (₹)",
  address: "Full Address",
  mobile: "Mobile Number",
  consent: "Declaration Consent"
};

let stage = "idle";
let userLang = "hi-IN";
let formType = "pan";
let formData = {};
let currentField = "";
let lastQuestion = "";
let sessionActive = false;
let autoListenEnabled = true;
let busy = false;

function resetFormData(type) {
  if (type === "ration") {
    formData = {
      card_type: "",
      first_name: "",
      last_name: "",
      father_name: "",
      dob: "",
      family_members: "",
      income: "",
      address: "",
      mobile: "",
      consent: false,
      captcha: "pending"
    };
  } else {
    formData = {
      application_type: "",
      category: "",
      first_name: "",
      middle_name: "",
      last_name: "",
      dob: "",
      email: "",
      mobile: "",
      consent: false,
      captcha: "pending"
    };
  }
}
resetFormData("pan");

function setPose(next, message) {
  const key = STATES[next] ? next : "idle";
  $("character").dataset.state = key;
  $("munshiImage").src = "assets/" + STATES[key][0];
  $("stateLabel").textContent = STATES[key][1];
  $("character").classList.toggle("glow", key === "talking" || key === "processing");
  if (message) $("bubble").textContent = message;
}

Voice.onState = (s) => {
  if (s === "listening") {
    setPose(
      "listening",
      userLang === "hi-IN" ? "जी, बोलिए। मैं सुन रहा हूँ…" : "Go ahead, I am listening…"
    );
    $("notice").textContent =
      userLang === "hi-IN" ? "माइक चालू है — अभी बोलिए।" : "Mic is active — please speak now.";
  } else if (s === "speaking") {
    const cur = $("character").dataset.state;
    if (cur !== "explaining" && cur !== "confirm") setPose("talking");
  } else if (!busy && stage !== "review") {
    setPose("idle");
  }
};

Voice.onInterim = (liveText) => {
  if (liveText) $("transcript").textContent = liveText;
};

async function munshiSay(text, pose = "talking", langOverride = null) {
  const speakLang = langOverride || userLang;
  $("bubble").textContent = text;
  setPose(pose, text);
  await Voice.speak(text, speakLang);
}

async function askAndListen(promptText, pose = "talking", langOverride = null) {
  const activeLang = langOverride || userLang;
  lastQuestion = promptText;
  await munshiSay(promptText, pose, activeLang);

  if (!sessionActive || !autoListenEnabled) return;

  let attempts = 0;
  while (sessionActive && autoListenEnabled) {
    try {
      $("transcript").textContent = activeLang === "hi-IN" ? "सुन रहा हूँ…" : "Listening…";
      const res = await Voice.listen(activeLang, { timeoutMs: 11000 });
      if (res && res.transcript) {
        $("transcript").textContent = res.transcript;
        await handleInput(res.transcript);
        return;
      }
    } catch (err) {
      if (err.code === "aborted" || !sessionActive) return;
      if (err.fatal) {
        const fatalMsg =
          Voice.SCRIPTS[activeLang].errors[err.code] || Voice.SCRIPTS[activeLang].errors.generic;
        $("notice").textContent = fatalMsg;
        setPose("confused", fatalMsg);
        await Voice.speak(fatalMsg, activeLang);
        return;
      }
      attempts++;
      if (attempts >= 3) {
        const fallbackMsg =
          activeLang === "hi-IN"
            ? "आवाज़ नहीं मिली। आप नीचे टाइप कर सकते हैं या Start दबाकर दोबारा सुनवा सकते हैं।"
            : "No voice detected. You can type your answer below or click Start to retry.";
        $("notice").textContent = fallbackMsg;
        setPose("confused", fallbackMsg);
        return;
      }
      const retryMsg =
        activeLang === "hi-IN"
          ? "मुझे आवाज़ नहीं सुनाई दी। कृपया दोबारा बोलिए।"
          : "I couldn't hear you. Please speak again.";
      await munshiSay(retryMsg, "confused", activeLang);
    }
  }
}

// ---------------- Stage 1 -> Stage 2 -> Stage 3 -> Stage 4 ----------------
async function startAssistant() {
  Voice.stop();
  sessionActive = true;
  autoListenEnabled = true;
  busy = false;
  stage = "choose_lang";
  $("idUploadBox").hidden = true;
  $("reviewModal").hidden = true;
  $("portalPlaceholder").style.display = "grid";
  frame.hidden = true;

  await askAndListen(
    "नमस्ते! मैं मुंशी हूँ। आप किस भाषा में बात करना चाहेंगे — हिंदी या English? Which language do you prefer, Hindi or English?",
    "talking",
    "hi-IN"
  );
}

async function handleInput(rawText) {
  const text = String(rawText || "").trim();
  if (!text || busy) return;

  // STAGE 1: Choose Language
  if (stage === "choose_lang") {
    if (/english|inglish|अंग्रेजी|अंग्रेज़ी|इंग्लिश/i.test(text)) {
      userLang = "en-IN";
    } else if (/hindi|हिंदी|हिन्दी/i.test(text)) {
      userLang = "hi-IN";
    } else {
      await askAndListen(
        "कृपया हिंदी या English बोलिए। Please say Hindi or English.",
        "confused",
        "hi-IN"
      );
      return;
    }

    Voice.setLang(userLang);
    $("activeLangTag").textContent = userLang === "hi-IN" ? "LANGUAGE: हिन्दी" : "LANGUAGE: ENGLISH";
    stage = "choose_form";

    const qForm =
      userLang === "hi-IN"
        ? "बहुत बढ़िया! अब बताइए आप कौन सा फॉर्म भरना चाहते हैं — पैन कार्ड या राशन कार्ड?"
        : "Great! Which form would you like to fill today — PAN Card or Ration Card?";
    await askAndListen(qForm);
    return;
  }

  // STAGE 2: Choose Form (PAN vs Ration Card)
  if (stage === "choose_form") {
    if (/ration|राशन/i.test(text)) {
      formType = "ration";
      resetFormData("ration");
      $("portalHeading").textContent = "Demo Ration Card Portal";
      $("portalPlaceholder").style.display = "none";
      frame.hidden = false;
      frame.src = "ration_portal.html?v=3";
    } else if (/pan|पैन|पेन/i.test(text)) {
      formType = "pan";
      resetFormData("pan");
      $("portalHeading").textContent = "Demo PAN Card Portal";
      $("portalPlaceholder").style.display = "none";
      frame.hidden = false;
      frame.src = "portal.html?v=3";
    } else {
      const retryForm =
        userLang === "hi-IN"
          ? "कृपया बताइए: पैन कार्ड या राशन कार्ड?"
          : "Please choose one: PAN Card or Ration Card?";
      await askAndListen(retryForm, "confused");
      return;
    }

    // Move to Stage 3: ID Card Upload
    stage = "upload_id";
    autoListenEnabled = false;
    $("idUploadBox").hidden = false;
    $("idStatusText").textContent = "";
    $("idUploadTitle").textContent =
      userLang === "hi-IN"
        ? "पहचान पत्र अपलोड करें (Sample ID Card)"
        : "Upload Sample ID Card (Aadhaar / Demo ID)";
    $("idUploadDesc").textContent =
      userLang === "hi-IN"
        ? "केवल नाम और जन्म तिथि पढ़ने के लिए एक सैंपल कार्ड चुनें। कोई भी ID नंबर सेव नहीं होगा।"
        : "Select a sample ID card image to autofill Name and Date of Birth. No ID numbers are stored.";

    const idPrompt =
      userLang === "hi-IN"
        ? "कृपया स्क्रीन पर अपना सैंपल आधार कार्ड अपलोड कीजिए ताकि मैं आपका नाम और जन्म तिथि अपने आप भर सकूँ। या Skip दबाकर सीधे आवाज़ से भरें।"
        : "Please upload your sample Aadhaar card on screen so I can extract your name and date of birth, or click Skip to fill everything by voice.";
    await munshiSay(idPrompt, "explaining");
    return;
  }

  // STAGE 3: Waiting for ID Upload
  if (stage === "upload_id") {
    if (/skip|छोड़|आवाज|आवाज़|voice|nahi|नहीं|no/i.test(text)) {
      await beginFormQuestions(false);
    } else {
      await munshiSay(
        userLang === "hi-IN"
          ? "कृपया ऊपर Choose File से कार्ड चुनें, या Skip बटन दबाएँ।"
          : "Please select an image file above, or click Skip.",
        "explaining"
      );
    }
    return;
  }

  // STAGE 5: Final Review Confirmation
  if (stage === "review") {
    if (Voice.helpers.isYes(text) || /जमा|submit|सही|confirm/i.test(text)) {
      await submitAfterConsent();
      return;
    }
    if (Voice.helpers.isNo(text)) {
      $("reviewModal").hidden = true;
      stage = "filling";
      autoListenEnabled = true;
      await askAndListen(
        userLang === "hi-IN"
          ? "ठीक है। बताइए क्या बदलना है? जैसे बोलिए: मेरा मोबाइल नंबर बदलो।"
          : "Okay. Tell me which field you want to change, for example: change my mobile number."
      );
      return;
    }
    $("reviewModal").hidden = true;
    stage = "filling";
    autoListenEnabled = true;
  }

  if (/(दोबारा|फिर से|repeat|options again)/i.test(text)) {
    await askAndListen(lastQuestion, "explaining");
    return;
  }

  if (currentField === "captcha") {
    const doc = getPortalDoc();
    const capEl = doc.getElementById("captcha");
    const cmd = Voice.helpers.detectCaptchaCommand(text);
    if ((capEl && capEl.checked) || cmd === "done" || Voice.helpers.isYes(text)) {
      if (capEl) capEl.checked = true;
      formData.captcha = "done";
      await finishAndReview();
      return;
    }
    await askAndListen(
      userLang === "hi-IN"
        ? "कृपया दाईं तरफ फॉर्म में 'I'm not a robot' वाले डिब्बे पर क्लिक कीजिए, और फिर बोलिए 'हो गया'।"
        : "Please tick the 'I'm not a robot' box on the form, and then say done."
    );
    return;
  }

  // STAGE 4: Send spoken answer to Flask + Gemini (/chat)
  busy = true;
  setPose("processing", userLang === "hi-IN" ? "जवाब समझ रहा हूँ…" : "Understanding your answer…");

  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        form_type: formType,
        transcript: text,
        lang: userLang,
        current_field: currentField,
        formData
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Server error");

    const updatedKeys = Object.keys(data.updated_fields || {});
    if (updatedKeys.length > 0) {
      Object.assign(formData, data.updated_fields);
      syncFormToPortal(updatedKeys);
    }

    currentField = data.next_field || currentField;
    busy = false;

    const pose =
      data.intent === "explain" ? "explaining" : data.intent === "unclear" ? "confused" : "talking";
    await askAndListen(data.reply_text, pose);
  } catch (err) {
    busy = false;
    const errText =
      userLang === "hi-IN"
        ? "सर्वर से जुड़ने में दिक्कत आई। कृपया दोबारा बोलिए।"
        : "Could not reach the server. Please speak again.";
    $("notice").textContent = "Error: " + err.message;
    await askAndListen(errText, "confused");
  }
}

$("idFileInput").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  $("idStatusText").textContent =
    userLang === "hi-IN" ? "कार्ड पढ़ा जा रहा है…" : "Reading sample ID card…";
  setPose("processing");

  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const resp = await fetch("/read-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_base64: reader.result,
          mime_type: file.type || "image/jpeg"
        })
      });
      const data = await resp.json();
      const extracted = data.extracted || {};
      const keys = Object.keys(extracted).filter((k) => k in formData && extracted[k]);

      if (keys.length > 0) {
        keys.forEach((k) => {
          formData[k] = extracted[k];
        });
        syncFormToPortal(keys);
        await beginFormQuestions(true, extracted);
      } else {
        $("idStatusText").textContent =
          userLang === "hi-IN"
            ? "कार्ड स्पष्ट नहीं पढ़ा जा सका — आइए आवाज़ से भरते हैं।"
            : "Could not read ID clearly — let's fill by voice.";
        await beginFormQuestions(false);
      }
    } catch (err) {
      await beginFormQuestions(false);
    }
  };
  reader.readAsDataURL(file);
});

$("skipIdBtn").addEventListener("click", () => beginFormQuestions(false));

async function beginFormQuestions(idSuccess, extracted = {}) {
  $("idUploadBox").hidden = true;
  stage = "filling";
  autoListenEnabled = true;
  syncFormToPortal(Object.keys(extracted));

  const firstQuestion =
    formType === "ration"
      ? userLang === "hi-IN"
        ? "आप किस प्रकार का राशन कार्ड बनवाना चाहते हैं? विकल्प हैं: प्राथमिकता परिवार यानी PHH, अंत्योदय यानी AAY, या सामान्य APL।"
        : "Which type of ration card do you want to apply for? Options are: Priority Household PHH, Antyodaya AAY, or General APL."
      : userLang === "hi-IN"
      ? "आप नया पैन कार्ड बनवाना चाहते हैं या पुराने में बदलाव करवाना चाहते हैं? विकल्प हैं: नया पैन कार्ड, या बदलाव।"
      : "Do you want a new PAN card, or a change in an existing one? Options are: New PAN, or Change Request.";

  currentField = formType === "ration" ? "card_type" : "application_type";

  let intro = "";
  if (idSuccess && extracted.first_name) {
    intro =
      userLang === "hi-IN"
        ? `मैंने आपके कार्ड से नाम ${extracted.first_name} ${extracted.last_name || ""} और जन्म तिथि ${extracted.dob || ""} भर दी है। अब बाकी सवाल पूछते हैं। `
        : `I have filled your name ${extracted.first_name} ${extracted.last_name || ""} and date of birth ${extracted.dob || ""} from the ID. Now let's fill the rest. `;
  } else {
    intro =
      userLang === "hi-IN"
        ? "कोई बात नहीं, हम सभी जानकारी आवाज़ से भरेंगे। "
        : "No problem, let's fill all details by voice. ";
  }

  await askAndListen(intro + firstQuestion, "talking");
}

function getPortalDoc() {
  return frame.contentDocument || frame.contentWindow.document;
}

function highlightElement(el) {
  if (!el) return;
  el.classList.add("ai");
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => el.classList.remove("ai"), 1600);
}

function syncFormToPortal(updatedKeys = []) {
  let doc;
  try {
    doc = getPortalDoc();
  } catch (e) {
    return;
  }
  if (!doc) return;

  if (formType === "pan" && doc.getElementById("app_type")) {
    const appEl = doc.getElementById("app_type");
    const mappedApp =
      formData.application_type === "New PAN"
        ? "FORM93"
        : formData.application_type === "Change Request"
        ? "CHANGE"
        : "";
    if (appEl.value !== mappedApp) {
      appEl.value = mappedApp;
      appEl.dispatchEvent(new Event("change", { bubbles: true }));
      if (updatedKeys.includes("application_type")) highlightElement(appEl);
    }
    if (formData.application_type === "New PAN") {
      const citizenYes = doc.getElementById("citizen_yes");
      if (citizenYes && !citizenYes.checked) {
        citizenYes.checked = true;
        citizenYes.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }

    const catEl = doc.getElementById("category");
    const catMap = {
      Individual: "INDIVIDUAL",
      HUF: "HINDU UNDIVIDED FAMILY",
      Trust: "TRUST",
      Company: "COMPANY",
      Firm: "FIRM",
      AOP: "ASSOCIATION OF PERSONS",
      BOI: "BODY OF INDIVIDUALS",
      "Local Authority": "LOCAL AUTHORITY",
      Government: "GOVERNMENT"
    };
    const mappedCat = catMap[formData.category] || "";
    if (catEl.value !== mappedCat) {
      catEl.value = mappedCat;
      catEl.dispatchEvent(new Event("change", { bubbles: true }));
      if (updatedKeys.includes("category")) highlightElement(catEl);
    }

    ["first_name", "middle_name", "last_name", "dob", "email", "mobile"].forEach((id) => {
      const el = doc.getElementById(id);
      if (el && el.value !== (formData[id] || "")) {
        el.value = formData[id] || "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        if (updatedKeys.includes(id)) highlightElement(el);
      }
    });
  } else if (formType === "ration" && doc.getElementById("card_type")) {
    const cardEl = doc.getElementById("card_type");
    if (cardEl.value !== (formData.card_type || "")) {
      cardEl.value = formData.card_type || "";
      cardEl.dispatchEvent(new Event("change", { bubbles: true }));
      if (updatedKeys.includes("card_type")) highlightElement(cardEl);
    }
    ["first_name", "last_name", "father_name", "dob", "family_members", "income", "address", "mobile"].forEach(
      (id) => {
        const el = doc.getElementById(id);
        if (el && el.value !== (formData[id] || "")) {
          el.value = formData[id] || "";
          el.dispatchEvent(new Event("input", { bubbles: true }));
          if (updatedKeys.includes(id)) highlightElement(el);
        }
      }
    );
  }

  const consentEl = doc.getElementById("consent");
  if (consentEl && consentEl.checked !== !!formData.consent) {
    consentEl.checked = !!formData.consent;
    consentEl.dispatchEvent(new Event("change", { bubbles: true }));
    if (updatedKeys.includes("consent")) highlightElement(consentEl);
  }

  const capEl = doc.getElementById("captcha");
  if (capEl) formData.captcha = capEl.checked ? "done" : "pending";

  updateProgress();
}

function updateProgress() {
  const keys =
    formType === "ration"
      ? ["card_type", "first_name", "last_name", "father_name", "dob", "family_members", "income", "address", "mobile", "consent"]
      : ["application_type", "category", "first_name", "last_name", "dob", "email", "mobile", "consent"];
  const filled = keys.filter((k) => (k === "consent" ? formData.consent === true : !!formData[k])).length;
  $("progressBar").style.width = `${(filled / keys.length) * 100}%`;
  $("progressText").textContent =
    userLang === "hi-IN"
      ? `${filled} / ${keys.length} जानकारी भरी गई`
      : `${filled} / ${keys.length} fields completed`;
}

async function finishAndReview() {
  stage = "review";
  const labels = formType === "ration" ? RATION_LABELS : PAN_LABELS;
  const rows = Object.keys(labels).map((k) => {
    const val = k === "consent" ? (formData.consent ? "Yes / हाँ" : "No") : formData[k] || "—";
    return `<div class="review-row"><b>${labels[k]}</b><span>${escapeHtml(val)}</span></div>`;
  });

  $("reviewRows").innerHTML = rows.join("");
  $("reviewModal").hidden = false;
  setPose("confirm", userLang === "hi-IN" ? "कृपया सभी जानकारी जाँच लें।" : "Please review all details.");

  await Voice.readBack(formData, { lang: userLang });

  if (sessionActive && autoListenEnabled && stage === "review") {
    try {
      const res = await Voice.listen(userLang, { timeoutMs: 11000 });
      if (res && res.transcript) {
        $("transcript").textContent = res.transcript;
        await handleInput(res.transcript);
      }
    } catch (e) {}
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function submitAfterConsent() {
  if (stage !== "review") return;
  stage = "submitted";
  autoListenEnabled = false;
  Voice.stop();
  $("confirmBtn").disabled = true;

  await munshiSay(
    userLang === "hi-IN"
      ? "धन्यवाद। अब आपका डेमो फॉर्म जमा कर रहा हूँ।"
      : "Thank you. Submitting your demo form now."
  );

  const doc = getPortalDoc();
  const btn = doc.getElementById("submitBtn");
  if (btn) btn.click();

  setTimeout(async () => {
    const err = doc.getElementById("err");
    if (err && err.textContent.trim()) {
      $("reviewModal").hidden = true;
      stage = "filling";
      autoListenEnabled = true;
      $("notice").textContent = err.textContent;
      await askAndListen(
        userLang === "hi-IN"
          ? "कुछ जानकारी अधूरी या गलत है। कृपया फॉर्म में उसे ठीक करें।"
          : "Some information is missing or invalid. Please check the form.",
        "confused"
      );
    } else {
      $("reviewModal").hidden = true;
      sessionActive = false;
      await munshiSay(
        userLang === "hi-IN"
          ? "बहुत खूब! आपका डेमो फॉर्म सफलतापूर्वक जमा हो गया है।"
          : "Congratulations! Your demo application has been submitted successfully.",
        "success"
      );
      $("notice").textContent = "Demo receipt is visible in the portal.";
    }
    $("confirmBtn").disabled = false;
    updateProgress();
  }, 300);
}

$("startBtn").addEventListener("click", startAssistant);

$("stopBtn").addEventListener("click", () => {
  sessionActive = false;
  autoListenEnabled = false;
  busy = false;
  Voice.stop();
  setPose("idle", userLang === "hi-IN" ? "आवाज़ रोक दी गई है।" : "Assistant stopped.");
  $("notice").textContent = "Click Start / शुरू करें to resume.";
});

$("sendTyped").addEventListener("click", () => {
  const t = $("typedAnswer").value.trim();
  if (!t) return;
  $("transcript").textContent = t;
  $("typedAnswer").value = "";
  Voice.stop();
  handleInput(t);
});

$("typedAnswer").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("sendTyped").click();
});

$("confirmBtn").addEventListener("click", submitAfterConsent);

$("editBtn").addEventListener("click", () => {
  $("reviewModal").hidden = true;
  stage = "filling";
  autoListenEnabled = true;
  askAndListen(
    userLang === "hi-IN"
      ? "बताइए कौन सी जानकारी बदलनी है?"
      : "Tell me which field you would like to change?"
  );
});

$("closeReview").addEventListener("click", () => {
  $("reviewModal").hidden = true;
});

frame.addEventListener("load", () => {
  if (frame.src === "about:blank") return;
  syncFormToPortal(Object.keys(formData));
  const doc = getPortalDoc();
  const capEl = doc.getElementById("captcha");
  if (capEl) {
    capEl.addEventListener("change", () => {
      if (capEl.checked && currentField === "captcha") {
        formData.captcha = "done";
        finishAndReview();
      }
    });
  }
  updateProgress();
});

setPose("idle");