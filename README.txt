MUNSHI HINDI VOICE FORM ASSISTANT — HACKATHON DEMO

FILES
- index.html, style.css, app.js: black-background Munshi voice assistant
- portal.html: your supplied mock PAN portal
- server.py: local server + OpenAI API connector
- assets/: your supplied Munshi character pose images

REQUIREMENTS
- Python 3.9+
- Google Chrome (speech recognition support)
- An OpenAI API key with API billing/credits enabled

SETUP (Mac / Linux)
1. Open Terminal and enter this folder:
   cd path/to/munshi_voice_app

2. Set your API key in this Terminal window:
   export OPENAI_API_KEY="YOUR_OPENAI_API_KEY"
   Optional model override:
   export OPENAI_MODEL="gpt-4o-mini"

3. Start the server:
   python3 server.py

4. Open Chrome:
   http://localhost:8000

5. Allow microphone access. Click "शुरू करें". For each question, click
   "Speak Now", speak your answer in Hindi, and wait for Munshi to fill it.
   You can also type an answer in the fallback box.

WINDOWS POWERSHELL
$env:OPENAI_API_KEY="YOUR_OPENAI_API_KEY"
python server.py
Then open http://localhost:8000

IMPORTANT DEMO NOTES
- Never put your OpenAI key in index.html, app.js or any browser code.
- This demo sends the current spoken answer and field label/options to OpenAI
  to interpret it. Do not enter real Aadhaar, PAN, passwords, OTPs or other
  sensitive information. Use invented demo data.
- The Python server does not write form answers to disk.
- The portal is a mock and is not affiliated with any government department.
- Browser Hindi speech recognition and Hindi voice availability depend on
  the computer and Chrome configuration. If the mic fails, type the answer.
- The app asks for a final review. Submission occurs only after explicit
  confirmation by voice ("हाँ") or the Confirm button.
- Dropdown/radio values must match an option in portal.html. If ambiguous,
  Munshi asks again.
- OpenAI API usage may incur charges. A ChatGPT subscription does not include
  API credits automatically.

TROUBLESHOOTING
- "OPENAI_API_KEY not set": set the key in the same Terminal window used to
  start server.py.
- 401: check the API key.
- 429: check API billing, quota and rate limits.
- Microphone blocked: Chrome site settings > Microphone > Allow, then reload.
- If a voice answer is missed, use the typed fallback.
