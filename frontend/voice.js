/* =====================================================================
 * voice.js  —  Voice Layer (Person 2)
 * Multilingual voice-assisted PAN form filling  |  Hindi (hi-IN) + Indian English (en-IN)
 *
 * What this file gives you (all on the global object `Voice`):
 *
 *   Voice.setLang('hi-IN' | 'en-IN')     switch language
 *   Voice.getLang()                      current language
 *   Voice.speak(text, lang?)             -> Promise, resolves when the bot finishes talking
 *   Voice.listen(lang?)                  -> Promise<{transcript, confidence, lang}>, rejects with {code,message,fatal}
 *   Voice.ask(text, opts?)               speak + listen + automatic retries (most useful one!)
 *   Voice.stop()                         stop talking AND listening immediately
 *   Voice.readBack(form, opts?)          read all filled fields aloud (final confirmation)
 *   Voice.SCRIPTS                        all voice sentences (Hindi + English), edit freely
 *   Voice.helpers                        isYes, isNo, isExplainRequest, cleanMobile, cleanEmail, ...
 *   Voice.onState = fn(state)            'idle' | 'speaking' | 'listening'  -> drive the mic UI
 *   Voice.onInterim = fn(text)           live text while the user is still talking
 *
 * Rules that make this work in Chrome:
 *   1. Page must be served from http://localhost or https:// (NOT file://).
 *   2. The first speak()/listen() must come from a user click (browser autoplay rule).
 *   3. Speech recognition in Chrome needs internet (it uses Google's servers).
 * ===================================================================== */

