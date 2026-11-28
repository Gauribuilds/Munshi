import os, re, json
from datetime import datetime

import requests
from dotenv import load_dotenv
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ENV_PATH = os.path.join(BASE_DIR, ".env")
load_dotenv(ENV_PATH, override=True)
GEMINI_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

app = Flask(__name__, static_folder=BASE_DIR, static_url_path="")
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
app.json.ensure_ascii = False
CORS(app)

@app.after_request
def disable_cache(response):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response

# ---------------- Serve Frontend Files (Zero Cache) ----------------
@app.get("/")
def serve_index():
    return send_from_directory(BASE_DIR, "index.html", max_age=0)

@app.get("/<path:filename>")
def serve_static(filename):
    return send_from_directory(BASE_DIR, filename, max_age=0)

# ---------------- Schemas for PAN & Ration Card ----------------
SCHEMAS = {
    "pan": {
        "fields": ["application_type", "category", "first_name", "middle_name", "last_name",
                   "dob", "email", "mobile", "consent", "captcha"],
        "ask_order": ["application_type", "category", "first_name", "last_name",
                      "dob", "email", "mobile", "consent"],
        "questions": {
            "application_type": {
                "hi-IN": "आप नया पैन कार्ड बनवाना चाहते हैं या पुराने में बदलाव करवाना चाहते हैं? विकल्प हैं: नया पैन कार्ड, या बदलाव।",
                "en-IN": "Do you want a new PAN card, or a change in an existing one? Options are: New PAN, or Change Request."
            },
            "category": {
                "hi-IN": "आप किस श्रेणी में आवेदन कर रहे हैं? विकल्प हैं: व्यक्तिगत, HUF, ट्रस्ट, कंपनी, या फर्म।",
                "en-IN": "Which applicant category are you applying under? Options are: Individual, HUF, Trust, Company, or Firm."
            },
            "first_name": {"hi-IN": "आपका पहला नाम क्या है?", "en-IN": "What is your first name?"},
            "middle_name": {"hi-IN": "आपका मध्य नाम क्या है?", "en-IN": "What is your middle name?"},
            "last_name": {"hi-IN": "आपका उपनाम या सरनेम क्या है?", "en-IN": "What is your last name or surname?"},
            "dob": {"hi-IN": "आपकी जन्म तिथि क्या है? दिन, महीना और साल बताइए।", "en-IN": "What is your date of birth? Please say the day, month and year."},
            "email": {"hi-IN": "अपना ईमेल आईडी बताइए।", "en-IN": "What is your email ID?"},
            "mobile": {"hi-IN": "आपका 10 अंकों का मोबाइल नंबर क्या है?", "en-IN": "What is your 10-digit mobile number?"},
            "consent": {
                "hi-IN": "क्या आप गोपनीयता नीति और नियम व शर्तों से सहमत हैं? हाँ या ना बताइए।",
                "en-IN": "Do you agree to the privacy policy and terms? Please say yes or no."
            },
        }
    },
    "ration": {
        "fields": ["card_type", "first_name", "last_name", "father_name", "dob",
                   "family_members", "income", "address", "mobile", "consent", "captcha"],
        "ask_order": ["card_type", "first_name", "last_name", "father_name", "dob",
                      "family_members", "income", "address", "mobile", "consent"],
        "questions": {
            "card_type": {
                "hi-IN": "आप किस प्रकार का राशन कार्ड बनवाना चाहते हैं? विकल्प हैं: प्राथमिकता परिवार यानी PHH, अंत्योदय यानी AAY, या सामान्य APL।",
                "en-IN": "Which type of ration card do you want to apply for? Options are: Priority Household PHH, Antyodaya AAY, or General APL."
            },
            "first_name": {"hi-IN": "मुखिया का पहला नाम क्या है?", "en-IN": "What is the head of family's first name?"},
            "last_name": {"hi-IN": "आपका उपनाम या सरनेम क्या है?", "en-IN": "What is your last name or surname?"},
            "father_name": {"hi-IN": "पिता या पति का पूरा नाम क्या है?", "en-IN": "What is your father's or husband's full name?"},
            "dob": {"hi-IN": "आपकी जन्म तिथि क्या है? दिन, महीना और साल बताइए।", "en-IN": "What is your date of birth?"},
            "family_members": {"hi-IN": "आपके परिवार में कुल कितने सदस्य हैं?", "en-IN": "How many total members are in your family?"},
            "income": {"hi-IN": "आपके परिवार की सालाना आय कितनी है?", "en-IN": "What is your family's annual income in rupees?"},
            "address": {"hi-IN": "आपका पूरा पता, गाँव या शहर क्या है?", "en-IN": "What is your full village or city address?"},
            "mobile": {"hi-IN": "आपका 10 अंकों का मोबाइल नंबर क्या है?", "en-IN": "What is your 10-digit mobile number?"},
            "consent": {
                "hi-IN": "क्या आप दी गई जानकारी की पुष्टि करते हैं और शर्तों से सहमत हैं? हाँ या ना बताइए।",
                "en-IN": "Do you confirm these details and agree to the terms? Please say yes or no."
            },
        }
    }
}

