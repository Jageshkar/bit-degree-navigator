# v1.0 — Multi-module what-if grade selections

Select hypothetical grades inline in the Recommended subjects table or expandable Full module audit. Selections sync between the two tables. Click **Calculate combined impact** to see the cumulative effect on GPA, all three LGPAs, earned credits, compulsory requirements, Diploma, Higher Diploma, and Degree. **Clear all choices** resets the simulation. Previous-grade prompts for Pending results still apply before simulations; no official result is modified.

The Edge Function scenario maximum increases from 10 to 50 module choices, so **redeploy the function**. There is no database migration and existing results remain unchanged. Only use fabricated sample data on the unauthenticated backend.

# BIT Degree Navigator v0.6 — Pending prior-grade predictor and compulsory/elective modules

This package updates v0.5. It preserves the light-pink frontend and your Supabase project configuration. **This is an unauthenticated demonstration system. Use fabricated student records only.** The publicly callable Edge Function exposes academic data and allows replacement of the entire dataset; CORS is not authentication.

## New behaviour

- Excel format: row 1 module codes; row 2 Credits; row 3 **Type** (C = compulsory, E = elective); optional Fee row also accepted (either order: Fee then Type, or Type then Fee is not supported; use Type only, or Fee then Type).
- For every **Pending** grade, searching the student presents an inline dropdown asking for that module's **previous result**. Choose `-` for no previous result. You must choose one for every Pending module.
- Clicking **Generate provisional prediction** uses the previous grade to calculate the student's present baseline (without overwriting their Pending status). It also shows an optimistic pending-result scenario: **C** at most for repeats below C and **A+** at most for an attempt following T or no recorded result. Both are hypothetical; actual results are unknown.
- Dropdown selections are not persisted to Supabase. Refreshing the page resets them. Excel Pending grades are unchanged.
- Degree academic requirements now require >=100 earned credits, GPA >=2.00, **all compulsory modules completed or exempted**. An X counts as a fulfilled compulsory obligation but provides zero credits. E modules provide credits needed to reach 100.
- Pending modules are not recommended for another examination while results are awaited. They appear as Await Result.

## Updating your *existing* Supabase deployment

1. **Back up demonstration data** if desired. A new workbook upload replaces all existing results.
2. In Supabase project `onfhjxrzowwkjqraizul`, open **SQL Editor** and run the contents of `supabase/migrations/202612040001_module_type.sql`. This adds the `type` column and updates the atomic import function. It does not erase existing records.
3. On Windows PowerShell, change directory into the folder containing `supabase/`, and run:
   ```powershell
   npx.cmd supabase functions deploy navigator --project-ref onfhjxrzowwkjqraizul --no-verify-jwt
   ```
4. Restart local frontend from the directory containing `docs/`:
   ```powershell
   py -m http.server 8000 --directory docs
   ```
   Open `http://localhost:8000` and hard-refresh with Ctrl+Shift+R.
5. Upload a **fabricated test workbook containing the Type row**, then search a fabricated student with Pending results.

## Caution about existing data

The migration assigns **C (compulsory) as the default type** to previously stored modules. Until you upload a new workbook with accurate Type values, academic eligibility and compulsory completion are not reliable. Upload the revised workbook before testing predictions.

## Academic guidance

The projected pending outcome is a mathematical *best-case assumption*, not a grade prediction or official eligibility result. The recommendations assume allowed maximum repeat grades. Other award requirements, current module availability, equivalencies, and fees are not verified.

Supabase publishable keys in frontend configuration are public by design. Never commit a secret/service-role key. Real student records must not be used in this no-auth demo.


## v0.7 visual update

Light pink and black gradients across the header, buttons, cards, and table headers. Only `docs/index.html` CSS was updated; the Supabase function and migration files are unchanged from v0.6. To preview locally run `py -m http.server 8000 --directory docs` in this folder. Hard-refresh the browser after replacing files.


## v0.7.1: Compulsory module guidance

Uncompleted compulsory (C) modules are explicitly labelled **Required** and instruct the student to register and complete the module when no result is recorded (`-`). T and F compulsory grades are also labelled required with appropriate exam/repeat instructions. Elective (E) modules remain optional unless needed to earn sufficient credits. Pending modules prompt for previous grades and await official results. Deploy the updated Supabase Edge Function to activate the new instructions; no SQL migration or workbook reupload is necessary if the Type row was already imported.

