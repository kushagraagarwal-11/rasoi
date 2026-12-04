# Connect the two phones (once, about 5 minutes, free)

Until this is done, changes on the Malik page and her tick marks stay on the phone that made them.

Use your **personal** Google account, not the office one (office accounts often block step 5).

1. Open https://script.new (it opens a blank Apps Script project).
2. Delete what is there. Paste everything from `tools/backend.gs`. Press Save.
3. Left side: **Project Settings** (gear) → **Script Properties** → **Add script property**.
   Name: `PIN`  Value: a number only you know (for example 6 digits). Save.
4. Top right: **Deploy** → **New deployment** → gear → **Web app**.
5. Set **Execute as: Me** and **Who has access: Anyone**. Press **Deploy** and allow access when Google asks.
   ("Anyone" is needed because her phone has no login. Your changes are still protected by the PIN.)
6. Copy the **Web app URL** (it ends in `/exec`) and give it to Claude, or paste it into
   `docs/data/menu.json` as `backend_url`.
7. On your phone open the site → bottom of the page → **Malik ke liye** → type the PIN → **PIN save**.

If you later change `backend.gs`: Deploy → Manage deployments → edit → Version: New version → Deploy (the URL stays the same).