APP_TYPES = ["New PAN", "Change Request"]
CATEGORIES = ["Individual", "HUF", "Trust", "Company", "Firm", "AOP", "BOI",
              "Local Authority", "Artificial Juridical Person", "Government"]
CARD_TYPES = ["PHH", "AAY", "APL"]

MSG = {
    "ack": {"hi-IN": "ठीक है।", "en-IN": "Okay."},
    "ack_name": {"hi-IN": "ठीक है {n} जी।", "en-IN": "Okay {n}."},
    "changed": {"hi-IN": "ठीक है, बदल दिया।", "en-IN": "Okay, I have changed it."},
    "clear": {"hi-IN": "ठीक है, चलिए इसे दोबारा भरते हैं।", "en-IN": "Okay, let's fill that again."},
    "retry": {"hi-IN": "माफ़ कीजिए, मैं समझ नहीं पाया।", "en-IN": "Sorry, I didn't catch that."},
    "done": {
        "hi-IN": "सारी जानकारी भर गई है। अब कृपया स्क्रीन पर 'I'm not a robot' वाले डिब्बे पर क्लिक करके कैप्चा पूरा कीजिए, और बोलिए 'हो गया'।",
        "en-IN": "All details are filled. Now please tick the CAPTCHA box on screen and say done."
    },
}

def t(key, lang):
    return MSG[key].get(lang, MSG[key]["en-IN"])

def q(form_type, field, lang):
    qs = SCHEMAS.get(form_type, SCHEMAS["pan"])["questions"]
    return qs[field].get(lang, qs[field]["en-IN"]) if field in qs else ""

def clean_field(field, val):
    if val is None:
        return None
    if field == "consent":
        if isinstance(val, bool):
            return val
        return {"true": True, "yes": True, "false": False, "no": False}.get(str(val).strip().lower())
    val = str(val).strip()
    if not val:
        return None
    if field == "application_type":
        return val if val in APP_TYPES else None
    if field == "category":
        for c in CATEGORIES:
            if c.lower() == val.lower():
                return c
        return None
    if field == "card_type":
        up = val.upper()
        if "PHH" in up or "PRIORITY" in up:
            return "PHH"
        if "AAY" in up or "ANTYODAYA" in up:
            return "AAY"
        if "APL" in up or "GENERAL" in up:
            return "APL"
        return up if up in CARD_TYPES else None
    if field in ("first_name", "middle_name", "last_name", "father_name"):
        return re.sub(r"[^A-Za-z .'-]", "", val).strip().title() or None
    if field == "dob":
        m = re.fullmatch(r"(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})", val)
        if not m:
            return None
        norm = f"{int(m.group(1)):02d}/{int(m.group(2)):02d}/{m.group(3)}"
        try:
            d = datetime.strptime(norm, "%d/%m/%Y")
        except ValueError:
            return None
        return norm if d <= datetime.now() else None
    if field == "family_members":
        digits = re.sub(r"\D", "", val)
        return digits if digits and 1 <= int(digits) <= 50 else None
    if field == "income":
        digits = re.sub(r"\D", "", val)
        return digits if digits else None
    if field == "address":
        return re.sub(r"[^A-Za-z0-9 ,./-]", "", val).strip().title() or None
    if field == "email":
        v = val.replace(" ", "").lower()
        return v if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v) else None
    if field == "mobile":
        digits = re.sub(r"\D", "", val)
        if len(digits) > 10 and digits.startswith("91"):
            digits = digits[2:]
        if len(digits) == 11 and digits.startswith("0"):
            digits = digits[1:]
        return digits if re.fullmatch(r"[6-9]\d{9}", digits) else None
    return None

def next_empty(form_type, fd):
    order = SCHEMAS.get(form_type, SCHEMAS["pan"])["ask_order"]
    for f in order:
        v = fd.get(f)
        if f == "consent":
            if v is not True:
                return f
        elif not v:
            return f
    return "captcha"