## Version 0.8 — Level GPAs, awards and interactive what-if calculator

The student dashboard now shows a credit-weighted **LGPA for each academic level**:
- Level 1: module codes beginning `ITE1`
- Level 2: module codes beginning `ITE2`
- Level 3: module codes beginning `ITE3`

For each level, `LGPA = Σ(grade point × module credits) / Σ(credits of GPA-included modules in that level)`.
T, X, missing `-`, and unresolved Pending results are excluded from both parts. I and F count as zero-grade-point modules; I earns credits, while F does not. A supplied *previous* grade for Pending is used as a provisional baseline only; it is never persisted.

**Award checks** (as requested):
- Diploma eligible if **every Level 1 module** is completed or exempted (`X`) and Level 1 LGPA ≥ 2.00.
- Higher Diploma eligible if Diploma eligible, **every Level 2 module** is completed or exempted and Level 2 LGPA ≥ 2.00.
- Degree academic thresholds met if earned credits ≥ 100, overall GPA ≥ 2.00, and all compulsory modules satisfied (including X exemptions). Other institutional checks are outside this prototype.
- For Diploma/Higher Diploma, "every module" includes every module in the uploaded curriculum for that level, not only compulsory modules. Verify this interpretation before official use if elective modules exist in Levels 1 or 2.

**Try a grade:** Search a student (provide previous results for Pending first), then choose a module and hypothetical grade. The application requests a recalculation from the Supabase Edge Function and displays a comparison of earned credits, overall GPA, Level 1–3 LGPAs, outstanding compulsory modules, and all three awards. The simulated grade is **never saved** to the database. For existing grades below C, the maximum repeat grade is C; T and no-recorded-result modules can achieve the highest possible grade. Exempt X modules and grades C or above cannot be repeated in the simulator.

### Upgrade from v0.7.1 (existing Supabase project)

No database migration or Excel re-import is required for this upgrade if v0.7.1 and the `Type` column are already working.

1. Extract the ZIP, open PowerShell **in the inner `bit-degree-navigator` folder** (the folder containing `docs` and `supabase`).
2. Deploy backend changes:
   ```powershell
   npx.cmd supabase functions deploy navigator --project-ref onfhjxrzowwkjqraizul --no-verify-jwt
   ```
3. To test locally, open a *separate* PowerShell window in the same folder and run:
   ```powershell
   py -m http.server 8000 --directory docs
   ```
4. Open `http://localhost:8000` and force-refresh (`Ctrl+Shift+R`).
5. Test a fabricated student with grades at each level, a Pending module, and a repeatable module.

If you previously set `NAVIGATOR_ALLOWED_ORIGIN=http://localhost:8000`, local browser requests should continue to work. If you instead configured the GitHub Pages origin, switch the origin back for local testing. The permitted origin is **not** access control.

**PRIVACY / SECURITY:** This no-login demo is unauthenticated; its public Edge Function can expose or replace every stored student record. Do not import genuine student results. Secure access and obtain institutional approval before processing real data.

## Version 0.9 — Separate qualification completion plans

Each student report includes three independent, **best-case** action plans:

- **Diploma**: complete or be exempted from every ITE1 module; achieve Level 1 LGPA ≥ 2.00. The plan identifies compulsory actions for F/T/`-`/Pending and, when necessary, a minimum-count set of GPA-improvement repeats, capped at C.
- **Higher Diploma**: satisfy Diploma requirements, complete or be exempted from every ITE2 module; reach both Level 1 and Level 2 LGPA ≥ 2.00. Level-specific GPA repeats are selected separately.
- **Degree**: all compulsory (C) modules completed or exempted, earned credits ≥ 100, overall GPA ≥ 2.00. A constrained plan considers both additional credits and GPA improvement, including elective choices.

**Pending** grades use the selected previous grade as a provisional baseline and are shown as *await results*, never instructions to register again. Optimistic permitted grade outcomes are hypothetical and do not update official results. All academic plans remain advisory.

**Deployment:** Only the Edge Function (`supabase/functions/navigator/engine.ts`) and the frontend (`docs/index.html`) have changed. From the folder containing `supabase`, deploy using:

```powershell
npx.cmd supabase functions deploy navigator --project-ref onfhjxrzowwkjqraizul --no-verify-jwt
py -m http.server 8000 --directory docs
```

No new database migration or Excel upload is required if the Type row was already imported. Do not upload real student records to this unauthenticated demo; the API is publicly callable.