(function (global) {
  'use strict';

  const SpeechRecognitionAPI = global.SpeechRecognition || global.webkitSpeechRecognition;
  const synth = global.speechSynthesis;
  const SUPPORTED_LANGS = ['hi-IN', 'en-IN'];

  const state = {
    lang: 'hi-IN',
    status: 'idle',
    recognition: null,
    voices: [],
    speakToken: 0,
    currentUtterance: null
  };

  const Voice = {
    onState: null,
    onInterim: null
  };

  function setStatus(s) {
    state.status = s;
    if (typeof Voice.onState === 'function') Voice.onState(s);
  }

  const SCRIPTS = {
    'hi-IN': {
      readbackIntro: 'अब मैं आपकी भरी हुई जानकारी पढ़ता हूँ।',
      readbackOutro: 'क्या सब सही है? कुछ बदलना हो तो बोलिए, या जमा करने के लिए बोलिए, हाँ।',
      labels: {
        application_type: 'आवेदन का प्रकार',
        category: 'श्रेणी',
        card_type: 'राशन कार्ड श्रेणी',
        first_name: 'पहला नाम',
        middle_name: 'बीच का नाम',
        last_name: 'सरनेम',
        father_name: 'पिता या पति का नाम',
        dob: 'जन्म तारीख़',
        family_members: 'परिवार के सदस्य',
        income: 'सालाना आय',
        address: 'पता',
        email: 'ईमेल',
        mobile: 'मोबाइल नंबर'
      },
      giveUp: 'कोई बात नहीं। आप यह जानकारी स्क्रीन पर टाइप कर सकते हैं।',
      errors: {
        'no-speech': 'मुझे आपकी आवाज़ नहीं सुनाई दी। कृपया दोबारा बोलिए।',
        'not-allowed': 'माइक्रोफ़ोन की अनुमति बंद है। कृपया ब्राउज़र में माइक्रोफ़ोन को अनुमति दीजिए।',
        'audio-capture': 'माइक्रोफ़ोन नहीं मिला। कृपया माइक्रोफ़ोन जाँच लीजिए।',
        'network': 'इंटरनेट में दिक्कत है। कृपया कनेक्शन जाँचिए।',
        'unsupported': 'यह ब्राउज़र आवाज़ पहचान नहीं करता। कृपया क्रोम का इस्तेमाल कीजिए।',
        'language-not-supported': 'यह भाषा इस ब्राउज़र में उपलब्ध नहीं है।',
        'generic': 'कुछ गड़बड़ हो गई। कृपया दोबारा कोशिश कीजिए।'
      }
    },
    'en-IN': {
      readbackIntro: 'Now I will read out the information you have filled.',
      readbackOutro: 'Is everything correct? Say yes to submit, or tell me what to change.',
      labels: {
        application_type: 'Application type',
        category: 'Category',
        card_type: 'Card category',
        first_name: 'First name',
        middle_name: 'Middle name',
        last_name: 'Surname',
        father_name: 'Father or husband name',
        dob: 'Date of birth',
        family_members: 'Family members',
        income: 'Annual income',
        address: 'Address',
        email: 'Email',
        mobile: 'Mobile number'
      },
      giveUp: 'No problem. You can type this information on the screen.',
      errors: {
        'no-speech': 'I could not hear you. Please speak again.',
        'not-allowed': 'Microphone permission is blocked. Please allow the microphone in your browser.',
        'audio-capture': 'I could not find a microphone. Please check your microphone.',
        'network': 'There is an internet problem. Please check your connection.',
        'unsupported': 'This browser does not support voice recognition. Please use Chrome.',
        'language-not-supported': 'This language is not available in this browser.',
        'generic': 'Something went wrong. Please try again.'
      }
    }
  };

  function setLang(lang) {
    if (SUPPORTED_LANGS.includes(lang)) state.lang = lang;
    return state.lang;
  }
  function getLang() { return state.lang; }

  function loadVoices() {
    state.voices = synth ? synth.getVoices() : [];
  }
  if (synth) {
    loadVoices();
    synth.onvoiceschanged = loadVoices;
  }

  const normLang = (l) => (l || '').replace('_', '-').toLowerCase();

  function pickVoice(lang) {
    if (!state.voices.length && synth) loadVoices();
    const want = normLang(lang);
    const base = want.split('-')[0];
    return (
      state.voices.find((v) => normLang(v.lang) === want) ||
      state.voices.find((v) => normLang(v.lang).startsWith(base)) ||
      state.voices.find((v) => normLang(v.lang) === 'en-in') ||
      state.voices.find((v) => normLang(v.lang).startsWith('en')) ||
      state.voices[0] ||
      null
    );
  }

  function hasVoice(lang) { return !!pickVoice(lang || state.lang); }

  function splitIntoChunks(text) {
    return String(text)
      .split(/(?<=[.!?।])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function speak(text, lang) {
    lang = lang || state.lang;
    return new Promise((resolve) => {
      if (!synth) { resolve(); return; }

      stopListening();
      synth.cancel();
      const token = ++state.speakToken;
      const chunks = splitIntoChunks(text);
      let i = 0;

      setStatus('speaking');

      function finish() {
        if (token !== state.speakToken) { resolve(); return; }
        setStatus('idle');
        setTimeout(resolve, 250);
      }

      function next() {
        if (token !== state.speakToken || i >= chunks.length) { finish(); return; }
        const chunk = chunks[i++];
        const u = new SpeechSynthesisUtterance(chunk);
        const voice = pickVoice(lang);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        } else {
          u.lang = lang;
        }
        u.rate = 0.95;
        u.pitch = 1;
        u.volume = 1;

        let settled = false;
        const safetyTimer = setTimeout(() => {
          if (!settled) { settled = true; next(); }
        }, Math.max(2500, chunk.length * 110));

        u.onend = () => { if (!settled) { settled = true; clearTimeout(safetyTimer); next(); } };
        u.onerror = () => { if (!settled) { settled = true; clearTimeout(safetyTimer); finish(); } };

        state.currentUtterance = u;
        synth.speak(u);
      }
      next();
    });
  }

  function stopSpeaking() {
    state.speakToken++;
    if (synth) synth.cancel();
    if (state.status === 'speaking') setStatus('idle');
  }

  const FATAL_ERRORS = ['not-allowed', 'service-not-allowed', 'audio-capture', 'unsupported', 'language-not-supported'];

  function makeError(code) {
    const normalized = code === 'service-not-allowed' ? 'not-allowed' : code;
    return { code: normalized, message: 'Speech error: ' + code, fatal: FATAL_ERRORS.includes(code) };
  }

  function stopListening() {
    if (state.recognition) {
      try { state.recognition.abort(); } catch (e) {}
      state.recognition = null;
    }
  }

  function listen(lang, opts) {
    lang = lang || state.lang;
    opts = opts || {};
    const timeoutMs = opts.timeoutMs || 11000;

    return new Promise((resolve, reject) => {
      if (!SpeechRecognitionAPI) { reject(makeError('unsupported')); return; }

      stopListening();
      if (synth && synth.speaking) stopSpeaking();

      const rec = new SpeechRecognitionAPI();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      let finalText = '';
      let confidence = 0;
      let errorCode = null;
      let timer = null;

      rec.onstart = () => {
        setStatus('listening');
        timer = setTimeout(() => { try { rec.stop(); } catch (e) {} }, timeoutMs);
      };

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          if (r.isFinal) { finalText += r[0].transcript; confidence = r[0].confidence; }
          else { interim += r[0].transcript; }
        }
        if (typeof Voice.onInterim === 'function') Voice.onInterim((finalText + interim).trim());
      };

      rec.onerror = (event) => { errorCode = event.error; };

      rec.onend = () => {
        clearTimeout(timer);
        if (state.recognition === rec) state.recognition = null;
        if (state.status === 'listening') setStatus('idle');

        if (errorCode && errorCode !== 'no-speech') { reject(makeError(errorCode)); return; }
        if (finalText.trim()) { resolve({ transcript: finalText.trim(), confidence, lang }); return; }
        reject(makeError(errorCode || 'no-speech'));
      };

      state.recognition = rec;
      try { rec.start(); }
      catch (e) { state.recognition = null; reject(makeError('generic')); }
    });
  }

  const YES_WORDS = ['yes', 'yeah', 'yep', 'ok', 'okay', 'sure', 'correct', 'agree', 'right',
                     'haan', 'han', 'ha', 'हाँ', 'हां', 'हा', 'जी', 'ठीक', 'सही', 'सहमत'];
  const NO_WORDS = ['no', 'nope', 'none', 'nahi', 'nahin', 'na', 'galat',
                    'नहीं', 'नही', 'ना', 'गलत', 'ग़लत'];

  const tokens = (t) => String(t).toLowerCase().split(/[\s,.!?।]+/).filter(Boolean);
  const isNo = (t) => tokens(t).some((w) => NO_WORDS.includes(w));
  const isYes = (t) => !isNo(t) && tokens(t).some((w) => YES_WORDS.includes(w));

  function detectCaptchaCommand(t) {
    const s = String(t).toLowerCase();
    if (/again|refresh|new one|दोबारा|फिर से|नया/.test(s)) return 'refresh';
    if (/audio|sound|listen|ऑडियो|आडियो|सुन/.test(s)) return 'audio';
    if (/done|finished|complete|हो गया|हो गयी|हो गई|पूरा/.test(s)) return 'done';
    return null;
  }

  const MONTHS = {
    'hi-IN': ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
    'en-IN': ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  };

  function dobForSpeech(dob, lang) {
    const m = String(dob).match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (!m) return String(dob);
    const month = MONTHS[lang || state.lang][parseInt(m[2], 10) - 1];
    return month ? `${parseInt(m[1], 10)} ${month} ${m[3]}` : String(dob);
  }

  function mobileForSpeech(mobile) {
    const d = String(mobile).replace(/\D/g, '');
    if (d.length !== 10) return d.split('').join(' ');
    return d.slice(0, 5).split('').join(' ') + ', ' + d.slice(5).split('').join(' ');
  }

  function emailForSpeech(email, lang) {
    const hi = (lang || state.lang) === 'hi-IN';
    return String(email)
      .replace(/@/g, hi ? ' एट द रेट ' : ' at the rate ')
      .replace(/\./g, hi ? ' डॉट ' : ' dot ')
      .replace(/_/g, hi ? ' अंडरस्कोर ' : ' underscore ')
      .replace(/-/g, hi ? ' डैश ' : ' dash ');
  }

  const READBACK_ORDER = ['application_type', 'category', 'card_type', 'first_name', 'middle_name', 'last_name', 'father_name', 'dob', 'family_members', 'income', 'address', 'email', 'mobile'];

  async function readBack(form, opts) {
    opts = opts || {};
    const lang = opts.lang || state.lang;
    const S = SCRIPTS[lang];

    await speak(S.readbackIntro, lang);

    for (const key of READBACK_ORDER) {
      const raw = form[key];
      if (!raw) continue;
      let value = raw;
      if (key === 'dob') value = dobForSpeech(raw, lang);
      if (key === 'mobile') value = mobileForSpeech(raw);
      if (key === 'email') value = emailForSpeech(raw, lang);

      if (typeof opts.onField === 'function') opts.onField(key);
      await speak(`${S.labels[key]}: ${value}.`, lang);
    }
    if (typeof opts.onField === 'function') opts.onField(null);
    await speak(S.readbackOutro, lang);
  }

  function stop() { stopSpeaking(); stopListening(); setStatus('idle'); }

  Voice.setLang = setLang;
  Voice.getLang = getLang;
  Voice.speak = speak;
  Voice.listen = listen;
  Voice.stop = stop;
  Voice.readBack = readBack;
  Voice.hasVoice = hasVoice;
  Voice.getStatus = () => state.status;
  Voice.isRecognitionSupported = () => !!SpeechRecognitionAPI;
  Voice.isSpeechSupported = () => !!synth;
  Voice.getVoices = () => state.voices.map((v) => `${v.name} (${v.lang})`);
  Voice.SCRIPTS = SCRIPTS;
  Voice.helpers = { isYes, isNo, detectCaptchaCommand, dobForSpeech, mobileForSpeech, emailForSpeech };

  global.Voice = Voice;
})(window);