def _extract_json(raw):
    raw = raw.strip()
    raw = re.sub(r"^```(?:json)?|```$", "", raw).strip()
    start, end = raw.find("{"), raw.rfind("}")
    return json.loads(raw[start:end + 1])

def call_gemini(parts, system_text=None):
    models_to_try = [GEMINI_MODEL, "gemini-2.5-flash"] if GEMINI_MODEL != "gemini-2.5-flash" else ["gemini-2.5-flash"]
    body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    if system_text:
        body["systemInstruction"] = {"parts": [{"text": system_text}]}

    last_err = None
    for model in models_to_try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={GEMINI_KEY}"
        try:
            r = requests.post(url, json=body, timeout=25)
            if r.status_code != 200:
                print(f"\n>>> GEMINI ERROR {r.status_code} (model={model}): {r.text[:400]}\n")
            r.raise_for_status()
            raw = r.json()["candidates"][0]["content"]["parts"][0]["text"]
            return _extract_json(raw)
        except Exception as e:
            print(">>> LLM call failed:", repr(e))
            last_err = e
    raise last_err

@app.post("/read-id")
def read_id():
    data = request.get_json(silent=True) or {}
    img_b64 = str(data.get("image_base64", "")).strip()
    mime_type = str(data.get("mime_type", "image/jpeg")).strip()
    if "," in img_b64:
        img_b64 = img_b64.split(",", 1)[1]
    if not img_b64:
        return jsonify({"error": "No image provided"}), 400

    prompt = """Extract ONLY the person's name, date of birth, father's name (if visible), and address (if visible) from this sample ID card image.
PRIVACY RULE: Do NOT extract, return, or mention any Aadhaar number, PAN number, or ID digits.
Output valid JSON with these exact keys (use Latin/English script, empty string if not visible):
{"first_name": "", "middle_name": "", "last_name": "", "dob": "DD/MM/YYYY", "father_name": "", "address": ""}"""

    try:
        parts = [
            {"inline_data": {"mime_type": mime_type, "data": img_b64}},
            {"text": prompt}
        ]
        raw_out = call_gemini(parts)
        cleaned = {}
        for k in ("first_name", "middle_name", "last_name", "dob", "father_name", "address"):
            cv = clean_field(k, raw_out.get(k))
            if cv:
                cleaned[k] = cv
        return jsonify({"ok": True, "extracted": cleaned})
    except Exception as e:
        print("ID read error:", e)
        return jsonify({"ok": False, "error": "Could not read ID clearly"}), 200

SYSTEM_PROMPT = """You are the language-understanding engine of a voice form-filling assistant for Indian citizens applying for a PAN card or Ration card.
Users speak Hindi, English or Hinglish. Input comes from speech recognition and can be messy, so be forgiving.

You are NOT a chatbot. You output ONLY one JSON object, with no markdown, no code fences and no extra text.

OUTPUT FORMAT (always exactly these 4 keys):
{"intent": "fill|explain|correct|unclear", "updated_fields": {}, "explanation": "", "target_field": ""}

INTENT RULES
- "fill": the user is giving information (usually answering the current question).
- "explain": the user asks what a term/field means (e.g. "HUF kya hota hai", "PHH kya hai", "matlab?", "what is consent").
- "correct": the user wants to change something already filled (e.g. "mobile number galat hai", "change my email", "naam badalna hai").
- "unclear": nothing usable (noise, unrelated talk).

FIELDS AND NORMALIZATION (only include fields the user actually provided; use Latin script and English values)
- application_type: exactly "New PAN" or "Change Request".
- category: exactly one of: __CATEGORIES__. (vyaktigat / personal / individual -> "Individual"; parivar / huf -> "HUF")
- card_type: exactly "PHH", "AAY", or "APL". (prathmikta / priority -> "PHH"; antyodaya -> "AAY"; samanya / general -> "APL")
- first_name, middle_name, last_name: strip filler like "mera naam", "hai", "my name is". If current field is first_name and user says "Ramesh Kumar", return first_name="Ramesh" and last_name="Kumar". Transliterate Devanagari names to English letters.
- father_name: full name in English letters, strip filler like "mere pita ka naam".
- dob: "DD/MM/YYYY" with zero padding. Understand Hindi numbers and month names.
- family_members: digits only (e.g. "paanch" -> "5").
- income: annual income in rupees, digits only (e.g. "ek lakh" -> "100000", "assi hazar" -> "80000").
- address: village/city/street in English letters.
- email: lowercase; "dot"->".", "at" / "at the rate"->"@", remove spaces.
- mobile: exactly 10 digits, digits only. Drop "+91".
- consent: true for yes/haan/ji/theek hai/agree/sahmat; false for no/nahi.

EXPLAIN RULES
- Put a short, jargon-free explanation (1-2 simple sentences) in "explanation", in the language named in USER LANGUAGE (Hindi in Devanagari for hi-IN, simple English for en-IN).
- Leave updated_fields empty.

CORRECT RULES
- Set "target_field" to the field they want changed ("naam"/"name" -> first_name).
- If they also gave the new value, put it in updated_fields too. Otherwise leave updated_fields empty.

For non-correct intents leave target_field as "". Always return valid JSON."""

USER_TEMPLATE = """FORM TYPE: {form_type}
CURRENT QUESTION FIELD: {current}
USER LANGUAGE: {lang}
CURRENT FORM DATA: {fd}
USER SAID: {text}"""

@app.get("/health")
def health():
    return jsonify({"ok": True})

@app.post("/chat")
def chat():
    data = request.get_json(silent=True) or {}
    form_type = data.get("form_type") if data.get("form_type") in SCHEMAS else "pan"
    schema = SCHEMAS[form_type]
    text = str(data.get("transcript", "")).strip()
    lang = data.get("lang") if data.get("lang") in ("hi-IN", "en-IN") else "hi-IN"
    fd = dict(data.get("formData") or {})
    for f in schema["fields"]:
        fd.setdefault(f, False if f == "consent" else ("pending" if f == "captcha" else ""))
    current = data.get("current_field") or next_empty(form_type, fd)

    def reply(intent, updated, nxt, text_out):
        return jsonify({"intent": intent, "updated_fields": updated, "next_field": nxt,
                        "reply_text": text_out, "reply_lang": lang})

    if not text:
        return reply("unclear", {}, current, f"{t('retry', lang)} {q(form_type, current, lang)}".strip())

    try:
        system = SYSTEM_PROMPT.replace("__CATEGORIES__", ", ".join(CATEGORIES))
        user_msg = USER_TEMPLATE.format(form_type=form_type, current=current, lang=lang,
                                        fd=json.dumps(fd, ensure_ascii=False), text=text)
        out = call_gemini([{"text": user_msg}], system_text=system)
    except Exception as e:
        print("LLM error:", e)
        return reply("unclear", {}, current, f"{t('retry', lang)} {q(form_type, current, lang)}".strip())

    intent = out.get("intent", "unclear")
    if intent not in ("fill", "explain", "correct", "unclear"):
        intent = "unclear"

    if intent == "explain":
        expl = out.get("explanation") or t("retry", lang)
        return reply("explain", {}, current, f"{expl} {q(form_type, current, lang)}".strip())

    updated = {}
    for f, v in (out.get("updated_fields") or {}).items():
        if f not in schema["fields"] or f == "captcha":
            continue
        if fd.get(f) not in ("", None, False) and f != current and intent != "correct":
            continue
        cv = clean_field(f, v)
        if cv is not None:
            updated[f] = cv

    target = out.get("target_field")
    if intent == "correct" and not updated:
        if target in schema["fields"] and target != "captcha":
            cleared = False if target == "consent" else ""
            return reply("correct", {target: cleared}, target,
                         f"{t('clear', lang)} {q(form_type, target, lang)}".strip())
        return reply("unclear", {}, current, f"{t('retry', lang)} {q(form_type, current, lang)}".strip())

    if not updated:
        return reply("unclear", {}, current, f"{t('retry', lang)} {q(form_type, current, lang)}".strip())

    fd.update(updated)
    nxt = next_empty(form_type, fd)

    if intent == "correct":
        ack = t("changed", lang)
    elif "first_name" in updated:
        ack = t("ack_name", lang).format(n=updated["first_name"])
    else:
        ack = t("ack", lang)

    text_out = t("done", lang) if nxt == "captcha" else f"{ack} {q(form_type, nxt, lang)}"
    return reply(intent, updated, nxt, text_out)

if __name__ == "__main__":
    print("Looking for .env at:", ENV_PATH, "| exists:", os.path.exists(ENV_PATH))
    if not GEMINI_KEY or GEMINI_KEY == "your_key_here":
        print("!!! API KEY NOT SET. Edit the .env file, paste your real key, SAVE, restart.")
    else:
        print("API key loaded, starts with:", GEMINI_KEY[:4], "| length:", len(GEMINI_KEY))
    print("Open http://127.0.0.1:5000 in Google Chrome")
    app.run(host="0.0.0.0", port=5000, debug=True)